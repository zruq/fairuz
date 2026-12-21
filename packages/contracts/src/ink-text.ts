import { type InkBounds, INK_UNITS, inkBounds, unitedBounds } from './ink-line.ts';
import type { InkPlace, InkStroke } from './ink.ts';

/**
 * Ink in a chapter that was laid out in another way than when it was drawn: with other fonts, by a
 * newer Fairuz, or on another computer. Each drawing then goes to its letters, as one piece.
 */

export type InChapter = Extract<InkPlace, { in: 'chapter' }>;
export type ChapterStroke = InkStroke & { on: InChapter };
export const isInChapter = (stroke: InkStroke): stroke is ChapterStroke =>
  stroke.on?.in === 'chapter';

/** Heights in a text are shares of a width too, so its sheets count as squares. */
export const TEXT_ASPECT = 1;

/** Strokes of one drawing follow each other this soon… */
const SOON_MS = 8_000;
/** …and are no further apart, in thousandths of the column: a line or two of text. */
const CLOSE = 45;
/** The lines are where they were, but for what was rounded. */
const SLACK = 3;

const areClose = (a: InkBounds, b: InkBounds): boolean =>
  a.left - b.right <= CLOSE &&
  b.left - a.right <= CLOSE &&
  a.top - b.bottom <= CLOSE &&
  b.top - a.bottom <= CLOSE;

/** The strokes of a chapter by what was drawn in one go. They come in the order they were drawn. */
export function drawingsIn<T extends InkStroke>(strokes: readonly T[]): T[][] {
  const drawings: Array<{ strokes: T[]; bounds: InkBounds; until: number }> = [];
  for (const stroke of strokes) {
    const at = Date.parse(stroke.createdAt);
    const bounds = inkBounds(stroke, TEXT_ASPECT);
    const last = drawings.findLast(
      ({ until, bounds: before }) => at - until <= SOON_MS && areClose(before, bounds),
    );
    if (!last) {
      drawings.push({ strokes: [stroke], bounds, until: at });
      continue;
    }
    last.strokes.push(stroke);
    last.until = at;
    last.bounds = unitedBounds(last.bounds, bounds);
  }
  return drawings.map(({ strokes: one }) => one);
}

/** What says where a drawing belongs: the letter of the first of its strokes that has one. */
export const letterOfDrawing = (drawing: readonly ChapterStroke[]): InChapter['near'] =>
  drawing.find(({ on }) => on.near)?.on.near ?? null;

/** How far a drawing has to move to be with its letter again. Null while it is there. */
export function shiftTo(
  near: InChapter['near'],
  now: { x: number; y: number } | null,
): { x: number; y: number } | null {
  if (!near || !now) return null;
  const [x, y] = [now.x - near.x, now.y - near.y];
  return Math.hypot(x, y) * INK_UNITS <= SLACK ? null : { x, y };
}
