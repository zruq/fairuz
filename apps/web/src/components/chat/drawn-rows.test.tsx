// @vitest-environment jsdom
import type { Drew, MessageStep, TutorDrawing } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { useLitNumber } from '../../state/tutor-drawings.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { DrawnRows } from './drawn-rows.tsx';
import { ReplyText } from './reply-text.tsx';

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

const drew = (drawingId: string, numbers: number[] = []): Drew => ({
  resourceId: 'book',
  pageNum: 3,
  drawingId,
  numbers,
});
const step = (one: Drew): MessageStep => ({ toolName: 'draw_on_page', isError: false, drew: one });
const drawing = (id: string, state: TutorDrawing['state']): TutorDrawing => ({
  id,
  resourceId: 'book',
  pageNum: 3,
  threadId: null,
  state,
  items: [{ kind: 'ring', on: { in: 'page', box: { x: 0, y: 0, width: 0.1, height: 0.1 } } }],
  papers: [],
  createdAt: '2026-12-26T00:00:00.000Z',
});

async function show(
  drawings: TutorDrawing[],
  steps: MessageStep[],
  change = vi.fn(async (_ids: readonly string[], _to: TutorDrawing['state']) => {}),
) {
  const onShow = vi.fn();
  const client = new Proxy({ changeTutorDrawings: change } as unknown as FairuzRpcClient, {
    get: (own, name) => (Reflect.get(own, name) as unknown) ?? (() => new Promise(() => {})),
  });
  workbenchStore.setState({ rpcClient: client });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(queryKeys.tutorDrawings('book'), drawings);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const settle = (what: () => void) =>
    act(async () => {
      what();
      await new Promise((done) => setTimeout(done, 5));
    });
  await settle(() =>
    root.render(
      <QueryClientProvider client={cache}>
        <I18nProvider i18n={i18n}>
          <ReplyText steps={steps} onShowDrawing={onShow} content="First ①, then ③." />
          <DrawnRows steps={steps} onShow={onShow} />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  const press = (name: string) =>
    settle(() =>
      Array.from(host.querySelectorAll('button'))
        .find((button) => button.textContent === name)!
        .click(),
    );
  return { host, press, onShow, change };
}

it('lets one that only points be kept, taken off and brought back', async () => {
  const { host, press, onShow, change } = await show([drawing('d', 'pointed')], [step(drew('d'))]);
  expect(host.textContent).toContain('Drawn on the page');
  await press('Show');
  expect(onShow).toHaveBeenCalledWith(drew('d'));
  await press('Keep');
  expect(change).toHaveBeenLastCalledWith(['d'], 'kept');
  await press('Remove');
  expect(host.textContent).toContain('Drawing removed');
  onShow.mockClear();
  await press('Undo');
  expect(change).toHaveBeenLastCalledWith(['d'], 'kept');
  expect(onShow).toHaveBeenCalled();
  expect(host.textContent).toContain('Remove');
});

it('has one row for a drawing that was put right, and none for one that is not there', async () => {
  const steps = [step(drew('d')), step(drew('d')), step(drew('gone'))];
  const { host } = await show([drawing('d', 'kept')], steps);
  expect(host.textContent!.match(/Drawn on the page/g)).toHaveLength(1);
});

it('has no row for one that another took the place of, and says nothing of it', async () => {
  const steps = [step(drew('d', [1])), step(drew('e', [3]))];
  const { host } = await show([drawing('d', 'replaced'), drawing('e', 'removed')], steps);
  expect(host.textContent).not.toContain('Drawn on the page');
  expect(host.textContent!.match(/Drawing removed/g)).toHaveLength(1);
  // The numbers of what is not there are only letters.
  expect(host.querySelectorAll('[data-drawn-number]')).toHaveLength(0);
  expect(host.textContent).toContain('First ①, then ③.');
});

it('has the numbers of the drawing in the reply, to point at and press', async () => {
  const { host, onShow } = await show(
    [drawing('d', 'kept'), drawing('e', 'kept')],
    [step(drew('d', [1])), step(drew('e', [1, 2]))],
  );
  const [number, ...others] = host.querySelectorAll<HTMLElement>('[data-drawn-number]');
  expect(others).toEqual([]);
  const over = (target: Element) =>
    act(() => {
      target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
  over(number!);
  // The last drawing that has it.
  expect(useLitNumber.getState()).toMatchObject({ drawingId: 'e', number: 1 });
  over(number!.parentElement!);
  expect(useLitNumber.getState().drawingId).toBeNull();
  act(() => number!.click());
  expect(onShow).toHaveBeenLastCalledWith(drew('e', [1, 2]));
  onShow.mockClear();
  act(() => {
    number!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(onShow).toHaveBeenCalledTimes(1);
});
