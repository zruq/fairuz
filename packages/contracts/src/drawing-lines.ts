import { INK_UNITS, type InkTracer } from './ink-line.ts';
import {
  type DrawnItem,
  type DrawnPaper,
  type DrawnPlace,
  isOnPaper,
  type Side,
} from './tutor-drawings.ts';

/**
 * The lines of what the tutor draws, and where its labels go. The window draws them, and the
 * server for the tutor's second look, so both have to come to the same lines. All of it is in pixels
 * of the sheet that is drawn on, at the size it is read at.
 */

export type XY = readonly [x: number, y: number];
export interface PxBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How thick a line is, and the edge of paper on both sides of it that sets it off from a photo. */
export const DRAWN_LINE = 2.8;
export const DRAWN_EDGE = 6;
/** The size of a label's letters, and the room it takes above and below them. */
export const LABEL_SIZE = 15;
const LABEL_HEIGHT = 20;
/** The stone stands before the first label. */
export const STONE_ROOM = 17;
/** A label that is wider is not one: it would not fit beside anything on a narrow page. */
export const MOST_LABEL_WIDTH = 380;
export const NUMBER_RADIUS = 11.5;
/** Of a number before a line of text. */
export const SMALL_NUMBER_RADIUS = 7.5;
/** A page is drawn on as if it were this wide, and gets larger or smaller with what is on it. */
export const USUAL_SHEET = 640;

export interface DrawnLine {
  points: readonly XY[];
  /** Has corners. Otherwise it is as smooth as a hand draws it. */
  sharp?: boolean;
}

export interface LaidItem {
  /** Which of the items it is. */
  index: number;
  /** In the order they are drawn. */
  lines: readonly DrawnLine[];
  /** Around its lines, or around what a label alone is about. */
  bounds: PxBox;
  number: number | null;
  /** Where that stands, or the stone of a drawing without words: where the first line begins. */
  mark: { x: number; y: number; small: boolean };
  /** `box` has room for the stone in it when it `hasStone`, at the side its words begin on. */
  label: { text: string; box: PxBox; rtl: boolean; hasStone: boolean } | null;
}

export interface Sheet {
  width: number;
  height: number;
  /** Where a place is, with a box for each line of words. None when it is not there. */
  boxesOf: (place: DrawnPlace) => readonly PxBox[];
  /** How much is printed where. Without it, all of the sheet counts as empty. */
  busy?: Pick<DrawnPaper, 'columns' | 'cells'> | null;
  /** How wide some words are as a label. */
  measure: (text: string) => number;
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/g;
const LTR = /(?![\u0590-\u08ff\ufb1d-\ufefc])\p{L}/gu;
/** Whether most of its letters are Arabic, Hebrew or the like. */
export const isRtlText = (text: string): boolean =>
  (text.match(RTL)?.length ?? 0) > (text.match(LTR)?.length ?? 0);

/** The same every time, so that a drawing does not change when it is shown again. */
function shaky(seed: number): () => number {
  let state = seed * 9301 + 49297;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 1073741824 - 1;
  };
}

