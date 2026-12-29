import { describe, expect, it } from 'vite-plus/test';
import { type LaidOut, moveTo, nearestTo, type Spots, targetsFor } from './arrange';
import { layoutMap, type LayoutIdea, type LayoutLink, type LayoutOptions } from './layout';
import { randomFrom, someMap, touch } from './some-map';

const WIDE: LayoutOptions = {
  width: 736,
  gap: 44,
  rowGap: 50,
  bandGap: 54,
  bandHead: 0,
  mostInRow: 4,
  mostShared: 3,
  fillHeight: 600,
  mostBreath: 48,
};
const NARROW: LayoutOptions = {
  ...WIDE,
  width: 340,
  gap: 30,
  bandGap: 26,
  bandHead: 40,
  mostShared: 0,
  fillHeight: 0,
};

const lay = (
  ideas: readonly LayoutIdea[],
  links: readonly LayoutLink[],
  options = WIDE,
  spots: Spots = {},
): LaidOut => {
  const its = ideas.map((idea) => (spots[idea.id] ? { ...idea, spot: spots[idea.id]! } : idea));
  return { ideas: its, links, options, layout: layoutMap(its, links, options) };
};
const middle = ({ layout }: LaidOut, id: string) => {
  const { x, y, w, h } = layout.ideas.get(id)!;
  return [x + w / 2, y + h / 2] as const;
};

/** Puts it there, and gives what is saved then. */
const move = (
  laid: LaidOut,
  id: string,
  target: { row: number; isNew: boolean },
  x: number,
  saved: Spots = {},
): Spots => moveTo(saved, id, { ...target, y: 0 }, x, laid).spots;

const idea = (id: string, band = 0) => ({ id, band, w: 100, h: 40 });
const link = (from: string, to: string) => ({ from, to, w: 60, h: 20 });

describe('an idea that is moved', () => {
  const ideas = [idea('a'), idea('b'), idea('c'), idea('d', 1), idea('e', 1), idea('f', 1)];
  const links = [link('a', 'd'), link('b', 'e'), link('c', 'f'), link('d', 'e')];
  const before = lay(ideas, links);

  it('comes to be where it was put, and leaves the others where they are', () => {
    const row = before.layout.rows.findIndex((ids) => ids.includes('a'));
    const [ax] = middle(before, 'a');
    const spots = move(before, 'a', { row, isNew: false }, ax - 30);
    const after = lay(ideas, links, WIDE, spots);
    expect(middle(after, 'a')[0]).toBeCloseTo(ax - 30, 0);
    for (const { id } of ideas.slice(1)) {
      expect(Math.abs(middle(after, id)[0] - middle(before, id)[0])).toBeLessThan(1);
    }
  });

  it('has the others in its row make room', () => {
    const [bx] = middle(before, 'b');
    const row = before.layout.rows.findIndex((ids) => ids.includes('b'));
    const after = lay(ideas, links, WIDE, move(before, 'a', { row, isNew: false }, bx + 4));
    expect(middle(after, 'a')[0]).toBeCloseTo(bx + 4, 0);
    expect(Math.abs(middle(after, 'b')[0] - bx)).toBeGreaterThan(90);
  });

  it('goes to a row of its own, between two or at the end, and only in its part of the book', () => {
    const targets = targetsFor('e', before);
    const rows = before.layout.rows.flatMap((ids, row) => (ids.includes('d') ? [row] : []));
    expect(new Set(targets.map(({ row }) => row))).toEqual(new Set([rows[0]!, rows[0]! + 1]));
    const last = nearestTo(targets, 10_000);
    const after = lay(ideas, links, WIDE, move(before, 'e', last, 300));
    expect(after.layout.rows.at(-1)).toEqual(['e']);
    expect(middle(after, 'e')[1]).toBeGreaterThan(middle(after, 'd')[1] + 40);
    // There is nothing beside a row that it has to itself.
    expect(targetsFor('e', after).filter(({ isNew }) => isNew)).toHaveLength(1);
  });

  it('stays on the paper', () => {
    const [target] = targetsFor('a', before);
    const after = lay(ideas, links, WIDE, move(before, 'a', target!, -500));
    expect(after.layout.ideas.get('a')!.x).toBeGreaterThanOrEqual(-1);
  });
});

it('gives a new idea a place around those that were arranged', () => {
  const ideas = [idea('a'), idea('b'), idea('c', 1)];
  const links = [link('a', 'c'), link('b', 'c')];
  const before = lay(ideas, links);
  const spots = move(before, 'a', { row: 0, isNew: false }, 80);
  const were = lay(ideas, links, WIDE, spots);
  const more = [...ideas, idea('n'), idea('z', 2), idea('y', 2)];
  const after = lay(more, [...links, link('n', 'b')], WIDE, spots);
  for (const { id } of ideas) {
    expect(Math.abs(middle(after, id)[0] - middle(were, id)[0])).toBeLessThan(1);
  }
  expect(after.layout.ideas.has('n') && after.layout.ideas.has('z')).toBe(true);
  // One that is gone leaves nothing behind.
  expect(lay(ideas.slice(1), [links[1]!], WIDE, spots).layout.ideas.size).toBe(2);
});

