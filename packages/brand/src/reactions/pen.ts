import type { Cut } from '../mark-cuts.ts';

/**
 * The two parts of the mark as things that can change shape: the arc is a ribbon that can unroll
 * and curl up as something else, the nuqta a square whose sides can swell or draw to a point.
 * All in the 24 units of the mark, y down.
 */

export interface Point {
  x: number;
  y: number;
}

const RAD = Math.PI / 180;
const mix = (a: number, b: number, by: number) => a + (b - a) * by;

/* The arc */

/** Points along the ribbon. */
const N = 144;
const MIDDLE = N / 2;

/** A ribbon by how it bends, not by where its points are, so that it unrolls instead of shrinking. */
export interface Ribbon {
  middle: Point;
  /** Of each piece: which way it goes, in radians, and how long it is. */
  headings: number[];
  lengths: number[];
  /** Its two edges at each point, along and across the way it goes. */
  edges: { outer: Point; inner: Point }[];
}

/** Which way it goes at a point: between the pieces that meet there. */
function headingAt(headings: readonly number[], i: number): number {
  const before = headings[Math.max(0, i - 1)] ?? 0;
  const after = headings[Math.min(headings.length - 1, i)] ?? 0;
  return (before + after) / 2;
}

function ribbon(
  spine: readonly Point[],
  edgesAt: (i: number, heading: number) => { outer: Point; inner: Point },
): Ribbon {
  const headings: number[] = [];
  const lengths: number[] = [];
  for (let i = 1; i < spine.length; i++) {
    const [a, b] = [spine[i - 1]!, spine[i]!];
    let heading = Math.atan2(b.y - a.y, b.x - a.x);
    const last = headings.at(-1);
    // Never the long way round between two pieces.
    if (last !== undefined) {
      while (heading - last > Math.PI) heading -= 2 * Math.PI;
      while (heading - last < -Math.PI) heading += 2 * Math.PI;
    }
    headings.push(heading);
    lengths.push(Math.hypot(b.x - a.x, b.y - a.y));
  }
  // Its middle goes left to right in every shape, so none has to spin around to become another.
  const turns = Math.round(headings[MIDDLE]! / (2 * Math.PI)) * 2 * Math.PI;
  headings.forEach((heading, i) => {
    headings[i] = heading - turns;
  });
  return {
    middle: spine[MIDDLE]!,
    headings,
    lengths,
    edges: spine.map((_, i) => edgesAt(i, headingAt(headings, i))),
  };
}

/** By its two edges, each with as many points as the ribbon. */
function between(outer: readonly Point[], inner: readonly Point[]): Ribbon {
  const spine = outer.map((o, i) => ({ x: (o.x + inner[i]!.x) / 2, y: (o.y + inner[i]!.y) / 2 }));
  return ribbon(spine, (i, heading) => {
    const local = (p: Point): Point => {
      const [x, y] = [p.x - spine[i]!.x, p.y - spine[i]!.y];
      const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
      return { x: x * cos + y * sin, y: -x * sin + y * cos };
    };
    return { outer: local(outer[i]!), inner: local(inner[i]!) };
  });
}

/** Between two circles that are not quite around the same point, as the logo is drawn. */
function restingArc(
  outer: Point & { r: number },
  inner: Point & { r: number },
  bottom: number,
): Ribbon {
  const along = (circle: Point & { r: number }, i: number): Point => {
    const end = Math.asin((bottom - circle.y) / circle.r);
    const angle = mix(-Math.PI - end, end, i / (N - 1));
    return { x: circle.x + circle.r * Math.cos(angle), y: circle.y + circle.r * Math.sin(angle) };
  };
  const points = Array.from({ length: N }, (_, i) => i);
  return between(
    points.map((i) => along(outer, i)),
    points.map((i) => along(inner, i)),
  );
}

/**
 * A new stroke of the same pen through some points. `widths` are half of it, spread evenly along the
 * stroke; `slant` is how much the pen leans, which cuts the ends at an angle.
 */
