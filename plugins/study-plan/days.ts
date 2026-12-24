import { z } from 'zod';

/** Days, as `2026-12-24`: the learner's own, by the clock of their computer. */

export const DaySchema = z.iso.date();

/** What depends on when a plan is looked at, as `useNow` of `fairuz/next` gives it. */
export interface Now {
  today: string;
  /** Those the learner keeps free, in every project. Those that have passed are among them. */
  freeDays: readonly string[];
}

const NOON = 'T12:00:00Z';

export function addDays(day: string, count: number): string {
  const date = new Date(day + NOON);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + NOON) - Date.parse(from + NOON)) / 86_400_000);
}

/** 0 Sunday to 6 Saturday. */
export function weekdayOf(day: string): number {
  return new Date(day + NOON).getUTCDay();
}
