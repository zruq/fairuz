import type { InkStroke } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { exactWidth, onArea, placeChapter, sidesOfInk, unitOf } from './chapter.ts';

/** Drawn in with text of 18 pixels, in a view 1000 pixels wide: a column in the middle of it. */
const layout = { size: 18, width: 1000 };
const column = { left: 122, right: 878 };
const at = (more: Partial<Parameters<typeof placeChapter>[0]> = {}) =>
  placeChapter({ layout, size: 18, view: 1000, column, ink: null, ...more });
/** Where a point of the document is in the view. */
const shown = ({ left, scale }: ReturnType<typeof at>, x: number) => left + x * scale;

describe('where a chapter that keeps its lines lies', () => {
  it('is where it was when the first stroke is drawn, wherever that is', () => {
    const nowhere = { left: 0, scale: 1 };
    expect(at()).toEqual(nowhere);
    for (const x of [0, 40, 500, 960, 1000]) {
      expect(at({ ink: { left: x, right: x } })).toEqual(nowhere);
    }
    // As wide as the view, and an odd number of pixels.
    const narrow = { layout: { size: 18, width: 501 }, view: 501, column: { left: 0, right: 501 } };
    expect(at({ ...narrow, ink: { left: 0, right: 501 } })).toEqual(nowhere);
  });

  it('does not get smaller for a view that is measured in whole pixels', () => {
    // 749 pixels of the screen at an interface size of 1.1.
    const column = { left: 0, right: 680.91 };
    for (const view of [680, 681]) {
      const place = at({ layout: { size: 18, width: 680.91 }, view, column });
      expect(place).toEqual({ left: 0, scale: 1 });
    }
  });

  it('is in the middle of a wider view, as large as it was', () => {
    const place = at({ view: 1400 });
    expect(place.scale).toBe(1);
    expect(shown(place, 500)).toBe(700);
  });

  it('grows with the text, as far as there is room for the column', () => {
    expect(at({ size: 20 }).scale).toBeCloseTo(20 / 18);
    expect(at({ size: 9 }).scale).toBe(0.5);
    const large = at({ size: 64 });
    expect(shown(large, column.left)).toBeCloseTo(0);
    expect(shown(large, column.right)).toBeCloseTo(1000);
  });

  it('gets smaller in a narrow view, for the column and not for the space beside it', () => {
    const place = at({ view: 600 });
    expect(place.scale).toBeCloseTo(600 / 756);
    expect(shown(place, column.left)).toBeCloseTo(0);
  });

  it('shows ink beside the column whole', () => {
    const ink = { left: 30, right: 300 };
    const place = at({ view: 600, ink });
    expect(shown(place, ink.left)).toBeCloseTo(0);
    expect(shown(place, column.right)).toBeCloseTo(600);
    // There is room for it, and only the middle has to give way.
    const roomy = at({ view: 800, ink });
    expect(roomy.scale).toBeCloseTo(800 / 848);
    const onLeft = at({ view: 900, ink: { left: 0, right: 300 } });
    expect(shown(onLeft, 0)).toBeGreaterThanOrEqual(0);
    expect(shown(onLeft, column.right)).toBeLessThanOrEqual(900.001);
  });

  it('does not move for a stroke drawn at the edge of a view of another size', () => {
    for (const view of [640, 1000, 1500]) {
      const before = at({ view });
      const edges = [0, view].map((x) => (x - before.left) / before.scale);
      const after = at({ view, ink: { left: edges[0]!, right: edges[1]! } });
      expect(after.scale).toBeCloseTo(before.scale, 6);
      expect(after.left).toBeCloseTo(before.left, 6);
    }
  });
});

it('has as many pixels of the screen when its width is set again', () => {
  for (const [width, density] of [
    [749, 1],
    [676.36358642578, 1.100000023841858],
    [1091.25, 0.800000011920929],
  ] as const) {
    // Cut to a 64th, as a browser does.
    const pixels = Math.floor(exactWidth(width, density) * density * 64) / 64;
    expect(pixels).toBe(Math.round(width * density));
  }
});

const stroke = (points: InkStroke['points'], on: InkStroke['on']): InkStroke => ({
  id: 'a',
  pageNum: 1,
  on,
  kind: 'free',
  color: 'blue',
  size: 4,
  felt: false,
  points,
  createdAt: '2026-12-26T00:00:00.000Z',
});

describe('a stroke on a picture', () => {
  const picture = { x: 100, y: 5000, width: 400, height: 200 };
  const unit = unitOf({ size: 18 });
  const of = (...points: Array<[number, number]>) =>
    stroke(
      points.map(([x, y]) => [x / unit, y / unit, 0.5]),
      null,
    );

  it('is in shares of its width, as thick as it looks', () => {
    const on = onArea(of([100, 5000], [300, 5100], [500, 5200]), unit, picture)!;
    expect(on.points.map(([x, y]) => [x, y])).toEqual([
      [0, 0],
      [0.5, 0.25],
      [1, 0.5],
    ]);
    expect((on.size / 1000) * picture.width).toBeCloseTo((4 / 1000) * unit);
  });

  it('is not when any of it is beside the picture', () => {
    expect(onArea(of([300, 5100], [502, 5100]), unit, picture)).toBeNull();
    expect(onArea(of([300, 4998]), unit, picture)).toBeNull();
  });
});

it('knows how far ink goes to the sides, without that on pictures', () => {
  const chapter = {
    in: 'chapter',
    part: 0,
    layout: {
      size: 18,
      font: 'book',
      spacing: 'normal',
      ratio: 1,
      width: 900,
      windowHeight: 700,
      density: 1,
    },
    start: 0,
    end: 1,
    near: null,
  } as const;
  const wide = stroke(
    [
      [-0.1, 3, 0.5],
      [0.7, 3, 0.5],
    ],
    chapter,
  );
  const onPicture = stroke([[1, 0.2, 0.5]], { in: 'picture', part: 0, picture: 0 });
  const sides = sidesOfInk([onPicture, wide], 1000)!;
  expect([sides.left, sides.right].map(Math.round)).toEqual([-100, 700]);
  expect(sidesOfInk([onPicture], 1000)).toBeNull();
});
