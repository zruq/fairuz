export interface Point {
  x: number;
  y: number;
}

export type LabelSide = 'right' | 'left' | 'above' | 'below';

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const LETTER = 7.2;
const HEIGHT = 20;
/** From the point to its name. */
const GAP = 8;
const DOT = 5;

const SIDES: readonly LabelSide[] = ['right', 'left', 'below', 'above'];

function boxAt({ x, y }: Point, name: string, side: LabelSide): Box {
  const width = Array.from(name).length * LETTER + 6;
  const [left, top] = {
    right: [x + GAP, y - HEIGHT / 2],
    left: [x - GAP - width, y - HEIGHT / 2],
    below: [x - width / 2, y + GAP],
    above: [x - width / 2, y - GAP - HEIGHT],
  }[side] as [number, number];
  return { left, top, right: left + width, bottom: top + HEIGHT };
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** On which side of each point its name stands, so that names cover neither each other nor points. */
export function labelSides(
  places: ReadonlyArray<Point & { name: string }>,
  frame: { width: number; height: number },
): LabelSide[] {
  const dots = places.map(({ x, y }) => ({
    left: x - DOT,
    top: y - DOT,
    right: x + DOT,
    bottom: y + DOT,
  }));
  const taken: Box[] = [];
  return places.map((place, i) => {
    let best: { side: LabelSide; box: Box; cost: number } | null = null;
    for (const side of SIDES) {
      const box = boxAt(place, place.name, side);
      const inside = {
        left: Math.max(0, box.left),
        top: Math.max(0, box.top),
        right: Math.min(frame.width, box.right),
        bottom: Math.min(frame.height, box.bottom),
      };
      const isOut = overlap(box, inside) < (box.right - box.left) * HEIGHT - 1;
      const cost =
        (isOut ? 10_000 : 0) +
        taken.reduce((sum, other) => sum + overlap(box, other), 0) +
        dots.reduce((sum, dot, n) => sum + (n === i ? 0 : overlap(box, dot)), 0);
      if (!best || cost < best.cost) best = { side, box, cost };
    }
    taken.push(best!.box);
    return best!.side;
  });
}
