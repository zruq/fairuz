export interface Point {
  x: number;
  y: number;
}

export type LabelSide = 'right' | 'left' | 'above' | 'below';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** On the small map. */
const LETTER = 7.2;
const HEIGHT = 20;
/** From the point to its name. */
const GAP = 9;
const DOT = 5;
/** So near the edge of the map no name goes. */
const EDGE = 4;

const SIDES: readonly LabelSide[] = ['right', 'left', 'below', 'above'];

function boxAt({ x, y }: Point, name: string, side: LabelSide, scale: number): Box {
  const width = (Array.from(name).length * LETTER + 6) * scale;
  const height = HEIGHT * scale;
  const [left, top] = {
    right: [x + GAP, y - height / 2],
    left: [x - GAP - width, y - height / 2],
    below: [x - width / 2, y + GAP],
    above: [x - width / 2, y - GAP - height],
  }[side] as [number, number];
  return { left, top, right: left + width, bottom: top + height };
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

const covered = (box: Box, others: readonly Box[]): number =>
  others.reduce((sum, other) => sum + overlap(box, other), 0);

/** How often all of them are looked at again, now that the others stand elsewhere. */
const ROUNDS = 6;
/** The width of a name is a guess, so a little of this is none. */
const LITTLE = 30;

export interface NamedPlace {
  /** On which side of the point its name stands. */
  side: LabelSide;
  /** There is no room for the name: it would cover another one, or a point. */
  isCrowded: boolean;
}

/** Where the names stand, so that they cover neither each other nor points. */
export function placeNames(
  places: ReadonlyArray<Point & { name: string }>,
  frame: { width: number; height: number },
  {
    taken = [],
    first = null,
    scale = 1,
  }: {
    /** What else stands on the map. */
    taken?: readonly Box[];
    /** The one whose name is there whatever others have to go for it. */
    first?: number | null;
    /** How much larger the names are than on the small map. */
    scale?: number;
  } = {},
): NamedPlace[] {
  const dots = places.map(({ x, y }) => ({
    left: x - DOT,
    top: y - DOT,
    right: x + DOT,
    bottom: y + DOT,
  }));
  const besides = <T>(all: readonly T[], i: number) => all.filter((_, n) => n !== i);
  const names: { side: LabelSide; box: Box }[] = [];
  const best = (i: number) => {
    const place = places[i]!;
    const others = [...besides(names, i).map(({ box }) => box), ...besides(dots, i), ...taken];
    let least: { side: LabelSide; box: Box; cost: number } | null = null;
    for (const side of SIDES) {
      const box = boxAt(place, place.name, side, scale);
      const inside = {
        left: Math.max(EDGE, box.left),
        top: Math.max(EDGE, box.top),
        right: Math.min(frame.width - EDGE, box.right),
        bottom: Math.min(frame.height - EDGE, box.bottom),
      };
      const isOut = overlap(box, inside) < (box.right - box.left) * (box.bottom - box.top) - 1;
      const cost = (isOut ? 10_000 : 0) + covered(box, others);
      if (!least || cost < least.cost) least = { side, box, cost };
    }
    return least!;
  };
  for (const i of places.keys()) names.push(best(i));
  for (let round = 0; round < ROUNDS; round++) {
    let hasChanged = false;
    for (const i of places.keys()) {
      const next = best(i);
      hasChanged ||= next.side !== names[i]!.side;
      names[i] = next;
    }
    if (!hasChanged) break;
  }
  const kept: Box[] = first === null ? [] : [names[first]!.box];
  return names.map(({ side, box }, i) => {
    if (i === first) return { side, isCrowded: false };
    const isCrowded = covered(box, [...kept, ...besides(dots, i)]) > LITTLE;
    if (!isCrowded) kept.push(box);
    return { side, isCrowded };
  });
}
