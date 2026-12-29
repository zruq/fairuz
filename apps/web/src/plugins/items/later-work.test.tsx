// @vitest-environment jsdom
import { act, useEffect, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { NoteEditor } from '../../components/notes/note-editor.tsx';
import { saveAllEditors } from '../../state/autosave.ts';
import type { ItemData, ItemViewProps, Plugin } from '../plugin.ts';
import { replacePlugins } from '../plugins.ts';
import { carryCards, DECK, notable } from '../testing/deck.tsx';
import { randomFrom } from '../testing/random.ts';
import { deckItem, layNothingOut, setUpWindow, settle, show } from '../testing/window.tsx';
import { ItemStage } from './item-stage.tsx';

/**
 * The rule of undoing what the tutor changed: no sequence of Undo, Redo, changes by the tutor
 * and time loses work of the learner, unless they were told at the click that costs it. Here in the
 * window, with an item that is open or not, and with work that is not saved yet. Then in a note, with
 * Discard, on a server that is slow and fails, for somebody who does not wait. On the storage alone
 * it is in `plugin-item-later-work.test.ts` of the server, with many more sequences and Discard.
 */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

setUpWindow();
/**
 * On a clock that goes on to the next timer by itself. On the real one, how fast the computer is
 * decides what comes first, and the same seed would be another run each time.
 */
beforeEach(() => {
  const toFake = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const;
  vi.useFakeTimers({ toFake: [...toFake, 'performance', 'Date'] });
  vi.setTimerTickMode('nextTimerAsync');
});
afterEach(() => vi.useRealTimers());

/** For a long run once: `SEEDS=100 pnpm exec vp test run <this file>`. */
const SEEDS = Number(process.env.SEEDS ?? 5);

const cardsOf = (data: ItemData | null) => (data?.cards as string[] | undefined) ?? [];
let made = 0;

/** One that can't show what the tutor changed starts again, and then its own undo with it. */
let canShow = true;

/** What they made in the view and did not take out again themselves. */
const owed = new Set<string>();
const isTheirs = (card: string) => card.startsWith('mine');

/** Each card has a name of its own, and the view an undo of its own, also of what the tutor did. */
function DeckView({ data, onChange, onReady, controls }: ItemViewProps) {
  const [cards, setCards] = useState(() => cardsOf(data));
  /** Also what is not drawn yet. */
  const now = useRef(cards);
  const past = useRef<string[][]>([]);
  const put = (next: string[]) => {
    past.current.push(now.current);
    now.current = next;
    setCards(next);
  };
  const change = (next: string[]) => {
    for (const card of now.current) if (!next.includes(card)) owed.delete(card);
    for (const card of next.filter(isTheirs)) owed.add(card);
    put(next);
    onChange(() => ({ cards: next }));
  };
  useEffect(() => {
    const show = (after: ItemData, before: ItemData | null) => {
      const next = carryCards({ cards: now.current }, before, after);
      put(next.cards);
      return next;
    };
    onReady(canShow ? { show } : {});
    return () => onReady(null);
  }, [onReady]);
  return (
    <>
      {controls}
      <ul>
        {cards.map((card) => (
          <li key={card}>{card}</li>
        ))}
      </ul>
      <button type="button" onClick={() => change([...now.current, `mine-${++made}`])}>
        Add a card
      </button>
      <button type="button" onClick={() => change(now.current.slice(1))}>
        Remove the first card
      </button>
      <button
        type="button"
        onClick={() => {
          const back = past.current.splice(-2)[0];
          if (back) change(back);
        }}
      >
        Two steps back
      </button>
    </>
  );
}

const deckThat = (more: object): Plugin => ({
  ...notable,
  items: { deck: { ...notable.items!.deck!, View: DeckView, ...more } },
});

async function runAtRandom(seed: number, steps: number) {
  canShow = seed % 2 === 0;
  const { id } = deckItem();
  const tab = <ItemStage itemId={id} onClose={() => undefined} />;
  const t = await show([deckItem()], tab);
  const random = randomFrom(seed);
  const replyRandom = randomFrom(seed + 1_000);
  let isOpen = true;
  const shown = () => [...t.host.querySelectorAll('li')].map((li) => li.textContent);
  const saved = () => cardsOf(JSON.parse(t.data.get(id) ?? 'null') as ItemData | null);
  const now = () => (isOpen ? shown() : saved());
  owed.clear();
  const done: string[] = [];
  let asked = 0;

  const press = async (name: string) => {
    if (isOpen) await t.press(name);
  };
  const actions: Record<string, () => Promise<void>> = {
    add: () => press('Add a card'),
    remove: () => press('Remove the first card'),
    stepsBack: () => press('Two steps back'),
    tutor: async () => {
      if (replyRandom(2) === 0) t.startNextReply();
      await t.toolAnswer('flashcards_add', { itemId: id, cards: [`tutor-${++made}`] });
      await settle();
    },
    trade: async () => {
      // Closed, it is in a note, where the same button is.
      if (!isOpen) await actions.openOrClose!();
      const name = ['Undo Fairuz’s change', 'Redo Fairuz’s change'].find((n) => t.button(n));
      if (!name) return;
      await t.press(name);
      if (!t.button('Leave it as it is')) return;
      asked++;
      if (random(3) === 0) return t.press('Leave it as it is');
      await t.press(`${name.split(' ')[0]} anyway`);
      owesOnly(now());
    },
    openOrClose: async () => {
      isOpen = !isOpen;
      await t.render(isOpen ? tab : null);
      await settle();
    },
    aWeekPasses: async () => t.data.forgetVersions(),
  };
  const names = ['add', 'add', 'add', 'remove', 'tutor', 'tutor', 'trade', 'trade', 'trade'];
  names.push('stepsBack', 'stepsBack', 'openOrClose', 'aWeekPasses');

  for (let step = 0; step < steps; step++) {
    const name = names[random(names.length)]!;
    await actions[name]!();
    done.push(`${name}: ${now().join(' ')}`);
    expectAll(now(), seed, done);
  }
  await t.render(null);
  await settle();
  expectAll(saved(), seed, done);
  return asked;
}

/** They were told that the rest goes, or took it out. */
function owesOnly(cards: readonly string[]) {
  owed.clear();
  for (const card of cards.filter(isTheirs)) owed.add(card);
}

function expectAll(cards: readonly string[], seed: number, done: readonly string[]) {
  const missing = [...owed].filter((card) => !cards.includes(card));
  if (missing.length > 0) {
    throw new Error(`Seed ${seed} lost ${missing.join(' ')}:\n${done.join('\n')}`);
  }
}

async function runInTrouble(seed: number, steps: number) {
  canShow = seed % 2 === 0;
  owed.clear();
  layNothingOut();
  const item = deckItem({ inNote: true, notePageId: 'np_1' });
  const attrs = { ...DECK, itemId: item.id };
  const note = (
    <NoteEditor
      projectId="p"
      notePageId="np_1"
      noteTitle="Spanish"
      initialContent={JSON.stringify({
        type: 'doc',
        content: [{ type: 'pluginItem', attrs }],
      })}
      initialMarkdown=""
      resources={[]}
      onSave={async () => undefined}
      onJumpToPage={() => undefined}
      onUploadImage={() => new Promise(() => {})}
      resolveDrawingUrl={(id) => id}
      resolveCropUrl={() => null}
    />
  );
  const t = await show([item], note, { [item.id]: '{"cards":["ser"]}' });
  const random = randomFrom(seed);
  const replyRandom = randomFrom(seed + 1_000);
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const makeTrouble = () =>
    t.makeTrouble(async () => {
      await wait(random(6));
      // Before it gets there, or only the answer.
      if (random(8) === 0) throw new Error('No connection.');
    });
  const calm = async () => {
    for (let i = 0; i < 8; i++) await settle();
  };
  const isOpen = () => t.button('Two steps back') !== undefined;
  const shown = () => [...t.host.querySelectorAll('li')].map((li) => li.textContent);
  const saved = () => cardsOf(JSON.parse(t.data.get(item.id) ?? 'null') as ItemData | null);
  /** Half of the time without waiting for what comes of it. */
  const press = async (name: string) => {
    const button = t.button(name);
    if (!button || button.disabled) return;
    await act(async () => {
      button.click();
      await wait(random(3));
    });
    if (random(2) === 0) await calm();
  };
  /** What goes now, they were told of. */
  const pressKnowing = async (name: string) => {
    await calm();
    if (!t.button(name) || t.button(name)!.disabled) return;
    await t.press(name);
    t.makeTrouble(null);
    await calm();
    owesOnly(isOpen() ? shown() : saved());
    makeTrouble();
  };
  const actions: Record<string, () => Promise<unknown>> = {
    add: () => press(isOpen() ? 'Add a card' : 'Click to edit'),
    remove: () => press('Remove the first card'),
    stepsBack: () => press('Two steps back'),
    done: () => press('Done'),
    tutor: async () => {
      if (replyRandom(2) === 0) t.startNextReply();
      t.useTool('flashcards_add', { itemId: item.id, cards: [`tutor-${++made}`] });
      await (random(2) === 0 ? calm() : settle());
    },
    trade: async () => {
      const name = t.button('Undo Fairuz’s change') ? 'Undo' : 'Redo';
      await press(`${name} Fairuz’s change`);
      // Going on at once is when it is easiest to lose.
      if (random(2) === 0) await press('Add a card');
      await calm();
      if (!t.button('Leave it as it is')) return;
      if (random(3) === 0) return press('Leave it as it is');
      return pressKnowing(`${name} anyway`);
    },
    discard: () => pressKnowing('Discard'),
    aWeekPasses: async () => t.data.forgetVersions(),
  };
  const names = ['add', 'add', 'add', 'add', 'add', 'remove', 'stepsBack', 'tutor', 'tutor'];
  names.push('trade', 'trade', 'trade', 'trade', 'trade', 'done', 'discard', 'aWeekPasses');

  makeTrouble();
  const done: string[] = [];
  for (let step = 0; step < steps; step++) {
    const name = names[random(names.length)]!;
    await actions[name]!();
    done.push(`${name}: ${shown().join(' ')} | ${saved().join(' ')}`);
    if (random(4) > 0) continue;
    await calm();
    // Closed, it can wait for a save that failed.
    if (isOpen()) expectAll(shown(), seed, done);
  }
  t.makeTrouble(null);
  await calm();
  await t.render(null);
  await settle(() => void saveAllEditors());
  await calm();
  expectAll(saved(), seed, done);
}

describe('what the learner did after a change of the tutor’s', () => {
  it.each([1, 2, 3, 4])('is never lost where its plugin can keep it (%i)', async (seed) => {
    replacePlugins([deckThat({ carryOver: carryCards })]);
    expect(await runAtRandom(seed, 30)).toBe(0);
  });

  it.each([1, 2, 3, 4])('is never lost without a word where it can’t (%i)', async (seed) => {
    replacePlugins([deckThat({})]);
    expect(await runAtRandom(seed, 30)).toBeGreaterThan(0);
  });

  it.each([
    [1, true],
    [2, true],
    [3, false],
    [4, false],
  ])(
    'is not lost when the server is slow and fails (%i, can keep it: %s)',
    async (seed, canKeep) => {
      const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      replacePlugins([deckThat(canKeep ? { carryOver: carryCards } : {})]);
      for (let i = 0; i < SEEDS; i++) await runInTrouble(seed + i * 4, 40);
      said.mockRestore();
    },
    SEEDS * 15_000,
  );
});

describe('an answer that gets lost once the tutor’s change is taken out', () => {
  const { id } = deckItem();
  const tab = <ItemStage itemId={id} onClose={() => undefined} />;
  const saved = (t: Awaited<ReturnType<typeof show>>) =>
    cardsOf(JSON.parse(t.data.get(id)!) as ItemData);

  async function undoWithout(lost: string[]) {
    replacePlugins([deckThat({ carryOver: carryCards })]);
    canShow = true;
    const t = await show([deckItem()], tab, { [id]: '{"cards":["mine"]}' });
    await t.toolAnswer('flashcards_add', { itemId: id, cards: ['tutor'] });
    const shown = () => [...t.host.querySelectorAll('li')].map((li) => li.textContent);
    expect(shown()).toEqual(['mine', 'tutor']);
    t.makeTrouble(async (when, name) => {
      if (when === 'answer' && lost.includes(name)) throw new Error('No connection.');
    });
    await t.press('Undo Fairuz’s change');
    await settle();
    t.makeTrouble(null);
    return { t, shown };
  }

  it('is asked for once more, so the view shows what is saved', async () => {
    const { t, shown } = await undoWithout(['setTutorChange']);
    expect(saved(t)).toEqual(['mine']);
    expect(shown()).toEqual(['mine']);
  });

  it('leaves what is on screen, which is saved again, when nobody can say what is there', async () => {
    const { t, shown } = await undoWithout(['setTutorChange', 'getPluginItem']);
    expect(saved(t)).toEqual(['mine']);
    expect(shown()).toEqual(['mine', 'tutor']);
    await settle(() => void saveAllEditors());
    expect(saved(t)).toEqual(['mine', 'tutor']);
  });
});
