import type { DaySource, Now, ShownDayEntry } from 'fairuz/next';

// ─── Days ────────────────────────────────────────────────────────────────────────────────────────

const NOON = 'T12:00:00Z';

export function addDays(day: string, count: number): string {
  const date = new Date(day + NOON);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to + NOON) - Date.parse(from + NOON)) / 86_400_000);

/** From 0 for Sunday. */
export const weekdayOf = (day: string) => new Date(day + NOON).getUTCDay();

export const monthOf = (day: string) => `${day.slice(0, 7)}-01`;
export const monthAfter = (day: string) => monthOf(addDays(`${day.slice(0, 7)}-28`, 5));
export const monthBefore = (day: string) => monthOf(addDays(monthOf(day), -1));

/** The day a key goes to from another in a month, or null for a key that goes nowhere. */
export function dayFrom(
  day: string,
  key: string,
  { rtl, weekStart }: { rtl: boolean; weekStart: (day: string) => string },
): string | null {
  switch (key) {
    case 'ArrowRight':
      return addDays(day, rtl ? -1 : 1);
    case 'ArrowLeft':
      return addDays(day, rtl ? 1 : -1);
    case 'ArrowDown':
      return addDays(day, 7);
    case 'ArrowUp':
      return addDays(day, -7);
    case 'Home':
      return weekStart(day);
    case 'End':
      return addDays(weekStart(day), 6);
    default:
      return null;
  }
}

// ─── What is on them ─────────────────────────────────────────────────────────────────────────────

/** The work of one source on one day. */
export interface Sheet {
  source: DaySource;
  day: string;
  entries: ShownDayEntry[];
  minutes: number;
}

export interface Deadline {
  source: DaySource;
  entry: ShownDayEntry;
}

export interface DayInfo {
  day: string;
  sheets: Sheet[];
  deadlines: Deadline[];
  minutes: number;
  /** Time is set aside for something on it. */
  studied: boolean;
  /** Kept free: nothing is on it but what the learner put there. */
  free: boolean;
}

export interface Days {
  on: (day: string) => DayInfo;
  /** Minutes of the fullest day. */
  fullest: number;
  /** The last one with something on it. */
  last: string | null;
}

export const minutesOf = (entries: readonly ShownDayEntry[]) =>
  entries.reduce((n, e) => n + e.minutes, 0);
export const openMinutes = (entries: readonly ShownDayEntry[]) =>
  minutesOf(entries.filter((e) => !e.isDone));

/** Whether anything is left to do, also what has no minutes. */
export const isAnyOpen = (sheets: readonly Sheet[]) =>
  sheets.some(({ entries }) => entries.some((e) => !e.isDone));

/** Whether all of this can go to a day: from today, and not after the last one for any of it. */
export const canGoTo = (entries: readonly ShownDayEntry[], day: string, today: string) =>
  day >= today && entries.every(({ canMove, until }) => canMove && (!until || day <= until));

const deadlinesOf = ({ entries }: DaySource) =>
  entries.filter((e) => e.isDeadline && e.day).toSorted((a, b) => a.day!.localeCompare(b.day!));

/** The next deadline. Of what is over, the last there was. */
export function deadlineOf(source: DaySource, today: string): ShownDayEntry | null {
  const all = deadlinesOf(source);
  return all.find((e) => e.day! >= today) ?? (source.isOver ? all.at(-1) : null) ?? null;
}

/** Whether something sets time aside for a day of the week. */
const studiesOn = ({ time }: DaySource, day: string) =>
  time?.weekdays.includes(weekdayOf(day)) ?? false;