const middleOf = ({ x, y, width, height }: PxBox): XY => [x + width / 2, y + height / 2];
const grown = ({ x, y, width, height }: PxBox, by: number): PxBox => ({
  x: x - by,
  y: y - by,
  width: width + 2 * by,
  height: height + 2 * by,
});
const overlaps = (a: PxBox, b: PxBox): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function boxAround(points: readonly XY[]): PxBox {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
const cornersOf = ({ x, y, width, height }: PxBox): XY[] => [
  [x, y],
  [x + width, y + height],
];
const joined = (boxes: readonly PxBox[]): PxBox => boxAround(boxes.flatMap(cornersOf));

/** Round something, once and a little further, as a hand goes round it. */
function ring(box: PxBox, seed: number): DrawnLine {
  const { width, height } = box;
  const pad = Math.max(5, Math.min(12, Math.min(width, height) * 0.16));
  const [a, b] = [width / 2 + pad, height / 2 + pad];
  const [cx, cy] = middleOf(box);
  // An oval, and for what is long something between that and a box, with its corners inside.
  const isLong = Math.max(width, height) > 2 * Math.max(1, Math.min(width, height));
  let square = isLong ? 3.2 : 2.25;
  const reach = () => (width / 2 / a) ** square + (height / 2 / b) ** square;
  while (isLong && square < 9 && reach() > 0.86) square += 0.4;
  const power = 2 / square;
  const random = shaky(seed);
  const [first, second] = [random() * 3, random() * 3];
  const steps = 64;
  const points = Array.from({ length: steps + 1 }, (_, i): XY => {
    const share = i / steps;
    const turn = -2.3 + share * 1.05 * 2 * Math.PI;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const off =
      Math.sin(turn * 2 + first) * 1.4 + Math.sin(turn * 3 + second) * 0.8 + (share - 0.5) * 3.4;
    return [
      cx + Math.sign(cos) * Math.abs(cos) ** power * (a + off),
      cy + Math.sign(sin) * Math.abs(sin) ** power * (b + off * 0.8),
    ];
  });
  return { points };
}

/** A box with round corners, for what is square itself. */
function frame(box: PxBox, seed: number): DrawnLine {
  const { x, y, width, height } = grown(box, 7);
  const corner = Math.min(9, width / 2, height / 2);
  const random = shaky(seed);
  const wave = random() * 3;
  const points: XY[] = [];
  const sides: Array<[from: XY, to: XY, around: XY, start: number]> = [
    [[x + corner, y], [x + width - corner, y], [x + width - corner, y + corner], -Math.PI / 2],
    [
      [x + width, y + corner],
      [x + width, y + height - corner],
      [x + width - corner, y + height - corner],
      0,
    ],
    [
      [x + width - corner, y + height],
      [x + corner, y + height],
      [x + corner, y + height - corner],
      Math.PI / 2,
    ],
    [[x, y + height - corner], [x, y + corner], [x + corner, y + corner], Math.PI],
  ];
  for (const [from, to, around, start] of sides) {
    for (let i = 0; i <= 6; i++) {
      const share = i / 6;
      points.push([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]);
    }
    for (let i = 1; i < 4; i++) {
      const turn = start + (i / 4) * (Math.PI / 2);
      points.push([around[0] + corner * Math.cos(turn), around[1] + corner * Math.sin(turn)]);
    }
  }
  points.push([x + corner + 5, y - 0.6]);
  return {
    points: points.map(([px, py], i): XY => {
      const off = Math.sin(i * 0.55 + wave) * 0.7;
      return [px + off, py + off * 0.8];
    }),
  };
}

function between(from: XY, to: XY, seed: number, bend = 0): XY[] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy) || 1;
  const random = shaky(seed);
  const bow = bend * length + random() * Math.min(2.5, length * 0.012);
  return Array.from({ length: 17 }, (_, i): XY => {
    const share = i / 16;
    // Nothing at both ends, so that it begins and ends where it should.
    const arch = Math.sin(share * Math.PI);
    const out = arch * (bow + Math.sin(share * 5 + seed) * 0.35);
    return [from[0] + dx * share + (dy / length) * out, from[1] + dy * share - (dx / length) * out];
  });
}

/** Where a line from the middle of a thing leaves it, with some room. */
function edgeOf(box: PxBox, towards: XY, room: number): XY {
  const [cx, cy] = middleOf(box);
  const [dx, dy] = [towards[0] - cx, towards[1] - cy];
  const length = Math.hypot(dx, dy) || 1;
  const share = Math.min(
    dx === 0 ? Infinity : box.width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : box.height / 2 / Math.abs(dy),
    1,
  );
  // Never past what it goes to.
  const out = Math.min(1, share + room / length);
  return [cx + dx * out, cy + dy * out];
}

/** Through each of the points, without corners. */
function curve(through: readonly XY[]): DrawnLine {
  const at = (i: number) => through[Math.max(0, Math.min(through.length - 1, i))]!;
  const steps = 10;
  const points: XY[] = [at(0)];
  for (let i = 0; i + 1 < through.length; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const mix = (axis: 0 | 1) =>
        0.5 *
        (2 * p1[axis] +
          (p2[axis] - p0[axis]) * t +
          (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t * t +
          (3 * p1[axis] - p0[axis] - 3 * p2[axis] + p3[axis]) * t * t * t);
      points.push([mix(0), mix(1)]);
    }
  }
  return { points };
}

