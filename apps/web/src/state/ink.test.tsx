// @vitest-environment jsdom
import type { InkChange, InkStroke } from '@fairuz/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { saveAllEditors } from './autosave.ts';
import { INK_WINDOW, receiveInk } from './ink-cache.ts';
import { type FileInk, useInk } from './ink.ts';
import { usePenPreferences } from './pen-preferences.ts';
import { createAppQueryClient } from './query-client.ts';
import { RpcError } from '../lib/server-messages.ts';
import { type RpcClientLike, workbenchStore } from './workbench-store.ts';

let made = 0;
const stroke = (more: Partial<InkStroke> = {}): InkStroke => {
  const at = made++;
  return {
    id: `s${at}`,
    pageNum: 1,
    on: null,
    kind: 'free',
    color: 'blue',
    size: 4.2,
    felt: false,
    points: [[0.5, 0.5, 0.5]],
    createdAt: new Date(Date.UTC(2026, 11, 26) + at * 1000).toISOString(),
    ...more,
  };
};

/** A server that answers when it is told to. */
function fakeServer() {
  const has = new Map<string, InkStroke>();
  const asked: Array<{ change: InkChange; answer: (err?: Error) => Promise<void> }> = [];
  let isSlow = false;
  const client = {
    listInk: vi.fn(() => Promise.resolve({ strokes: [...has.values()] })),
    changeInk: vi.fn((_: string, __: string, change: InkChange) => {
      const save = () => {
        for (const id of change.remove) has.delete(id);
        for (const one of change.add) has.set(one.id, one);
      };
      return new Promise<void>((resolve, reject) => {
        const reply = (err?: Error) => {
          if (err) return reject(err);
          save();
          resolve();
        };
        // Not one of its own for what is answered at once: that would lie across those of a test.
        const answer = (err?: Error) =>
          act(() => {
            reply(err);
            return settle();
          });
        asked.push({ change, answer });
        if (!isSlow) reply();
      });
    }),
  };
  return {
    client,
    has,
    asked,
    slowDown: (to = true) => (isSlow = to),
    ids: () => asked.map(({ change }) => [change.add.map(({ id }) => id), change.remove]),
  };
}

let server: ReturnType<typeof fakeServer>;
let root: Root;
let queryClient: ReturnType<typeof createAppQueryClient>;
let ink: FileInk;
let files = 0;
let resourceId: string;

function Reader({ id }: { id: string }) {
  ink = useInk(id);
  return null;
}
const open = async () => {
  act(() =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <Reader id={resourceId} />
      </QueryClientProvider>,
    ),
  );
  await act(() => vi.waitFor(() => expect(server.client.listInk).toHaveBeenCalled()));
  await act(() => new Promise((resolve) => setTimeout(resolve)));
  expect(ink.isLoaded).toBe(true);
};
/** The cache tells who shows it in a task of its own. */
const settle = async () => {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(1);
  else await new Promise((resolve) => setTimeout(resolve));
};
const draw = (...add: InkStroke[]) =>
  act(() => {
    ink.change({ add });
    return settle();
  });
const erase = (...strokes: InkStroke[]) =>
  act(() => {
    ink.change({ remove: strokes.map(({ id }) => id) });
    return settle();
  });
