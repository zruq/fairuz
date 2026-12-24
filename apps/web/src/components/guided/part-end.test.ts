import { describe, expect, it } from 'vite-plus/test';
import { besidePartEnd, ReadingFollower } from './part-end.ts';

const line = (x: number, y: number, width: number) => ({ x, y, width, height: 0.015 });
const column = (x: number, width: number, from = 0.1, count = 20) =>
  Array.from({ length: count }, (_, i) => line(x, from + i * 0.03, width));

describe('where the mark at the end of a part goes', () => {
  it('stands beside the text, on the side where lines end', () => {
    const lines = [...column(0.15, 0.7), line(0.15, 0.71, 0.2)];
    const end = lines.at(-1)!;
    expect(besidePartEnd(lines, end, false)).toEqual({ x: 0.85, side: 'right', hasColumns: false });
    expect(besidePartEnd(lines, end, true)).toEqual({ x: 0.15, side: 'left', hasColumns: false });
    // A scan has no lines to go by.
    expect(besidePartEnd([], line(0.1, 0.5, 0.8), false).x).toBeCloseTo(0.9);
  });

  it('takes the outer margin of a page with columns', () => {
    const lines = [line(0.1, 0.04, 0.8), ...column(0.1, 0.38), ...column(0.52, 0.38)];
    expect(besidePartEnd(lines, line(0.1, 0.67, 0.1), false)).toEqual({
      x: 0.1,
      side: 'left',
      hasColumns: true,
    });
    const second = besidePartEnd(lines, line(0.52, 0.3, 0.38), false);
    expect(second).toMatchObject({ side: 'right', hasColumns: true });
    expect(second.x).toBeCloseTo(0.9);
  });

  it('does not take the numbers beside formulas for a column', () => {
    const lines = [...column(0.15, 0.7), line(0.4, 0.75, 0.2), line(0.8, 0.75, 0.05)];
    expect(besidePartEnd(lines, line(0.15, 0.8, 0.1), false).hasColumns).toBe(false);
  });
});

describe('reading on past the end of a part', () => {
  const BEFORE = false;
  const PAST = true;
  /** Scrolls through one part, and says at which steps they read past its end. */
  const scroll = (steps: Array<[isPast: boolean, how: 'by hand' | 'jump']>) => {
    const follower = new ReadingFollower();
    return steps.map(([isPast, how]) => follower.scrolled('part 0', isPast, how === 'by hand'));
  };

  it('counts for someone who was before it and scrolled', () => {
    const steps = scroll([
      [BEFORE, 'by hand'],
      [PAST, 'by hand'],
    ]);
    expect(steps).toEqual([false, true]);
  });

  it('does not count after a jump, nor on the way back from one', () => {
    // A citation far ahead, some scrolling there, and all the way back up.
    const steps = scroll([
      [BEFORE, 'by hand'],
      [PAST, 'jump'],
      [PAST, 'by hand'],
      [PAST, 'by hand'],
      [BEFORE, 'by hand'],
    ]);
    expect(steps).not.toContain(true);
    // The reader opened beyond it.
    expect(
      scroll([
        [PAST, 'jump'],
        [PAST, 'by hand'],
      ]),
    ).not.toContain(true);
  });

  it('counts once for each end, also for two in one go', () => {
    const follower = new ReadingFollower();
    follower.scrolled('part 0', BEFORE, true);
    expect(follower.scrolled('part 0', PAST, true)).toBe(true);
    follower.goesOn('part 0');
    // More scrolling before the next part is there.
    expect(follower.scrolled('part 0', PAST, true)).toBe(false);
    // The window is ready again a moment before it hears of the next part.
    expect(follower.arrivedAt('part 0', PAST)).toBe(false);
    expect(follower.arrivedAt('part 1', PAST)).toBe(true);
    expect(follower.scrolled('part 1', PAST, true)).toBe(true);
    follower.goesOn('part 1');
    expect(follower.arrivedAt('part 2', BEFORE)).toBe(true);
    expect(follower.scrolled('part 2', BEFORE, true)).toBe(false);
  });

  it('counts again when it could not go on at first', () => {
    const follower = new ReadingFollower();
    follower.scrolled('part 0', BEFORE, true);
    expect(follower.scrolled('part 0', PAST, true)).toBe(true);
    // The window was still busy: nobody said that they go on.
    expect(follower.scrolled('part 0', PAST, true)).toBe(true);
  });

  it('does not count for a part they picked, before the view is there', () => {
    const follower = new ReadingFollower();
    follower.scrolled('part 2', BEFORE, true);
    // Back to the first part, with the view still at the third.
    expect(follower.arrivedAt('part 0', PAST)).toBe(false);
    expect(follower.scrolled('part 0', PAST, true)).toBe(false);
    expect(follower.scrolled('part 0', BEFORE, false)).toBe(false);
    expect(follower.scrolled('part 0', PAST, true)).toBe(true);
  });
});
