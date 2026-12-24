import type { LayoutIdea, LayoutLink, Rect } from './layout';

// For tests.

/** The same maps each time. */
export function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

export function someMap(seed: number, count: number, linksEach = 1.3) {
  const random = randomFrom(seed);
  const upTo = (most: number) => Math.floor(random() * most);
  const bands = 1 + upTo(Math.min(7, count));
  const ideas: LayoutIdea[] = Array.from({ length: count }, (_, i) => ({
    id: `${i}`,
    band: Math.floor((i / count) * bands),
    w: 60 + upTo(130),
    h: 34 + 20 * upTo(3),
  }));
  const pairs = new Set<string>();
  const links: LayoutLink[] = [];
  for (let i = 0; i < count * linksEach; i++) {
    const [from, to] = [upTo(count), upTo(count)];
    const pair = [from, to].toSorted((a, b) => a - b).join();
    if (from === to || pairs.has(pair)) continue;
    pairs.add(pair);
    links.push({ from: `${from}`, to: `${to}`, w: 40 + upTo(100), h: 20 + 16 * upTo(2) });
  }
  return { ideas, links };
}

export const touch = (a: Rect, b: Rect, apart = 0) =>
  a.x < b.x + b.w + apart &&
  b.x < a.x + a.w + apart &&
  a.y < b.y + b.h + apart &&
  b.y < a.y + a.h + apart;
