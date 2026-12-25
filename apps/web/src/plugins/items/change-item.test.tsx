// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemChange, ItemTarget, Plugin, ToolCore } from '../plugin.ts';
import { allPlugins, replacePlugins } from '../plugins.ts';
import { PluginsInHeader } from '../plugins-in-header.tsx';
import { carryCards, DECK, notable } from '../testing/deck.tsx';
import { deckItem, setUpWindow, settle, show } from '../testing/window.tsx';
import { changeItemOfLearner } from './change-item.ts';
import { ItemStage } from './item-stage.tsx';
import { TutorChangeButton } from './tutor-change.tsx';
import { changeOwnDataOfLearner, getOwnData, useOwnData } from './own-data.ts';

/** What a plugin changes for the learner without a view of the item, and what it keeps for itself. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useLocation: ({ select }: { select: (location: object) => unknown }) =>
    select({ pathname: '/plugin/flashcards' }),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

type Words = { words: string[] };
const add =
  (word: string): ItemChange =>
  (data) => ({ words: [...((data as Words | null)?.words ?? []), word] });

/** Decks with a page, and words that belong to no deck. */
const withWords: Plugin = {
  ...notable,
  page: { View: () => null, icon: () => null, buttons: ['projects'] },
  ownData: {
    version: 2,
    upgrade: (data) => ({ words: [String(data.word)] }),
    carryOver: (data, before, after) => {
      const [now, was, is] = [data, before, after].map((d) => (d as Words | null)?.words ?? []);
      return { words: [...is!, ...now!.filter((word) => !was!.includes(word))] };
    },
  },
  tools: {
    ...notable.tools,
    flashcards_word: {
      label: { id: 'Added a word' },
      run: async (input, core: ToolCore) => {
        await core.changeOwnData(add((input as { word: string }).word));
        return 'Added.';
      },
    },
  },
};
setUpWindow([withWords]);

const { id } = deckItem();
const SAVED = { [id]: '{"cards":["ser"]}' };
const plugin = () => allPlugins()[0]!;
const addCard =
  (card: string): ItemChange =>
  (data) => ({ cards: [...((data?.cards as string[] | undefined) ?? []), card] });

describe('an item that is changed for the learner, without its view', () => {
  type Target = ItemTarget & { projectId?: string };
  const { kind } = DECK;

  it('is saved as their work, found by its id, its name or as the latest, or made', async () => {
    const t = await show([deckItem()], null, SAVED);
    const change = (target: Target, card: string) =>
      changeItemOfLearner(t.cache, plugin(), target, addCard(card));
    expect((await change({ kind, itemId: id }, 'ir')).id).toBe(id);
    await change({ kind, title: 'verbs', projectId: 'p' }, 'dar');
    await change({ kind, latest: true, projectId: 'p' }, 'ver');
    expect(t.data.get(id)).toBe('{"cards":["ser","ir","dar","ver"]}');
    expect(t.data.store.get(id)).toMatchObject({ tutorChange: null });
    expect(t.data.store.get(id)!.learnerUpdatedAt).not.toBeNull();

    const made = await change({ kind, title: 'Birds', projectId: 'p' }, 'ave');
    expect(t.data.get(made.id)).toBe('{"cards":["ave"]}');
    expect(t.cached().map(({ title }) => title)).toEqual(['Verbs', 'Birds']);
    await expect(change({ kind, title: 'Trees' }, 'pino')).rejects.toThrow(/projectId/);
    await expect(change({ kind: 'box', itemId: id }, 'pino')).rejects.toThrow(/no items of the/);
  });

  it('keeps what they are doing in it, and shows them the change', async () => {
    const t = await show([deckItem()], <ItemStage itemId={id} onClose={() => {}} />, SAVED);
    await t.press('Add a card');
    await settle(
      () =>
        void changeItemOfLearner(t.cache, plugin(), { kind, itemId: id }, addCard('from a page')),
    );
    await vi.waitFor(() => expect(t.host.textContent).toContain('from a page'));
    expect(JSON.parse(t.data.get(id)!)).toEqual({ cards: ['ser', 'Card 2', 'from a page'] });
    // It is nothing of the tutor's, so there is nothing to undo of that.
    expect(t.button('Undo Fairuz’s change')).toBeUndefined();
  });

  it('has the change when it opens and closes again while that is being saved', async () => {
    const t = await show([deckItem()], null, SAVED);
    const isRead = t.holdAnswer('getPluginItem');
    await t.render(<ItemStage itemId={id} onClose={() => {}} />);
    const target = { kind, itemId: id };
    const changed = changeItemOfLearner(t.cache, plugin(), target, addCard('from a page'));
    const isSaved = t.holdAnswer('updatePluginItem');
    await isRead();
    // It opened with what was there before that.
    await t.press('Add a card');
    await t.render(null);
    await isSaved();
    await changed;
    await settle();
    expect(JSON.parse(t.data.get(id)!)).toEqual({ cards: ['ser', 'Card 2', 'from a page'] });
  });

  it('has the tutor’s change undone when it opens and closes again while that is under way', async () => {
    replacePlugins([
      { ...withWords, items: { deck: { ...notable.items!.deck!, carryOver: carryCards } } },
    ]);
    const undo = <TutorChangeButton item={deckItem({ tutorChange: 'in' })} />;
    const t = await show([deckItem()], undo, SAVED);
    await t.toolAnswer('flashcards_add', { itemId: id, cards: ['tutor'] });
    const isRead = t.holdAnswer('getPluginItem');
    await t.render(
      <>
        {undo}
        <ItemStage itemId={id} onClose={() => {}} />
      </>,
    );
    const isUndone = t.holdAnswer('setTutorChange');
    await t.press('Undo Fairuz’s change');
    await isRead();
    // It opened with the change still in it.
    await t.press('Add a card');
    await t.render(undo);
    await isUndone();
    await settle();
    expect(JSON.parse(t.data.get(id)!)).toEqual({ cards: ['ser', 'Card 3'] });
  });

  it('is as it was when the change could not be made or saved', async () => {
    const t = await show([deckItem()], null, SAVED);
    const change = (make: ItemChange) =>
      changeItemOfLearner(t.cache, plugin(), { kind, itemId: id }, make);
    await expect(
      change(() => {
        throw new Error('no room');
      }),
    ).rejects.toThrow('no room');
    t.makeTrouble(async (when, name) => {
      if (when === 'call' && name === 'updatePluginItem') throw new Error('offline');
    });
    await expect(change(addCard('ir'))).rejects.toThrow('offline');
    expect(t.data.get(id)).toBe(SAVED[id]);
  });
});

