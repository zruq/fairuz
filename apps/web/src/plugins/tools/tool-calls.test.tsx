// @vitest-environment jsdom
import { serverMessage } from '@fairuz/contracts';
import { useEffect, useRef } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { RpcError } from '../../lib/server-messages.ts';
import { ItemStage } from '../items/item-stage.tsx';
import type { ItemViewProps, Plugin, PluginTool } from '../plugin.ts';
import { replacePlugins } from '../plugins.ts';
import { carryCards, DECK, flashcards, notable } from '../testing/deck.tsx';
import { deckItem, holdSaving, setUpWindow, settle, show } from '../testing/window.tsx';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

// jsdom can't open a picture.
vi.mock('../../lib/pictures.ts', () => ({
  pictureFile: async () => ({ data: 'cG5n', mimeType: 'image/png', width: 10, height: 10 }),
}));

setUpWindow();

const ADD = 'flashcards_add';
const { id } = deckItem();
const SAVED = { [id]: '{"cards":["ser"]}' };
const tab = <ItemStage itemId={id} onClose={() => undefined} />;

describe('a tool of a plugin, on an item that is not open', () => {
  it('changes what is saved', async () => {
    const t = await show([deckItem()], null, SAVED);
    const answer = await t.toolAnswer(ADD, { cards: ['ir'], itemId: id });
    expect(answer).toEqual({ ok: true, text: 'Added 1.', isCut: false, imageDrawingId: null });
    expect(t.toolSaves).toEqual([
      {
        callId: 'ptc_1',
        target: { to: 'item', kind: 'deck', itemId: id },
        content: { data: '{"cards":["ser","ir"]}', dataVersion: 1, markdown: 'ser\nir' },
      },
    ]);
  });

  it('finds it by its name, or takes the one changed last', async () => {
    const newer = deckItem({
      id: 'pi_deck00000002',
      title: 'Nouns',
      updatedAt: '2026-12-20T01:00:00.000Z',
    });
    const inNote = deckItem({
      id: 'pi_deck00000003',
      title: 'Verbs',
      inNote: true,
      updatedAt: '2026-12-20T02:00:00.000Z',
    });
    const t = await show([inNote, deckItem(), newer], null, SAVED);
    await t.toolAnswer(ADD, { cards: ['ir'], deckTitle: ' verbs ' });
    // The first call made that one the newest.
    await t.toolAnswer(ADD, { cards: ['estar'] });
    expect(t.toolSaves.map(({ target }) => target)).toEqual([
      { to: 'item', kind: 'deck', itemId: id },
      { to: 'item', kind: 'deck', itemId: id },
    ]);
    expect(t.data.get(id)).toBe('{"cards":["ser","ir","estar"]}');
  });

  it('makes one when there is none, once for two calls at the same time', async () => {
    const t = await show([], null);
    await settle(() => {
      t.useTool(ADD, { cards: ['a'], deckTitle: 'Birds' });
      t.useTool(ADD, { cards: ['b'], deckTitle: 'Birds' });
    });
    await settle();
    expect(t.toolSaves.map(({ target }) => target)).toEqual([
      { to: 'new_item', kind: 'deck', title: 'Birds', numbered: false },
      { to: 'item', kind: 'deck', itemId: 'pi_made00000000' },
    ]);
    expect(t.data.get('pi_made00000000')).toBe('{"cards":["a","b"]}');
    expect(t.cached().map(({ title }) => title)).toEqual(['Birds']);
  });

  it('changes nothing in one of another plugin, of a newer version or that is not there', async () => {
    const board = deckItem({
      id: 'pi_board',
      pluginId: 'whiteboards',
      kind: 'board',
      title: 'Forces',
    });
    const newer = deckItem({ id: 'pi_newer', dataVersion: 2 });
    const t = await show([board, newer], null, {});
    for (const [itemId, words] of [
      ['pi_board', 'not something this tool works on'],
      ['pi_newer', 'newer version'],
    ] as const) {
      const answer = await t.toolAnswer(ADD, { cards: ['a'], itemId });
      expect(answer).toMatchObject({ ok: false, error: expect.stringContaining(words) as string });
    }
    expect(t.toolSaves).toEqual([]);
  });

  it('tells the tutor what is wrong with what it sent', async () => {
    const t = await show([deckItem()], null, SAVED);
    const answer = await t.toolAnswer(ADD, { cards: [''] });
    expect(answer).toMatchObject({ ok: false });
    expect(answer && 'error' in answer && answer.error).toContain('cards[0]');
    expect(await t.toolAnswer('flashcards_sort', {})).toMatchObject({ ok: false });
  });

  it('says nothing more once it was stopped', async () => {
    let go = () => {};
    const slow: Plugin = {
      ...flashcards,
      tools: {
        [ADD]: {
          ...flashcards.tools![ADD]!,
          run: async (_input, core) => {
            await new Promise<void>((resolve) => {
              go = resolve;
            });
            await core.change({ kind: DECK.kind, itemId: id }, () => ({ cards: [] }));
            return 'Done.';
          },
        },
      },
    };
    replacePlugins([slow]);
    const t = await show([deckItem()], null, SAVED);
    let call = '';
    await settle(() => {
      call = t.useTool(ADD, {});
    });
    t.stopTool(call);
    await settle(go);
    expect(t.toolSaves).toEqual([]);
    expect(t.answers.size).toBe(0);
    expect(t.data.get(id)).toBe(SAVED[id]);
  });

  it('knows that it was saved when only the answer to that was lost', async () => {
    const t = await show([deckItem()], null, SAVED, {
      savePluginTool: async ({ content }) => {
        t.data.set(id, content.data);
        throw new Error('WebSocket connection closed');
      },
    });
    expect(await t.toolAnswer(ADD, { cards: ['ir'], itemId: id })).toMatchObject({ ok: true });
  });

  it('waits for the last change of the learner, and leaves the item alone when that fails', async () => {
    // Of its own: what could not be saved stays around, for as long as the window is there.
    const itemId = 'pi_deck00000009';
    const page = <ItemStage itemId={itemId} onClose={() => undefined} />;
    const t = await show(
      [deckItem({ id: itemId })],
      page,
      {},
      {
        updatePluginItem: async () => {
          throw new Error('No connection.');
        },
      },
    );
    await t.press('Add a card');
    await t.render(null);
    const answer = await t.toolAnswer(ADD, { cards: ['ir'], itemId });
    expect(answer).toMatchObject({
      ok: false,
      error: expect.stringContaining('not saved yet') as string,
    });
    expect(t.toolSaves).toEqual([]);
  });

  it('gives the tutor the picture, which is kept with the item', async () => {
    const drawn: Plugin = {
      ...flashcards,
      items: { deck: { ...flashcards.items!.deck!, toImage: async () => new Blob(['png']) } },
    };
    replacePlugins([drawn]);
    const pictures: string[] = [];
    const t = await show([deckItem()], null, SAVED, {
      saveDrawing: async ({ projectId }) => {
        pictures.push(projectId);
        return { id: 'drw_1' } as never;
      },
    });
    const answer = await t.toolAnswer(ADD, { cards: ['ir'], itemId: id });
    expect(answer).toEqual({ ok: true, text: 'Added 1.', isCut: false, imageDrawingId: 'drw_1' });
    expect(pictures).toEqual(['p']);
    expect(t.updates).toEqual([
      { itemId: id, imageDrawingId: 'drw_1', basedOnUpdatedAt: '2026-12-21T00:00:01.000Z' },
    ]);
  });
});