const WING = 13;
function arrowHead(line: readonly XY[]): DrawnLine {
  const tip = line.at(-1)!;
  const before = line.at(-4)!;
  const turn = Math.atan2(tip[1] - before[1], tip[0] - before[0]);
  const length = Math.hypot(tip[0] - line[0]![0], tip[1] - line[0]![1]);
  const size = Math.min(WING, Math.max(6, length * 0.4));
  const wing = (side: number): XY => [
    tip[0] - size * Math.cos(turn + side),
    tip[1] - size * Math.sin(turn + side),
  ];
  return { points: [wing(0.48), tip, wing(-0.48)], sharp: true };
}

/** A tick, about as large as a letter in capitals, with its middle at a point. */
const TICK: readonly XY[] = [
  [-12, 1],
  [-8, 5],
  [-4, 10],
  [2, -1],
  [11, -12],
];
const TICK_ROOM = 19;

interface Print {
  mean: number;
  most: number;
  /** How many cells have letters or strong lines, and not only a texture. */
  strong: number;
  /** Whether those are more than one straight line, such as the edge of a photo. */
  isMoreThanLine: boolean;
}
const NO_PRINT: Print = { mean: 0, most: 0, strong: 0, isMoreThanLine: false };
/** From here on a cell has letters or strong lines in it. */
const STRONG = 5;

/** What is printed in a box, from 0 to 9: on the whole, and where it is most. */
function printIn(sheet: Sheet, box: PxBox): Print {
  const { busy } = sheet;
  if (!busy) return NO_PRINT;
  const { columns, cells } = busy;
  const rows = Math.floor(cells.length / columns);
  if (rows === 0) return NO_PRINT;
  const cellAt = (value: number, size: number, count: number) =>
    Math.max(0, Math.min(count - 1, Math.floor((value / size) * count)));
  const [left, right] = [
    cellAt(box.x, sheet.width, columns),
    cellAt(box.x + box.width - 0.01, sheet.width, columns),
  ];
  const [top, bottom] = [
    cellAt(box.y, sheet.height, rows),
    cellAt(box.y + box.height - 0.01, sheet.height, rows),
  ];
  let [sum, most, strong] = [0, 0, 0];
  const inRows = new Set<number>();
  const inColumns = new Set<number>();
  for (let row = top; row <= bottom; row++) {
    for (let column = left; column <= right; column++) {
      const cell = Number(cells[row * columns + column]);
      sum += cell;
      most = Math.max(most, cell);
      if (cell < STRONG) continue;
      strong += 1;
      inRows.add(row);
      inColumns.add(column);
    }
  }
  const count = (right - left + 1) * (bottom - top + 1);
  return { mean: sum / count, most, strong, isMoreThanLine: inRows.size > 1 && inColumns.size > 1 };
}

/** How long an arrow is that only points at something. */
const POINTER = 74;
/** On its way from the emptiest side: from below left first, as a hand comes. */
const FROM_WHERE = [2.4, 0.75, -2.4, -0.75, Math.PI / 2, 0, Math.PI, -Math.PI / 2];

/** How far the edge of a box is from its middle, in a direction. */
function reachOf({ width, height }: PxBox, turn: number): number {
  const across = Math.abs(Math.cos(turn));
  const down = Math.abs(Math.sin(turn));
  return Math.min(
    across < 1e-6 ? Infinity : width / 2 / across,
    down < 1e-6 ? Infinity : height / 2 / down,
  );
}

