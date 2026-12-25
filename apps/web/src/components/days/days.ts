import { weekdayOf } from '@fairuz/contracts';
import type { Now, ShownDayEntry } from 'fairuz/next';
import type { ShownSource } from './day-sources.ts';

/** The work of one source on one day. */
export interface Sheet {
  source: ShownSource;
  entries: ShownDayEntry[];
  minutes: number;
}

export interface DayInfo {
  day: string;
  sheets: Sheet[];
  deadlines: { source: ShownSource; entry: ShownDayEntry }[];
  minutes: number;
  /** Kept free: nothing is on it but what the learner put there. */
  free: boolean;
}

const minutesOf = (entries: readonly ShownDayEntry[]) => entries.reduce((n, e) => n + e.minutes, 0);
export const openMinutes = (entries: readonly ShownDayEntry[]) =>
  minutesOf(entries.filter((e) => !e.isDone));

/** Whether anything is left to do, also what has no minutes. */
export const isAnyOpen = (sheets: readonly Sheet[]) =>
  sheets.some(({ entries }) => entries.some((e) => !e.isDone));

/** Whether something can go to a day: from today, and not after its last one. */
export const canGoTo = ({ until }: ShownDayEntry, day: string, today: string) =>
  day >= today && (!until || day <= until);

export function readDay(
  sources: readonly ShownSource[],
  day: string,
  { today, freeDays }: Now,
): DayInfo {
  const sheets = sources.flatMap((source): Sheet[] => {
    const entries = source.entries.filter((e) => e.day === day && !e.isDeadline);
    return entries.length > 0 ? [{ source, entries, minutes: minutesOf(entries) }] : [];
  });
  return {
    day,
    sheets,
    deadlines: sources.flatMap((source) =>
      source.entries
        .filter((e) => e.day === day && e.isDeadline)
        .map((entry) => ({ source, entry })),
    ),
    minutes: sheets.reduce((n, s) => n + s.minutes, 0),
    // Once it has passed, what was done that day says more.
    free: day >= today && freeDays.includes(day),
  };
}

/**
 * Minutes that something has left on a day once more of its work is on it, below 0 when that is too
 * much; or why it has none. Its own time decides, as when the days are worked out: the room of another
 * is not for its work, and work done that day has used some. Null when it sets no time aside.
 */
export function roomAfter(
  { id, time }: ShownSource,
  { day, sheets, free }: DayInfo,
  incoming: number,
): number | 'kept_free' | 'day_off' | null {
  if (free) return 'kept_free';
  if (!time) return null;
  if (!time.weekdays.includes(weekdayOf(day))) return 'day_off';
  const used = sheets.find(({ source }) => source.id === id)?.minutes ?? 0;
  return time.minutes - used - incoming;
}
