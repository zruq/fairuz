import type { LayoutIdea, LayoutLink, LayoutOptions } from './layout';

/** Which ideas of a map stand in one row: by themselves, or as the learner arranged them. */
export interface RowOfIdeas {
  bands: number[];
  ideas: LayoutIdea[];
  /** All of its band is in it. */
  isWhole: boolean;
  /** Its ideas stand in the order that the learner gave them, and at the places. */
  isArranged: boolean;
}

/** The least room between two ideas that the learner puts side by side. */
export const LEAST_GAP = 16;
/** So far an idea that is new goes to the side for a row with room, before it gets one of its own. */
const FAR = 160;

const MOST_TO_SPLIT = 9;

export function toRows(
  ideas: readonly LayoutIdea[],
  links: readonly LayoutLink[],
  options: LayoutOptions,
  limits: Limits,
): RowOfIdeas[] {
  return ideas.some(({ spot }) => spot)
    ? arrangedRows(ideas, links, options, limits)
    : automaticRows(ideas, links, options, limits);
}

export const sum = (list: readonly number[]) => list.reduce((all, one) => all + one, 0);

/** What an earlier try has shown: how many ideas a band may have in a row, and which share none. */
export interface Limits {
  most: ReadonlyMap<number, number>;
  apart: ReadonlySet<number>;
}

/**
 * A band takes as few as hold its ideas, in the order of the book. Small bands one after the other
 * share a row, so that the whole stays in view.
 */
function automaticRows(
  ideas: readonly LayoutIdea[],
  links: readonly LayoutLink[],
  { width, gap, mostInRow, mostShared }: LayoutOptions,
  { most, apart }: Limits,
  /** Rows that are there already, and all of the ideas, when these are only some. */
  before: readonly RowOfIdeas[] = [],
  all = ideas,
): RowOfIdeas[] {
  const groups: RowOfIdeas[] = [];
  const bands = [...new Set(ideas.map(({ band }) => band))].toSorted((a, b) => a - b);
  for (const band of bands) {
    const own = split(
      ideas.filter((idea) => idea.band === band),
      [...before, ...groups].map((group) => group.ideas),
      links,
      all,
      (row) => rowFits(row, links, width, gap, Math.min(mostInRow, most.get(band) ?? Infinity)),
    );
    const last = groups.at(-1);
    const shared = last ? [...last.ideas, ...own.flat()] : [];
    if (
      last?.isWhole &&
      own.length === 1 &&
      last.bands.length < 2 &&
      !apart.has(band) &&
      shared.length <= mostShared &&
      rowFits(shared, links, width, gap * 1.3, mostInRow)
    ) {
      last.bands.push(band);
      last.ideas = shared;
      continue;
    }
    for (const row of own) {
      groups.push({ bands: [band], ideas: row, isWhole: own.length === 1, isArranged: false });
    }
  }
  return groups;
}

/** Whether a row holds these, with room between two that are linked for the words of the link. */
export function rowFits(
  row: readonly LayoutIdea[],
  links: readonly LayoutLink[],
  width: number,
  gap: number,
  most: number,
): boolean {
  if (row.length > most) return false;
  const ids = new Set(row.map(({ id }) => id));
  const between = gap * 1.2;
  let need = sum(row.map(({ w }) => w)) + (row.length - 1) * between;
  for (const link of links) {
    if (ids.has(link.from) && ids.has(link.to)) need += Math.max(0, link.w + 40 - between);
  }
  return need <= width;
}

/**
 * The rows of a band: of all the ways to share its ideas out over the fewest, the one whose links pass
 * the fewest rows, where no idea has more than two neighbours in its row, and that stays closest to
 * the order of the book.
 */