describe('a picture of a tool’s own', () => {
  const looking = (more: Partial<PluginTool> = {}): Plugin => ({
    ...flashcards,
    tools: {
      [ADD]: {
        ...flashcards.tools![ADD]!,
        run: async () => ({ text: 'This is how it looks.', picture: new Blob(['png']) }),
        ...more,
      },
    },
  });

  it('goes to the tutor, and nothing is saved in an item', async () => {
    replacePlugins([looking()]);
    const saveDrawing = async () => ({ id: 'drw_1' }) as never;
    const t = await show([deckItem()], null, SAVED, { saveDrawing });
    expect(await t.toolAnswer(ADD, {})).toEqual({
      ok: true,
      text: 'This is how it looks.',
      isCut: false,
      imageDrawingId: 'drw_1',
    });
    expect([t.toolSaves, t.updates]).toEqual([[], []]);
  });

  it('is left out when it can’t be saved', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    replacePlugins([looking()]);
    const saveDrawing = async () => {
      throw new Error('The disk is full.');
    };
    const t = await show([deckItem()], null, SAVED, { saveDrawing });
    expect(await t.toolAnswer(ADD, {})).toEqual({
      ok: true,
      text: 'This is how it looks.',
      isCut: false,
      imageDrawingId: null,
      pictureProblem: 'The disk is full.',
    });
    expect(said).toHaveBeenCalledOnce();
    said.mockRestore();
  });
});