function stroke(through: readonly Point[], widths: readonly number[], slant: number): Ribbon {
  const fine = smooth(through);
  const total = fine.reduce(
    (sum, p, i) => (i ? sum + Math.hypot(p.x - fine[i - 1]!.x, p.y - fine[i - 1]!.y) : 0),
    0,
  );
  const spine: Point[] = [];
  let [at, passed] = [1, 0];
  for (let i = 0; i < N; i++) {
    const wanted = (total * i) / (N - 1);
    for (;;) {
      const [a, b] = [fine[at - 1]!, fine[at]!];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (passed + length >= wanted || at === fine.length - 1) {
        const by = length ? Math.min(1, (wanted - passed) / length) : 0;
        spine.push({ x: mix(a.x, b.x, by), y: mix(a.y, b.y, by) });
        break;
      }
      passed += length;
      at++;
    }
  }
  return ribbon(spine, (i) => {
    const place = (i / (N - 1)) * (widths.length - 1);
    const from = Math.min(widths.length - 2, Math.floor(place));
    const by = place - from;
    const half =
      // Straight from thick to thin when there is nothing in between.
      widths.length === 2 ? mix(widths[0]!, widths[1]!, by) : through4(widths, from, by);
    return { outer: { x: half * slant, y: -half }, inner: { x: -half * slant, y: half } };
  });
}

/** Between b and c, on the way from a to d. */
const curve = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 *
  (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
const through4 = (values: readonly number[], from: number, t: number) => {
  const at = (i: number) => values[Math.max(0, Math.min(values.length - 1, i))]!;
  return curve(at(from - 1), at(from), at(from + 1), at(from + 2), t);
};

/** A curve through all of the points. */
function smooth(points: readonly Point[]): Point[] {
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  const fine: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let step = 0; step < 24; step++) {
      const t = step / 24;
      fine.push({ x: curve(p0.x, p1.x, p2.x, p3.x, t), y: curve(p0.y, p1.y, p2.y, p3.y, t) });
    }
  }
  fine.push(at(points.length - 1));
  return fine;
}

const around = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n = 13) =>
  Array.from({ length: n }, (_, i) => {
    const angle = mix(from, to, i / (n - 1)) * RAD;
    return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
  });

export type ArcShape = 'bang' | 'hook' | 'hookArabic' | 'arms' | 'bulb' | 'headphones';

/** A wavy line: `phase`, in waves, moves it along. */
interface Wave {
  phase: number;
  y: number;
  from: number;
  to: number;
  length: number;
  height: number;
  widths: number[];
}
const waveHeight = (x: number, { phase, length, height }: Wave) =>
  Math.sin((x / length - phase) * 2 * Math.PI) * height;
export const wave =
  (how: Wave) =>
  (bold: number): Ribbon =>
    stroke(
      Array.from({ length: 25 }, (_, i) => {
        const x = mix(how.from, how.to, i / 24);
        return { x, y: how.y + waveHeight(x, how) };
      }),
      how.widths.map((width) => width * bold),
      0.2,
    );

const HOOK = [
  ...around(12, 6.1, 5, 4.9, -188, 35, 11),
  { x: 13.4, y: 10.7 },
  { x: 12, y: 12.4 },
  { x: 11.9, y: 14.6 },
];
const HOOK_WIDTHS = [1.2, 1.75, 2.1, 1.7, 1.25, 1.2];