function split(
  band: readonly LayoutIdea[],
  before: readonly (readonly LayoutIdea[])[],
  links: readonly LayoutLink[],
  all: readonly LayoutIdea[],
  fits: (row: readonly LayoutIdea[]) => boolean,
): LayoutIdea[][] {
  for (let count = 1; count < band.length; count++) {
    if (band.length > MOST_TO_SPLIT || count === 1) {
      const rows = chunks(band, count);
      if (rows.every(fits)) return rows;
      continue;
    }
    const cost = costOfRows(band, count, before, links, all);
    let best: { rows: LayoutIdea[][]; cost: number } | null = null;
    for (const rows of waysToShareOut(
      band,
      chunks(band, count).map(({ length }) => length),
    )) {
      if (!rows.every(fits)) continue;
      const its = cost(rows);
      if (!best || its < best.cost) best = { rows, cost: its };
    }
    if (best) return best.rows;
  }
  // Even two of them are too wide for a row.
  return band.map((idea) => [idea]);
}

function costOfRows(
  band: readonly LayoutIdea[],
  count: number,
  before: readonly (readonly LayoutIdea[])[],
  links: readonly LayoutLink[],
  all: readonly LayoutIdea[],
) {
  const rowOf = new Map(before.flatMap((row, r) => row.map(({ id }) => [id, r] as const)));
  const bandOf = new Map(all.map((idea) => [idea.id, idea.band]));
  const rank = new Map(band.map(({ id }, i) => [id, i]));
  const first = before.length;
  // What comes later has no row yet: it is about so far down.
  const later = (id: string) => first + count + Math.max(0, bandOf.get(id)! - band[0]!.band - 1);
  return (rows: readonly (readonly LayoutIdea[])[]): number => {
    const here = new Map(rows.flatMap((row, r) => row.map(({ id }) => [id, first + r] as const)));
    const at = (id: string) => here.get(id) ?? rowOf.get(id) ?? later(id);
    const inRow = new Map<string, number>();
    let cost = 0;
    for (const { from, to } of links) {
      if (!here.has(from) && !here.has(to)) continue;
      const span = Math.abs(at(from) - at(to));
      cost += span;
      if (span > 0) continue;
      for (const id of [from, to]) inRow.set(id, (inRow.get(id) ?? 0) + 1);
    }
    for (const neighbours of inRow.values()) cost += 6 * Math.max(0, neighbours - 2);
    const order = rows.flat().map(({ id }) => rank.get(id)!);
    order.forEach((a, i) => order.slice(i + 1).forEach((b) => (cost += a > b ? 0.5 : 0)));
    return cost;
  };
}

/** The first one left is always in the next row, so that no way comes twice in another order. */
function* waysToShareOut<T>(list: readonly T[], sizes: readonly number[]): Generator<T[][]> {
  const [size, ...rest] = sizes;
  if (size === undefined) {
    yield [];
    return;
  }
  const [head, ...tail] = list;
  for (const others of combinations(tail, size - 1)) {
    const row = [head!, ...others];
    for (const more of waysToShareOut(
      list.filter((one) => !row.includes(one)),
      rest,
    )) {
      yield [row, ...more];
    }
  }
}

function* combinations<T>(list: readonly T[], size: number): Generator<T[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let i = 0; i <= list.length - size; i++) {
    for (const rest of combinations(list.slice(i + 1), size - 1)) yield [list[i]!, ...rest];
  }
}

/** As even as they get, one after the other. */
function chunks<T>(list: readonly T[], count: number): T[][] {
  const rows: T[][] = [];
  let at = 0;
  for (let left = count; left > 0; left--) {
    const size = Math.ceil((list.length - at) / left);
    rows.push(list.slice(at, at + size));
    at += size;
  }
  return rows;
}

// ─── As the learner arranged them ───────────────────────────────────────────────────────────────

/** Whether a row that the learner made holds these. */
export const holds = (
  row: readonly LayoutIdea[],
  links: readonly LayoutLink[],
  width: number,
  most = Infinity,
): boolean => rowFits(row, links, width, LEAST_GAP, most);

/**
 * The rows that the learner made. A band stays together and in the order of the book, whatever they
 * say: the parts of the book can be others by now. A row that this place is too narrow for becomes
 * several.
 */
