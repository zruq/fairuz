import type { PluginItemContent } from '@fairuz/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import type { PluginItemStore } from './plugin-items/item-store.ts';

/**
 * The rule of undoing what the tutor changed: no sequence of Undo, Redo, Discard, changes by
 * the tutor, time and the size limit loses work of the learner, unless they were told at the click
 * that costs it. Here on the storage, with the window's part done as `tutor-change.tsx` does it; the
 * same through an open item is in `later-work.test.tsx` of the web app.
 *
 * Whatever of theirs is in the item counts, however it got there, until they take it out themselves
 * or are told that it goes. What the tutor's own tool takes out is up to its plugin, and part of its
 * change: undoing that brings it back.
 *
 * An undo takes out all that the last reply did, and nothing of the replies before it, whatever the
 * learner did between two changes of that reply.
 */

/** For a long run once: `FIRST=90001 SEEDS=1500 STEPS=45 pnpm exec vp test run <this file>`. */
const FIRST = Number(process.env.FIRST ?? 1);
const SEEDS = Number(process.env.SEEDS ?? 80);
const STEPS = Number(process.env.STEPS ?? 25);
const LIMIT_MS = 400 * SEEDS;

type Card = `${'mine' | 'tutor'}-${number}${'' | '~'}`;
interface Deck {
  cards: Card[];
  /** A view can count up something without a change, as Excalidraw does. */
  saves: number;
}

let db: FairuzDatabase;
beforeAll(() => {
  db = new FairuzDatabase(':memory:');
});
afterAll(() => db.close());

let saves = 0;
/** Not all of it is in the Markdown: those with a `~` are like a line drawn by hand. */
const contentOf = (cards: Card[]): PluginItemContent => ({
  data: JSON.stringify({ cards, saves: ++saves } satisfies Deck),
  dataVersion: 1,
  markdown: cards.filter((card) => !card.endsWith('~')).join('\n'),
  isEmpty: cards.length === 0,
});
const cardsOf = (data: string | null): Card[] =>
  ((data && (JSON.parse(data) as Deck | null)) || { cards: [] }).cards;

/** What a kind of item can do for it, see `ItemKind.carryOver`. */
type CarryOver = (cards: Card[], before: Card[], after: Card[]) => Card[] | null;
const byCard: CarryOver = (cards, before, after) => [
  ...cards.filter((card) => !before.includes(card) || after.includes(card)),
  ...after.filter((card) => !before.includes(card) && !cards.includes(card)),
];

/** Presses the button. Returns whether they were told that work of theirs goes. */
function press(
  items: PluginItemStore,
  id: string,
  tutorChange: 'in' | 'out',
  carryOver: CarryOver | null,
): { wasTold: boolean } {
  const first = items.setTutorChange({ itemId: id, tutorChange });
  if (!('later' in first)) return { wasTold: false };
  const { data, since, other } = first.later;
  const carried =
    carryOver && since !== null ? carryOver(cardsOf(data), cardsOf(since), cardsOf(other)) : null;
  const later = carried ? contentOf(carried) : 'goes';
  expect(items.setTutorChange({ itemId: id, tutorChange, later })).toHaveProperty('item');
  return { wasTold: carried === null };
}

