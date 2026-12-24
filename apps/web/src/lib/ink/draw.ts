import { INK_UNITS, inkBounds, inkCorners, type InkStroke, traceInk } from '@fairuz/contracts';
import { EDGE_ON_DARK, toneOf } from './colors.ts';

/** Strokes never change, so the line of each is worked out once, in the units of the page. */
const lines = new WeakMap<InkStroke, { aspect: number; path: Path2D; how: 'fill' | 'stroke' }>();

const heights = new WeakMap<
  InkStroke,
  { points: number; aspect: number; top: number; bottom: number }
>();

function lineOf(stroke: InkStroke, aspect: number, live: boolean) {
  const known = live ? undefined : lines.get(stroke);
  if (known?.aspect === aspect) return known;
  const path = new Path2D();
  const line = { aspect, path, how: traceInk(stroke, aspect, path, live) };
  if (!live) lines.set(stroke, line);
  return line;
}

/** How much wider the edge of light ink is than the ink, in units of the page. */
const EDGE = 1.6;

/**
 * `x`, `y` and `width`: where the sheet it is on lies, in pixels of the canvas. `live`: the hand is
 * still on it.
 */
export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  {
    x = 0,
    y = 0,
    width,
    aspect,
    alpha = 1,
    live = false,
    isDark = false,
  }: {
    x?: number;
    y?: number;
    width: number;
    aspect: number;
    alpha?: number;
    live?: boolean;
    isDark?: boolean;
  },
): void {
  const { path, how } = lineOf(stroke, aspect, live);
  const scale = width / INK_UNITS;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, x, y);
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (isDark && stroke.color === 'black') {
    ctx.strokeStyle = EDGE_ON_DARK;
    ctx.lineWidth = how === 'fill' ? EDGE : stroke.size + EDGE;
    ctx.stroke(path);
  }
  const tone = toneOf(stroke.color, isDark);
  if (how === 'fill') {
    ctx.fillStyle = tone;
    ctx.fill(path);
  } else {
    ctx.strokeStyle = tone;
    ctx.lineWidth = stroke.size;
    ctx.stroke(path);
  }
  ctx.restore();
}

/** Whether a stroke can be seen in a slice of what it lies on. All in CSS pixels. */
export function isInSlice(
  stroke: InkStroke,
  on: { y: number; width: number; aspect: number },
  slice: { top: number; height: number },
): boolean {
  let bounds = heights.get(stroke);
  // A stroke that is being drawn grows.
  if (bounds?.points !== stroke.points.length || bounds.aspect !== on.aspect) {
    const { top, bottom } = inkBounds(stroke, on.aspect);
    bounds = { points: stroke.points.length, aspect: on.aspect, top, bottom };
    heights.set(stroke, bounds);
  }
  const scale = on.width / INK_UNITS;
  // Smoothing goes a little beyond the points.
  const room = stroke.size * scale;
  return (
    on.y + bounds.bottom * scale + room >= slice.top &&
    on.y + bounds.top * scale - room <= slice.top + slice.height
  );
}

/** Whether something round touches a stroke. `at` is in shares of the page, `radius` in its units. */
export function touches(
  stroke: InkStroke,
  at: { x: number; y: number },
  radius: number,
  aspect: number,
): boolean {
  const reach = radius + stroke.size / 2;
  const [x, y] = [at.x * INK_UNITS, at.y * INK_UNITS * aspect];
  const corners = inkCorners(stroke, aspect);
  return corners.some(([fromX, fromY], i) => {
    const [toX, toY] = corners[i + 1] ?? [fromX, fromY];
    const [dx, dy] = [toX - fromX, toY - fromY];
    const length = dx * dx + dy * dy;
    const along = length === 0 ? 0 : ((x - fromX) * dx + (y - fromY) * dy) / length;
    const share = Math.max(0, Math.min(1, along));
    return Math.hypot(fromX + share * dx - x, fromY + share * dy - y) <= reach;
  });
}
