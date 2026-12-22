import { type Reaction, REACTIONS } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { MARK_CUTS } from '../mark-cuts.ts';
import { type Frame, frameOf, MAX_BITS } from './frame.ts';
import { ACTS } from './poses.ts';

const CUTS = ['display', 'text'] as const;

type Point = [x: number, y: number];

const pointsOf = (path: string): Point[] =>
  path
    .slice(1, -1)
    .split('L')
    .map((point) => point.split(' ').map(Number) as Point);

const farthest = (from: readonly Point[], to: readonly Point[]) =>
  Math.max(...from.map(([x, y]) => Math.min(...to.map(([a, b]) => Math.hypot(x - a, y - b)))));

/** Reactions may turn the nuqta by a quarter: it looks the same, with other corners first. */
function expectLogo(frame: Frame, rest: Frame) {
  expect(farthest(pointsOf(frame.arc), pointsOf(rest.arc))).toBeLessThan(0.2);
  expect(farthest(pointsOf(rest.nuqta), pointsOf(frame.nuqta))).toBeLessThan(0.2);
  expect(frame.bits).toEqual([]);
}

describe.each(CUTS)('the mark in its %s cut', (cut) => {
  const rest = frameOf(null, 0, cut);

  it('is the logo at rest', () => {
    const nuqta = MARK_CUTS[cut].nuqta.split(' ').map((point) => point.split(',').map(Number));
    expect(farthest(nuqta as Point[], pointsOf(rest.nuqta))).toBeLessThan(0.02);
    // Where the curves of the logo start and end: its four corners, and the top of both edges.
    const arc = [...MARK_CUTS[cut].arc.matchAll(/([\d.]+) ([\d.]+)(?=[CLZHV])/g)].map(
      ([, x, y]) => [Number(x), Number(y)] as Point,
    );
    expect(arc.length).toBeGreaterThan(5);
    expect(farthest(arc, pointsOf(rest.arc))).toBeLessThan(0.2);
  });

  it.each(REACTIONS)('starts and ends %s as the logo', (reaction) => {
    const { ms } = ACTS[reaction];
    for (const isRtl of [false, true]) {
      expectLogo(frameOf(reaction, 0, cut, isRtl), rest);
      expectLogo(frameOf(reaction, ms, cut, isRtl), rest);
    }
  });

  it.each(REACTIONS)('draws %s at every moment', (reaction) => {
    const { ms, peak } = ACTS[reaction];
    for (let t = 0; t < ms; t += 40) {
      const { arc, nuqta, bits } = frameOf(reaction, t, cut);
      const all = [arc, nuqta, ...bits.map(({ path }) => path)].flatMap(pointsOf).flat();
      expect(all.every(Number.isFinite)).toBe(true);
      expect(bits.length).toBeLessThanOrEqual(MAX_BITS);
    }
    const still = frameOf(reaction, peak, cut);
    expect(still.arc + still.nuqta).not.toBe(rest.arc + rest.nuqta);
  });
});

/** Every number a pose is made of, by name. */
function numbersIn(reaction: Reaction, t: number, isRtl: boolean) {
  const { arc = {}, nuqta = {}, whole = {} } = ACTS[reaction].pose(t, isRtl);
  return Object.entries({ arc, nuqta, whole }).flatMap(([part, how]) =>
    Object.entries(how).flatMap(([name, value]) =>
      typeof value === 'number' ? [{ name: `${part}.${name}`, value }] : [],
    ),
  );
}

it.each(REACTIONS)('never snaps in %s', (reaction) => {
  // Meant to: the nuqta bursts, and another one falls back in.
  const sudden = reaction === 'celebrate' ? 'nuqta.size' : null;
  for (const isRtl of [false, true]) {
    let before = numbersIn(reaction, 0, isRtl);
    for (let t = 1; t <= ACTS[reaction].ms; t += 1) {
      const now = numbersIn(reaction, t, isRtl);
      const snaps = now.filter(({ name, value }, i) => {
        const most = name.endsWith('.turn') ? 3 : 0.15;
        return name !== sudden && Math.abs(value - before[i]!.value) > most;
      });
      expect(snaps, `at ${t} ms`).toEqual([]);
      before = now;
    }
  }
});

it('opens the question mark of Arabic the other way', () => {
  const middle = (isRtl: boolean) => {
    const points = pointsOf(frameOf('puzzled', ACTS.puzzled.peak, 'display', isRtl).arc);
    return points.reduce((sum, [x]) => sum + x, 0) / points.length;
  };
  expect(middle(false) - 12).toBeCloseTo(12 - middle(true), 1);
  expect(Math.abs(middle(false) - 12)).toBeGreaterThan(0.5);
});
