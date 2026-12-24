import type { NormalizedBBox, PartEnd } from '@fairuz/contracts';

const right = ({ x, width }: NormalizedBBox) => x + width;
const bottom = ({ y, height }: NormalizedBBox) => y + height;

/** Lines wider than this share of a page's text run across its columns. */
const ONE_COLUMN = 0.55;
/** So many lines beside a column, and this share of all, are a column too, and no formula or note. */
const COLUMN_LINES = 5;
const COLUMN_SHARE = 0.2;

/**
 * Where the tutor's mark goes for a part that ends at `end`: beside the text, on the side where lines
 * end. With several columns, in the margin nearest to its own, since there is no room between them.
 */
export function besidePartEnd(
  lines: readonly NormalizedBBox[],
  end: NormalizedBBox,
  rtl: boolean,
): { x: number; side: 'left' | 'right'; hasColumns: boolean } {
  const all = lines.length > 0 ? lines : [end];
  const from = Math.min(...all.map(({ x }) => x));
  const to = Math.max(...all.map(right));
  const usual = { x: rtl ? from : to, side: rtl ? 'left' : 'right', hasColumns: false } as const;

  const narrow = all.filter(({ width }) => width <= (to - from) * ONE_COLUMN);
  const own = narrow.filter((line) => line.x < right(end) && end.x < right(line));
  if (own.length === 0) return usual;
  const start = Math.min(...own.map(({ x }) => x));
  const stop = Math.max(...own.map(right));
  const beside = narrow.filter((line) => line.x >= stop || right(line) <= start);
  if (beside.length < COLUMN_LINES || beside.length < all.length * COLUMN_SHARE) return usual;
  return start - from < to - stop
    ? { x: from, side: 'left', hasColumns: true }
    : { x: to, side: 'right', hasColumns: true };
}

/** The foot of a page, for a part that ends with it. */
const FOOT = { x: 0.1, y: 0.95, width: 0.8, height: 0.02 };

/** Where the last words of a part are on a page of a PDF. */
export function linesOfEnd({ spot }: PartEnd): readonly NormalizedBBox[] {
  if (spot?.in !== 'page') return [FOOT];
  return spot.boxes.length > 0 ? spot.boxes : [spot.bbox];
}

/** The foot of the last words of a part, as a share of their page. */
export const footOf = (end: PartEnd): number => Math.max(...linesOfEnd(end).map(bottom));

/**
 * Follows the learner past the ends of the parts, from one scroll to the next. Only someone who was
 * before an end and moved past it by hand reads on: a link, a search or a page number leads elsewhere,
 * and neither scrolling there nor all the way back is reading on.
 */
export class ReadingFollower {
  private isBefore = false;
  /** The part whose end was passed: once is enough until the next one is there. */
  private passed: string | null = null;

  /** Whether they have just read past the end of `part`. Then `goesOn` says that they go on. */
  scrolled(part: string, isPast: boolean | null, isByHand: boolean): boolean {
    if (isPast === null || this.passed === part) return false;
    const passes = isPast && this.isBefore && isByHand;
    this.isBefore = passes || !isPast;
    return passes;
  }

  goesOn(part: string): void {
    this.passed = part;
  }

  /**
   * They are at `part` now. True when they came by reading on: they can be past its end as well.
   * Otherwise it was picked or begun, and the view has yet to go there.
   */
  arrivedAt(part: string, isPast: boolean | null): boolean {
    // Still on their way to the next one.
    if (this.passed === part) return false;
    const hasReadOn = this.passed !== null;
    this.passed = null;
    this.isBefore = hasReadOn || isPast === false;
    return hasReadOn;
  }
}
