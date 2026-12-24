import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { type ConceptMap, pairOf } from './map';

/**
 * What of a map is in sight, which the tutor decides when it goes through one with the learner.
 * That is no part of the map: nothing on it changes, and every idea keeps its place. When they
 * go through it step by step, this window remembers how far they are, also after a restart.
 */
export interface Sight {
  /** By id. Null when all of them are. */
  ideas: ReadonlySet<string> | null;
  /** The tutor goes through it step by step, and there is a next one. Not for a part shown at once. */
  isLed: boolean;
  /** Something came in after the beginning, so there is a place to come back to. */
  isUnderWay: boolean;
  /** What came in with this step, and is what the two talk about now. */
  latest: ReadonlySet<string>;
  /** Links without their words, which the learner is asked for. By the pair they are between. */
  covered: ReadonlySet<string>;
  /** Those that got their words back with this step, and those the learner had a look at. */
  uncovered: ReadonlySet<string>;
  lookedUp: ReadonlySet<string>;
  /** Of those links, the ones that the call was about: the map goes there, and else to `latest`. */
  about: ReadonlySet<string>;
  /** Another one with each call of the tutor's: only that takes the learner somewhere on the map. */
  turn: number;
}
const NONE: ReadonlySet<string> = new Set();
export const ALL: Sight = {
  ideas: null,
  isLed: false,
  isUnderWay: false,
  latest: NONE,
  covered: NONE,
  uncovered: NONE,
  lookedUp: NONE,
  about: NONE,
  turn: 0,
};
let turns = 0;
export const nextTurn = (): number => ++turns;

const sights = new Map<string, Sight>();
/** Where they left off, on maps that they have all of in sight again. */
const places = new Map<string, Sight>();

const listeners = new Set<() => void>();
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function changed(): void {
  save();
  for (const listener of listeners) listener();
}

export const sightOf = (itemId: string): Sight => sights.get(itemId) ?? ALL;
export const placeOf = (itemId: string): Sight | null => places.get(itemId) ?? null;
export const useSight = (itemId: string): Sight =>
  useSyncExternalStore(listen, () => sightOf(itemId));
export const usePlace = (itemId: string): Sight | null =>
  useSyncExternalStore(listen, () => placeOf(itemId));

/** With the map, they can go on later with what they are in the middle of now. */
export function setSight(itemId: string, sight: Sight, map: ConceptMap | null = null): void {
  const before = sightOf(itemId);
  // The one that changed last is the last to be forgotten.
  sights.delete(itemId);
  sights.set(itemId, sight);
  if (sight.isLed && sight.isUnderWay) places.delete(itemId);
  if (!sight.isLed && before.isLed && map) {
    if (inSight(map, before) === map) places.delete(itemId);
    else if (before.isUnderWay) places.set(itemId, asPlace(before));
  }
  changed();
}
/** With the whole map they see the words that they were asked for. */
const asPlace = (sight: Sight): Sight => ({
  ...sight,
  covered: NONE,
  lookedUp: new Set([...sight.lookedUp, ...sight.covered]),
  about: NONE,
});
export function resume(itemId: string): void {
  const place = placeOf(itemId);
  leftWaiting.delete(itemId);
  if (place) setSight(itemId, { ...place, turn: nextTurn() });
}
export function forget(itemId: string): void {
  sights.delete(itemId);
  places.delete(itemId);
  changed();
}

/** Longer than any step takes. */
const STEP_MS = 120_000;
const isRecent = (time = 0) => Date.now() - time < STEP_MS;
/** When they asked for the next step on the map, and when they left while that was on its way. */
const askedAt = new Map<string, number>();
const leftWaiting = new Map<string, number>();
export const askForNext = (itemId: string): void => void askedAt.set(itemId, Date.now());

/** The tutor has answered: whether they left since they asked for that. */
export function hasLeftMeanwhile(itemId: string): boolean {
  const hasLeft = isRecent(leftWaiting.get(itemId));
  askedAt.delete(itemId);
  leftWaiting.delete(itemId);
  return hasLeft;
}
/** A step for when they go on. The map stays as they want it. */
export function keepStep(itemId: string, sight: Sight): void {
  if (sight.ideas) places.set(itemId, asPlace(sight));
  changed();
}

// It is how this window was left and nothing of the map, so it stays here, as the size of a pane does.
const KEY = 'fairuz.concept-map';
const MOST_KEPT = 50;
const KeptSchema = z.object({
  itemId: z.string(),
  ideas: z.array(z.string()),
  latest: z.array(z.string()).catch([]),
  covered: z.array(z.string()).catch([]),
  lookedUp: z.array(z.string()).catch([]),
  isUnderWay: z.boolean().catch(true),
  /** They have the whole map in sight, and can go on from here. */
  isLeft: z.boolean().catch(false),
});