describe('what a plugin keeps for itself', () => {
  function Page() {
    const data = useOwnData(plugin()) as Words | null | undefined;
    return (
      <>
        <p data-testid="words">
          {data === undefined ? 'Loading' : (data?.words.join() ?? 'Empty')}
        </p>
        <PluginsInHeader />
      </>
    );
  }
  const shown = (host: HTMLElement) => host.querySelector('[data-testid="words"]')!.textContent;

  it('is one thing, and each change is made of the last one', async () => {
    const t = await show([], <Page />);
    expect(shown(t.host)).toBe('Empty');
    await settle(() => {
      for (const word of ['uno', 'dos', 'tres'])
        void changeOwnDataOfLearner(t.cache, plugin(), add(word));
    });
    await vi.waitFor(() => expect(shown(t.host)).toBe('uno,dos,tres'));
    expect(await getOwnData(plugin())).toEqual({ words: ['uno', 'dos', 'tres'] });
  });

  it('can be changed by the tutor, and Undo is on the page', async () => {
    const t = await show([], <Page />);
    await changeOwnDataOfLearner(t.cache, plugin(), add('uno'));
    expect(await t.toolAnswer('flashcards_word', { word: 'dos' })).toMatchObject({ ok: true });
    expect(shown(t.host)).toBe('uno,dos');
    await settle(() => void changeOwnDataOfLearner(t.cache, plugin(), add('tres')));

    await t.press('Undo Fairuz’s change');
    expect(shown(t.host)).toBe('uno,tres');
    await t.press('Redo Fairuz’s change');
    expect(shown(t.host)).toContain('dos');
  });

  it('is brought into the format of now, and never given to an older version', async () => {
    const t = await show([], null);
    const save = (dataVersion: number) =>
      t.data.store.saveOwnData('flashcards', {
        data: '{"word":"uno"}',
        dataVersion,
        markdown: null,
      });
    save(1);
    expect(await getOwnData(plugin())).toEqual({ words: ['uno'] });
    save(3);
    await expect(getOwnData(plugin())).rejects.toThrow(/newer version/);
    await expect(changeOwnDataOfLearner(t.cache, plugin(), add('dos'))).rejects.toThrow(/newer/);
  });
});
