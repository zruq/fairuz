import { getStroke } from 'perfect-freehand';
import type { InkStroke } from './ink.ts';
import type { NormalizedBBox } from './primitives.ts';

/**
 * How a stroke is drawn. The window and the server both draw ink, and the tutor has to see the line
 * that the learner sees.
 */

/** The width of a page, whatever its size. It is `aspect` (its height by its width) times as high. */
export const INK_UNITS = 1000;

export type InkCorner = [x: number, y: number];

/** The edge of a freehand stroke, to be filled. `live`: the hand is still on it. */
export function inkOutline(
  { points, size, felt }: Pick<InkStroke, 'points' | 'size' | 'felt'>,
  aspect: number,
  live = false,
): InkCorner[] {
  return getStroke(
    points.map(([x, y, p]) => [x * INK_UNITS, y * INK_UNITS * aspect, felt ? p : 0.5]),
    {
      size,
      thinning: 0.55,
      smoothing: 0.55,
      streamline: 0.42,
      // Without it, a quick line is thinner than a slow one.
      simulatePressure: !felt,
      last: !live,
    },
  ).map(([x, y]) => [x!, y!]);
}

/** The corners of a shape that was tidied, to be joined by a line as thick as its `size`. */
export const inkCorners = ({ points }: Pick<InkStroke, 'points'>, aspect: number): InkCorner[] =>
  points.map(([x, y]) => [x * INK_UNITS, y * INK_UNITS * aspect]);

/** Whatever draws lines: a canvas, the words of an SVG path, PDFium. */
export interface InkTracer {
  moveTo: (x: number, y: number) => void;
  lineTo: (x: number, y: number) => void;
  quadraticCurveTo: (controlX: number, controlY: number, x: number, y: number) => void;
  closePath: () => void;
}

/**
 * Draws a stroke. A freehand one is an edge, to be filled whichever way it winds; one that was
 * tidied is a line, to be drawn as thick as its `size` with round ends and corners.
 */
export function traceInk(
  stroke: Pick<InkStroke, 'kind' | 'points' | 'size' | 'felt'>,
  aspect: number,
  to: InkTracer,
  live = false,
): 'fill' | 'stroke' {
  if (stroke.kind !== 'free') {
    inkCorners(stroke, aspect).forEach(([x, y], i) =>
      i === 0 ? to.moveTo(x, y) : to.lineTo(x, y),
    );
    return 'stroke';
  }
  const edge = inkOutline(stroke, aspect, live);
  edge.forEach(([x, y], i) => {
    const [nextX, nextY] = edge[(i + 1) % edge.length]!;
    if (i === 0) to.moveTo(x, y);
    to.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
  });
  to.closePath();
  return 'fill';
}

export interface InkBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What a stroke lies within, with its thickness. */
export function inkBounds(stroke: Pick<InkStroke, 'points' | 'size'>, aspect: number): InkBounds {
  const half = stroke.size / 2;
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [x, y] of inkCorners(stroke, aspect)) {
    bounds.left = Math.min(bounds.left, x - half);
    bounds.top = Math.min(bounds.top, y - half);
    bounds.right = Math.max(bounds.right, x + half);
    bounds.bottom = Math.max(bounds.bottom, y + half);
  }
  return bounds;
}

export const unitedBounds = (a: InkBounds, b: InkBounds): InkBounds => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
});

/** Whether a stroke lies over a place on its page, also where it only crosses it. */
export function isInkOver(
  stroke: Pick<InkStroke, 'points' | 'size'>,
  { x, y, width, height }: NormalizedBBox,
  aspect: number,
): boolean {
  const half = stroke.size / 2;
  const left = x * INK_UNITS - half;
  const right = (x + width) * INK_UNITS + half;
  const top = y * INK_UNITS * aspect - half;
  const bottom = (y + height) * INK_UNITS * aspect + half;
  const corners = inkCorners(stroke, aspect);
  return corners.some((from, i) => {
    const to = corners[i + 1] ?? from;
    // How far along the piece it enters and leaves the place, side by side of the place.
    let enters = 0;
    let leaves = 1;
    for (const [start, end, low, high] of [
      [from[0], to[0], left, right],
      [from[1], to[1], top, bottom],
    ] as const) {
      const along = end - start;
      if (along === 0) {
        if (start < low || start > high) return false;
        continue;
      }
      const a = (low - start) / along;
      const b = (high - start) / along;
      enters = Math.max(enters, Math.min(a, b));
      leaves = Math.min(leaves, Math.max(a, b));
    }
    return enters <= leaves;
  });
}