function shapes(bold: number): Record<ArcShape, Ribbon> {
  const w = (...widths: number[]) => widths.map((each) => each * bold);
  return {
    // The stroke of an exclamation mark, over the nuqta.
    bang: stroke(
      [
        { x: 12.7, y: -1 },
        { x: 11.9, y: 13.4 },
      ],
      w(2.5, 1.1),
      -0.3,
    ),
    // The hook of a question mark.
    hook: stroke(HOOK, w(...HOOK_WIDTHS), 0.25),
    hookArabic: stroke(
      HOOK.map(({ x, y }) => ({ x: 24 - x, y })).toReversed(),
      w(...HOOK_WIDTHS.toReversed()),
      -0.25,
    ),
    // Both ends come round: one in front of the nuqta, the other under it.
    arms: stroke(
      Array.from({ length: 41 }, (_, i) => {
        const angle = mix(-318, 138, i / 40);
        const inward = Math.max(0, (-175 - angle) / 143);
        const r = 8.4 - 3.9 * inward ** 1.25 + 0.5 * Math.max(0, angle / 138);
        return { x: 12 + r * Math.cos(angle * RAD), y: 11.4 + r * Math.sin(angle * RAD) };
      }),
      w(0.75, 1.05, 1.2, 1.55, 1.9, 1.8, 1.45, 1.1, 0.75),
      0,
    ),
    // Over the head of the nuqta, down to both ears.
    headphones: stroke(around(11.8, 14.8, 7.5, 8.3, -180, 0, 17), w(0.85, 1.25, 1.7, 1.5, 1.05), 0),
    // The glass of a light bulb, open at the neck.
    bulb: stroke(
      [
        { x: 9.3, y: 17.4 },
        { x: 8.6, y: 15 },
        ...around(12, 8.6, 6.9, 6.9, -218, 38, 13),
        { x: 15.4, y: 15 },
        { x: 14.7, y: 17.4 },
      ],
      w(0.8, 1.1, 1.75, 1.45, 1),
      0.1,
    ),
  };
}

export const BOLD: Record<Cut, number> = { display: 1, text: 1.22 };
export const ARCS: Record<Cut, Record<ArcShape | 'rest', Ribbon>> = {
  display: {
    rest: restingArc({ x: 12, y: 13.38, r: 11 }, { x: 11.2, y: 15.08, r: 8.5 }, 13.98),
    ...shapes(BOLD.display),
  },
  text: {
    rest: restingArc({ x: 12, y: 12.75, r: 11 }, { x: 11.4, y: 14.35, r: 8 }, 13.55),
    ...shapes(BOLD.text),
  },
};

export function bend(a: Ribbon, b: Ribbon, by: number): Ribbon {
  if (by === 0) return a;
  const partWay = (p: Point, q: Point): Point => ({ x: mix(p.x, q.x, by), y: mix(p.y, q.y, by) });
  return {
    middle: partWay(a.middle, b.middle),
    headings: a.headings.map((heading, i) => mix(heading, b.headings[i]!, by)),
    // Springs go past the end; a piece never gets a length below nothing.
    lengths: a.lengths.map((length, i) => Math.max(0.01, mix(length, b.lengths[i]!, by))),
    edges: a.edges.map((edge, i) => ({
      outer: partWay(edge.outer, b.edges[i]!.outer),
      inner: partWay(edge.inner, b.edges[i]!.inner),
    })),
  };
}

export interface Laid {
  spine: (Point & { heading: number })[];
  outline: Point[];
}

/** From how it bends back to where it is. */
export function lay({ middle, headings, lengths, edges }: Ribbon): Laid {
  const spine: Point[] = [];
  spine[MIDDLE] = middle;
  for (let i = MIDDLE; i < N - 1; i++) {
    const p = spine[i]!;
    spine[i + 1] = {
      x: p.x + Math.cos(headings[i]!) * lengths[i]!,
      y: p.y + Math.sin(headings[i]!) * lengths[i]!,
    };
  }
  for (let i = MIDDLE - 1; i >= 0; i--) {
    const p = spine[i + 1]!;
    spine[i] = {
      x: p.x - Math.cos(headings[i]!) * lengths[i]!,
      y: p.y - Math.sin(headings[i]!) * lengths[i]!,
    };
  }
  const side = (which: 'outer' | 'inner') =>
    spine.map((p, i) => {
      const edge = edges[i]![which];
      const heading = headingAt(headings, i);
      const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
      return { x: p.x + edge.x * cos - edge.y * sin, y: p.y + edge.x * sin + edge.y * cos };
    });
  return {
    spine: spine.map((p, i) => ({ ...p, heading: headingAt(headings, i) })),
    outline: [...side('outer'), ...side('inner').toReversed()],
  };
}

/* The nuqta */

/** Points around the nuqta: a multiple of 8, so that the corners of the square are among them. */
const M = 96;
export type NuqtaShape = 'square' | 'heart' | 'drop' | 'round' | 'fold';

/** The corner that points up once the square stands on its tip. */
const TIP = -135 * RAD;
const DROP = { r: 0.92, reach: 54 * RAD };

