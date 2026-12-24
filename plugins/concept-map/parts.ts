import type { Chapter, ProjectFile } from 'fairuz';
import { type ConceptMap, fileOf, type Idea } from './map';

/**
 * The parts of the text that a map goes through, from top to bottom as in the book: what its
 * table of contents names, or stretches of pages where it has none, such as in many novels.
 */
export interface Part {
  /** Null for a stretch of pages, and for ideas that are from no page. */
  name: string | null;
  fileId: string | null;
  /** Where it begins, and the last page of it. */
  page: number | null;
  pageName: string | null;
  until: number;
  ideas: string[];
}

type File = Pick<ProjectFile, 'id' | 'title'>;

/** More than these would leave most of them with a single idea. */
const MOST_PARTS = 7;
/** Ideas in a stretch of pages. */
const MOST_IN_STRETCH = 4;

const pageOf = ({ places: [place] }: Idea) => place?.page ?? 0;

/** `contents` are those of the file that most of it is from. */
export function partsOf(
  map: ConceptMap,
  files: readonly File[],
  contents: readonly Chapter[],
): Part[] {
  const mainId = fileOf(map);
  const main = files.find(({ id }) => id === mainId);
  // An idea that names no page stands with the first one it is linked to that does.
  const fileIdOf = (idea: Idea) => idea.places[0]?.fileId ?? null;
  const anchor = (idea: Idea): Idea => {
    if (idea.places.length > 0) return idea;
    const neighbour = map.links
      .flatMap(({ from, to }) => (from === idea.id ? [to] : to === idea.id ? [from] : []))
      .map((id) => map.ideas.find((other) => other.id === id)!)
      .find(({ places }) => places.length > 0);
    return neighbour ?? idea;
  };
  const placed = map.ideas
    .map((idea, i) => ({
      id: idea.id,
      i,
      page: pageOf(anchor(idea)),
      fileId: fileIdOf(anchor(idea)),
    }))
    .toSorted((a, b) => a.page - b.page || a.i - b.i);
  const inMain = placed.filter(({ fileId }) => fileId === (mainId ?? null));

  const chapters = main
    ? chaptersFor(
        contents,
        inMain.map(({ page }) => page),
      )
    : null;
  const parts = chapters
    ? inChapters(chapters, inMain, main!.id)
    : inStretches(inMain, main?.id ?? null, map.upTo?.page);
  // What is from elsewhere follows, by file.
  const others = Map.groupBy(
    placed.filter(({ fileId }) => fileId !== (mainId ?? null)),
    ({ fileId }) => fileId,
  );
  for (const [fileId, ideas] of others) {
    const file = files.find(({ id }) => id === fileId);
    parts.push({
      name: file?.title ?? null,
      fileId: file ? fileId : null,
      page: file ? ideas[0]!.page : null,
      pageName: null,
      until: ideas.at(-1)!.page,
      ideas: ideas.map(({ id }) => id),
    });
  }
  return parts;
}

interface Placed {
  id: string;
  page: number;
}

/**
 * The entries of its table of contents that tell the ideas apart best: as deep as gives a few parts.
 * Null where it says nothing about them.
 */
function chaptersFor(contents: readonly Chapter[], pages: readonly number[]): Chapter[] | null {
  if (contents.length < 2) return null;
  const levels = [...new Set(contents.map(({ level }) => level))].toSorted((a, b) => a - b);
  let best: Chapter[] | null = null;
  for (const deepest of levels) {
    const entries = contents.filter(({ level }) => level <= deepest);
    const used = new Set(pages.flatMap((page) => entryAt(entries, page) ?? []));
    if (used.size === 0) continue;
    if (best && used.size > MOST_PARTS) break;
    best = entries;
  }
  return best;
}

const entryAt = (entries: readonly Chapter[], page: number) =>
  entries.findLast((entry) => entry.page <= page);

function inChapters(entries: readonly Chapter[], ideas: readonly Placed[], fileId: string): Part[] {
  const byEntry = Map.groupBy(ideas, ({ page }) => entryAt(entries, page));
  return [...byEntry].map(([entry, its]) => {
    // What comes before the first of them, such as in a preface that it does not name.
    const from = entry?.page ?? its[0]!.page;
    return {
      name: entry?.title ?? null,
      fileId,
      page: from,
      pageName: entry?.pageName ?? null,
      // Several can begin on one page.
      until: (entries.find(({ page }) => page > from)?.page ?? Infinity) - 1,
      ideas: its.map(({ id }) => id),
    };
  });
}

/** The fewest stretches, that break where the text leaves the longest gaps. */
function inStretches(
  ideas: readonly Placed[],
  fileId: string | null,
  upTo: number | undefined,
): Part[] {
  const count = ideas.length;
  const cost = [0];
  const from = [0];
  for (let end = 1; end <= count; end++) {
    cost[end] = Infinity;
    for (let start = Math.max(0, end - MOST_IN_STRETCH); start < end; start++) {
      const gap = start === 0 ? 0 : ideas[start]!.page - ideas[start - 1]!.page;
      const here = cost[start]! + 3.5 - Math.log1p(gap);
      if (here < cost[end]!) {
        cost[end] = here;
        from[end] = start;
      }
    }
  }
  const starts: number[] = [];
  for (let end = count; end > 0; end = from[end]!) starts.unshift(from[end]!);
  // Many that come in on one page are one stretch all the same, or two would have one name.
  const cuts = starts.filter((start) => start === 0 || ideas[start]!.page > ideas[start - 1]!.page);
  return cuts.map((start, i) => {
    const its = ideas.slice(start, cuts[i + 1] ?? count);
    const next = ideas[cuts[i + 1] ?? count];
    return {
      name: null,
      fileId,
      page: fileId ? its[0]!.page : null,
      pageName: null,
      until: next ? next.page - 1 : (upTo ?? its.at(-1)!.page),
      ideas: its.map(({ id }) => id),
    };
  });
}

/** The part that a page of a file is in. */
export function partAt(
  parts: readonly Part[],
  fileId: string | undefined,
  page: number | null,
): number {
  if (!fileId || page === null) return -1;
  return parts.findIndex(
    (part) =>
      part.fileId === fileId && part.page !== null && part.page <= page && page <= part.until,
  );
}