/** The same numbers for the same seed, so that a sequence that fails can be run again. */
function randomFrom(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

const TAKES_OUT_TUTORS = 'learner takes out all of the tutor’s';

function runAtRandom(seed: number, carryOver: CarryOver | null) {
  const { items } = db;
  const { id: projectId } = db.createProject({ name: 'Spanish' });
  const type = { pluginId: 'flashcards', kind: 'deck' };
  const { id } = items.create({ ...type, projectId, title: 'Verbs' });
  const random = randomFrom(seed);
  const some = <T>(list: readonly T[]) => list[random(list.length)];
  const steps: string[] = [];
  const now = () => cardsOf(items.saved(id).data);
  const saved = (): PluginItemContent | null => {
    const { data, markdown } = items.saved(id);
    return data === null
      ? null
      : { data, markdown, dataVersion: 1, isEmpty: cardsOf(data).length === 0 };
  };
  const theirs = () => new Set(now().filter((card) => card.startsWith('mine')));
  /** What of theirs has to be in the item. */
  let owed = theirs();
  let made = 0;
  let asked = 0;
  /** The number of the tutor's reply, which can change the item more than once. */
  let reply = 1;
  const madeIn = new Map<Card, number>();
  /** What of the learner's the last reply took out, but for what they took out themselves since. */
  const takenOut = new Set<Card>();
  const maybeTheirs = new Set<Card>();
  /** What a redo may take out: what the last reply did, and what the last undo brought back. */
  const goesWithRedo = new Set<Card>();
  /** Whether what Undo takes out is what one reply did. After a Discard it is more. */
  let isOfReply = true;
  /** The version from before that reply went in the middle of it. */
  let isForgotten = false;
  /** The learner took steps back since that reply began, which can bring any of it back as theirs. */
  let hasSteppedBack = false;
  let openedWith = saved();
  /** Of the open view, for an undo of its own. */
  let history = [openedWith];

  const save = (cards: Card[]) => items.update(id, contentOf(cards));
  const newCard = (by: 'mine' | 'tutor'): Card => `${by}-${++made}${random(3) === 0 ? '~' : ''}`;
  const learner = 'learner';
  type Told = typeof learner | 'told' | void;
  const kinds: [weight: number, name: string, run: () => Told][] = [
    [
      6,
      'learner adds',
      () => {
        save([...now(), newCard('mine')]);
        return learner;
      },
    ],
    [
      2,
      'learner deletes',
      () => {
        const card = some(now());
        save(now().filter((c) => c !== card));
        return learner;
      },
    ],
    [1, 'the view says it again', () => void save(now())],
    [
      4,
      'the view’s own undo or redo',
      () => {
        // A few steps, as with Ctrl+Z.
        const back = some(history.slice(-6));
        hasSteppedBack = true;
        // It can count up something, so that the same drawing is not the same data.
        if (random(2) === 0) save(cardsOf(back?.data ?? null));
        else if (back) items.update(id, back);
        else save([]);
        return learner;
      },
    ],
    [1, TAKES_OUT_TUTORS, () => void save(now().filter((card) => card.startsWith('mine')))],
    [
      5,
      'tutor',
      () => {
        const last = random(2) === 0 ? newCard('mine') : null;
        const cards = last ? [...now(), last] : now();
        if (last) owed.add(last);
        const isNextReply = random(2) === 0;
        if (isNextReply) reply++;
        if (isNextReply) {
          isForgotten = false;
          hasSteppedBack = false;
          goesWithRedo.clear();
        }
        // One that comes after an undo starts from what that brought back.
        if (isNextReply || items.get(id)!.tutorChange === 'out') takenOut.clear();
        const old = random(2) === 0 ? some(cards) : undefined;
        if (old?.startsWith('mine')) {
          takenOut.add(old);
          goesWithRedo.add(old);
          owed.delete(old);
        }
        const card = newCard('tutor');
        madeIn.set(card, reply);
        isOfReply = !isForgotten;
        const change = {
          learner: last ? contentOf(cards) : undefined,
          content: contentOf([...cards.filter((card) => card !== old), card]),
          reply: { turnId: `turn_${reply}` },
        };
        const done = items.changeByTutor(id, change);
        if ('item' in done) return;
        const { data, since, other } = done.later;
        const carried = carryOver?.(cardsOf(data), cardsOf(since), cardsOf(other));
        const before = carried ? contentOf(carried) : 'as_it_was';
        expect(items.changeByTutor(id, { ...change, before })).toHaveProperty('item');
      },
    ],
    [
      7,
      'undo or redo',
      () => {
        const { tutorChange } = items.get(id)!;
        if (!tutorChange) return;
        const had = now();
        const { wasTold } = press(items, id, tutorChange === 'in' ? 'out' : 'in', carryOver);
        if (!wasTold) {
          const has = now();
          if (tutorChange === 'out') {
            for (const card of goesWithRedo) owed.delete(card);
            return;
          }
          for (const card of has) if (!had.includes(card)) goesWithRedo.add(card);
          if (!isOfReply) return;
          const gone = had.filter((card) => !has.includes(card));
          const about = (what: string) => `${what} (seed ${seed})\n${steps.join('\n')}`;
          expect(
            gone.filter((card) => madeIn.get(card) !== reply),
            about('an earlier reply made it'),
          ).toEqual([]);
          if (hasSteppedBack) return;
          expect(
            has.filter((card) => madeIn.get(card) === reply && !maybeTheirs.has(card)),
            about('this reply made it'),
          ).toEqual([]);
          expect(
            [...takenOut].filter((card) => !has.includes(card)),
            about('this reply took it out'),
          ).toEqual([]);
          return;
        }
        asked++;
        return 'told';
      },
    ],
    [
      2,
      'opens it again',
      () => {
        openedWith = saved();
        history = [];
      },
    ],
    [
      2,
      'discard',
      () => {
        const { data } = items.saved(id);
        items.discard(id, openedWith);
        // Where nothing was done since it was opened, that changes nothing.
        if (items.saved(id).data === data) return;
        // What was in the item takes the place of the version from before the reply.
        isOfReply = false;
        isForgotten = true;
        return 'told';
      },
    ],
    [
      1,
      'a week passes',
      () => {
        items.versions.prune(new Date('2099-01-01'));
        isForgotten = true;
      },
    ],
  ];
  const total = kinds.reduce((sum, [weight]) => sum + weight, 0);

  for (let step = 0; step < STEPS; step++) {
    let at = random(total);
    const [, name, run] = kinds.find(([weight]) => (at -= weight) < 0)!;
    const had = now();
    const how = run();
    if (how === learner || name === TAKES_OUT_TUTORS) {
      const has = now();
      for (const card of takenOut) {
        // Back since an undo, and they took it out themselves now.
        if (had.includes(card) && !has.includes(card)) takenOut.delete(card);
      }
      // What they left can read like the version from before. Then all that is not in the Markdown
      // counts as their doing.
      const isLine = (card: Card) => card.endsWith('~');
      for (const card of [...takenOut].filter(isLine)) takenOut.delete(card);
      for (const card of has.filter(isLine)) maybeTheirs.add(card);
    }
    steps.push(`${name}${how === 'told' ? ' (told)' : ''}: ${now().join(' ')}`);
    const missing = how ? [] : [...owed].filter((card) => !now().includes(card));
    if (missing.length > 0) {
      throw new Error(`Seed ${seed} lost ${missing.join(' ')}:\n${steps.join('\n')}`);
    }
    owed = theirs();
    history.push(saved());
  }
  return asked;
}

describe('what the learner did after a change of the tutor’s', () => {
  /** All in one transaction, which takes a third of the time. */
  const runAll = (carryOver: () => CarryOver | null) =>
    db.transaction(() => {
      const seeds = Array.from({ length: SEEDS }, (_, i) => FIRST + i);
      return seeds.reduce((asked, seed) => asked + runAtRandom(seed, carryOver()), 0);
    });

  it(
    'is never lost where its plugin can keep it',
    () => {
      runAll(() => byCard);
    },
    LIMIT_MS,
  );

  it(
    'is never lost without a word where its plugin can’t',
    () => {
      expect(runAll(() => null)).toBeGreaterThan(0);
    },
    LIMIT_MS,
  );

  it(
    'is never lost without a word where its plugin sometimes can’t',
    () => {
      let times = 0;
      runAll(
        () =>
          (...versions) =>
            ++times % 3 === 0 ? null : byCard(...versions),
      );
    },
    LIMIT_MS,
  );
});
