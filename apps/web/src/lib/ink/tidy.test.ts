import type { InkPoint, InkStroke } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { touches } from './draw.ts';
import { pullEnd, tidy, type Tidied } from './tidy.ts';

const ASPECT = 1.4;
/** A path through these places, in shares of the width, as a hand that trembles makes it. */
function hand(places: Array<[number, number]>, aspect = ASPECT, tremble = 0.0012): InkPoint[] {
  const points: InkPoint[] = [];
  places.slice(1).forEach(([toX, toY], i) => {
    const [fromX, fromY] = places[i]!;
    for (let step = 0; step < 16; step++) {
      const at = points.length;
      const x = fromX + ((toX - fromX) * step) / 15 + Math.sin(at * 1.7) * tremble;
      const y = fromY + ((toY - fromY) * step) / 15 + Math.sin(at * 2.3 + 1) * tremble;
      points.push([x, y / aspect, 0.5]);
    }
  });
  return points;
}
const ring = (width: number, height: number): Array<[number, number]> =>
  Array.from({ length: 24 }, (_, i) => {
    const turn = -1 + (i / 23) * 2.04 * Math.PI;
    return [0.5 + (width / 2) * Math.cos(turn), 0.5 + (height / 2) * Math.sin(turn)];
  });
/** Of a shape, in shares of the width. */
const extent = ({ points }: Tidied, aspect = ASPECT) => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y * aspect)];
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] as const;
};

describe('tidying a stroke', () => {
  it.each<[string, Array<[number, number]>]>([
    [
      'line',
      [
        [0.2, 0.3],
        [0.6, 0.5],
      ],
    ],
    [
      'arrow',
      [
        [0.2, 0.3],
        [0.6, 0.5],
        [0.565, 0.505],
        [0.6, 0.5],
        [0.585, 0.465],
      ],
    ],
    ['round', ring(0.3, 0.2)],
    [
      'box',
      [
        [0.2, 0.2],
        [0.6, 0.2],
        [0.6, 0.4],
        [0.2, 0.4],
        [0.2, 0.205],
      ],
    ],
  ])('knows a %s', (kind, places) => {
    expect(tidy(hand(places), 4.2, ASPECT)?.kind).toBe(kind);
  });

  it.each<[string, Array<[number, number]>]>([
    [
      'a w',
      [
        [0.2, 0.2],
        [0.215, 0.24],
        [0.23, 0.21],
        [0.245, 0.24],
        [0.26, 0.2],
      ],
    ],
    [
      'an S',
      [
        [0.25, 0.2],
        [0.22, 0.19],
        [0.205, 0.21],
        [0.245, 0.235],
        [0.235, 0.26],
        [0.2, 0.255],
      ],
    ],
    [
      'a tick',
      [
        [0.2, 0.2],
        [0.212, 0.216],
        [0.24, 0.175],
      ],
    ],
    [
      'a word',
      [
        [0.2, 0.2],
        [0.21, 0.17],
        [0.22, 0.2],
        [0.24, 0.18],
        [0.25, 0.2],
        [0.27, 0.18],
        [0.3, 0.2],
      ],
    ],
  ])('leaves %s alone', (_, places) => {
    expect(tidy(hand(places), 4.2, ASPECT)).toBeNull();
  });

  it('makes a nearly level line level, and leaves a slanted one', () => {
    const slope = (rise: number) => {
      const { points } = tidy(
        hand(
          [
            [0.2, 0.3],
            [0.6, 0.3 + rise],
          ],
          ASPECT,
          0,
        ),
        4.2,
        ASPECT,
      )!;
      return points[1]![1] - points[0]![1];
    };
    expect(slope(0.4 * Math.tan(Math.PI / 60))).toBe(0);
    expect(slope(0.4 * Math.tan(Math.PI / 18))).toBeGreaterThan(0.03);
  });

  it('makes a nearly round ring a circle, also on a wide page', () => {
    for (const aspect of [1.4, 0.5625]) {
      const places = ring(0.2, 0.185).map(([x, y]): [number, number] => [x, y - 0.25]);
      const [width, height] = extent(tidy(hand(places, aspect), 4.2, aspect)!, aspect);
      expect(width).toBeCloseTo(height, 3);
    }
  });

  it('ends at the edge of the paper', () => {
    // Higher than wide, so the circle made of it is wider and would go past the side.
    const places = ring(0.3, 0.33).map(([x, y]): [number, number] => [x + 0.35, y]);
    const cut = hand(places).map(([x, y, p]): InkPoint => [Math.min(1, x), y, p]);
    const { points } = tidy(cut, 4.2, ASPECT)!;
    expect(Math.max(...points.map(([x]) => x))).toBe(1);
    for (const [x, y] of points) {
      expect(x >= 0 && x <= 1 && y >= 0 && y <= 1).toBe(true);
    }
  });

  it('lets the end of a line and an arrow follow the hand, and nothing else', () => {
    const line = tidy(
      hand([
        [0.2, 0.3],
        [0.6, 0.5],
      ]),
      4.2,
      ASPECT,
    )!;
    expect(pullEnd(line, [0.7, 0.6, 0.5], 4.2, ASPECT).points.at(-1)).toEqual([0.7, 0.6, 0.5]);
    const box = tidy(
      hand([
        [0.2, 0.2],
        [0.6, 0.2],
        [0.6, 0.4],
        [0.2, 0.4],
        [0.2, 0.205],
      ]),
      4.2,
      ASPECT,
    )!;
    expect(pullEnd(box, [0.9, 0.9, 0.5], 4.2, ASPECT)).toEqual(box);
  });
});

it('touches a stroke where its line is, not only at its points', () => {
  const line: InkStroke = {
    id: 'a',
    on: null,
    pageNum: 1,
    kind: 'line',
    color: 'red',
    size: 4,
    felt: false,
    points: [
      [0.1, 0.5, 0.5],
      [0.9, 0.5, 0.5],
    ],
    createdAt: '2026-12-26T00:00:00.000Z',
  };
  // 10 units around, and half the thickness: 12 units are 0.012 of the width.
  expect(touches(line, { x: 0.5, y: 0.5 + 0.011 / 1.4 }, 10, 1.4)).toBe(true);
  expect(touches(line, { x: 0.5, y: 0.5 + 0.013 / 1.4 }, 10, 1.4)).toBe(false);
  expect(touches(line, { x: 0.95, y: 0.5 }, 10, 1.4)).toBe(false);
});
