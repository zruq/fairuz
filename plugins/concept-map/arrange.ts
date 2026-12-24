import {
  type Layout,
  type LayoutIdea,
  type LayoutLink,
  layoutMap,
  type LayoutOptions,
  type Rect,
  type Spot,
} from './layout';
import { holds } from './rows';

/**
 * Arranging a map by hand. An idea goes to a place in one of the rows of its part of the book,
 * or in a new row there, and all others keep theirs, but for the room it needs. What is kept is no
 * point on the paper but a row and a share of its width, so that it holds in a wider and in a
 * narrower window, and links still find their way around ideas.
 */
export type Spots = Record<string, Spot>;

/** What a map was laid out of. */
export interface LaidOut {
  ideas: readonly LayoutIdea[];
  links: readonly LayoutLink[];
  options: LayoutOptions;
  layout: Layout;
}

/** A row that an idea can go to. */
export interface Target {
  row: number;
  /** A new one, before that. */
  isNew: boolean;
  /** Where its middle is, or would be. */
  y: number;
}

/** Between a row and a new one at the edge of a part. */
const BEYOND = 34;

export function targetsFor(id: string, { ideas, links, options, layout }: LaidOut): Target[] {
  const byId = new Map(ideas.map((idea) => [idea.id, idea]));
  const { band } = byId.get(id)!;
  const rows = layout.rows.flatMap((ids, row) => {
    const bands = ids.map((one) => byId.get(one)!.band);
    if (!bands.includes(band)) return [];
    const boxes = ids.map((one) => layout.ideas.get(one)!);
    const others = ids.filter((one) => one !== id);
    const isOwn = others.length < ids.length;
    const isLastOfPart = isOwn && bands.filter((one) => one === band).length === 1;
    return {
      row,
      top: Math.min(...boxes.map(({ y }) => y)),
      bottom: Math.max(...boxes.map(endOf)),
      hasRoom:
        isOwn ||
        holds(
          [...others, id].map((one) => byId.get(one)!),
          links,
          options.width,
        ),
      // Beside a row that it has to itself, a new one would be the same. And where two parts of the
      // book share a row, none of the second goes above it, and none of the first alone below it.
      canGoAbove: others.length > 0 && !bands.some((one) => one < band),
      canGoBelow: others.length > 0 && !(isLastOfPart && bands.some((one) => one > band)),
    };
  });
  const targets: Target[] = [];
  rows.forEach(({ row, top, bottom, hasRoom, canGoAbove, canGoBelow }, i) => {
    const before = rows[i - 1];
    if (canGoAbove && (before?.canGoBelow ?? true)) {
      targets.push({ row, isNew: true, y: before ? (before.bottom + top) / 2 : top - BEYOND });
    }
    if (hasRoom) targets.push({ row, isNew: false, y: (top + bottom) / 2 });
    if (i === rows.length - 1 && canGoBelow) {
      targets.push({ row: row + 1, isNew: true, y: bottom + BEYOND });
    }
  });
  return targets;
}

/** The one that is nearest to where the middle of the idea is held. */
export const nearestTo = (targets: readonly Target[], y: number): Target =>
  targets.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a));

/** The middle of an idea, held at `x`, so that all of it is on the paper. */
export const within = (x: number, w: number, width: number): number =>
  Math.max(w / 2, Math.min(width - w / 2, x));

/** What is saved after a move, and where the idea comes to be with that. */
export interface Moved {
  spots: Spots;
  middle: number;
}

/**
 * Puts an idea somewhere: its middle comes to be at `x`, or as near to it as the others can make room.
 *
 * A window can be too narrow for what they made in a wider one. So only what the move changes is
 * written down, in terms of what is saved, and not how all of it stands in this window. The place of an
 * idea that the tutor took off stays as well, for when that is taken back.
 */
