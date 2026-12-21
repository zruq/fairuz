import { describe, expect, it } from 'vite-plus/test';
import { drawingsIn, isInChapter, letterOfDrawing, shiftTo } from './ink-text.ts';
import {
  type ChapterLayout,
  type InkPlace,
  type InkPoint,
  type InkStroke,
  InkStrokeSchema,
} from './ink.ts';

const LAYOUT: ChapterLayout = {
  size: 18,
  font: 'book',
  spacing: 'normal',
  ratio: 1,
  width: 900,
  windowHeight: 700,
  density: 1.25,
};
const CHAPTER: InkPlace = { in: 'chapter', part: 2, layout: LAYOUT, start: 4, end: 9, near: null };
const START = Date.UTC(2026, 11, 26);

const stroke = (points: InkPoint[], on: InkPlace | null = CHAPTER, second = 0): InkStroke => ({
  id: `s${second}`,
  pageNum: 3,
  on,
  kind: 'free',
  color: 'blue',
  size: 4.2,
  felt: false,
  points,
  createdAt: new Date(START + second * 1000).toISOString(),
});
/** A short line at a height of the chapter, in widths of its column. */
const at = (y: number, second: number) =>
  stroke(
    [
      [0.2, y, 0.5],
      [0.3, y, 0.5],
    ],
    CHAPTER,
    second,
  );
const idsOf = (drawings: Array<Array<{ id: string }>>) =>
  drawings.map((drawing) => drawing.map(({ id }) => id));

describe('what a stroke is on', () => {
  it('ends at the edge of a page, and may be far down a chapter or beside its column', () => {
    const far: InkPoint[] = [[-0.3, 84.2, 0.5]];
    expect(InkStrokeSchema.safeParse(stroke(far)).success).toBe(true);
    expect(InkStrokeSchema.safeParse(stroke(far, null)).success).toBe(false);
    expect(InkStrokeSchema.safeParse(stroke([[0.3, 1, 0.5]], null)).success).toBe(true);
  });

  it('is a page when nothing is said', () => {
    const { on: _, ...old } = stroke([[0.5, 0.5, 0.5]], null);
    expect(InkStrokeSchema.parse(old).on).toBeNull();
  });
});

describe('what was drawn in one go', () => {
  it('is close to each other, and follows soon', () => {
    // Two strokes of one letter, one far below, and one at the same place a minute later.
    const strokes = [at(1, 0), at(1.02, 2), at(3, 3), at(1.01, 5), at(1, 65)];
    expect(idsOf(drawingsIn(strokes))).toEqual([['s0', 's2', 's5'], ['s3'], ['s65']]);
  });

  it('goes on for as long as the hand does', () => {
    const strokes = Array.from({ length: 30 }, (_, i) => at(1 + i * 0.01, i * 6));
    expect(drawingsIn(strokes)).toHaveLength(1);
  });

  it('belongs to the first letter that one of its strokes knows', () => {
    const near = { at: 7, x: 0.2, y: 1 };
    const drawing = [at(1, 0), stroke([[0.2, 1, 0.5]], { ...CHAPTER, near }, 1)];
    expect(letterOfDrawing(drawing.filter(isInChapter))).toEqual(near);
  });
});

it('moves a drawing with its letter, and not for what was only rounded', () => {
  const near = { at: 7, x: 0.2, y: 14.5 };
  expect(shiftTo(near, { x: 0.2004, y: 14.5012 })).toBeNull();
  const shift = shiftTo(near, { x: 0.5, y: 14.54 })!;
  expect(shift.x).toBeCloseTo(0.3);
  expect(shift.y).toBeCloseTo(0.04);
  // Nothing says where to.
  expect(shiftTo(near, null)).toBeNull();
  expect(shiftTo(null, { x: 0, y: 0 })).toBeNull();
});
