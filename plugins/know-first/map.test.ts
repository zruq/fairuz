import { describe, expect, it } from 'vite-plus/test';
import { drawMap, MAP_WIDTH, middleLongitude } from './map-frame';
import { labelSides } from './place-labels';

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

describe('where the names stand', () => {
  const frame = { width: 260, height: 200 };

  it('is on the right, unless that is off the map', () => {
    expect(
      labelSides(
        [
          { x: 50, y: 50, name: 'Milan' },
          { x: 245, y: 150, name: 'Naples' },
        ],
        frame,
      ),
    ).toEqual(['right', 'left']);
  });

  it('keeps clear of other names and points', () => {
    const [first, second] = labelSides(
      [
        { x: 100, y: 100, name: 'Florence' },
        { x: 122, y: 100, name: 'Arezzo' },
      ],
      frame,
    );
    expect(first).not.toBe('right');
    expect(second).toBe('right');
  });
});
