import { isDay } from '@fairuz/contracts';
import type { DayEntry, Days, DaySource, Now, ShownDayEntry } from 'fairuz/next';
import { isolate } from '../../lib/isolate.ts';

/**
 * What has days, whatever it is from: study plans and items of plugins say the same of
 * themselves, and nobody who shows them has to know which is which.
 */

/** The brand turquoise first, then hues far apart; from the ninth on, those halfway between them. */
const HUES = [215, 335, 82, 130, 295, 50, 178, 255, 12, 196, 106, 275, 154, 315, 66, 235];

/**
 * By the place of a project among all of them, in the order they were made, so that nothing made
 * elsewhere ever changes it.
 */
export const hueOf = (place: number): number => HUES[place % HUES.length] ?? 178;

const MAX_ENTRIES = 500;
/** A day. What takes longer is on several days, or would hide all else in a week. */
const MAX_MINUTES = 24 * 60;

/** One thing that has days, before it is known what else there is in its project. */
export interface FoundSource extends Omit<DaySource, 'name' | 'ownName'> {
  /** Its own name. */
  title: string;
}

/** As it is shown, with a name that tells it from the others of its project. */
export type ShownSource = DaySource;

/**
 * What `days` gave, with all that it left out. What can't be used is left out and takes nothing else
 * along: a plugin can give anything. `problem` is what was wrong first.
 */
export function readEntries(
  given: Days,
  { today }: Now,
  canChange: boolean,
): Pick<DaySource, 'entries' | 'time'> & { problem?: unknown } {
  if (typeof given !== 'object' || given === null || !Array.isArray(given.entries)) {
    throw new TypeError('days: it gives an object with `entries`, which is a list.');
  }
  const entries = new Map<string, ShownDayEntry>();
  let problem: unknown;
  for (const one of given.entries as readonly DayEntry[]) {
    try {
      const entry = readEntry(one, today, canChange);
      if (entries.has(entry.id)) throw new Error('days: two entries have the same `id`.');
      if (entries.size === MAX_ENTRIES) {
        throw new Error(`days: an item can have ${MAX_ENTRIES} entries.`);
      }
      entries.set(entry.id, entry);
    } catch (err) {
      problem ??= err;
    }
  }
  const { minutes, weekdays } = given.time ?? {};
  const time =
    isMinutes(minutes) && Array.isArray(weekdays)
      ? { minutes: atMostADay(minutes), weekdays: weekdays as readonly number[] }
      : null;
  if (given.time && !time) problem ??= new TypeError('days: `time` has `minutes` and `weekdays`.');
  return { entries: [...entries.values()], time, ...(problem !== undefined && { problem }) };
}

const isMinutes = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const atMostADay = (minutes: number) => Math.min(Math.round(minutes), MAX_MINUTES);
const isDayOr = (value: unknown): value is string | undefined | null =>
  value === undefined || value === null || isDay(value);
const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

function readEntry(given: DayEntry, today: string, canChange: boolean): ShownDayEntry {
  if (typeof given !== 'object' || given === null) {
    // Never what it is: that can be something of the learner's.
    throw new TypeError(
      `days: an entry is an object, and not ${given === null ? 'null' : typeof given}.`,
    );
  }
  const { id, day, until, minutes = 0, can = ['move', 'tick'] } = given;
  const title = text(given.title);
  if (typeof id !== 'string' || !id) throw new TypeError('days: an entry has no `id`.');
  if (!title) throw new TypeError('days: an entry has no `title`.');
  if (!isDayOr(day) || !isDayOr(until)) {
    throw new TypeError('days: a day is a text such as 2026-12-24.');
  }
  if (!isMinutes(minutes)) throw new TypeError('days: `minutes` is a number.');
  const isDeadline = given.isDeadline === true;
  const isDone = given.isDone === true;
  const may = (what: 'move' | 'tick') => canChange && !isDeadline && can.includes(what);
  // Nothing is ever late: what is still to be done is there today.
  const isLeft = !isDone && !isDeadline && day && day < today;
  return {
    id,
    title,
    day: isLeft ? today : (day ?? null),
    minutes: isDeadline ? 0 : atMostADay(minutes),
    isDone,
    isDeadline,
    until: until ?? null,
    group: text(given.group),
    about: text(given.about),
    canMove: may('move') && !isDone,
    canTick: may('tick'),
  };
}

/** What has no day, by name: what it belongs to when none of that has one, else each by its own. */
function namesOf(missing: readonly ShownDayEntry[], all: readonly ShownDayEntry[]): string[] {
  const names = missing.map(({ group, title }) =>
    group && !all.some((entry) => entry.group === group && entry.day) ? group : title,
  );
  return [...new Set(names)];
}

export interface PlacesChanged {
  /** Lost their day, or found one. */
  nowOut: string[];
  nowIn: string[];
}

/** What is still to do and lost its day between two states, or found one. */
export function placesChanged(
  was: readonly ShownDayEntry[],
  is: readonly ShownDayEntry[],
): PlacesChanged {
  const before = new Map(was.map((entry) => [entry.id, entry]));
  const open = is.filter((entry) => !entry.isDone && before.has(entry.id));
  return {
    nowOut: namesOf(
      open.filter(({ id, day }) => !day && before.get(id)!.day),
      is,
    ),
    nowIn: namesOf(
      open.filter(({ id, day }) => day && !before.get(id)!.day),
      was,
    ),
  };
}

/** Its last deadline has passed, and nothing of it is left on a day. */
export function isOver(entries: readonly ShownDayEntry[], today: string): boolean {
  const deadlines = entries.filter((e) => e.isDeadline && e.day);
  return (
    deadlines.length > 0 &&
    deadlines.every((e) => e.day! < today) &&
    entries.every((e) => e.isDeadline || e.isDone || e.day === null)
  );
}

/**
 * All of them as they are shown together. Each is called by its project, with its own name where
 * several things of the project have days: one that is over does not count for the others. Those that
 * are over go last, and what has nothing at all is not there.
 */
export function together<Found extends FoundSource>(
  found: readonly Found[],
): (Omit<Found, 'title'> & Pick<DaySource, 'name' | 'ownName'>)[] {
  const there = found.filter((one) => one.entries.length > 0 || one.hasStopped);
  return there
    .map(({ title, ...one }) => {
      const { projectName } = one;
      const others = there.filter(
        (o) => o.projectId === one.projectId && (one.isOver || !o.isOver),
      );
      const ownName = others.length > 1 ? title : null;
      const name = ownName ? [projectName, ownName].map(isolate).join(' · ') : projectName;
      return { ...one, name, ownName };
    })
    .toSorted((a, b) => Number(a.isOver) - Number(b.isOver));
}