describe('an answer that makes no sense', () => {
  const answering = (run: PluginTool['run']): Plugin => ({
    ...flashcards,
    tools: { [ADD]: { ...flashcards.tools![ADD]!, run } },
  });

  it('is told as an error, so that nobody waits for it', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    replacePlugins([answering(async () => ({ cards: 3 }) as never)]);
    const t = await show([deckItem()], null, SAVED);
    expect(await t.toolAnswer(ADD, {})).toEqual({
      ok: false,
      error: 'flashcards_add answered with no text.',
    });
    said.mockRestore();
  });

  it('is told as an error when the server can’t take it', async () => {
    replacePlugins([answering(async () => 'Fine.')]);
    const answers: unknown[] = [];
    const t = await show([deckItem()], null, SAVED, {
      finishPluginTool: async ({ answer }) => {
        answers.push(answer);
        if (answer.ok) throw new RpcError(serverMessage('invalid_request', {}, 'No.'));
      },
    });
    await settle(() => void t.useTool(ADD, {}));
    await settle();
    expect(answers).toMatchObject([{ ok: true }, { ok: false }]);
  });

  it('is cut to what can be sent, and the server is told so', async () => {
    replacePlugins([answering(async () => 'x'.repeat(100_001))]);
    const t = await show([deckItem()], null, SAVED);
    const answer = await t.toolAnswer(ADD, {});
    expect(answer).toMatchObject({ ok: true, isCut: true });
    expect(answer?.ok && answer.text).toHaveLength(100_000);
  });
});

describe('two changes of one reply', () => {
  const add = (t: Awaited<ReturnType<typeof show>>, card: string) =>
    t.toolAnswer(ADD, { cards: [card], itemId: id });
  const undo = (t: Awaited<ReturnType<typeof show>>) => t.press('Undo Fairuz’s change');
  const cards = (t: Awaited<ReturnType<typeof show>>) => t.data.get(id);

  it('are undone together, and what the learner did between them stays', async () => {
    replacePlugins([
      { ...notable, items: { deck: { ...notable.items!.deck!, carryOver: carryCards } } },
    ]);
    const t = await show([deckItem()], tab, SAVED);
    await add(t, 'ir');
    await t.press('Add a card');
    await add(t, 'ver');
    expect(cards(t)).toBe('{"cards":["ser","ir","Card 3","ver"]}');
    await undo(t);
    expect(cards(t)).toBe('{"cards":["ser","Card 3"]}');
  });

  it('are undone together after a question where the plugin can’t keep that', async () => {
    const t = await show([deckItem()], tab, SAVED);
    await add(t, 'ir');
    await t.press('Add a card');
    await add(t, 'ver');
    await undo(t);
    expect(cards(t)).toBe('{"cards":["ser","ir","Card 3","ver"]}');
    await t.press('Undo anyway');
    expect(cards(t)).toBe('{"cards":["ser"]}');
  });
});