function arrangedRows(
  ideas: readonly LayoutIdea[],
  links: readonly LayoutLink[],
  options: LayoutOptions,
  { most, apart }: Limits,
): RowOfIdeas[] {
  const { width, mostShared } = options;
  const all = withSpots(ideas, links, width);
  const groups: (RowOfIdeas & { row: number | null })[] = [];
  const bands = [...new Set(all.map(({ band }) => band))].toSorted((a, b) => a - b);
  for (const band of bands) {
    const own = all.filter((idea) => idea.band === band);
    if (own.some(({ spot }) => !spot)) {
      const rows = automaticRows(own, links, options, { most, apart }, groups, all);
      for (const row of rows) groups.push({ ...row, row: null });
      continue;
    }
    const byRow = [...Map.groupBy(own, ({ spot }) => spot!.row)]
      .toSorted(([a], [b]) => a - b)
      .map(([row, its]) => ({ row, ideas: its.toSorted((a, b) => a.spot!.at - b.spot!.at) }));
    // Where one part ends and the next begins, the two can share a row.
    const last = groups.at(-1);
    const [first] = byRow;
    if (
      mostShared > 0 &&
      last &&
      last.row === first!.row &&
      last.bands.length < 2 &&
      !apart.has(band) &&
      holds([...last.ideas, ...first!.ideas], links, width)
    ) {
      last.bands.push(band);
      last.ideas = [...last.ideas, ...first!.ideas];
      byRow.shift();
    }
    for (const { row, ideas: its } of byRow) {
      let count = 1;
      const fits = (some: LayoutIdea[]) => holds(some, links, width, most.get(band));
      while (count < its.length && !chunks(its, count).every(fits)) count++;
      for (const some of chunks(its, count)) {
        groups.push({ bands: [band], ideas: some, isWhole: false, isArranged: true, row });
      }
    }
  }
  return groups;
}

/**
 * An idea that came onto the map later gets a place around those the learner arranged: near what it is
 * linked to, in a row of its band that has room there, or else in a new one. A band that has nothing
 * of theirs is left to be laid out by itself.
 */
function withSpots(
  ideas: readonly LayoutIdea[],
  links: readonly LayoutLink[],
  width: number,
): LayoutIdea[] {
  const placed = new Map(ideas.filter(({ spot }) => spot).map((idea) => [idea.id, idea]));
  const isArranged = new Set([...placed.values()].map(({ band }) => band));
  for (const idea of ideas) {
    if (idea.spot || !isArranged.has(idea.band)) continue;
    const linked = new Map(
      links.flatMap(({ from, to, w }) =>
        from === idea.id ? [[to, w] as const] : to === idea.id ? [[from, w] as const] : [],
      ),
    );
    const near = [...linked.keys()].flatMap((id) => placed.get(id)?.spot?.at ?? []);
    const wanted = (near.length > 0 ? sum(near) / near.length : 0.5) * width;
    const rows = Map.groupBy(
      [...placed.values()].filter(({ band }) => band === idea.band),
      ({ spot }) => spot!.row,
    );
    let best = { row: Math.max(...rows.keys()) + 0.5, x: wanted, cost: FAR };
    for (const [row, others] of rows) {
      if (!holds([...others, idea], links, width)) continue;
      const apart = others.map((other) => ({
        x: other.spot!.at * width,
        least:
          (idea.w + other.w) / 2 + Math.max(LEAST_GAP * 1.5, (linked.get(other.id) ?? -26) + 26),
      }));
      const tried = [wanted, ...apart.flatMap(({ x, least }) => [x - least, x + least])];
      for (const x of tried) {
        const isFree =
          x >= idea.w / 2 &&
          x <= width - idea.w / 2 &&
          apart.every((other) => Math.abs(x - other.x) >= other.least - 0.5);
        const cost = Math.abs(x - wanted);
        if (isFree && cost < best.cost) best = { row, x, cost };
      }
    }
    placed.set(idea.id, { ...idea, spot: { row: best.row, at: best.x / width } });
  }
  return ideas.map((idea) => placed.get(idea.id) ?? idea);
}
