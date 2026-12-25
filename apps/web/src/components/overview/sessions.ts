import { dayOf, type ReadingDay, type Resource } from '@fairuz/contracts';
import { partIn, type Thing } from './things.ts';

/**
 * Study sessions: one file on one day without a long break, with all that was marked, asked
 * and made meanwhile. When something was made is known to the second, and what was read to the day.
 */
export interface Session {
  key: string;
  /** The learner's own day. */
  day: string;
  /** ISO. Null when only the day is known. */
  from: string | null;
  to: string | null;
  file: Resource | null;
  things: Thing[];
  /** The pages it was at, first and last. */
  pages: Pages | null;
}

const LONG_BREAK_MS = 2.5 * 60 * 60 * 1000;
/** What is about no file goes with what was done this shortly before. */
const RIGHT_AFTER_MS = 45 * 60 * 1000;

const time = (iso: string) => Date.parse(iso);
const isSoonAfter = (earlier: string, later: string, ms: number) =>
  time(later) - time(earlier) <= ms && dayOf(new Date(earlier)) === dayOf(new Date(later));

/** Newest first. Within one, what came first stands first. */
export function sessionsOf(
  files: readonly Resource[],
  things: readonly Thing[],
  reading: readonly ReadingDay[],
): Session[] {
  const sessions: Session[] = [];
  const inTime = things.toSorted((a, b) => a.at.localeCompare(b.at));
  for (const thing of inTime) {
    const file = files.find(({ id }) => id === thing.fileId) ?? null;
    if (!file) continue;
    const last = sessions.findLast((session) => session.file === file);
    if (last?.to && isSoonAfter(last.to, thing.at, LONG_BREAK_MS)) {
      last.things.push(thing);
      last.to = thing.at;
    } else sessions.push(sessionWith(thing, file));
  }
  for (const thing of inTime) {
    if (files.some(({ id }) => id === thing.fileId)) continue;
    const before = sessions
      .filter(
        ({ from, to }) =>
          from && to && from <= thing.at && isSoonAfter(to, thing.at, RIGHT_AFTER_MS),
      )
      .toSorted((a, b) => (b.to ?? '').localeCompare(a.to ?? ''))[0];
    if (before) {
      before.things.push(thing);
      if ((before.to ?? '') < thing.at) before.to = thing.at;
    } else sessions.push(sessionWith(thing, null));
  }
  for (const { resourceId, day, from, to } of reading) {
    const file = files.find(({ id }) => id === resourceId);
    if (!file) continue;
    const that = sessions.filter((session) => session.file === file && session.day === day);
    // With several in a day nobody can say which pages belong to which.
    const [only] = that;
    if (only && that.length === 1) only.pages = pagesOf(only, [from, to]);
    if (that.length === 0) {
      const key = `${resourceId} ${day}`;
      sessions.push({ key, day, from: null, to: null, file, things: [], pages: [from, to] });
    }
  }
  for (const session of sessions) session.pages ??= pagesOf(session);
  return sessions.sort(
    (a, b) => b.day.localeCompare(a.day) || (b.to ?? '').localeCompare(a.to ?? ''),
  );
}

const sessionWith = (thing: Thing, file: Resource | null): Session => ({
  key: `${thing.key} ${thing.at}`,
  day: dayOf(new Date(thing.at)),
  from: thing.at,
  to: thing.at,
  file,
  things: [thing],
  pages: null,
});

type Pages = readonly [number, number];

/** Pages with more than this between them were not read in one go. */
const NEAR = 10;

/**
 * The pages a session was at. Something on page 14 and something on page 64 does not mean that
 * anybody read from one to the other: of pages that lie together, those count that were read, else
 * those that most was left on.
 */
function pagesOf({ file, things }: Session, read?: Pages): Pages | null {
  const left = things
    .flatMap((thing) => (thing.page && thing.fileId === file?.id ? [thing.page] : []))
    .sort((x, y) => x - y);
  const groups: Array<{ pages: Pages; count: number }> = [];
  for (const page of left) {
    const last = groups.at(-1);
    if (last && page - last.pages[1] <= NEAR) {
      last.pages = [last.pages[0], page];
      last.count += 1;
    } else groups.push({ pages: [page, page], count: 1 });
  }
  if (read) {
    const near = groups.filter(
      ({ pages: [from, to] }) => from <= read[1] + NEAR && to >= read[0] - NEAR,
    );
    if (near.length > 0 || groups.length === 0) {
      const all = [read, ...near.map(({ pages }) => pages)];
      return [Math.min(...all.map(([from]) => from)), Math.max(...all.map(([, to]) => to))];
    }
  }
  return groups.toSorted((x, y) => y.count - x.count)[0]?.pages ?? null;
}

/** The part of its file that a session was in. Null when no part had most of its pages. */
export function partOf({ file, pages }: Pick<Session, 'file' | 'pages'>): string | null {
  const part = file && pages ? partIn(file, pages[1]) : null;
  if (!part || !pages) return null;
  const inPart = pages[1] - Math.max(pages[0], part.from) + 1;
  return inPart * 2 > pages[1] - pages[0] + 1 ? part.title : null;
}

export type PartOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

export function partOfDay(iso: string): PartOfDay {
  const hour = new Date(iso).getHours();
  if (hour < 5 || hour >= 22) return 'night';
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}

/**
 * What one would know a session by: something drawn, else the page that was marked last. Null when
 * the page it ended on says as much.
 */
export function mostTelling({ things }: Pick<Session, 'things'>): Thing | null {
  const drawn = things.findLast((thing) => thing.kind === 'item' && thing.item.imageDrawingId);
  if (drawn) return drawn;
  const marked = things.findLast((thing) => thing.kind === 'highlight');
  return marked ?? things.findLast((thing) => thing.page !== null) ?? null;
}
