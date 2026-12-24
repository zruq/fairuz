import {
  type ChapterLayout,
  type InkPoint,
  type InkStroke,
  isInChapter,
  TEXT_COLUMN,
  type TextSettings,
} from '@fairuz/contracts';

/** A chapter that keeps its lines, and where it lies in a window that has another size. */

interface Sides {
  left: number;
  right: number;
}

/** What the places of ink in a chapter are shares of, in CSS pixels of its document. */
export const unitOf = ({ size }: Pick<TextSettings, 'size'>): number => size * TEXT_COLUMN;

/** Lines are broken in pixels of the screen, and lengths are cut to a 64th of one. */
const HAIR = 0.004;
/** The width of a document, so that it has as many pixels of the screen when it is set again. */
export const exactWidth = (width: number, density: number): number =>
  (Math.round(width * density) + HAIR) / density;

/** How far to the sides the ink on a chapter goes, in CSS pixels of its document. */
export function sidesOfInk(strokes: readonly InkStroke[], unit: number): Sides | null {
  let sides: Sides | null = null;
  for (const { points } of strokes.filter(isInChapter)) {
    for (const [x] of points) {
      sides ??= { left: x * unit, right: x * unit };
      sides.left = Math.min(sides.left, x * unit);
      sides.right = Math.max(sides.right, x * unit);
    }
  }
  return sides;
}

export interface ChapterPlace {
  /** Of the left side of its document, in CSS pixels of the view. */
  left: number;
  /** How much larger it is shown than it was laid out. */
  scale: number;
}

/**
 * As large as the learner wants the text now, unless its column, or ink beside it, would not fit in
 * the view. It is in the middle, unless ink would be cut off there.
 */
export function placeChapter({
  layout,
  size,
  view,
  column,
  ink,
}: {
  layout: Pick<ChapterLayout, 'size' | 'width'>;
  size: number;
  /** The width of the view. */
  view: number;
  /** Where the column is in its document. */
  column: Sides;
  ink: Sides | null;
}): ChapterPlace {
  const from = Math.min(column.left, ink?.left ?? Infinity);
  const to = Math.max(column.right, ink?.right ?? -Infinity);
  // A view is measured in whole pixels, and a document is not.
  const fits = Math.abs(to - from - view) <= 1 ? 1 : view / Math.max(1, to - from);
  const scale = Math.min(size / layout.size, fits);
  const middle = (view - (column.left + column.right) * scale) / 2;
  const left = Math.max(-from * scale, Math.min(view - to * scale, middle));
  // What was rounded must not move anything.
  const isSame = Math.abs(scale - 1) < 1e-4 && Math.abs(left) < 0.5;
  return isSame ? { left: 0, scale: 1 } : { left, scale };
}

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The most that a stroke can be thick, on a picture that is hardly larger than it. */
const MOST_SIZE = 1000;

/** Places are rounded, so what is at the edge can be a little beside it. */
const EDGE = 0.5;

/** The same stroke in shares of a picture, or null when some of it is not on that. */
export function onArea<T extends Pick<InkStroke, 'points' | 'size'>>(
  stroke: T,
  unit: number,
  { x, y, width, height }: Area,
): T | null {
  const size = (stroke.size * unit) / width;
  if (size > MOST_SIZE) return null;
  const points: InkPoint[] = [];
  for (const [pointX, pointY, pressure] of stroke.points) {
    const [left, top] = [pointX * unit - x, pointY * unit - y];
    const isOff = left < -EDGE || top < -EDGE || left > width + EDGE || top > height + EDGE;
    if (isOff) return null;
    points.push([share(left / width), share(top / width), pressure]);
  }
  return { ...stroke, size, points };
}
const share = (value: number) => Math.round(value * 1e5) / 1e5;

/** What a stroke goes over, in CSS pixels of its document. */
export function areaUnder({ points }: Pick<InkStroke, 'points'>, unit: number): Area {
  const across = points.map(([x]) => x * unit);
  const down = points.map(([, y]) => y * unit);
  const [x, y] = [Math.min(...across), Math.min(...down)];
  return { x, y, width: Math.max(...across) - x, height: Math.max(...down) - y };
}