function save(): void {
  const kept = (from: ReadonlyMap<string, Sight>, isLeft: boolean) =>
    [...from]
      // At the last step all of it is there, and nothing is left to go on with.
      .flatMap(([itemId, { ideas, isLed, isUnderWay, latest, covered, lookedUp }]) =>
        isLed && ideas
          ? {
              itemId,
              ideas: [...ideas],
              latest: [...latest],
              covered: [...covered],
              lookedUp: [...lookedUp],
              isUnderWay,
              isLeft,
            }
          : [],
      )
      .slice(-MOST_KEPT);
  try {
    window.localStorage.setItem(
      KEY,
      JSON.stringify([...kept(places, true), ...kept(sights, false)]),
    );
  } catch {
    // There is no room, or no window: then it lasts until this one is closed.
  }
}

/** As the last window left it. */
export function restore(): void {
  sights.clear();
  places.clear();
  let kept: unknown;
  try {
    kept = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
  } catch {
    return;
  }
  for (const one of Array.isArray(kept) ? kept : []) {
    const { data } = KeptSchema.safeParse(one);
    if (!data) continue;
    const covered = new Set(data.covered);
    (data.isLeft ? places : sights).set(data.itemId, {
      ...ALL,
      ideas: new Set(data.ideas),
      isLed: true,
      isUnderWay: data.isUnderWay,
      lookedUp: new Set(data.lookedUp),
      latest: new Set(data.latest),
      covered,
      about: covered,
      turn: nextTurn(),
    });
  }
}
restore();

/** The learner could not think of it, or wants to know. */
export function lookUp(itemId: string, pair: string): void {
  const sight = sightOf(itemId);
  setSight(itemId, {
    ...sight,
    covered: new Set([...sight.covered].filter((one) => one !== pair)),
    lookedUp: new Set([...sight.lookedUp, pair]),
  });
}

/** The learner has all of it back, with the words that were asked for. */
export function showAll(itemId: string, map: ConceptMap): void {
  if (isRecent(askedAt.get(itemId))) leftWaiting.set(itemId, Date.now());
  setSight(itemId, { ...ALL, lookedUp: sightOf(itemId).covered }, map);
}

/**
 * What the tutor has put on the map meanwhile is there to be seen, where it is connected to something
 * that is. Gives those that stay hidden.
 */
export function addToSight(itemId: string, map: ConceptMap, added: readonly string[]): string[] {
  const sight = sightOf(itemId);
  if (inSight(map, sight) === map) return [];
  const ideas = new Set(sight.ideas);
  let hidden = [...added];
  for (;;) {
    const joins = hidden.filter((id) =>
      map.links.some(({ from, to }) => ideas.has(from === id ? to : to === id ? from : '')),
    );
    if (joins.length === 0) break;
    for (const id of joins) ideas.add(id);
    hidden = hidden.filter((id) => !ideas.has(id));
  }
  if (hidden.length < added.length) setSight(itemId, { ...sight, ideas });
  return hidden;
}

/** The ideas in sight, and the links between them. The map itself, when nothing is hidden. */
export function inSight(map: ConceptMap, { ideas }: Sight): ConceptMap {
  const seen = ideas ? map.ideas.filter(({ id }) => ideas.has(id)) : [];
  // All that was in sight can have been taken off the map.
  if (!ideas || seen.length === 0 || seen.length === map.ideas.length) return map;
  return {
    ...map,
    ideas: seen,
    links: map.links.filter(({ from, to }) => ideas.has(from) && ideas.has(to)),
  };
}

/** What can be seen after a change that could not be before, by id and by pair. */
export function comesIn(map: ConceptMap, before: Sight, after: Sight): ReadonlySet<string> {
  const idsOf = ({ ideas, links }: ConceptMap) => [
    ...ideas.map(({ id }) => id),
    ...links.map(pairOf),
  ];
  const was = new Set(idsOf(inSight(map, before)));
  return new Set(idsOf(inSight(map, after)).filter((id) => !was.has(id)));
}

// ─── Whether it is on screen ────────────────────────────────────────────────────────────────────

const open = new Map<string, number>();
export const isOnScreen = (itemId: string): boolean => (open.get(itemId) ?? 0) > 0;
/** For an effect of the view. */
export function comesOnScreen(itemId: string): () => void {
  open.set(itemId, (open.get(itemId) ?? 0) + 1);
  return () => void open.set(itemId, (open.get(itemId) ?? 1) - 1);
}