const shown = (pageNum = 1) => ink.onPage(pageNum).map(({ id }) => id);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  server = fakeServer();
  resourceId = `file-${files++}`;
  queryClient = createAppQueryClient();
  workbenchStore.setState({
    rpcClient: server.client as unknown as RpcClientLike,
    connection: { status: 'connected' } as never,
  });
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  vi.useRealTimers();
  server.slowDown(false);
  for (const { answer } of server.asked) await answer();
  // What a test left unsaved is not for the next one.
  await saveAllEditors();
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('the ink of a file', () => {
  it('shows a stroke before the server has it, by page and in order', async () => {
    const [first, second, third] = [stroke(), stroke(), stroke({ pageNum: 3 })];
    server.has.set(second.id, second);
    await open();
    expect([shown(), ink.drawnPages]).toEqual([[second.id], [1]]);
    server.slowDown();
    await draw(third, first);
    expect([shown(), shown(3), ink.drawnPages]).toEqual([
      [first.id, second.id],
      [third.id],
      [1, 3],
    ]);
    expect(server.has.size).toBe(1);
  });

  it('keeps the list of a page that did not change', async () => {
    server.has.set('x', stroke({ id: 'x', pageNum: 2 }));
    await open();
    const before = ink.onPage(2);
    await draw(stroke());
    expect(ink.onPage(2)).toBe(before);
    expect(ink.onPage(7)).toBe(ink.onPage(8));
  });

  it('sends one change after the other', async () => {
    await open();
    server.slowDown();
    const [a, b, c] = [stroke(), stroke(), stroke()];
    await draw(a);
    await draw(b);
    await draw(c);
    expect(server.ids()).toEqual([[[a.id], []]]);
    await server.asked[0]!.answer();
    expect(server.ids()).toEqual([
      [[a.id], []],
      [[b.id, c.id], []],
    ]);
  });

  it('sends what failed again, with what came after it', async () => {
    await open();
    server.slowDown();
    vi.useFakeTimers();
    const [a, b] = [stroke(), stroke()];
    await draw(a);
    await draw(b);
    await server.asked[0]!.answer(new Error('The server is away'));
    expect(shown()).toEqual([a.id, b.id]);
    expect(ink.unsaved).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(server.ids()[1]).toEqual([[a.id, b.id], []]);
    await server.asked[1]!.answer();
    expect(ink.unsaved).toBe(false);
    expect([...server.has.keys()]).toEqual([a.id, b.id]);
  });

  it('does not let a stroke that the server refuses hold up the others', async () => {
    await open();
    server.slowDown();
    vi.useFakeTimers();
    const [bad, a, b] = [stroke(), stroke(), stroke()];
    const refuse = () => new RpcError({ code: 'internal_error', params: {} } as never);
    await draw(bad);
    await draw(a);
    await server.asked[0]!.answer(refuse());
    // Each by itself now, the refused one last.
    await server.asked[1]!.answer();
    await server.asked[2]!.answer(refuse());
    expect(server.ids().map(([add]) => add)).toEqual([[bad.id], [a.id], [bad.id]]);
    expect([...server.has.keys()]).toEqual([a.id]);
    expect(ink.unsaved).toBe(true);

    await draw(b);
    await server.asked[3]!.answer(refuse());
    await server.asked[4]!.answer();
    expect([...server.has.keys()]).toEqual([a.id, b.id]);
    // It is still there to be erased.
    expect(shown()).toEqual([bad.id, a.id, b.id]);
  });

  it('erases what failed to be saved, also when it may have arrived', async () => {
    await open();
    server.slowDown();
    const [a, b] = [stroke(), stroke()];
    await draw(a);
    await draw(b);
    await erase(b);
    // The first was on its way already; the second nobody has heard of.
    await erase(a);
    await server.asked[0]!.answer(new Error('Timed out'));
    void saveAllEditors();
    expect(server.ids()[1]).toEqual([[], [a.id]]);
    expect(shown()).toEqual([]);
  });

  it('brings an erased stroke back', async () => {
    const one = stroke();
    server.has.set(one.id, one);
    await open();
    server.slowDown();
    await erase(one);
    await draw(one);
    for (let i = 0; i < 2; i++) await server.asked[i]?.answer();
    expect(shown()).toEqual([one.id]);
    expect([...server.has.keys()]).toEqual([one.id]);
  });

  it('is waited for when the window closes', async () => {
    await open();
    server.slowDown();
    await draw(stroke());
    let saved: boolean | null = null;
    const closing = saveAllEditors().then((all) => (saved = all));
    await act(() => Promise.resolve());
    expect(saved).toBeNull();
    await server.asked[0]!.answer();
    await closing;
    expect(saved).toBe(true);

    await draw(stroke());
    const failing = saveAllEditors();
    await server.asked[1]!.answer(new Error('The server is away'));
    expect(await failing).toBe(false);
  });

  it('goes on being saved after its reader is closed', async () => {
    await open();
    server.slowDown();
    const [a, b] = [stroke(), stroke()];
    await draw(a);
    await draw(b);
    act(() => root.render(null));
    await server.asked[0]!.answer();
    await server.asked[1]!.answer();
    expect([...server.has.keys()]).toEqual([a.id, b.id]);
  });

  it('is forgotten when the file is deleted meanwhile', async () => {
    await open();
    server.slowDown();
    await draw(stroke());
    await server.asked[0]!.answer(
      new RpcError({ code: 'resource_not_found', params: {} } as never),
    );
    expect(ink.unsaved).toBe(false);
    expect(await saveAllEditors()).toBe(true);
  });

  it('takes what another window drew, and not the echo of its own', async () => {
    const mine = stroke();
    server.has.set(mine.id, mine);
    await open();
    const theirs = stroke({ pageNum: 2 });
    const event = { kind: 'ink.changed', projectId: 'p', resourceId } as const;
    const tell = (from: string, add: InkStroke[], remove: string[]) =>
      act(() => {
        receiveInk(queryClient, { ...event, from, add, remove });
        return settle();
      });
    await tell(INK_WINDOW, [], [mine.id]);
    expect(shown()).toEqual([mine.id]);
    await tell('another', [theirs], [mine.id]);
    expect([shown(), shown(2)]).toEqual([[], [theirs.id]]);
  });

  it('does not lose what is drawn while it is being loaded', async () => {
    const [old, drawn] = [stroke(), stroke()];
    server.has.set(old.id, old);
    await open();
    // Asked again, and answered with what was there before the stroke was saved.
    let answer: (list: { strokes: InkStroke[] }) => void = () => {};
    server.client.listInk.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    act(() => void queryClient.invalidateQueries());
    await draw(drawn);
    await act(async () => {
      answer({ strokes: [old] });
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(shown()).toEqual([old.id, drawn.id]);
  });
});

describe('the pen of the learner', () => {
  beforeEach(() => usePenPreferences.setState(usePenPreferences.getInitialState()));
  const row = () => usePenPreferences.getState().atHand;

  it('puts another ink in the place of the one in hand', () => {
    const { pick } = usePenPreferences.getState();
    pick('red');
    expect([row(), usePenPreferences.getState().color]).toEqual([
      ['black', 'blue', 'red', 'green'],
      'red',
    ]);
    pick('violet');
    expect([row(), usePenPreferences.getState().color]).toEqual([
      ['black', 'blue', 'violet', 'green'],
      'violet',
    ]);
  });

  it('comes back as it was, and as usual when what was saved makes no sense', async () => {
    const reopen = async (state: unknown) => {
      window.localStorage.setItem('fairuz.pen', JSON.stringify({ state, version: 0 }));
      await usePenPreferences.persist.rehydrate();
      const { atHand, color, size } = usePenPreferences.getState();
      return { atHand, color, size };
    };
    const mine = { atHand: ['pink', 'blue', 'violet', 'green'], color: 'violet', size: 7.4 };
    expect(await reopen(mine)).toEqual(mine);
    const usual = { atHand: ['black', 'blue', 'red', 'green'], color: 'black', size: 4.2 };
    expect(await reopen({ atHand: ['pink', 'pink', 'no'], color: 'no', size: 900 })).toEqual(usual);
    expect(await reopen(null)).toEqual(usual);
  });
});
