import type { Crop, NormalizedBBox } from '@fairuz/contracts';
import type { LineStart, Point } from '../../lib/page-text.ts';

/** From the stone to the text it stands beside, in CSS pixels. */
const STONE_OUT = 20;
export const STONE_SIZE = 9;
/** To the next one in the same place. The margin of a page beside something else is narrow. */
const STONE_STEP = 14;
/** What is left to the edge: a stone is always on the page. */
export const STONE_EDGE = 2;

/** From the text to the far side of a stone, with `before` others in its place already. */
export const stoneOut = (isArea = false, before = 0): number =>
  STONE_OUT + (isArea ? 3 : 0) + before * STONE_STEP;

/** Where a stone of the tutor's stands: beside the line of its passage, or the top of an area. */
export interface StonePlace {
  id: string;
  at: Pick<NormalizedBBox, 'y' | 'height'>;
  start: LineStart;
  isArea?: boolean;
  /** How many stand in its place already (`stonesBefore`). */
  before?: number;
}

/**
 * A stone leads to the one or two places of a page where the tutor has something. Beside more than
 * that, stones only repeat the lines at the passages, and are in the way of who reads.
 */
const MOST_STONES = 2;

/** Those with a stone. A mark and a comment on the same words are one place. */
export function withStones<Mark extends { crop: Pick<Crop, 'pageNum' | 'spot'> }>(
  marks: readonly Mark[],
): Mark[] {
  const places = new Map<number, Set<string>>();
  for (const { crop } of marks) {
    const onPage = places.get(crop.pageNum) ?? new Set();
    places.set(crop.pageNum, onPage.add(JSON.stringify(crop.spot)));
  }
  return marks.filter(({ crop }) => places.get(crop.pageNum)!.size <= MOST_STONES);
}

/** Starts closer than this, in shares of the width, are of the same column. */
const SAME_START = 0.04;

function isSamePlace(a: StonePlace, b: StonePlace): boolean {
  const [one, other] = [a, b].map(({ at, isArea }) =>
    isArea ? { y: at.y, height: 0 } : { y: at.y + at.height / 2, height: at.height },
  ) as [StonePlace['at'], StonePlace['at']];
  return (
    a.start.rtl === b.start.rtl &&
    Math.abs(a.start.x - b.start.x) < SAME_START &&
    Math.abs(one.y - other.y) <= Math.max(one.height, other.height) / 2
  );
}

/**
 * For each stone, how many stand in its place before it. Two notes can be about the same words, or
 * about one line, and each has to be there to be pressed.
 */
export function stonesBefore(stones: readonly StonePlace[]): ReadonlyMap<string, number> {
  return new Map(
    stones.map((stone, i) => [
      stone.id,
      stones.slice(0, i).filter((other) => isSamePlace(stone, other)).length,
    ]),
  );
}

/** The middle of a stone in CSS pixels, on a page of this size. */
function middleOf(
  { at, start, isArea, before }: StonePlace,
  { width, height }: { width: number; height: number },
): Point {
  const out = stoneOut(isArea, before);
  const left = start.rtl
    ? Math.min(start.x * width + out - STONE_SIZE, width - STONE_SIZE - STONE_EDGE)
    : Math.max(start.x * width - out, STONE_EDGE);
  return {
    x: left + STONE_SIZE / 2,
    y: isArea ? at.y * height + STONE_SIZE / 2 : (at.y + at.height / 2) * height,
  };
}

/** Closer to each other than this, nobody can aim at one of two stones. */
const APART = 4;

/**
 * The stone that a press at `point` is for. The room around each is larger than the lines of a small
 * page are apart, so the one that lies on top is not always the one that was meant. Where the margin
 * is too narrow for all of a line, pressing again goes on from the one that is open to the next.
 */
export function nearestStone<Stone extends StonePlace>(
  stones: readonly Stone[],
  point: Point,
  page: { width: number; height: number },
  openId: string | null = null,
): Stone | undefined {
  const all = stones.map((stone) => ({ stone, middle: middleOf(stone, page) }));
  const away = (middle: Point, from: Point) => Math.hypot(middle.x - from.x, middle.y - from.y);
  const [nearest] = all.toSorted((a, b) => away(a.middle, point) - away(b.middle, point));
  if (!nearest) return undefined;
  const there = all.filter(({ middle }) => away(middle, nearest.middle) < APART);
  const open = there.findIndex(({ stone }) => stone.id === openId);
  return open < 0 ? nearest.stone : there[(open + 1) % there.length]!.stone;
}
