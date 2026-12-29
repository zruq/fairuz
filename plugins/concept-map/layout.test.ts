import { describe, expect, it } from 'vite-plus/test';
import { layoutMap, type LayoutOptions } from './layout';
import { someMap, touch } from './some-map';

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
  width: 440,
  gap: 30,
  bandGap: 26,
  bandHead: 40,
  mostShared: 0,
  fillHeight: 0,
};

describe.each([
  ['in a tab', WIDE, 1.3],
  ['beside a book', NARROW, 1.3],
  ['in the narrowest place, with too many links', { ...NARROW, width: 224 }, 2.5],
] as const)('laid out %s', (_, options, linksEach) => {
  it.each(Array.from({ length: 40 }, (_, seed) => [seed, 2 + ((seed * 7) % 38)]))(
    'map %i, with %i ideas, has room for all of them',
    (seed, count) => {
      const { ideas, links } = someMap(seed + 1, count, linksEach);
      const layout = layoutMap(ideas, links, options);
      const rects = ideas.map(({ id }) => layout.ideas.get(id)!);
      for (const [i, rect] of rects.entries()) {
        expect(rect.x).toBeGreaterThanOrEqual(-1);
        expect(rect.x + rect.w).toBeLessThanOrEqual(options.width + 1);
        expect(rect.y + rect.h).toBeLessThanOrEqual(layout.height + 1);
        // None lies on another.
        expect(rects.slice(i + 1).filter((other) => touch(rect, other, 8))).toEqual([]);
        // Down the page as in the book.
        const later = rects.filter((_, j) => ideas[j]!.band > ideas[i]!.band);
        for (const other of later) expect(other.y + other.h / 2).toBeGreaterThan(rect.y);
      }
      expect(layout.links).toHaveLength(links.length);
      for (const [i, { line, arrow, words }] of layout.links.entries()) {
        expect(line + arrow).not.toMatch(/NaN|undefined|Infinity/);
        expect(words.x - links[i]!.w / 2).toBeGreaterThanOrEqual(-1);
        expect(words.x + links[i]!.w / 2).toBeLessThanOrEqual(options.width + 1);
        expect(words.y).toBeLessThanOrEqual(layout.height);
      }
    },
  );
});

it('puts the words of links beside ideas and not on them', () => {
  let [on, all] = [0, 0];
  for (let seed = 1; seed <= 30; seed++) {
    const { ideas, links } = someMap(seed, 14);
    const layout = layoutMap(ideas, links, WIDE);
    layout.links.forEach(({ words: { x, y } }, i) => {
      const { w, h } = links[i]!;
      const box = { x: x - w / 2, y: y - h / 2, w, h };
      all++;
      if ([...layout.ideas.values()].some((rect) => touch(rect, box, -2))) on++;
    });
  }
  // These maps are tangled as no real one is.
  expect(on / all).toBeLessThan(0.05);
});

it('has room for the words of a link between two ideas that stand side by side', () => {
  for (const options of [WIDE, NARROW, { ...WIDE, width: 860 }]) {
    for (let seed = 1; seed <= 120; seed++) {
      const { ideas, links } = someMap(seed, 6 + (seed % 14), 1.5);
      const layout = layoutMap(ideas, links, options);
      const rects = [...layout.ideas.values()];
      links.forEach(({ from, to, w, h }, i) => {
        const { x, y } = layout.links[i]!.words;
        const [a, b] = [layout.ideas.get(from)!, layout.ideas.get(to)!];
        // Straight from one to the other.
        if (Math.abs(a.y + a.h / 2 - y) > 1 || Math.abs(b.y + b.h / 2 - y) > 1) return;
        const box = { x: x - w / 2, y: y - h / 2, w, h };
        expect(
          rects.filter((rect) => touch(rect, box)),
          `map ${seed}, ${options.width} wide`,
        ).toEqual([]);
      });
    }
  }
});

