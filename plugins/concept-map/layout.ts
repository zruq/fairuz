import { LEAST_GAP, sum, toRows } from './rows';

/**
 * Lays a map out in rows that follow the book: a part of it is a band, its ideas stand in one row or
 * a few, and a band comes after the one before it as the pages do. In a row, ideas take the places
 * that keep their links short and uncrossed. A link that passes rows goes through each of them at a
 * place of its own, between the ideas there, so that it never runs under one. Everything is laid out
 * from left to right; the view turns it around for a language that runs the other way.
 */
export interface LayoutIdea {
  id: string;
  band: number;
  w: number;
  h: number;
  /** Where the learner has it. The others are laid out around those. */
  spot?: Spot & { isHeld?: boolean };
}

/** A place that stays the same when there is more room, or less. */
export interface Spot {
  /** Of all rows, from the top. Only their order counts. */
  row: number;
  /** Where its middle is, as a share of the width. */
  at: number;
}

export interface LayoutLink {
  from: string;
  to: string;
  /** The size of its words. */
  w: number;
  h: number;
}

export interface LayoutOptions {
  width: number;
  gap: number;
  rowGap: number;
  bandGap: number;
  /** Room above each band, for its name. */
  bandHead: number;
  mostInRow: number;
  /** The most ideas that small bands may put in a row they share. */
  mostShared: number;
  /** The height it may take in all, to open up into. */
  fillHeight: number;
  /** The most that a gap opens up by. */
  mostBreath: number;
  /** The height of the name of each band, where that stands in the margin beside its first row. */
  bandNames?: readonly number[];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Point = [x: number, y: number];

export interface PlacedLink {
  line: string;
  arrow: string;
  /** The middle of its words. */
  words: { x: number; y: number };
}

export interface Layout {
  ideas: Map<string, Rect>;
  links: PlacedLink[];
  /** By band: where it begins, its first row and its end. Two can share a row. */
  bands: { top: number; firstRow: number; bottom: number }[];
  /** The ideas of each row, from left to right. */
  rows: string[][];
  height: number;
}

/** An idea in a row, or the place where a link passes it. */
interface Item {
  idea: LayoutIdea | null;
  w: number;
  row: number;
  x: number;
  up: Item[];
  down: Item[];
  /** Linked within the row: the words of that link need room between the two. */
  side: Map<Item, number>;
  /** Those of a row stand in the order of this, and in any where it is the same. */
  rank: number;
}
interface Row {
  bands: number[];
  items: Item[];
  isArranged: boolean;
}
/** From the upper end of a link to the lower one. Of a link within a row, null. */
type Chain = Item[] | null;

const ARROW = 6;
/** Every order of a row is tried up to here: 720 of them. */
const MOST_TO_PERMUTE = 6;
/** Points of the lines are looked up by how far down they are, in steps of this. */
const STEP = 16;

export function layoutMap(
  ideas: readonly LayoutIdea[],
  links: readonly LayoutLink[],
  options: LayoutOptions,
): Layout {
  if (ideas.length === 0) {
    return { ideas: new Map(), links: [], bands: [], rows: [], height: 0 };
  }
  // How many links pass a row is only known once there are rows. One that turns out too narrow gets
  // fewer ideas, and all is laid out again.
  const most = new Map<number, number>();
  const apart = new Set<number>();
  for (;;) {
    const rows = toRows(ideas, links, options, { most, apart }).map((group, row): Row => ({
      bands: group.bands,
      isArranged: group.isArranged,
      items: group.ideas.map((idea, i) =>
        item(idea, idea.w, row, group.isArranged ? i : idea.band),
      ),
    }));
    const chains = chainsOf(rows, links);
    orderRows(rows);
    const tooNarrow = rows.filter((row) => spaceRow(row, options) === false);
    if (tooNarrow.length === 0) {
      drawTogether(rows, options);
      return inHeight(rows, chains, links, options);
    }
    for (const { bands, items } of tooNarrow) {
      const count = items.filter(({ idea }) => idea).length;
      if (bands.length > 1) for (const band of bands.slice(1)) apart.add(band);
      else most.set(bands[0]!, Math.min(count - 1, (most.get(bands[0]!) ?? count) - 1));
    }
  }
}

// ─── 1. Rows ────────────────────────────────────────────────────────────────────────────────────

const item = (idea: LayoutIdea | null, w: number, row: number, rank = 0): Item => ({
  idea,
  w,
  row,
  rank,
  x: 0,
  up: [],
  down: [],
  side: new Map(),
});

function* permutations<T>(list: readonly T[]): Generator<T[]> {
  if (list.length <= 1) {
    yield [...list];
    return;
  }
  for (const [i, head] of list.entries()) {
    for (const rest of permutations(list.toSpliced(i, 1))) yield [head, ...rest];
  }
}

/** A link between rows becomes a chain, with a stand-in in every row it passes. */
function chainsOf(rows: Row[], links: readonly LayoutLink[]): Chain[] {
  const byId = new Map(
    rows.flatMap(({ items }) => items.map((one) => [one.idea!.id, one] as const)),
  );
  return links.map(({ from, to, w }) => {
    const [a, b] = [byId.get(from)!, byId.get(to)!];
    if (a.row === b.row) {
      a.side.set(b, w);
      b.side.set(a, w);
      return null;
    }
    const [top, bottom] = a.row < b.row ? [a, b] : [b, a];
    const chain = [top];
    for (let row = top.row + 1; row < bottom.row; row++) {
      const passing = item(null, 2, row);
      rows[row]!.items.push(passing);
      chain.push(passing);
    }
    chain.push(bottom);
    for (let i = 1; i < chain.length; i++) {
      chain[i - 1]!.down.push(chain[i]!);
      chain[i]!.up.push(chain[i - 1]!);
    }
    return chain;
  });
}

// ─── 2. The order in each row ───────────────────────────────────────────────────────────────────

/** Links that cross between a row and the next. */
function crossingsUnder(row: Row | undefined, next: Row | undefined): number {
  if (!row || !next) return 0;
  const place = new Map(next.items.map((one, i) => [one, i]));
  const ends = row.items.flatMap(({ down }, i) =>
    down.map((other): Point => [i, place.get(other)!]),
  );
  let crossings = 0;
  ends.forEach(([a, b], i) => {
    for (const [c, d] of ends.slice(i + 1)) if ((a - c) * (b - d) < 0) crossings++;
  });
  return crossings;
}

const allCrossings = (rows: readonly Row[]) =>
  sum(rows.map((row, r) => crossingsUnder(row, rows[r + 1])));

function orderRows(rows: Row[]): void {
  const down = rows.map((_, r) => r);
  const mean = (row: Row | undefined, near: readonly Item[], otherwise: number) =>
    near.length === 0 ? otherwise : sum(near.map((one) => row!.items.indexOf(one))) / near.length;
  let best = rows.map(({ items }) => items);
  let fewest = allCrossings(rows);
  // Each row by the middle of what its ideas are linked to, from above and from below in turn.
  for (let pass = 0; pass < 12 && fewest > 0; pass++) {
    const isDown = pass % 2 === 0;
    for (const r of isDown ? down : down.toReversed()) {
      const row = rows[r]!;
      const at = new Map(
        row.items.map((one, i) => [
          one,
          mean(rows[isDown ? r - 1 : r + 1], isDown ? one.up : one.down, i - 0.01),
        ]),
      );
      row.items = row.items.toSorted((a, b) => at.get(a)! - at.get(b)!);
      // Parts that share a row stay in the order of the book, and ideas in that of the learner.
      const inOrder = row.items.filter(({ idea }) => idea).toSorted((a, b) => a.rank - b.rank);
      row.items = row.items.map((one) => (one.idea ? inOrder.shift()! : one));
    }
    const now = allCrossings(rows);
    if (now >= fewest) continue;
    fewest = now;
    best = rows.map(({ items }) => items);
  }
  rows.forEach((row, r) => (row.items = best[r]!));

  // Then each by itself: two that are linked in a row stand side by side, with nothing between them.
  // What moves in one row can make another way better in the next.
  for (let pass = 0; pass < 3; pass++) {
    let hasMoved = false;
    rows.forEach((row, r) => {
      const { items } = row;
      const crossings = (order: Item[]) => {
        row.items = order;
        return crossingsUnder(rows[r - 1], row) + crossingsUnder(row, rows[r + 1]);
      };
      const orders =
        items.length <= MOST_TO_PERMUTE
          ? permutations(items)
          : ordersOfMany(row, rows[r - 1], rows[r + 1]);
      const costOf = (order: Item[]) =>
        1000 * sum(order.map((one, i) => strays(one, order, i))) + crossings(order);
      let chosen = items;
      let least = costOf(items);
      for (const order of orders) {
        const ranks = order.flatMap(({ idea, rank }) => (idea ? [rank] : []));
        if (ranks.some((rank, i) => i > 0 && rank < ranks[i - 1]!)) continue;
        const cost = costOf(order);
        if (cost >= least) continue;
        least = cost;
        chosen = order;
      }
      row.items = chosen;
      hasMoved ||= chosen !== items;
    });
    if (!hasMoved) return;
  }
}

const strays = ({ side }: Item, order: readonly Item[], at: number) =>
  [...side.keys()].filter((other) => Math.abs(order.indexOf(other) - at) > 1).length;

/**
 * For a row that many links pass, where there are too many orders to try: those of its ideas, and in
 * each of them every passing link where it crosses least. It never goes between two linked ideas, where
 * the words of their link are.
 */
function* ordersOfMany(
  { items, isArranged }: Row,
  above: Row | undefined,
  below: Row | undefined,
): Generator<Item[]> {
  const placesOf = (row: Row | undefined) => new Map(row?.items.map((one, i) => [one, i]));
  const [up, down] = [placesOf(above), placesOf(below)];
  /** How many links of two items cross, with the one left of the other. */
  const between = (left: Item, right: Item) => {
    let count = 0;
    for (const a of left.up) for (const b of right.up) if (up.get(a)! > up.get(b)!) count++;
    for (const a of left.down) for (const b of right.down) if (down.get(a)! > down.get(b)!) count++;
    return count;
  };

  const ideas = items.filter(({ idea }) => idea);
  const passing = items.filter(({ idea }) => !idea);
  const isFixed = isArranged || ideas.length > MOST_TO_PERMUTE;
  for (const some of isFixed ? [ideas] : permutations(ideas)) {
    let next = 0;
    let order = items.map((one) => (one.idea ? some[next++]! : one));
    for (const one of passing) {
      const others = order.filter((other) => other !== one);
      const now = order.indexOf(one);
      let cost = sum(others.map((other) => between(one, other)));
      let best = { at: -1, cost: Infinity };
      let left: Item | undefined;
      const coming = others.filter(({ idea }) => idea);
      for (let at = 0; at <= others.length; at++) {
        const isFree = !left || !coming[0] || !left.side.has(coming[0]);
        if (isFree && (cost < best.cost || (cost === best.cost && at === now))) best = { at, cost };
        const passed = others[at];
        if (!passed) break;
        cost += between(passed, one) - between(one, passed);
        if (passed.idea) left = coming.shift();
      }
      order = others.toSpliced(best.at, 0, one);
    }
    yield order;
  }
}

// ─── 3. Places along each row ───────────────────────────────────────────────────────────────────

/** How far apart the middles of two neighbours are: as it should be, and at the very least. */
function apartness(
  a: Item,
  b: Item,
  gap: number,
  isArranged: boolean,
): { full: number; least: number } {
  const half = (a.w + b.w) / 2;
  if (!a.idea && !b.idea) return { full: half + 14, least: half + 4 };
  // Beside an idea that has its place, a link takes no more room than it needs.
  if (!a.idea || !b.idea) return { full: half + (isArranged ? 12 : gap * 0.55), least: half + 8 };
  const words = a.side.get(b);
  const least = half + (words === undefined ? LEAST_GAP : words + 26);
  // Whoever puts two close together wants them so.
  if (isArranged) return { full: least, least };
  return { full: half + Math.max(gap, words === undefined ? 0 : words + 40), least };
}

/** As far apart as there is room for. Null when the least is too much. */
function gapsIn({ items, isArranged }: Row, { width, gap }: LayoutOptions): number[] | null {
  const pairs = items.slice(1).map((one, i) => apartness(items[i]!, one, gap, isArranged));
  const room = width - (items[0]!.w + items.at(-1)!.w) / 2;
  const least = sum(pairs.map((pair) => pair.least));
  const full = sum(pairs.map((pair) => pair.full));
  if (full <= room) return [0, ...pairs.map((pair) => pair.full)];
  if (least > room) return null;
  const share = (room - least) / (full - least);
  return [0, ...pairs.map((pair) => pair.least + (pair.full - pair.least) * share)];
}

/** Puts a row side by side, in the middle. False when it has to have fewer ideas. */
function spaceRow(row: Row, options: LayoutOptions): boolean {
  const { items } = row;
  const gaps = gapsIn(row, options);
  if (!gaps) {
    // Wider than the paper.
    if (items.length === 1) {
      items[0]!.x = options.width / 2;
      return true;
    }
    const at = items.findIndex(({ idea }) => idea);
    if (items.some(({ idea }, i) => idea && i !== at)) return false;
    // One idea, and more links beside it than there is room for: they come closer than they should.
    const free = Math.max(0, options.width - items[at]!.w);
    const start = (free * at) / (items.length - 1);
    const after = items.length - 1 - at;
    items.forEach((one, i) => {
      if (i === at) one.x = start + one.w / 2;
      else if (i < at) one.x = (start * (i + 0.5)) / at;
      else one.x = start + items[at]!.w + ((free - start) * (i - at - 0.5)) / after;
    });
    return true;
  }
  let x = (options.width - sum(gaps)) / 2;
  items.forEach((one, i) => {
    x += gaps[i]!;
    one.x = x;
  });
  return true;
}

/** Each as near the middle of what it is linked to as the room of the others allows. */
function drawTogether(rows: readonly Row[], options: LayoutOptions): void {
  const { width } = options;
  const gaps = new Map(rows.map((row) => [row, gapsIn(row, options)]));
  for (let pass = 0; pass < 80; pass++) {
    for (const row of pass % 2 === 0 ? rows : rows.toReversed()) {
      const { items } = row;
      const its = gaps.get(row);
      // There is no room to move in.
      if (!its) continue;
      const wanted = items.map((one) => {
        const spot = row.isArranged ? one.idea?.spot : undefined;
        // The others make room for what they have just moved.
        if (spot) return { at: spot.at * width, weight: spot.isHeld ? 1e9 : 1e5 };
        const near = [...one.up, ...one.down];
        if (near.length === 0) return { at: one.x, weight: 0.2 };
        const at = sum(near.map((other) => other.x)) / near.length;
        // Where a link only passes, it follows the rest closely, so that long ones run straight.
        return { at: one.x * 0.35 + at * 0.65, weight: one.idea ? 1 : 2 };
      });
      const placed = spread(wanted, its, items[0]!.w / 2, width - items.at(-1)!.w / 2);
      items.forEach((one, i) => (one.x = placed[i]!));
    }
  }
  // One that is put at the edge moves none of the others.
  if (rows.some(({ isArranged }) => isArranged)) return;
  const all = rows.flatMap(({ items }) => items);
  const left = Math.min(...all.map(({ x, w }) => x - w / 2));
  const right = Math.max(...all.map(({ x, w }) => x + w / 2));
  for (const one of all) one.x += (width - right - left) / 2;
}

/**
 * The places nearest to those wanted, at least `gaps[i]` after the one before, between `low` and
 * `high`: those that would come too close are put together and share the mean of what they want. What
 * is too wide for them stands in the middle.
 */
function spread(
  wanted: readonly { at: number; weight: number }[],
  gaps: readonly number[],
  low: number,
  high: number,
): number[] {
  const offsets: number[] = [];
  gaps.forEach((gap, i) => offsets.push((offsets[i - 1] ?? 0) + gap));
  const blocks: { value: number; weight: number; count: number }[] = [];
  wanted.forEach(({ at, weight }, i) => {
    let block = { value: at - offsets[i]!, weight, count: 1 };
    for (let before = blocks.at(-1); before && before.value > block.value; before = blocks.at(-1)) {
      blocks.pop();
      const weight = before.weight + block.weight;
      block = {
        value: (before.value * before.weight + block.value * block.weight) / weight,
        weight,
        count: before.count + block.count,
      };
    }
    blocks.push(block);
  });
  const top = high - offsets.at(-1)!;
  const held = (value: number) =>
    low <= top ? Math.min(top, Math.max(low, value)) : (low + top) / 2;
  return blocks
    .flatMap(({ value, count }) => Array.from({ length: count }, () => held(value)))
    .map((value, i) => value + offsets[i]!);
}

// ─── 4. Heights, lines and their words ──────────────────────────────────────────────────────────

function inHeight(
  rows: readonly Row[],
  chains: readonly Chain[],
  links: readonly LayoutLink[],
  options: LayoutOptions,
): Layout {
  // A gap that has no room for its words grows, and everything is placed again.
  const extra = rows.map(() => 0);
  let { layout, crowded } = place(rows, chains, links, options, extra);
  for (let tries = 0; tries < 4 && crowded.size > 0; tries++) {
    for (const gap of crowded) extra[gap]! += 22;
    ({ layout, crowded } = place(rows, chains, links, options, extra));
  }
  // A small map takes the room there is: its gaps open up, so far.
  const room = (options.fillHeight - layout.height) / (rows.length - 1);
  if (rows.length < 2 || room <= 4) return layout;
  const more = extra.map((one) => one + Math.min(options.mostBreath, room));
  return place(rows, chains, links, options, more).layout;
}

/** From one row to the next: it leaves and comes in straight. */
function bend([ax, ay]: Point, [bx, by]: Point, t: number): Point {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  const middle = (ay + by) / 2;
  return [(a + b) * ax + (c + d) * bx, a * ay + (b + c) * middle + d * by];
}

const round = (value: number) => Math.round(value * 10) / 10;
const pathOf = ([start, ...points]: readonly Point[]): string => {
  let [x, y] = start!;
  let path = `M${round(x)},${round(y)}`;
  for (const [nextX, nextY] of points) {
    const middle = round((y + nextY) / 2);
    path += `C${round(x)},${middle} ${round(nextX)},${middle} ${round(nextX)},${round(nextY)}`;
    [x, y] = [nextX, nextY];
  }
  return path;
};
/** Its tip is at `y`, and it points up or down. */
const arrowAt = (x: number, tip: number, isDown: boolean): string => {
  const base = round(tip + (isDown ? -ARROW : ARROW));
  return `M${round(x)},${round(tip)}L${round(x - 3.5)},${base}L${round(x + 3.5)},${base}Z`;
};

function overlap(a: Rect, b: Rect, pad: number): number {
  const w = Math.min(a.x + a.w, b.x + b.w) + pad - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) + pad - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const around = ([x, y]: Point, { w, h }: { w: number; h: number }): Rect => ({
  x: x - w / 2,
  y: y - h / 2,
  w,
  h,
});

/** A place for the words of a link, and the gap between rows that it is in. */
interface WordSpot {
  at: Point;
  gap: number;
  cost: number;
}

function place(
  rows: readonly Row[],
  chains: readonly Chain[],
  links: readonly LayoutLink[],
  options: LayoutOptions,
  extra: readonly number[],
): { layout: Layout; crowded: ReadonlySet<number> } {
  const { tops, heights, bands, height } = rowHeights(rows, options, extra);
  const ideas = new Map<string, Rect>();
  for (const { items } of rows) {
    for (const { idea, x, w, row } of items) {
      if (!idea) continue;
      const y = tops[row]! + (heights[row]! - idea.h) / 2;
      ideas.set(idea.id, { x: x - w / 2, y, w, h: idea.h });
    }
  }
  const ports = portsOf(rows);

  let bottom = height;
  const drawn = links.map((link, i) => {
    const chain = chains[i];
    if (chain) return between(chain, link, { ideas, tops, heights, ports });
    const [a, b] = [ideas.get(link.from)!, ideas.get(link.to)!];
    const row = rows.findIndex(({ items }) => items.some(({ idea }) => idea?.id === link.from));
    const [left, right] = a.x < b.x ? [a, b] : [b, a];
    const isInTheWay = [...ideas.values()].some(
      (one) => one.x > left.x && one.x < right.x && Math.abs(one.y - left.y) < heights[row]!,
    );
    if (!isInTheWay) return across(a, b, row);
    const low = tops[row]! + heights[row]! + options.rowGap * 0.8;
    bottom = Math.max(bottom, low + link.h / 2);
    return under(a, b, row, low);
  });

  // Words: the place along the line that covers no idea, no other words and the fewest lines.
  const taken = [...ideas.values()];
  if (options.bandHead > 0) {
    for (const { top } of bands) {
      taken.push({ x: 0, y: top, w: options.width, h: options.bandHead - 8 });
    }
  }
  const words: Rect[] = [];
  const crowded = new Set<number>();
  const linesIn = linesUnder(drawn.map(({ points }) => points));
  const spotFor = (i: number): WordSpot => {
    const { spots } = drawn[i]!;
    const { w } = links[i]!;
    let best: WordSpot | null = null;
    for (const spot of spots) {
      // Moved in from the edge of the paper, if they would go over it.
      const x = Math.max(w / 2, Math.min(options.width - w / 2, spot.at[0]));
      const at: Point = [x, spot.at[1]];
      const box = around(at, links[i]!);
      let cost = spot.cost + Math.abs(x - spot.at[0]) * 4;
      for (const rect of taken) cost += overlap(box, rect, 8) * 40;
      for (const rect of words) cost += overlap(box, rect, 6) * 40;
      // What is worse already needs no closer look.
      if (!best || cost < best.cost) cost += linesIn(box, i) * 25;
      if (!best || cost < best.cost) best = { ...spot, at, cost };
      if (cost < 1) break;
    }
    return best!;
  };
  const byRoom = links
    .map((_, i) => i)
    .toSorted(
      (a, b) => drawn[a]!.spots.length - drawn[b]!.spots.length || links[b]!.w - links[a]!.w,
    );
  const placed: PlacedLink[] = [];
  for (const i of byRoom) {
    const { at, cost, gap } = spotFor(i);
    if (cost >= 400) crowded.add(gap);
    words.push(around(at, links[i]!));
    const { line, arrow } = drawn[i]!;
    placed[i] = { line, arrow, words: { x: at[0], y: at[1] } };
  }
  const inRows = rows.map(({ items }) => items.flatMap(({ idea }) => (idea ? [idea.id] : [])));
  return { layout: { ideas, links: placed, bands, rows: inRows, height: bottom }, crowded };
}

/** Counts how much of other lines lies under a box: the points of them that are in it. */
function linesUnder(lines: readonly (readonly Point[])[]) {
  const steps: { x: number; y: number; line: number }[][] = [];
  lines.forEach((points, line) => {
    for (const [x, y] of points)
      (steps[Math.max(0, Math.floor(y / STEP))] ??= []).push({ x, y, line });
  });
  return ({ x, y, w, h }: Rect, own: number): number => {
    let count = 0;
    const last = Math.floor((y + h + 3) / STEP);
    for (let step = Math.max(0, Math.floor((y - 3) / STEP)); step <= last; step++) {
      for (const point of steps[step] ?? []) {
        if (point.line === own || point.x <= x - 3 || point.x >= x + w + 3) continue;
        if (point.y > y - 3 && point.y < y + h + 3) count++;
      }
    }
    return count;
  };
}

function rowHeights(
  rows: readonly Row[],
  { rowGap, bandGap, bandHead, bandNames = [] }: LayoutOptions,
  extra: readonly number[],
) {
  const tops: number[] = [];
  const heights: number[] = [];
  const bands: Layout['bands'] = [];
  let y = 0;
  // A band begins no higher than the names before it in the margin reach.
  let namesEnd = 0;
  rows.forEach(({ bands: its, items }, r) => {
    const begins = rows[r - 1]?.bands.at(-1) !== its[0];
    if (r > 0) y += (begins ? bandGap : rowGap) + extra[r - 1]!;
    // One can begin in the last row of the part before it.
    const starting = its.filter((band) => !bands[band]);
    if (r > 0 && starting.length > 0) y = Math.max(y, namesEnd + 14);
    const top = y;
    if (begins) y += bandHead;
    tops.push(y);
    heights.push(Math.max(...items.map(({ idea }) => idea?.h ?? 0)));
    y += heights[r]!;
    if (starting.length > 0) {
      const names = starting.map((band) => bandNames[band] ?? 0);
      namesEnd = top + sum(names) + 10 * (names.length - 1);
    }
    for (const band of its) {
      bands[band] = { ...(bands[band] ?? { top, firstRow: tops[r]! }), bottom: y };
    }
  });
  return { tops, heights, bands, height: Math.max(y, namesEnd) };
}

/** Where links leave an idea or reach it: along its edge, in the order of their other ends. */
function portsOf(rows: readonly Row[]): (from: Item, to: Item) => number {
  const ports = new Map<Item, Map<Item, number>>();
  for (const one of rows.flatMap(({ items }) => items)) {
    const its = new Map<Item, number>();
    for (const near of [one.up, one.down]) {
      const step = Math.min(22, (one.w * 0.72) / Math.max(1, near.length - 1));
      near
        .toSorted((a, b) => a.x - b.x)
        .forEach((other, i) => its.set(other, one.x + (i - (near.length - 1) / 2) * step));
    }
    ports.set(one, its);
  }
  return (from, to) => ports.get(from)!.get(to)!;
}

interface Drawn {
  line: string;
  arrow: string;
  /** Along it, to tell what lies under words. */
  points: Point[];
  spots: WordSpot[];
}

const ALONG = [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78];

/** Between rows, through those it passes. */
function between(
  chain: readonly Item[],
  link: LayoutLink,
  {
    ideas,
    tops,
    heights,
    ports,
  }: {
    ideas: ReadonlyMap<string, Rect>;
    tops: readonly number[];
    heights: readonly number[];
    ports: ReturnType<typeof portsOf>;
  },
): Drawn {
  const [top, bottom] = [chain[0]!, chain.at(-1)!];
  const upper = ideas.get(top.idea!.id)!;
  const lower = ideas.get(bottom.idea!.id)!;
  const isDown = link.to === bottom.idea!.id;
  const start: Point = [ports(top, chain[1]!), upper.y + upper.h + (isDown ? 3 : ARROW + 2)];
  const end: Point = [ports(bottom, chain.at(-2)!), lower.y - (isDown ? ARROW + 2 : 3)];
  const turns = [
    start,
    ...chain.slice(1, -1).flatMap(({ x, row }): Point[] => [
      [x, tops[row]! - 4],
      [x, tops[row]! + heights[row]! + 4],
    ]),
    end,
  ];
  const points: Point[] = [];
  const spots: WordSpot[] = [];
  for (let i = 0; i + 1 < turns.length; i++) {
    const [a, b] = [turns[i]!, turns[i + 1]!];
    for (let t = 0; t <= 1; t += 0.08) points.push(bend(a, b, t));
    // Every other one goes straight through a row.
    if (i % 2 === 1) continue;
    const gap = chain[i / 2]!.row;
    for (const t of ALONG) spots.push({ at: bend(a, b, t), gap, cost: Math.abs(t - 0.5) * 30 });
  }
  return {
    line: pathOf(turns),
    arrow: isDown
      ? arrowAt(end[0], lower.y - 2, true)
      : arrowAt(start[0], upper.y + upper.h + 2, false),
    points,
    spots,
  };
}

/** In a row, from the side of one to the side of the next. */
function across(from: Rect, to: Rect, row: number): Drawn {
  const y = round((from.y + from.h / 2 + to.y + to.h / 2) / 2);
  const way = from.x < to.x ? 1 : -1;
  const start = round(way > 0 ? from.x + from.w + 3 : from.x - 3);
  const tip = round(way > 0 ? to.x - 2 : to.x + to.w + 2);
  const base = round(tip - way * ARROW);
  const points = Array.from({ length: 21 }, (_, i): Point => [start + ((tip - start) * i) / 20, y]);
  return {
    line: `M${start},${y}L${base},${y}`,
    arrow: `M${tip},${y}L${base},${y - 3.5}L${base},${y + 3.5}Z`,
    points,
    spots: [{ at: [(start + tip) / 2, y], gap: row, cost: 0 }],
  };
}

/** In a row, with others between the two: below them. */
function under(from: Rect, to: Rect, row: number, low: number): Drawn {
  const way = from.x < to.x ? 1 : -1;
  const x0 = from.x + from.w / 2 + way * from.w * 0.3;
  const x1 = to.x + to.w / 2 - way * to.w * 0.3;
  const start: Point = [x0, from.y + from.h + 3];
  const end: Point = [x1, to.y + to.h + ARROW + 2];
  // So deep that the middle of the bend is at `low`.
  const depth = (low * 8 - start[1] - end[1]) / 6;
  const at = (t: number): Point => {
    const u = 1 - t;
    const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [(a + b) * x0 + (c + d) * x1, a * start[1] + (b + c) * depth + d * end[1]];
  };
  return {
    line: `M${round(x0)},${round(start[1])}C${round(x0)},${round(depth)} ${round(x1)},${round(depth)} ${round(x1)},${round(end[1])}`,
    arrow: arrowAt(x1, to.y + to.h + 2, false),
    points: Array.from({ length: 21 }, (_, i) => at(i / 20)),
    spots: [0.5, 0.42, 0.58, 0.35, 0.65].map((t) => ({
      at: at(t),
      gap: row,
      cost: Math.abs(t - 0.5) * 30,
    })),
  };
}