describe('a tool of a plugin, on an item that is open', () => {
  const cardsShown = (host: HTMLElement) =>
    [...host.querySelectorAll('li')].map((li) => li.textContent);

  it('goes through the view, with what the learner did a moment ago', async () => {
    const t = await show([deckItem()], tab, SAVED);
    holdSaving();
    await t.press('Add a card');
    await t.toolAnswer(ADD, { cards: ['ir'], itemId: id });
    expect(cardsShown(t.host)).toEqual(['ser', 'Card 2', 'ir']);
    expect(t.toolSaves[0]).toMatchObject({
      target: { learner: { data: '{"cards":["ser","Card 2"]}' } },
      content: { data: '{"cards":["ser","Card 2","ir"]}' },
    });

    await t.press('Add a card');
    await t.render(null);
    await settle();
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 2","ir","Card 4"]}');
  });

  it('tells the learner’s work from the tutor’s, also when the tool changes what it gets', async () => {
    const tools: Plugin['tools'] = {
      [ADD]: {
        ...flashcards.tools![ADD]!,
        run: async (_input, core) => {
          await core.change({ kind: 'deck', itemId: id }, (data) => {
            (data!.cards as string[]).push('ir');
            return data!;
          });
          return 'Added.';
        },
      },
    };
    replacePlugins([{ ...flashcards, tools }]);
    const t = await show([deckItem()], tab, SAVED);
    holdSaving();
    await t.press('Add a card');
    await t.toolAnswer(ADD, {});
    expect(t.toolSaves[0]).toMatchObject({
      target: { learner: { data: '{"cards":["ser","Card 2"]}' } },
      content: { data: '{"cards":["ser","Card 2","ir"]}' },
    });
    await settle();
    expect(cardsShown(t.host)).toEqual(['ser', 'Card 2', 'ir']);
    await t.press('Add a card');
    await t.render(null);
    await settle();
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 2","ir","Card 4"]}');
  });

  it('changes nothing in one of another kind', async () => {
    const deck = flashcards.items!.deck!;
    replacePlugins([{ ...flashcards, items: { deck, round: { ...deck } } }]);
    const round = deckItem({ kind: 'round', title: 'Round 1' });
    const saved = { [id]: '{"cards":["ser"],"score":3}' };
    for (const page of [null, tab]) {
      const t = await show([round], page, saved);
      expect(await t.toolAnswer(ADD, { cards: ['ir'], itemId: id })).toEqual({
        ok: false,
        error: 'That item is not something this tool works on.',
      });
      expect(t.data.get(id)).toBe(saved[id]);
    }
  });

  it('waits until a text field is left, and loses nothing that was typed', async () => {
    /** What is typed is in the data only once the field is left. */
    function WithField(props: ItemViewProps) {
      const field = useRef<HTMLInputElement>(null);
      const { onChange, onReady } = props;
      const cards = (props.data?.cards as string[] | undefined) ?? [];
      useEffect(() => onReady({}), [onReady]);
      return (
        <>
          <ul>
            {cards.map((card) => (
              <li key={card}>{card}</li>
            ))}
          </ul>
          <input
            ref={field}
            onBlur={() => onChange(() => ({ cards: [...cards, field.current?.value ?? 'typed'] }))}
          />
        </>
      );
    }
    replacePlugins([{ ...notable, items: { deck: { ...notable.items!.deck!, View: WithField } } }]);
    const t = await show([deckItem()], tab, SAVED);
    const input = t.host.querySelector('input')!;
    await settle(() => {
      input.focus();
      input.value = 'typed';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(await t.toolAnswer(ADD, { cards: ['ir'], itemId: id })).toMatchObject({ ok: true });
    await new Promise((done) => setTimeout(done, 600));
    expect(t.host.querySelector('input')).toBe(input);
    expect(cardsShown(t.host)).toEqual(['ser']);

    await settle(() => input.blur());
    await vi.waitFor(async () => {
      await settle();
      expect(cardsShown(t.host)).toEqual(['ser', 'typed', 'ir']);
    });
    await t.render(null);
    await settle();
    expect(t.data.get(id)).toBe('{"cards":["ser","typed","ir"]}');
  });
});