/** Where an arrow begins that only points. Null when there is no room for it around the thing. */
function startOfPointer(to: PxBox, sheet: Sheet, seed: number): XY | null {
  const [cx, cy] = middleOf(to);
  let best: { cost: number; at: XY; isOff: boolean } | null = null;
  for (const [i, turn] of FROM_WHERE.entries()) {
    const out = POINTER + reachOf(to, turn);
    const at: XY = [cx + out * Math.cos(turn), cy + out * Math.sin(turn)];
    const room = 14;
    const isOff =
      at[0] < room || at[1] < room || at[0] > sheet.width - room || at[1] > sheet.height - room;
    const from = edgeOf(to, at, 0);
    const way = [0.25, 0.5, 0.75, 1].map((share): PxBox => {
      const x = from[0] + (at[0] - from[0]) * share;
      const y = from[1] + (at[1] - from[1]) * share;
      return { x: x - 8, y: y - 8, width: 16, height: 16 };
    });
    const cost =
      (isOff ? 1000 : 0) +
      way.reduce((sum, box) => sum + printIn(sheet, box).mean, 0) +
      i * 0.2 +
      ((seed + i) % 3) * 0.01;
    if (!best || cost < best.cost) best = { cost, at, isOff };
  }
  return best && !best.isOff ? best.at : null;
}

/** Where the first line of some words begins. */
const isRtlPlace = (place: DrawnPlace) => place.in === 'words' && isRtlText(place.text);

interface Lines {
  lines: DrawnLine[];
  bounds: PxBox;
  mark: XY;
  small: boolean;
  /** What it is about, whose number stands beside it. Null for one that begins with its number. */
  thing: PxBox | null;
}

function linesOf(item: DrawnItem, index: number, sheet: Sheet): Lines | null {
  const seed = index + 3;
  const whole = (place: DrawnPlace): PxBox | null => {
    const boxes = sheet.boxesOf(place);
    return boxes.length > 0 ? joined(boxes) : null;
  };
  /** Round something at the edge of a page it stays on the page. */
  const kept = (value: number, size: number) => Math.max(1.5, Math.min(size - 1.5, value));
  const drawn = (all: DrawnLine[], thing: PxBox | null = null): Lines => {
    const lines = all.map(({ points, ...line }) => ({
      ...line,
      points: points.map(([x, y]): XY => [kept(x, sheet.width), kept(y, sheet.height)]),
    }));
    const [first] = lines[0]!.points;
    return {
      lines,
      bounds: boxAround(lines.flatMap(({ points }) => points)),
      mark: first!,
      small: false,
      thing,
    };
  };
  switch (item.kind) {
    case 'ring':
    case 'frame': {
      const box = whole(item.on);
      if (!box) return null;
      return drawn([item.kind === 'ring' ? ring(box, seed) : frame(box, seed)], box);
    }
    case 'underline': {
      const boxes = sheet.boxesOf(item.on);
      const [first] = boxes;
      if (!first) return null;
      const lines = boxes.map(({ x, y, width, height }, i) => ({
        points: between([x, y + height + 1], [x + width, y + height + 1], seed + i),
      }));
      const mark: XY = [isRtlPlace(item.on) ? first.x + first.width + 5 : first.x - 5, first.y + 1];
      return { ...drawn(lines), mark, small: true };
    }
    case 'tick': {
      const box = whole(item.on);
      if (!box) return null;
      const [cx, cy] = middleOf(box);
      const isPoint = box.width === 0 && box.height === 0;
      const after = box.x + box.width + TICK_ROOM;
      const before = box.x - TICK_ROOM;
      const x = isPoint ? cx : after + 12 <= sheet.width ? after : Math.max(12, before);
      const line = { points: TICK.map(([dx, dy]): XY => [x + dx, cy + dy]) };
      // After it, and not between it and what it is beside.
      return { ...drawn([line]), mark: [x + 14 + NUMBER_RADIUS, cy] };
    }
    case 'label': {
      const box = whole(item.on);
      return box && { lines: [], bounds: box, mark: middleOf(box), small: false, thing: box };
    }
    case 'curve': {
      const points = item.through.flatMap((place) => {
        const box = whole(place);
        return box ? [middleOf(box)] : [];
      });
      return points.length === item.through.length ? drawn([curve(points)]) : null;
    }
    default: {
      const thing = whole(item.to);
      const known = item.from && whole(item.from);
      if (!thing || (item.from && !known)) return null;
      const from = known ?? { x: 0, y: 0, width: 0, height: 0 };
      // Something nearly as large as the page is pointed at from inside of it.
      const [x, y] = middleOf(thing);
      const begins = known ? middleOf(known) : startOfPointer(thing, sheet, seed);
      const to = begins ? thing : { x, y, width: 0, height: 0 };
      const at = begins ?? startOfPointer(to, sheet, seed) ?? [x, y + POINTER];
      const isArrow = item.kind === 'arrow';
      // Its head stands before a thing, and on a point.
      const start = known ? edgeOf(from, middleOf(to), from.width ? 5 : 0) : at;
      const end = edgeOf(to, at, to.width ? 7 : 0);
      const points = between(start, end, seed, item.bend);
      return drawn([{ points }, ...(isArrow ? [arrowHead(points)] : [])]);
    }
  }
}