/** How far it is from the middle to the edge, where half a side of the square is 1. */
function reach(shape: Exclude<NuqtaShape, 'fold'>, angle: number): number {
  const square = 1 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
  if (shape === 'square') return square;
  if (shape === 'round') return 1.12;
  if (shape === 'heart') {
    // A square with half a circle on each of two sides that meet.
    return Math.max(square, -2 * Math.cos(angle), -2 * Math.sin(angle));
  }
  const off = Math.abs(Math.atan2(Math.sin(angle - TIP), Math.cos(angle - TIP)));
  return off < DROP.reach ? DROP.r / Math.cos(DROP.reach - off) : DROP.r;
}

const angleOf = (i: number) => (i / M) * 2 * Math.PI;
const byReach = (shape: Exclude<NuqtaShape, 'fold'>): Point[] =>
  Array.from({ length: M }, (_, i) => {
    const far = reach(shape, angleOf(i));
    return { x: Math.cos(angleOf(i)) * far, y: Math.sin(angleOf(i)) * far };
  });

/** The square on its tip with its lower corner pushed up into it, which leaves an eye that laughs. */
function fold(): Point[] {
  const corners = [
    { at: 0, x: 0, y: -1.5 },
    { at: 21, x: 2.15, y: 0.65 },
    { at: 27, x: 1.3, y: 1.5 },
    { at: 48, x: 0, y: 0.2 },
    { at: 69, x: -1.3, y: 1.5 },
    { at: 75, x: -2.15, y: 0.65 },
    { at: 96, x: 0, y: -1.5 },
  ];
  const points: Point[] = [];
  for (let i = 0; i < M; i++) {
    const next = corners.findIndex(({ at }) => i < at);
    const [a, b] = [corners[next - 1]!, corners[next]!];
    const by = (i - a.at) / (b.at - a.at);
    const [x, y] = [mix(a.x, b.x, by), mix(a.y, b.y, by)];
    // Lying as the square does, and counted from the same point.
    const [cos, sin] = [Math.SQRT1_2, -Math.SQRT1_2];
    points[(i + M - (135 / 360) * M) % M] = { x: x * cos - y * sin, y: x * sin + y * cos };
  }
  return points;
}

const NUQTAS: Record<NuqtaShape, Point[]> = {
  square: byReach('square'),
  heart: byReach('heart'),
  drop: byReach('drop'),
  round: byReach('round'),
  fold: fold(),
};

export interface Nuqta extends Point {
  /** Half a side. */
  half: number;
  /** Degrees. 45 stands it on its tip. */
  turn: number;
  /** Squeezed on the screen, whichever way it is turned. */
  w?: number;
  h?: number;
  shape?: NuqtaShape;
  /** How much of `shape` it is, from the square. */
  by?: number;
}

export function nuqtaOutline({ x, y, half, turn, w = 1, h = 1, shape, by = 0 }: Nuqta): Point[] {
  const to = shape && by ? NUQTAS[shape] : NUQTAS.square;
  const [cos, sin] = [Math.cos(turn * RAD) * half, Math.sin(turn * RAD) * half];
  return NUQTAS.square.map((square, i) => {
    const [px, py] = [mix(square.x, to[i]!.x, by), mix(square.y, to[i]!.y, by)];
    return { x: x + (px * cos - py * sin) * w, y: y + (px * sin + py * cos) * h };
  });
}

/* Moving what is drawn */

export interface Move {
  x?: number;
  y?: number;
  turn?: number;
  scale?: number;
  /** What it turns and grows around. */
  around?: Point;
}

export function moved<P extends Point>(points: readonly P[], move: Move | undefined): P[] {
  if (!move) return [...points];
  const { x = 0, y = 0, turn = 0, scale = 1, around: pivot = { x: 12, y: 13 } } = move;
  const [cos, sin] = [Math.cos(turn * RAD) * scale, Math.sin(turn * RAD) * scale];
  return points.map((p) => {
    const [dx, dy] = [p.x - pivot.x, p.y - pivot.y];
    return { ...p, x: pivot.x + dx * cos - dy * sin + x, y: pivot.y + dx * sin + dy * cos + y };
  });
}

export const toPath = (points: readonly Point[]): string =>
  `M${points.map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
