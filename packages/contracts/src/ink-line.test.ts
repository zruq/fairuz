import { describe, expect, it } from 'vite-plus/test';
import { inkCorners, inkOutline, isInkOver, traceInk } from './ink-line.ts';
import { type InkPoint, type InkStroke, InkStrokeSchema } from './ink.ts';

const stroke = (points: InkPoint[], more: Partial<InkStroke> = {}): InkStroke => ({
  id: 's',
  pageNum: 1,
  on: null,
  kind: 'free',
  color: 'blue',
  size: 4.2,
  felt: false,
  points,
  createdAt: '2026-12-26T00:00:00.000Z',
  ...more,
});
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

describe('the line of a stroke', () => {
  it('is as thick on a wide page as on a tall one', () => {
    const across = Array.from({ length: 40 }, (_, i): InkPoint => [0.2 + i / 100, 0.5, 0.5]);
    const thickness = (aspect: number) =>
      spread(inkOutline(stroke(across, { felt: true }), aspect).map(([, y]) => y));
    expect(thickness(0.5625)).toBeCloseTo(thickness(1.414), 1);
    expect(thickness(1.414)).toBeGreaterThan(3);
    expect(thickness(1.414)).toBeLessThan(5.5);
  });

  it('follows the pressure of a pen, and not that of a mouse', () => {
    const across = (p: number) =>
      Array.from({ length: 40 }, (_, i): InkPoint => [0.2 + i / 100, 0.5, p]);
    const thickness = (p: number, felt: boolean) =>
      spread(inkOutline(stroke(across(p), { felt }), 1.4).map(([, y]) => y));
    expect(thickness(0.9, true)).toBeGreaterThan(thickness(0.1, true) * 1.5);
    expect(thickness(0.9, false)).toBeCloseTo(thickness(0.1, false), 5);
  });

  it('is a dot for a press that did not move', () => {
    const dot = inkOutline(stroke([[0.5, 0.5, 0.5]]), 1.4);
    expect(dot.length).toBeGreaterThan(6);
    expect(spread(dot.map(([x]) => x))).toBeGreaterThan(2);
  });

  it('has what was tidied by its corners', () => {
    const line = stroke(
      [
        [0.1, 0.5, 0.5],
        [0.9, 0.25, 0.5],
      ],
      { kind: 'line' },
    );
    expect(inkCorners(line, 2)).toEqual([
      [100, 1000],
      [900, 500],
    ]);
  });
});

describe('ink over a place', () => {
  const line = stroke(
    [
      [0.1, 0.5, 0.5],
      [0.9, 0.5, 0.5],
    ],
    { kind: 'line' },
  );

  it('is there when its line crosses the place, though no point is in it', () => {
    expect(isInkOver(line, { x: 0.4, y: 0.45, width: 0.1, height: 0.1 }, 1.4)).toBe(true);
    expect(isInkOver(line, { x: 0.4, y: 0.6, width: 0.1, height: 0.1 }, 1.4)).toBe(false);
  });

  it('is there for a line drawn right under the words', () => {
    // Half its thickness is 2.1 units, which is 0.0015 of a page 1.4 times as high as wide.
    expect(isInkOver(line, { x: 0.4, y: 0.4, width: 0.1, height: 0.099 }, 1.4)).toBe(true);
    expect(isInkOver(line, { x: 0.4, y: 0.4, width: 0.1, height: 0.096 }, 1.4)).toBe(false);
  });

  it('is there for a dot', () => {
    const dot = stroke([[0.45, 0.5, 0.5]]);
    expect(isInkOver(dot, { x: 0.4, y: 0.45, width: 0.1, height: 0.1 }, 1.4)).toBe(true);
  });
});

describe('a stroke that is saved', () => {
  it('is refused off the page, without points, and in an ink there is not', () => {
    const good = stroke([[0, 0, 0]]);
    expect(InkStrokeSchema.safeParse(good).success).toBe(true);
    for (const bad of [
      { points: [[1.2, 0, 0.5]] },
      { points: [] },
      { color: 'turquoise' },
      { size: 0 },
      { size: 400 },
      { pageNum: 0 },
    ]) {
      expect(InkStrokeSchema.safeParse({ ...good, ...bad }).success).toBe(false);
    }
  });
});

describe('drawing a stroke', () => {
  const traced = (more: Partial<InkStroke>) => {
    const calls: string[] = [];
    const note =
      (name: string) =>
      (...values: number[]) =>
        void calls.push([name, ...values].join(' '));
    const how = traceInk(
      stroke(
        [
          [0.1, 0.5, 0.5],
          [0.9, 0.5, 0.5],
        ],
        more,
      ),
      1,
      {
        moveTo: note('M'),
        lineTo: note('L'),
        quadraticCurveTo: note('Q'),
        closePath: note('Z'),
      },
    );
    return { how, calls };
  };

  it('fills what was drawn freely, and draws a line along what was tidied', () => {
    expect(traced({ kind: 'line' })).toEqual({ how: 'stroke', calls: ['M 100 500', 'L 900 500'] });
    const { how, calls } = traced({ kind: 'free' });
    expect(how).toBe('fill');
    expect([calls[0]![0], calls[1]![0], calls.at(-1)]).toEqual(['M', 'Q', 'Z']);
  });
});