interface Spot extends PxBox {
  cost: number;
  /** Further off on the same line: what is between it and its thing, and what comes after it. */
  apart?: { between: PxBox; after: PxBox };
}

const SIDE_COST = 40;
const AFTER_LABEL = 60;
/** Where a label could go, the nicest first. */
function spotsFor(
  item: DrawnItem,
  { bounds, lines }: Lines,
  size: { width: number; height: number },
): Spot[] {
  const { width, height } = size;
  const spots: Spot[] = [];
  const add = (side: Side | null, cost: number, x: number, y: number, apart?: Spot['apart']) => {
    const wanted = item.side && side !== item.side ? SIDE_COST : 0;
    spots.push({ x, y, width, height, cost: cost + wanted, ...(apart ? { apart } : {}) });
  };
  const beside = (box: PxBox, cost: number) => {
    const [cx, cy] = middleOf(box);
    for (const [i, gap] of [7, 16, 30, 48, 70, 95, 125].entries()) {
      const more = cost + i * 1.5 + Math.max(0, i - 3) * 0.7;
      const right = box.x + box.width + gap;
      const left = box.x - gap - width;
      const above = box.y - gap - height;
      const below = box.y + box.height + gap;
      const y = cy - height / 2;
      if (i > 2) {
        // Only what stands on the same line still belongs together.
        add('right', more, right, y, {
          between: { x: right - gap, y, width: gap, height },
          after: { x: right + width, y, width: AFTER_LABEL, height },
        });
        add('left', more + 0.2, left, y, {
          between: { x: left + width, y, width: gap, height },
          after: { x: left - AFTER_LABEL, y, width: AFTER_LABEL, height },
        });
        continue;
      }
      add('right', more, right, y);
      add('left', more + 0.2, left, y);
      add('above', more + 0.3, cx - width / 2, above);
      add('below', more + 0.4, cx - width / 2, below);
      for (const [side, y] of [
        ['above', above],
        ['below', below],
      ] as const) {
        add(side, more + 1, box.x, y);
        add(side, more + 1, box.x + box.width - width, y);
      }
      add('right', more + 1.2, right, box.y);
      add('right', more + 1.2, right, box.y + box.height - height);
      add('left', more + 1.4, left, box.y);
      add('left', more + 1.4, left, box.y + box.height - height);
    }
  };
  switch (item.kind) {
    case 'label': {
      const [cx, cy] = middleOf(bounds);
      // On the spot itself, if that is empty.
      add(null, 0, cx - width / 2, cy - height / 2);
      beside(bounds, 1);
      break;
    }
    case 'arrow':
    case 'line':
    case 'curve': {
      const points = lines[0]!.points;
      const [start, middle, end] = [
        points[0]!,
        points[Math.floor(points.length / 2)]!,
        points.at(-1)!,
      ];
      const point = ([x, y]: XY): PxBox => ({ x, y, width: 0, height: 0 });
      // An arrow that only points begins at its words. Another has them at its middle, and a curve
      // at its end.
      const isPointer = item.kind === 'arrow' && !item.from;
      beside(point(isPointer ? start : item.kind === 'curve' ? end : middle), 0);
      beside(point(isPointer ? middle : start), 4);
      if (!isPointer && item.kind !== 'curve') beside(point(end), 5);
      break;
    }
    default:
      beside(bounds, 0);
  }
  return spots;
}

