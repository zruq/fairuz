import { describe, expect, it } from 'vite-plus/test';
import {
  PLACEMENT_GAP,
  type PlacedElement,
  edgePoint,
  groupAll,
  placeDrawing,
  placementOffset,
  routeBoundArrows,
  sceneBounds,
  translate,
} from './placement';

function box(id: string, x: number, y: number, width = 100, height = 50, type = 'rectangle') {
  return { id, type, x, y, width, height } satisfies PlacedElement;
}

function overlaps(a: PlacedElement[], b: PlacedElement[]): boolean {
  const ba = sceneBounds(a);
  const bb = sceneBounds(b);
  if (!ba || !bb) return false;
  return ba.minX < bb.maxX && bb.minX < ba.maxX && ba.minY < bb.maxY && bb.minY < ba.maxY;
}

describe('whiteboard placement', () => {
  it('finds where a ray leaves rectangles, ellipses and diamonds', () => {
    const rect = box('r', 0, 0, 100, 50);
    expect(edgePoint(rect, { x: 500, y: 25 }, 0)).toEqual({ x: 100, y: 25 });
    const ellipse = box('e', 0, 0, 100, 100, 'ellipse');
    const p = edgePoint(ellipse, { x: 50 + 300, y: 50 + 300 }, 0);
    expect(Math.hypot(p.x - 50, p.y - 50)).toBeCloseTo(50);
    const diamond = box('d', 0, 0, 100, 100, 'diamond');
    expect(edgePoint(diamond, { x: 50, y: -400 }, 0)).toEqual({ x: 50, y: 0 });
  });

  it('routes bound arrows edge to edge and re-centres their label', () => {
    const elements: PlacedElement[] = [
      box('a', 0, 0),
      box('b', 300, 0),
      {
        id: 'arrow',
        type: 'arrow',
        x: 0,
        y: 0,
        width: 100,
        height: 0,
        points: [
          [0, 0],
          [100, 0],
        ],
        startBinding: { elementId: 'a' },
        endBinding: { elementId: 'b' },
      },
      { id: 'label', type: 'text', x: 0, y: 0, width: 40, height: 20, containerId: 'arrow' },
      { id: 'free', type: 'arrow', x: 5, y: 5, width: 10, height: 10 },
    ];
    const routed = routeBoundArrows(elements);
    const arrow = routed.find((el) => el.id === 'arrow')!;
    expect(arrow.x).toBeCloseTo(106);
    expect(arrow.y).toBeCloseTo(25);
    expect(arrow.points?.[1]?.[0]).toBeCloseTo(188);
    const label = routed.find((el) => el.id === 'label')!;
    expect(label.x + label.width / 2).toBeCloseTo(200);
    expect(label.y + label.height / 2).toBeCloseTo(25);
    // Shapes and unbound arrows keep their place.
    expect(routed[0]).toBe(elements[0]);
    expect(routed.find((el) => el.id === 'free')).toBe(elements[4]);
  });

  it('places a drawing beside existing work without overlap', () => {
    const existing = [box('mine', 0, 0, 400, 300)];
    const added = [box('t1', 0, 0, 200, 100), box('t2', 0, 150, 200, 100)];
    const wide = placementOffset(existing, added, 16 / 9);
    const right = translate(added, wide.dx, wide.dy);
    expect(overlaps(existing, right)).toBe(false);
    expect(sceneBounds(right)!.minX).toBe(400 + PLACEMENT_GAP);
    expect(sceneBounds(right)!.minY).toBe(0);

    const tall = placementOffset(existing, added, 0.5);
    const below = translate(added, tall.dx, tall.dy);
    expect(overlaps(existing, below)).toBe(false);
    expect(sceneBounds(below)!.minY).toBe(300 + PLACEMENT_GAP);
  });

  it('centres a drawing on an empty board and ignores deleted elements', () => {
    const offset = placementOffset(
      [{ ...box('gone', 0, 0, 1000, 1000), isDeleted: true }],
      [box('t', 0, 0, 100, 100)],
    );
    expect(offset).toEqual({ dx: -50, dy: -50 });
  });

  it('puts a drawing where the one it replaces was, unless it covers something there', () => {
    const old = [box('old', 100, 100, 200, 100)];
    const near = box('mine', 340, 100, 100, 100);
    const onIt = box('remark', 150, 120, 40, 20);
    const place = (width: number) =>
      sceneBounds(placeDrawing([box('new', 0, 0, width, 100)], [near, onIt], old));
    expect(place(220)).toMatchObject({ minX: 100, minY: 100 });
    // Wider than the space there is: beside everything else.
    expect(place(300)).toMatchObject({ minY: 200 + PLACEMENT_GAP });
  });

  it('groups the drawing as the outermost group', () => {
    const elements: PlacedElement[] = [{ ...box('a', 0, 0), groupIds: ['inner'] }, box('b', 0, 0)];
    const grouped = groupAll(elements, 'g');
    expect(grouped.map((el) => el.groupIds)).toEqual([['inner', 'g'], ['g']]);
  });
});