describe('two parts of the book in one row', () => {
  const ideas = [idea('a'), idea('b', 1), idea('c', 1)];
  const before = lay(ideas, []);

  it('stay in the order of the book', () => {
    expect(before.layout.rows).toEqual([['a', 'b', 'c']]);
    // None of the second goes above the first, and one that is all of the first not below it.
    expect(targetsFor('c', before)).toMatchObject([{ isNew: false }, { row: 1, isNew: true }]);
    expect(targetsFor('a', before)).toMatchObject([{ row: 0, isNew: true }, { isNew: false }]);
  });

  it('stay together when one of them leaves it', () => {
    const after = lay(ideas, [], WIDE, move(before, 'c', { row: 1, isNew: true }, 300));
    expect(after.layout.rows).toEqual([['a', 'b'], ['c']]);
    expect(middle(after, 'b')[0]).toBeCloseTo(middle(before, 'b')[0], 0);
    // Beside a book each part has its name above it.
    const spots = move(before, 'c', { row: 1, isNew: true }, 300);
    expect(lay(ideas, [], NARROW, spots).layout.rows).toEqual([['a'], ['b'], ['c']]);
  });
});

it('keeps what was made in a wide window when something is moved in a smaller one', () => {
  const ideas = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => idea(id));
  const BIG = { ...WIDE, width: 1100 };
  const SMALL = { ...WIDE, width: 500 };
  let saved = move(lay(ideas, [], BIG), 'f', { row: 0, isNew: false }, 1000);
  for (const id of ['e', 'd', 'c', 'b', 'a']) {
    const x = 1000 - (102 - id.charCodeAt(0)) * 170;
    saved = move(lay(ideas, [], BIG, saved), id, { row: 0, isNew: false }, x, saved);
  }
  const big = lay(ideas, [], BIG, saved);
  expect(big.layout.rows).toHaveLength(1);
  const small = lay(ideas, [], SMALL, saved);
  expect(small.layout.rows.length).toBeGreaterThan(1);
  const row = small.layout.rows.findIndex((ids) => ids.includes('b'));
  const next = move(small, 'b', { row, isNew: false }, middle(small, 'b')[0] + 8, saved);
  const after = lay(ideas, [], BIG, next);
  expect(after.layout.rows).toEqual(big.layout.rows);
  for (const id of ['a', 'd', 'e', 'f']) {
    expect(Math.abs(middle(after, id)[0] - middle(big, id)[0])).toBeLessThan(2);
  }
});

it('remembers where one was that the tutor took off, for when that is taken back', () => {
  const ideas = ['a', 'b', 'c', 'd'].map((id) => idea(id));
  const first = lay(ideas, []);
  const saved = move(first, 'a', { row: first.layout.rows.length, isNew: true }, 80);
  const was = lay(ideas, [], WIDE, saved);
  const without = lay(ideas.slice(1), [], WIDE, saved);
  const row = without.layout.rows.findIndex((ids) => ids.includes('b'));
  const next = move(without, 'b', { row, isNew: false }, 650, saved);
  const back = lay(ideas, [], WIDE, next);
  expect(back.layout.rows.at(-1)).toEqual(['a']);
  expect(middle(back, 'a')[0]).toBeCloseTo(middle(was, 'a')[0], 0);
});

it('holds for any map, however it is arranged, and in whatever window', () => {
  const windows = [WIDE, { ...WIDE, width: 520 }, { ...WIDE, width: 1100 }];
  for (let seed = 1; seed <= 60; seed++) {
    const { ideas, links } = someMap(seed, 5 + (seed % 16));
    const random = randomFrom(seed * 77);
    const any = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
    let spots: Spots = {};
    for (let count = 0; count < 5; count++) {
      // The chat beside it is opened or closed between two moves.
      const options = any(windows);
      const laid = lay(ideas, links, options, spots);
      const { id } = any(ideas);
      const moved = moveTo(spots, id, any(targetsFor(id, laid)), random() * options.width, laid);
      spots = moved.spots;
      // It comes to be where it was shown to go.
      expect(
        Math.abs(middle(lay(ideas, links, options, spots), id)[0] - moved.middle),
        `map ${seed}, move ${count}`,
      ).toBeLessThan(1);
    }
    for (const options of [...windows, NARROW]) {
      const { layout } = lay(ideas, links, options, spots);
      const which = `map ${seed}, ${options.width} wide`;
      const rects = ideas.map((one) => layout.ideas.get(one.id)!);
      rects.forEach((rect, i) => {
        expect(rect.x, which).toBeGreaterThanOrEqual(-1);
        expect(rect.x + rect.w, which).toBeLessThanOrEqual(options.width + 1);
        expect(
          rects.slice(i + 1).filter((other) => touch(rect, other, 6)),
          which,
        ).toEqual([]);
        const later = rects.filter((_, j) => ideas[j]!.band > ideas[i]!.band);
        for (const other of later) expect(other.y + other.h / 2, which).toBeGreaterThan(rect.y);
      });
    }
  }
}, 30_000);