/** What print under a label counts, letters that it covers, a strong line, and its own drawing. */
const PRINT_COST = 9;
const COVERED_COST = 3;
const CROSSED_COST = 0.7;
const LINE_COST = 6;
const MOVED_COST = 5;
/** So much print under it, and it can't be read, nor what is under it. */
const TOO_BUSY = 2.2;
/** The two figures of a small number. */
const TOO_COVERED = 3;
const AMID_COST = 25;
/** Between other things, as in a row of a table, a label reads as if it were about one of them. */
const isAmid = ({ apart }: Spot, sheet: Sheet): boolean =>
  apart !== undefined &&
  printIn(sheet, apart.between).strong > 0 &&
  printIn(sheet, apart.after).strong > 0;

function place(
  item: DrawnItem,
  laid: Lines,
  size: { width: number; height: number },
  sheet: Sheet,
  { points, taken }: { points: readonly XY[]; taken: readonly PxBox[] },
): (Spot & { hasRoom: boolean }) | null {
  let best: Spot | null = null;
  const edge = 3;
  const inside = (value: number, length: number, all: number) =>
    Math.max(edge, Math.min(all - edge - length, value));
  // One that would stick out is moved onto the sheet.
  const spots = spotsFor(item, laid, size).map((spot): Spot => {
    const x = inside(spot.x, spot.width, sheet.width);
    const y = inside(spot.y, spot.height, sheet.height);
    const moved = Math.hypot(x - spot.x, y - spot.y);
    return { ...spot, x, y, cost: spot.cost + (moved > 0 ? MOVED_COST + moved * 0.05 : 0) };
  });
  for (const spot of spots) {
    if (taken.some((box) => overlaps(box, spot))) continue;
    const near = grown(spot, 2);
    const crossed = points.filter(
      ([x, y]) => x > near.x && x < near.x + near.width && y > near.y && y < near.y + near.height,
    ).length;
    const { mean, most, strong } = printIn(sheet, spot);
    const cost =
      spot.cost +
      mean * PRINT_COST +
      strong * COVERED_COST +
      most * CROSSED_COST +
      crossed * LINE_COST +
      (isAmid(spot, sheet) ? AMID_COST : 0);
    if (!best || cost < best.cost) best = { ...spot, cost };
  }
  // Over something is better than nowhere: the tutor speaks of it.
  if (!best) return spots[0] ? { ...spots[0], hasRoom: false } : null;
  const { mean, strong, isMoreThanLine } = printIn(sheet, best);
  const isReadable = mean <= TOO_BUSY && !(strong >= TOO_COVERED && isMoreThanLine);
  return { ...best, hasRoom: isReadable && !isAmid(best, sheet) };
}

/** Points along a line, close enough together to tell what it goes over. */
function along({ points, sharp }: DrawnLine): XY[] {
  if (!sharp && points.length > 30) return [...points];
  return points.flatMap((from, i): XY[] => {
    const to = points[i + 1];
    if (!to) return [from];
    const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 6));
    return Array.from({ length: steps }, (_, step): XY => [
      from[0] + ((to[0] - from[0]) * step) / steps,
      from[1] + ((to[1] - from[1]) * step) / steps,
    ]);
  });
}

const roundBox = ([x, y]: XY, radius: number): PxBox =>
  grown({ x, y, width: 0, height: 0 }, radius);

/**
 * Where a number stands beside what it is about, and never on it: before a −33 it would make a 33 of
 * it. `things` is all that the drawing is about, `taken` the numbers that stand already.
 */
