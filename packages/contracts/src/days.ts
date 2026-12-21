import { z } from 'zod';

/** Days, for what plugins have on them. They are `2026-12-24`. */

export const DaySchema = z.iso.date();
export const isDay = (value: unknown): value is string => DaySchema.safeParse(value).success;

/**
 * What depends on when something is looked at, and so is saved with nothing: work that was due on
 * Friday is there for Saturday, though nobody changed it.
 */
export interface Now {
  /** The learner's day. */
  today: string;
  /**
   * Those the learner keeps free, in order. They are theirs and in no plan: they hold for every project.
   * Those that have passed are among them: work that made room for one had a reason to.
   */
  freeDays: readonly string[];
}

const NOON = 'T12:00:00Z';

/** The learner's calendar day at a moment, by this computer's clock. */
export function dayOf(moment: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${moment.getFullYear()}-${two(moment.getMonth() + 1)}-${two(moment.getDate())}`;
}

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