/** One of a learner's, where the words of a link lay over both of its ideas. */
it('lays out a real map with nothing on its ideas', () => {
  const ideas = (
    [
      ['shift', 0, 90, 43],
      ['eigenvalue', 0, 128, 43],
      ['invariant', 0, 196, 43],
      ['independent', 0, 144, 66],
      ['eigenvector', 0, 138, 43],
      ['polynomial', 0, 153, 66],
      ['existence', 1, 138, 66],
      ['minimal', 1, 211, 43],
      ['triangular', 2, 183, 66],
      ['enough', 3, 203, 43],
      ['diagonalizable', 3, 160, 43],
      ['eigenspace', 3, 128, 43],
      ['basis', 3, 211, 43],
      ['commuting', 4, 224, 43],
      ['simultaneous', 4, 168, 66],
    ] as const
  ).map(([id, band, w, h]) => ({ id, band, w, h }));
  const links = (
    [
      ['eigenvalue', 'shift', 128],
      ['eigenvalue', 'invariant', 135],
      ['eigenvalue', 'eigenvector', 152],
      ['eigenvector', 'independent', 132],
      ['eigenspace', 'shift', 136],
      ['eigenspace', 'eigenvector', 114],
      ['existence', 'eigenvalue', 124],
      ['polynomial', 'existence', 106],
      ['minimal', 'polynomial', 128],
      ['minimal', 'eigenvalue', 140],
      ['triangular', 'eigenvalue', 110],
      ['triangular', 'invariant', 120],
      ['minimal', 'triangular', 104],
      ['independent', 'enough', 160],
      ['minimal', 'diagonalizable', 134],
      ['enough', 'diagonalizable', 114],
      ['basis', 'diagonalizable', 106],
      ['eigenspace', 'basis', 114],
      ['commuting', 'eigenspace', 106],
      ['commuting', 'simultaneous', 148],
    ] as const
  ).map(([from, to, w]) => ({ from, to, w, h: 40 }));
  for (const width of [700, 780, 868, 940]) {
    const layout = layoutMap(ideas, links, { ...WIDE, width, fillHeight: 900 });
    const on = links.filter((link, i) => {
      const { x, y } = layout.links[i]!.words;
      const box = { x: x - link.w / 2, y: y - link.h / 2, w: link.w, h: link.h };
      return [...layout.ideas.values()].some((rect) => touch(rect, box, -2));
    });
    expect(on, `at ${width}`).toEqual([]);
  }
});

it('draws the same map the same way each time', () => {
  const { ideas, links } = someMap(3, 16);
  expect(layoutMap(ideas, links, WIDE)).toEqual(layoutMap(ideas, links, WIDE));
});

it('goes around an idea that stands between two others in their row', () => {
  const ideas = ['a', 'b', 'c'].map((id) => ({ id, band: 0, w: 80, h: 36 }));
  const link = (from: string, to: string) => ({ from, to, w: 50, h: 20 });
  const links = [link('a', 'b'), link('b', 'c'), link('a', 'c')];
  const layout = layoutMap(ideas, links, WIDE);
  const rects = [...layout.ideas.values()];
  expect(new Set(rects.map(({ y }) => y)).size).toBe(1);
  // One of the three passes under the row.
  const below = layout.links.filter(({ words }) => words.y > rects[0]!.y + rects[0]!.h);
  expect(below).toHaveLength(1);
  expect(below[0]!.words.y + 10).toBeLessThanOrEqual(layout.height);
});

/** Of Node, which runs the tests. A plugin itself has none of it. */
declare const process: {
  cpuUsage: (since?: object) => { user: number; system: number };
};

it('is quick enough to follow a window that is made smaller, and never takes long', () => {
  /** What it works for that, in ms. How long it waits for a busy computer is not its doing. */
  const timeOf = (count: number, linksEach: number, width: number) => {
    const { ideas, links } = someMap(5, count, linksEach);
    const start = process.cpuUsage();
    layoutMap(ideas, links, { ...NARROW, width });
    const { user, system } = process.cpuUsage(start);
    return (user + system) / 1000;
  };
  timeOf(20, 1.3, 440);
  expect(timeOf(25, 1.3, 440)).toBeLessThan(200);
  // As many as there can be.
  expect(timeOf(80, 2.5, 300)).toBeLessThan(3000);
});

it('has a name in its row that is wider than the paper', () => {
  const ideas = [
    { id: 'a', band: 0, w: 400, h: 36 },
    { id: 'b', band: 0, w: 80, h: 36 },
  ];
  const layout = layoutMap(ideas, [{ from: 'a', to: 'b', w: 50, h: 20 }], {
    ...NARROW,
    width: 224,
  });
  expect(layout.links[0]!.line).not.toMatch(/NaN/);
  expect(layout.ideas.get('b')!.x).toBeGreaterThan(40);
});

it('is nothing for nothing', () => {
  expect(layoutMap([], [], WIDE)).toEqual({
    ideas: new Map(),
    links: [],
    bands: [],
    rows: [],
    height: 0,
  });
});