function besideThing(
  thing: PxBox,
  sheet: Sheet,
  { things, taken }: { things: readonly PxBox[]; taken: readonly PxBox[] },
): XY {
  const corner = NUMBER_RADIUS * 0.75 + 1;
  const side = NUMBER_RADIUS + 2;
  const [cx, cy] = middleOf(thing);
  const [right, foot] = [thing.x + thing.width, thing.y + thing.height];
  const spots: XY[] = [
    [thing.x - corner, thing.y - corner],
    [thing.x - side, cy],
    [right + corner, thing.y - corner],
    [cx, thing.y - side],
    [right + side, cy],
    [thing.x - corner, foot + corner],
    [cx, foot + side],
    [right + corner, foot + corner],
  ];
  let best = { cost: Infinity, at: spots[0]! };
  for (const [i, at] of spots.entries()) {
    const box = roundBox(at, NUMBER_RADIUS);
    const isOff =
      box.x < 0 ||
      box.y < 0 ||
      box.x + box.width > sheet.width ||
      box.y + box.height > sheet.height;
    const { mean, strong } = printIn(sheet, box);
    const cost =
      i * 0.8 +
      mean * 1.5 +
      strong * 1.5 +
      (isOff ? 1000 : 0) +
      (taken.some((one) => overlaps(one, box)) ? 200 : 0) +
      (things.some((one) => one !== thing && overlaps(one, box)) ? 100 : 0);
    if (cost < best.cost) best = { cost, at };
  }
  return best.at;
}

function laidOut(items: readonly DrawnItem[], sheet: Sheet) {
  const found = items.flatMap((item, index) => {
    const lines = linesOf(item, index, sheet);
    return lines ? [{ item, index, lines }] : [];
  });
  const points = found.flatMap(({ lines }) => lines.lines.flatMap(along));
  const things = found.flatMap(({ lines }) => lines.thing ?? []);
  const taken: PxBox[] = [];
  for (const { item, lines } of found) {
    if (item.number === undefined) continue;
    // Words of its own stand on their spot, and their number before them.
    if (lines.thing) lines.mark = besideThing(lines.thing, sheet, { things, taken });
    taken.push(roundBox(lines.mark, lines.small ? SMALL_NUMBER_RADIUS : NUMBER_RADIUS));
  }
  /** One stone says whose it is: every label with one would be a row of them. */
  let isFirst = true;
  return found.map(({ item, index, lines }) => {
    const { mark, small, bounds } = lines;
    const text = item.label;
    let label: LaidItem['label'] = null;
    let hasRoom = true;
    if (text) {
      const width = Math.ceil(sheet.measure(text)) + 4 + (isFirst ? STONE_ROOM : 0);
      const spot = place(item, lines, { width, height: LABEL_HEIGHT }, sheet, { points, taken });
      hasRoom = spot?.hasRoom ?? false;
      if (spot) {
        const { x, y, height } = spot;
        const box = { x, y, width, height };
        label = { text, box, rtl: isRtlText(text), hasStone: isFirst };
        taken.push(box);
        isFirst = false;
      }
    }
    const laid: LaidItem = {
      index,
      lines: lines.lines,
      bounds,
      number: item.number ?? null,
      mark: { x: mark[0], y: mark[1], small },
      label,
    };
    return { laid, hasRoom };
  });
}

/** What is drawn on a sheet. An item whose place is not there is left out. */
export const layDrawing = (items: readonly DrawnItem[], sheet: Sheet): LaidItem[] =>
  laidOut(items, sheet).map(({ laid }) => laid);

/** The items whose words would cover something, or nothing could be read of them. */
export const labelsWithoutRoom = (items: readonly DrawnItem[], sheet: Sheet): number[] =>
  laidOut(items, sheet).flatMap(({ laid, hasRoom }) => (hasRoom ? [] : [laid.index]));

/** A page or a picture as a sheet that is so many pixels wide. */
export function sheetOfPaper(paper: DrawnPaper, width: number, measure: Sheet['measure']): Sheet {
  const height = width * paper.aspect;
  const inPixels = (box: PxBox): PxBox => ({
    x: box.x * width,
    y: box.y * height,
    width: box.width * width,
    height: box.height * height,
  });
  return {
    width,
    height,
    busy: paper,
    measure,
    boxesOf: (place) => {
      if (place.in !== 'words') return [inPixels(place.box)];
      return place.spot.in === 'page' ? place.spot.boxes.map(inPixels) : [];
    },
  };
}

