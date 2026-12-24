import { INK_UNITS, type InkPoint, type InkStroke } from '@fairuz/contracts';

/**
 * Makes a clean shape of a stroke that looks like one, once the hand holds still at its end. Works
 * in the units of a page (`INK_UNITS`), in which a circle is as wide as it is high.
 */

export type Tidied = Pick<InkStroke, 'points'> & { kind: Exclude<InkStroke['kind'], 'free'> };

interface At {
  x: number;
  y: number;
}

/** A stroke shorter than this is a letter or a dot. */
const SMALLEST = 27;
/** A line this many degrees off is meant to be level, or upright. */
const NEARLY_LEVEL = 4;
/** An ellipse this close to a circle is meant to be one, and a box to a square. */
const NEARLY_EVEN = 0.14;

const far = (a: At, b: At): number => Math.hypot(a.x - b.x, a.y - b.y);
const inUnits = (points: readonly InkPoint[], aspect: number): At[] =>
  points.map(([x, y]) => ({ x: x * INK_UNITS, y: y * INK_UNITS * aspect }));

/** Where the paper ends, in shares as the points are. A chapter goes on far below the first one. */
export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const PAGE: Edges = { left: 0, top: 0, right: 1, bottom: 1 };
const between = (value: number, least: number, most: number): number =>
  Math.max(least, Math.min(most, value));

/** A shape has one thickness, and ends where the paper does. */
const onPaper = (
  corners: readonly At[],
  aspect: number,
  { left, top, right, bottom }: Edges,
): InkPoint[] =>
  corners.map(({ x, y }) => [
    between(x / INK_UNITS, left, right),
    between(y / (INK_UNITS * aspect), top, bottom),
    0.5,
  ]);

export function tidy(
  points: readonly InkPoint[],
  size: number,
  aspect: number,
  edges: Edges = PAGE,
): Tidied | null {
  const drawn = inUnits(points, aspect);
  const first = drawn[0];
  const last = drawn.at(-1);
  if (!first || !last || drawn.length < 4) return null;
  let length = 0;
  for (let i = 1; i < drawn.length; i++) length += far(drawn[i - 1]!, drawn[i]!);
  if (length < SMALLEST) return null;

  const tip = tipOfArrow(drawn);
  if (tip) return { kind: 'arrow', points: onPaper(arrow(first, tip, size), aspect, edges) };
  const across = far(first, last);
  if (across > SMALLEST && bend(drawn, first, last) < Math.max(3.5, across * 0.07)) {
    return { kind: 'line', points: onPaper(level(first, last), aspect, edges) };
  }
  // A hand seldom ends right where it began.
  const closed = across < length * 0.22 ? asClosed(drawn) : null;
  return closed && { kind: closed.kind, points: onPaper(closed.corners, aspect, edges) };
}

/** A line or an arrow whose end goes on following the hand. */
export function pullEnd(
  { kind, points }: Tidied,
  to: InkPoint,
  size: number,
  aspect: number,
  edges: Edges = PAGE,
): Tidied {
  if (kind !== 'line' && kind !== 'arrow') return { kind, points };
  const [from, end] = inUnits([points[0]!, to], aspect) as [At, At];
  const corners = kind === 'line' ? level(from, end) : arrow(from, end, size);
  return { kind, points: onPaper(corners, aspect, edges) };
}

/** How far the points are from the straight line between two of them, at most. */
function bend(points: readonly At[], a: At, b: At): number {
  const length = far(a, b) || 1;
  let most = 0;
  for (const { x, y } of points) {
    const off = Math.abs((b.x - a.x) * (a.y - y) - (a.x - x) * (b.y - a.y)) / length;
    most = Math.max(most, off);
  }
  return most;
}

function level(a: At, b: At): [At, At] {
  const [across, down] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
  const nearly = Math.tan((NEARLY_LEVEL * Math.PI) / 180);
  if (down < across * nearly) return [a, { ...b, y: a.y }];
  if (across < down * nearly) return [a, { ...b, x: a.x }];
  return [a, b];
}

/** With its head, in one go. */
function arrow(a: At, b: At, size: number): At[] {
  const [from, to] = level(a, b);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const head = Math.min(far(from, to) * 0.45, 11 + size * 2.4);
  const wing = (turn: number): At => ({
    x: to.x - head * Math.cos(angle + turn),
    y: to.y - head * Math.sin(angle + turn),
  });
  return [from, to, wing(0.48), to, wing(-0.48)];
}

/** The tip of a straight way out with a short hook back, or null. */
function tipOfArrow(points: readonly At[]): At | null {
  const first = points[0]!;
  let at = 0;
  points.forEach((point, i) => {
    if (far(first, point) > far(first, points[at]!)) at = i;
  });
  const tip = points[at]!;
  const shaft = far(first, tip);
  if (shaft < SMALLEST * 1.6) return null;
  let hook = 0;
  let reach = 0;
  for (let i = at + 1; i < points.length; i++) {
    hook += far(points[i - 1]!, points[i]!);
    reach = Math.max(reach, far(tip, points[i]!));
  }
  if (hook < Math.max(9, shaft * 0.06) || reach > shaft * 0.55) return null;
  // Trembling at the end of a line is no head.
  if (reach < Math.max(6, shaft * 0.03)) return null;
  return bend(points.slice(0, at + 1), first, tip) > Math.max(5, shaft * 0.09) ? null : tip;
}

function asClosed(points: readonly At[]): { kind: 'round' | 'box'; corners: At[] } | null {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  let a = (right - left) / 2;
  let b = (bottom - top) / 2;
  if (Math.max(a, b) < SMALLEST / 2 || Math.min(a, b) < 6) return null;
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
  let offRound = 0;
  let offBox = 0;
  for (const { x, y } of points) {
    const [u, v] = [Math.abs(x - cx) / a, Math.abs(y - cy) / b];
    offRound += Math.abs(Math.hypot(u, v) - 1) / points.length;
    offBox += Math.abs(Math.max(u, v) - 1) / points.length;
  }
  if (Math.min(offRound, offBox) > 0.17) return null;
  if (Math.abs(a - b) < Math.max(a, b) * NEARLY_EVEN) a = b = (a + b) / 2;
  if (offBox < offRound * 0.8) {
    const corners = [
      { x: cx - a, y: cy - b },
      { x: cx + a, y: cy - b },
      { x: cx + a, y: cy + b },
      { x: cx - a, y: cy + b },
      { x: cx - a, y: cy - b },
    ];
    return { kind: 'box', corners };
  }
  const steps = 72;
  const corners = Array.from({ length: steps + 1 }, (_, i) => {
    const turn = (i / steps) * 2 * Math.PI;
    return { x: cx + a * Math.cos(turn), y: cy + b * Math.sin(turn) };
  });
  return { kind: 'round', corners };
}
