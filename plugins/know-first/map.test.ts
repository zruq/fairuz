import { describe, expect, it } from 'vite-plus/test';
import { drawLargeMap, drawMap, MAP_WIDTH, middleLongitude } from './map-frame';
import { closer, moved, placed, showing, WHOLE } from './map-zoom';
import { placeNames } from './place-labels';

const at = (lat: number, lon: number) => ({ lat, lon });
const ITALY = [
  at(45.46, 9.19),
  at(45.44, 12.33),
  at(43.77, 11.25),
  at(41.9, 12.48),
  at(40.85, 14.25),
];

describe('the map of some places', () => {
  it('has them all in view, north above south and east right of west', () => {
    const { height, coast, points } = drawMap(ITALY);
    const [milan, venice, , rome, naples] = points;
    for (const { x, y } of points) {
      expect(x).toBeGreaterThan(20);
      expect(x).toBeLessThan(MAP_WIDTH - 20);
      expect(y).toBeGreaterThan(20);
      expect(y).toBeLessThan(height - 20);
    }
    expect(milan!.x).toBeLessThan(venice!.x);
    expect(rome!.y).toBeLessThan(naples!.y);
    expect(coast.length).toBeGreaterThan(500);
  });

  it('shows the coast around a single place', () => {
    const { height, coast, points } = drawMap([at(53.35, -6.26)]);
    expect(points[0]!.x).toBeCloseTo(MAP_WIDTH / 2, 0);
    // The map gets larger toward the pole, so its middle is a little higher up.
    expect(Math.abs(points[0]!.y - height / 2)).toBeLessThan(6);
    expect(coast).not.toBe('');
  });

  it('keeps places together that lie on both sides of the date line', () => {
    expect(Math.abs(middleLongitude([at(0, 178), at(0, -178)]))).toBeCloseTo(180);
    const { points } = drawMap([at(-17.7, 178), at(-13.8, -171.8)]);
    expect(points[0]!.x).toBeLessThan(points[1]!.x);
  });

  it('shows the world as people know it, unless that ends beside a place', () => {
    const [newYork, tokyo, sydney, london] = drawMap([
      at(40.7, -74),
      at(35.7, 139.7),
      at(-33.9, 151.2),
      at(51.5, 0),
    ]).points;
    expect(newYork!.x).toBeLessThan(london!.x);
    expect(london!.x).toBeLessThan(tokyo!.x);
    expect(tokyo!.x).toBeLessThan(sydney!.x);
    const [auckland, honolulu, lima] = drawMap([
      at(-36.8, 174.8),
      at(21.3, -157.9),
      at(-12, -77),
    ]).points;
    expect(auckland!.x).toBeLessThan(honolulu!.x);
    expect(honolulu!.x).toBeLessThan(lima!.x);
  });

  it('holds the whole world', () => {
    const { points, height } = drawMap([
      at(40.7, -74),
      at(35.7, 139.7),
      at(-33.9, 151.2),
      at(51.5, 0),
    ]);
    for (const { x, y } of points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(MAP_WIDTH);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(height);
    }
  });
});

/** What Ibn Khaldun saw of the world: some of it lies close together, and some far away. */
const MAGHREB = [
  { ...at(36.8, 10.18), name: 'تونس' },
  { ...at(34.03, -5), name: 'فاس' },
  { ...at(37.18, -3.6), name: 'غرناطة' },
  { ...at(37.39, -5.98), name: 'إشبيلية' },
  { ...at(35.2, 1.2), name: 'قلعة ابن سلامة' },
  { ...at(30.04, 31.24), name: 'القاهرة' },
  { ...at(33.51, 36.29), name: 'دمشق' },
];
const named = (points: readonly { x: number; y: number }[]) =>
  points.map((point, i) => ({ ...point, name: MAGHREB[i]!.name }));