export function readDays(sources: readonly DaySource[], { today, freeDays }: Now): Days {
  const sheets = new Map<string, Sheet[]>();
  const deadlines = new Map<string, Deadline[]>();
  for (const source of sources) {
    for (const [day, all] of Map.groupBy(source.entries, (e) => e.day)) {
      if (day === null) continue;
      const [due, entries] = [true, false].map((is) => all.filter((e) => e.isDeadline === is));
      if (due!.length > 0) {
        const here = due!.map((entry) => ({ source, entry }));
        deadlines.set(day, [...(deadlines.get(day) ?? []), ...here]);
      }
      if (entries!.length > 0) {
        const sheet = { source, day, entries: entries!, minutes: minutesOf(entries!) };
        sheets.set(day, [...(sheets.get(day) ?? []), sheet]);
      }
    }
  }
  const minutesOn = (day: string) => (sheets.get(day) ?? []).reduce((n, s) => n + s.minutes, 0);
  /** Until its last deadline there is something to set time aside for. */
  const isAhead = (source: DaySource, day: string) => {
    const last = deadlinesOf(source).at(-1);
    return day >= today && (!last || day < last.day!);
  };
  return {
    fullest: Math.max(0, ...[...sheets.keys()].map(minutesOn)),
    last: [...sheets.keys(), ...deadlines.keys()].toSorted().at(-1) ?? null,
    on: (day) => {
      // Once it has passed, what was done that day says more.
      const free = day >= today && freeDays.includes(day);
      return {
        day,
        sheets: sheets.get(day) ?? [],
        deadlines: deadlines.get(day) ?? [],
        minutes: minutesOn(day),
        studied: !free && sources.some((s) => isAhead(s, day) && studiesOn(s, day)),
        free,
      };
    },
  };
}

/** There is somewhere to scroll to, and to drag to, also when nothing is planned there yet. */
const LEAST_WEEKS = 6;
/** Half a year. What is later is only a click away. */
const MOST_WEEKS = 26;

/** The first days of the weeks from one on, up to the last with something on it. */
export function weeksFrom(first: string, { last }: Pick<Days, 'last'>): string[] {
  const planned = last ? Math.ceil((daysBetween(first, last) + 1) / 7) : 0;
  const count = Math.min(MOST_WEEKS, Math.max(LEAST_WEEKS, planned));
  return Array.from({ length: count }, (_, i) => addDays(first, i * 7));
}

/** Minutes still to do on a day past what is set aside. Working ahead is never too much. */
export const beyondOf = ({ day, sheets, free }: DayInfo, today: string) =>
  day < today || free
    ? 0
    : sheets
        .filter(({ source }) => studiesOn(source, day))
        .reduce((n, s) => n + Math.max(0, openMinutes(s.entries) - s.source.time!.minutes), 0);

/**
 * Minutes that something has left on a day once more of its work is on it, below 0 when that is too
 * much; or why it has none. Its own time decides, as when Fairuz finds the days: the room of another is
 * not for its work, and work done that day has used some. Null when it sets no time aside.
 */
export function roomAfter(
  source: DaySource,
  { day, sheets, free }: DayInfo,
  incoming: number,
): number | 'kept_free' | 'day_off' | null {
  if (free) return 'kept_free';
  if (!source.time) return null;
  if (!studiesOn(source, day)) return 'day_off';
  const used = sheets.find((s) => s.source.id === source.id)?.minutes ?? 0;
  return source.time.minutes - used - incoming;
}

// ─── What belongs together ───────────────────────────────────────────────────────────────────────

interface Group {
  /** Null for what belongs to nothing. */
  name: string | null;
  entries: ShownDayEntry[];
}

/** What belongs to the same thing, such as a topic. What belongs to nothing comes last, each alone. */
export function inGroups(entries: readonly ShownDayEntry[]): Group[] {
  const groups = Map.groupBy(entries, (e) => e.group);
  const alone = groups.get(null) ?? [];
  groups.delete(null);
  return [
    ...[...groups].map(([name, inIt]) => ({ name, entries: inIt })),
    ...alone.map((entry) => ({ name: null, entries: [entry] })),
  ];
}

/** What to call work without a day: what it belongs to when none of that has one, else each by its title. */
export const namesWithoutDay = (
  { entries: all }: DaySource,
  entries: readonly ShownDayEntry[],
): string[] =>
  inGroups(entries).flatMap(({ name, entries: missing }) => {
    const partly = all.some((e) => e.group === name && (e.day || e.isDone));
    return name && !partly ? [name] : missing.map((e) => e.title);
  });