export function moveTo(saved: Spots, id: string, target: Target, x: number, laid: LaidOut): Moved {
  const { ideas, links, options } = laid;
  const lay = (spots: Spots | Record<string, LayoutIdea['spot']>): LaidOut => {
    const next = ideas.map((idea) => ({ ...idea, spot: spots[idea.id]! }));
    return { ideas: next, links, options, layout: layoutMap(next, links, options) };
  };
  const middleIn = ({ layout }: LaidOut) => {
    const box = layout.ideas.get(id)!;
    return box.x + box.w / 2;
  };
  const { w } = ideas.find((idea) => idea.id === id)!;
  const row = target.isNew ? target.row - 0.5 : target.row;
  const at = within(x, w, options.width) / options.width;
  const here = lay({ ...spotsIn(laid), [id]: { row, at, isHeld: true } });

  const changed = onlyWhatChanged(saved, id, target, laid, here);
  const there = changed && lay(changed);
  if (there && JSON.stringify(there.layout.rows) === JSON.stringify(here.layout.rows)) {
    return { spots: inWholeRows(changed), middle: middleIn(there) };
  }
  return { spots: inWholeRows(withThoseGone(saved, spotsIn(here))), middle: middleIn(here) };
}

/** `here` is how all of it stands in this window after the move. Null where that has to be saved. */
function onlyWhatChanged(
  saved: Spots,
  id: string,
  target: Target,
  laid: LaidOut,
  here: LaidOut,
): Spots | null {
  const known = laid.layout.rows.map((ids) =>
    ids.map((one) => saved[one]?.row).find((row) => row !== undefined),
  );
  if (known.every((row) => row === undefined)) return null;
  const rows: number[] = [];
  known.forEach((row, i) => {
    const before = rows[i - 1] ?? -1;
    const after = known.slice(i).find((one) => one !== undefined) ?? before + 2;
    rows.push(row ?? (before + after) / 2);
  });
  let row = rows[target.row]!;
  if (target.isNew) {
    const [before, after] = [rows[target.row - 1], rows[target.row]];
    // Between two pieces of what is one row elsewhere.
    if (before !== undefined && after !== undefined && before >= after) return null;
    row =
      before === undefined ? after! - 1 : after === undefined ? before + 1 : (before + after) / 2;
  }
  const { width } = laid.options;
  const [now, then] = [spotsIn(laid), spotsIn(here)];
  const next: Spots = { ...saved };
  laid.layout.rows.forEach((ids, i) => {
    for (const one of ids) {
      const kept = saved[one] ?? { row: rows[i]!, at: now[one]!.at };
      const isWhereSaved = Math.abs(kept.at - now[one]!.at) * width < 1;
      next[one] = isWhereSaved ? { ...kept, at: then[one]!.at } : kept;
    }
  });
  // Between its neighbours it is as far from each as here, wherever those are saved to be.
  const beside = here.layout.rows.find((ids) => ids.includes(id))!;
  const place = beside.indexOf(id);
  const [left, right] = [beside[place - 1], beside[place + 1]];
  const [lowHere, highHere] = [left ? then[left]!.at : 0, right ? then[right]!.at : 1];
  const [low, high] = [left ? next[left]!.at : 0, right ? next[right]!.at : 1];
  const share = (then[id]!.at - lowHere) / Math.max(1e-6, highHere - lowHere);
  next[id] = { row, at: low + share * (high - low) };
  return next;
}

/** They stand with those that they shared a row with, or else after what was above them. */
function withThoseGone(saved: Spots, spots: Spots): Spots {
  const present = Object.keys(spots).filter((id) => saved[id]);
  const gone = Object.entries(saved).flatMap(([id, { row, at }]) => {
    if (spots[id]) return [];
    const near = present
      .filter((one) => saved[one]!.row <= row)
      .toSorted((a, b) => saved[b]!.row - saved[a]!.row)[0];
    if (!near) return [[id, { row: -0.5, at }]];
    const isSame = saved[near]!.row === row;
    return [[id, { row: spots[near]!.row + (isSame ? 0 : 0.5), at }]];
  });
  return { ...spots, ...Object.fromEntries(gone) };
}

function inWholeRows(spots: Spots): Spots {
  const rows = [...new Set(Object.values(spots).map(({ row }) => row))].toSorted((a, b) => a - b);
  return Object.fromEntries(
    Object.entries(spots).map(([id, { row, at }]) => [id, { row: rows.indexOf(row), at }]),
  );
}

const spotsIn = ({ layout, options }: LaidOut): Spots =>
  Object.fromEntries(
    layout.rows.flatMap((ids, row) =>
      ids.map((id) => {
        const { x, w } = layout.ideas.get(id)!;
        return [id, { row, at: Math.max(0, Math.min(1, (x + w / 2) / options.width)) }];
      }),
    ),
  );

const endOf = ({ y, h }: Rect) => y + h;