describe('where the names stand', () => {
  const frame = { width: 260, height: 200 };

  it('is on the right, unless that is off the map', () => {
    const names = placeNames(
      [
        { x: 50, y: 50, name: 'Milan' },
        { x: 245, y: 150, name: 'Naples' },
      ],
      frame,
    );
    expect(names.map(({ side }) => side)).toEqual(['right', 'left']);
  });

  it('keeps clear of other names and points', () => {
    const names = placeNames(
      [
        { x: 100, y: 100, name: 'Florence' },
        { x: 122, y: 100, name: 'Arezzo' },
      ],
      frame,
    );
    expect(names[0]!.side).not.toBe('right');
    expect(names[1]!.side).toBe('right');
    expect(names.some(({ isCrowded }) => isCrowded)).toBe(false);
  });

  it('keeps clear of what else is on the map', () => {
    const place = [{ x: 100, y: 100, name: 'Rome' }];
    const [name] = placeNames(place, frame, {
      taken: [{ left: 110, top: 80, right: 150, bottom: 120 }],
    });
    expect(name!.side).toBe('left');
  });

  it('leaves out those that would cover others, until there is room for them', () => {
    const small = drawMap(MAGHREB);
    const onSmall = placeNames(named(small.points), small);
    expect(onSmall.some(({ isCrowded }) => isCrowded)).toBe(true);
    expect(onSmall[0]!.isCrowded).toBe(false);
    // The one that is told about is named, whatever has to go for it.
    const hidden = onSmall.findIndex(({ isCrowded }) => isCrowded);
    const told = placeNames(named(small.points), small, { first: hidden });
    expect(told[hidden]!.isCrowded).toBe(false);

    const large = drawLargeMap(MAGHREB, { width: 1000, height: 600 });
    const onLarge = placeNames(named(large.points), large, { scale: 1.15 });
    expect(onLarge.some(({ isCrowded }) => isCrowded)).toBe(false);
  });
});

describe('coming closer', () => {
  const frame = { width: 1000, height: 600 };

  it('has all places in a frame of any shape', () => {
    for (const size of [frame, { width: 340, height: 500 }]) {
      for (const { x, y } of drawLargeMap(MAGHREB, size).points) {
        expect(x).toBeGreaterThan(40);
        expect(x).toBeLessThan(size.width - 40);
        expect(y).toBeGreaterThan(40);
        expect(y).toBeLessThan(size.height - 40);
      }
    }
  });

  it('goes further on a map of the world than on one of a town', () => {
    const world = drawLargeMap([at(40.7, -74), at(35.7, 139.7), at(-33.9, 151.2)], frame);
    const town = drawLargeMap([at(53.35, -6.26)], frame);
    expect(world.most).toBeGreaterThan(20);
    expect(town.most).toBeLessThan(10);
  });

  it('leaves what is under the pointer where it is', () => {
    const pointer = { x: 300, y: 200 };
    const once = closer(WHOLE, 2, pointer, frame, 8);
    expect(once.zoom).toBe(2);
    expect(placed(once, pointer)).toEqual(pointer);
    // That point of the map, and not the one that is at these numbers.
    const other = { x: 700, y: 500 };
    const under = { x: (other.x - once.x) / 2, y: (other.y - once.y) / 2 };
    const twice = closer(once, 1.5, other, frame, 8);
    expect(placed(twice, under).x).toBeCloseTo(other.x);
    expect(placed(twice, under).y).toBeCloseTo(other.y);
  });

  it('shows nothing beyond the map, and stops at both ends', () => {
    const close = closer(WHOLE, 100, { x: 0, y: 0 }, frame, 8);
    expect(close).toEqual({ zoom: 8, x: 0, y: 0 });
    expect(moved(close, { x: 50, y: 50 }, frame)).toEqual(close);
    expect(moved(close, { x: -9999, y: -9999 }, frame)).toEqual({ zoom: 8, x: -7000, y: -4200 });
    expect(closer(close, 0.01, { x: 500, y: 300 }, frame, 8)).toEqual(WHOLE);
  });

  it('goes to a place only when that is out of the frame', () => {
    const close = closer(WHOLE, 4, { x: 0, y: 0 }, frame, 8);
    expect(showing(close, { x: 100, y: 100 }, frame)).toBe(close);
    expect(placed(showing(close, { x: 500, y: 300 }, frame), { x: 500, y: 300 })).toEqual({
      x: 500,
      y: 300,
    });
  });
});
