import { dayOf, type ReadingDay, type Resource } from '@fairuz/contracts';
import { partIn, type Thing } from './things.ts';

/** What was read of a file on a day. */
export interface Read {
  file: Resource;
  /** First and last. */
  pages: Pages;
  /** The part of the file that they are in. */
  part: string | null;
}
type Pages = readonly [number, number];

export type PartOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

export interface DiaryDay {
  /** The learner's own, as `2026-12-26`. */
  day: string;
  /** Known to the day only, so it is in no part of it. */
  read: Read[];
  /** What was marked, asked and made. */
  parts: { part: PartOfDay; things: Thing[] }[];
}

/** What was done on each day, the newest first in all of it. */
export function diaryOf(
  files: readonly Resource[],
  things: readonly Thing[],
  reading: readonly ReadingDay[],
): DiaryDay[] {
  const days = new Map<string, DiaryDay>();
  const on = (day: string): DiaryDay => {
    const known = days.get(day) ?? { day, read: [], parts: [] };
    days.set(day, known);
    return known;
  };
  for (const { resourceId, day, from, to } of reading) {
    const file = files.find(({ id }) => id === resourceId);
    if (file) on(day).read.push({ file, pages: [from, to], part: partRead(file, [from, to]) });
  }
  for (const thing of things.toSorted((a, b) => b.at.localeCompare(a.at))) {
    const at = new Date(thing.at);
    const { parts } = on(dayOf(at));
    const part = partOfDay(at);
    const last = parts.at(-1);
    if (last?.part === part) last.things.push(thing);
    else parts.push({ part, things: [thing] });
  }
  return [...days.values()].toSorted((a, b) => b.day.localeCompare(a.day));
}

/** The part of a file that most of these pages are in. */
export function partRead(file: Resource, [from, to]: Pages): string | null {
  const part = partIn(file, to);
  if (!part) return null;
  const inPart = to - Math.max(from, part.from) + 1;
  return inPart * 2 > to - from + 1 ? part.title : null;
}

function partOfDay(at: Date): PartOfDay {
  const hour = at.getHours();
  if (hour < 5 || hour >= 22) return 'night';
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}