/** What of a drawing is on one of its papers, as it is numbered in all of it. */
export function layOnPaper(
  items: readonly DrawnItem[],
  paper: DrawnPaper,
  width: number,
  measure: Sheet['measure'],
): LaidItem[] {
  const own = items.flatMap((item, index) => (isOnPaper(item, paper) ? [index] : []));
  const laid = layDrawing(
    own.map((index) => items[index]!),
    sheetOfPaper(paper, width, measure),
  );
  return laid.map((item) => ({ ...item, index: own[item.index]! }));
}

/** Around all that is drawn, with its labels. */
export function boundsOfDrawing(laid: readonly LaidItem[]): PxBox | null {
  const boxes = laid.flatMap(({ bounds, label }) => [bounds, ...(label ? [label.box] : [])]);
  return boxes.length > 0 ? joined(boxes) : null;
}

/** Whether something round touches what is drawn, as an eraser does. */
export function touchesDrawing(laid: readonly LaidItem[], [x, y]: XY, radius: number): boolean {
  const reach = radius + DRAWN_LINE / 2;
  return laid.some(({ lines, number, mark, label }) => {
    if (number && Math.hypot(mark.x - x, mark.y - y) <= reach + SMALL_NUMBER_RADIUS) return true;
    if (label && overlaps(label.box, grown({ x, y, width: 0, height: 0 }, radius))) return true;
    return lines.some(({ points }) =>
      points.some((from, i) => {
        const to = points[i + 1] ?? from;
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
        const length = dx * dx + dy * dy;
        const share = length === 0 ? 0 : ((x - from[0]) * dx + (y - from[1]) * dy) / length;
        const on = Math.max(0, Math.min(1, share));
        return Math.hypot(from[0] + dx * on - x, from[1] + dy * on - y) <= reach;
      }),
    );
  });
}

/** Draws a line with whatever draws lines. */
export function traceLine({ points, sharp }: DrawnLine, to: InkTracer): void {
  points.forEach(([x, y], i) => {
    const next = points[i + 1];
    if (i === 0) to.moveTo(x, y);
    else if (sharp || !next) to.lineTo(x, y);
    else to.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2);
  });
}

/** The same as an SVG path. */
export function pathOfLine(line: DrawnLine): string {
  const words: string[] = [];
  const add = (name: string, ...values: number[]) =>
    void words.push(name + values.map((value) => value.toFixed(1)).join(' '));
  traceLine(line, {
    moveTo: (x, y) => add('M', x, y),
    lineTo: (x, y) => add('L', x, y),
    quadraticCurveTo: (...values) => add('Q', ...values),
    closePath: () => add('Z'),
  });
  return words.join('');
}

/** Chinese, Japanese and Korean letters, which are as wide as they are high. */
const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/g;
/** About as wide as a label is, for the server, which has no letters to measure. */
export function guessedWidth(text: string): number {
  const wide = text.match(WIDE)?.length ?? 0;
  return LABEL_SIZE * (wide + (text.length - wide) * 0.56);
}

/** The turquoise of the tutor on paper. */
export const DRAWN_ON_PAPER = '#017e99';

/** A line in thousandths of the width of what it is on, as ink is, for the server's pictures. */
export interface UnitLine extends DrawnLine {
  size: number;
}

const CROSS = 7;
/**
 * What a picture shows of a drawing: its lines, and a small cross where only words stand, which
 * nobody draws there. Labels are told in words.
 */
export function inUnits(laid: readonly LaidItem[], sheetWidth: number): UnitLine[] {
  const scale = INK_UNITS / sheetWidth;
  const lines = laid.flatMap(({ lines: own, bounds }): readonly DrawnLine[] => {
    if (own.length > 0) return own;
    const [x, y] = middleOf(bounds);
    return [
      {
        points: [
          [x - CROSS, y],
          [x + CROSS, y],
        ],
      },
      {
        points: [
          [x, y - CROSS],
          [x, y + CROSS],
        ],
      },
    ];
  });
  return lines.map(({ points, sharp }) => ({
    points: points.map(([x, y]): XY => [x * scale, y * scale]),
    ...(sharp ? { sharp } : {}),
    size: DRAWN_LINE * scale,
  }));
}
