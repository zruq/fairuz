import type { TocEntry } from '@fairuz/contracts';

/** Index of the heading the page is under. Not every PDF lists its headings in page order. */
export function currentEntry(outline: readonly TocEntry[], page: number): number {
  let current = -1;
  outline.forEach((entry, i) => {
    if (entry.pageNum <= page && entry.pageNum >= (outline[current]?.pageNum ?? 0)) current = i;
  });
  return current;
}

/** More pages than this are more than can be gone through at once. */
export const SITTING_PAGES = 40;

const nameOf = ({ title }: TocEntry) => title.replace(/\s+/g, ' ').trim();

/** The part of a file around a page: what it is called, its pages, and what comes after it. */
export interface PartOfFile {
  title: string;
  from: number;
  to: number;
  next: string | null;
}

/**
 * What to call the part of a file around a page when asking for something about it: the widest
 * heading the page is under that still fits in one sitting. Null without headings.
 */
export function sectionAt(
  outline: readonly TocEntry[],
  page: number,
  pageCount: number,
): string | null {
  return partAround(outline, page, pageCount)?.title ?? null;
}

export function partAround(
  outline: readonly TocEntry[],
  page: number,
  pageCount: number,
): PartOfFile | null {
  const at = currentEntry(outline, page);
  /** The headings it is under, the narrowest first. */
  const around: TocEntry[] = [];
  for (const entry of outline.slice(0, at + 1).toReversed()) {
    const inner = around.at(-1);
    if (!inner || entry.level < inner.level) around.push(entry);
  }
  const after = (entry: TocEntry) =>
    outline
      .slice(outline.indexOf(entry) + 1)
      .find((later) => later.level <= entry.level && later.pageNum > entry.pageNum);
  const pagesOf = (entry: TocEntry) => (after(entry)?.pageNum ?? pageCount + 1) - entry.pageNum;
  const widest = around.findLast((entry) => pagesOf(entry) <= SITTING_PAGES) ?? around[0];
  const title = widest && nameOf(widest);
  if (!title) return null;
  const next = after(widest);
  return {
    title,
    from: widest.pageNum,
    to: (next?.pageNum ?? pageCount + 1) - 1,
    next: (next && nameOf(next)) || null,
  };
}

/** The headings of a file without the one that all others are under, which is its own name. */
export function withoutOwnName(outline: readonly TocEntry[]): readonly TocEntry[] {
  const [first, ...rest] = outline;
  return first && rest.length > 0 && rest.every(({ level }) => level > first.level)
    ? rest
    : outline;
}

/** A chapter with its pages. What comes before the first one has no title. */
export interface Chapter {
  title: string | null;
  from: number;
  to: number;
}

/**
 * The parts a file is divided into, in the order of its pages: the widest headings of which there is
 * more than one, since some books have all of theirs under their own name. One without headings is
 * one part.
 */
export function chaptersOf(outline: readonly TocEntry[], pageCount: number): Chapter[] {
  const levels = [...new Set(outline.map(({ level }) => level))].sort((a, b) => a - b);
  const deepest = levels.find(
    (level) => outline.filter((entry) => entry.level <= level).length > 1,
  );
  const starts = outline
    .filter((entry) => deepest !== undefined && entry.level <= deepest && nameOf(entry))
    .toSorted((a, b) => a.pageNum - b.pageNum)
    // A heading that only holds the one on the same page after it.
    .filter((entry, i, all) => {
      const next = all[i + 1];
      return next?.pageNum !== entry.pageNum || next.level <= entry.level;
    });
  const [first] = starts;
  if (!first) return [{ title: null, from: 1, to: pageCount }];
  const chapters: Chapter[] =
    first.pageNum > 1 ? [{ title: null, from: 1, to: first.pageNum - 1 }] : [];
  starts.forEach((entry, i) => {
    const next = starts[i + 1];
    chapters.push({
      title: nameOf(entry),
      from: entry.pageNum,
      // Two can begin on one page.
      to: Math.max(entry.pageNum, (next?.pageNum ?? pageCount + 1) - 1),
    });
  });
  return chapters;
}
