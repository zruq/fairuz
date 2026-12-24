import {
  cutsLink,
  differences,
  NOTE_ADDITION_ERROR_MAX_CHARS,
  type NoteAddition,
  type NoteSwap,
  type NoteSwapPlace,
  placesInNote,
  replaceInNote,
} from '@fairuz/contracts';
import { Fragment, type Node as ProseMirrorNode, type Schema, Slice } from '@tiptap/pm/model';
import { ReplaceStep, Transform } from '@tiptap/pm/transform';
import { isTakenBack } from './note-keeps.ts';
import {
  type BlockEdit,
  childrenOf,
  eachInMarkdown,
  editsFor,
  inMarkdown,
  isSameBlock,
  type NoteReader,
  rewritten,
  WouldLose,
} from './note-merge.ts';

/**
 * What the tutor changes in a note. It names the passage in Markdown, the only form of a note
 * it knows. What that makes of the blocks is in `note-merge.ts`. Here the passage is found, the
 * blocks are changed step by step so that the caret stays where it is, and all of it can be undone.
 */
export type NoteWriting = Pick<NoteAddition, 'id' | 'markdown' | 'place' | 'turnId'>;

/** What came of a writing: `error` when it could not be put in, else what undoes it later. */
export type Written =
  | { id: string; swap: NoteSwap | null; /** It was only put at the end. */ isAtEnd: boolean }
  | { id: string; error: string };

const positionOf = (doc: ProseMirrorNode, block: number): number => {
  let at = 0;
  for (let i = 0; i < block; i++) at += doc.child(i).nodeSize;
  return at;
};

const replaceExactly = (tr: Transform, from: number, to: number, nodes: ProseMirrorNode[]) =>
  tr.step(new ReplaceStep(from, to, new Slice(Fragment.fromArray(nodes), 0, 0)));

/** A word of a line, or something in it that is no text. */
const partsOf = (textblock: ProseMirrorNode): ProseMirrorNode[] =>
  childrenOf(textblock).flatMap((node) =>
    node.isText
      ? (node.text!.match(/[\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]/gu) ?? []).map((word) =>
          node.type.schema.text(word, node.marks),
        )
      : [node],
  );

const sizeOf = (nodes: readonly ProseMirrorNode[]) =>
  nodes.reduce((size, node) => size + node.nodeSize, 0);

/** Makes one block another with the smallest steps there are, from the end on. */
function patch(tr: Transform, at: number, was: ProseMirrorNode, now: ProseMirrorNode): void {
  if (was.eq(now)) return;
  if (was.type !== now.type || was.isLeaf) {
    replaceExactly(tr, at, at + was.nodeSize, [now]);
    return;
  }
  const inside = at + 1;
  const isText = was.isTextblock;
  const [a, b] = [isText ? partsOf(was) : childrenOf(was), isText ? partsOf(now) : childrenOf(now)];
  if (!isText && a.length === b.length) {
    let end = inside + was.content.size;
    for (let i = a.length - 1; i >= 0; i--) {
      end -= a[i]!.nodeSize;
      patch(tr, end, a[i]!, b[i]!);
    }
  } else {
    for (const { from, to, start, end } of differences(a, b, (x, y) => x.eq(y)).toReversed()) {
      const first = inside + sizeOf(a.slice(0, from));
      replaceExactly(tr, first, first + sizeOf(a.slice(from, to)), b.slice(start, end));
    }
  }
  if (!was.sameMarkup(now)) tr.setNodeMarkup(at, null, now.attrs, now.marks);
}

/** The blocks between two places, with others in their stead. */
function putBlocks(tr: Transform, { from, to, nodes }: BlockEdit): void {
  const [start, end] = [positionOf(tr.doc, from), positionOf(tr.doc, to)];
  if (to - from === 1 && nodes.length === 1) patch(tr, start, tr.doc.child(from), nodes[0]!);
  else replaceExactly(tr, start, end, nodes);
}

interface Found {
  /** The blocks it is in, from one to before another. */
  from: number;
  to: number;
  /** What these say with the new words. */
  markdown: string;
}

function find(
  blocks: readonly ProseMirrorNode[],
  { replaces, orAtEnd }: NonNullable<NoteWriting['place']>,
  markdown: string,
  reader: NoteReader,
): Found | null {
  const parts: { block: number; at: number; end: number; text: string }[] = [];
  let text = '';
  for (const [block, own] of eachInMarkdown(blocks).entries()) {
    if (!own) continue;
    if (text) text += '\n\n';
    parts.push({
      block,
      at: text.length,
      end: text.length + own.length,
      // By itself, as the blocks of the passage are.
      text: inMarkdown(blocks[block]!),
    });
    text += own;
  }

  const inText = (wanted: string) => {
    const places = placesInNote(text, wanted);
    return places.length === 1 ? places[0]! : null;
  };
  const read = reader
    .blocks(replaces)
    .map(({ node }) => inMarkdown(node))
    .filter(Boolean);
  /** Whole blocks that say the same, though the tutor writes a list with other signs. */
  const asBlocks = () => {
    if (read.length === 0) return null;
    const i = parts.findIndex((_, start) =>
      read.every((one, offset) => parts[start + offset]?.text === one),
    );
    const last = parts[i + read.length - 1];
    return i < 0 || !last ? null : { at: parts[i]!.at, length: last.end - parts[i]!.at };
  };
  // The first try of a reply is only replaced where it stands by itself, and never within a sentence
  // of the learner that has the same words.
  const place = orAtEnd
    ? asBlocks()
    : (inText(replaces) ?? asBlocks() ?? inText(read.join('\n\n')));
  if (!place) return null;
  if (cutsLink(text, place, markdown)) throw new WouldLose();

  const touched = parts.filter(({ at, end }) => at < place.at + place.length && end > place.at);
  const [first, last] = [touched[0], touched.at(-1)];
  if (!first || !last) return null;
  const around = text.slice(first.at, last.end);
  return {
    from: first.block,
    to: last.block + 1,
    markdown: replaceInNote(around, { ...place, at: place.at - first.at }, markdown),
  };
}

/** How many blocks on each side tell a place: past empty lines there is one that says something. */
const BESIDE = 3;

/** Changes that stand side by side, or with nothing but empty lines between them. */
interface Group extends BlockEdit {
  isOneForOne: boolean;
}

/**
 * Blocks that went out side by side are one place, or it could not be told later which of them was
 * first. Where one stands for another each is its own place.
 */
function groupsOf(blocks: readonly ProseMirrorNode[], edits: readonly BlockEdit[]): Group[] {
  const groups: Group[] = [];
  for (const { from, to, nodes } of edits) {
    const last = groups.at(-1);
    const isOneForOne = to - from === 1 && nodes.length === 1;
    const between = last ? blocks.slice(last.to, from) : [];
    if (last && !(last.isOneForOne && isOneForOne) && between.every((node) => !inMarkdown(node))) {
      Object.assign(last, { to, nodes: [...last.nodes, ...between, ...nodes], isOneForOne: false });
    } else groups.push({ from, to, nodes: [...nodes], isOneForOne });
  }
  return groups;
}

/**
 * Writes one thing into the note. Where it changed what is null when it only adds to the end. The
 * whole answer is null when the note has no such passage. It throws when the change would cost
 * something else that is there. In both cases nothing is done.
 */
function writeOne(
  tr: Transform,
  { markdown, place }: Pick<NoteWriting, 'markdown' | 'place'>,
  reader: NoteReader,
): { places: NoteSwapPlace[] | null; isAtEnd?: boolean } | null {
  const blocks = childrenOf(tr.doc);
  const found = place && find(blocks, place, markdown, reader);
  if (!found) {
    if (place && !place.orAtEnd) return null;
    const nodes = reader.blocks(markdown).map(({ node }) => node);
    if (nodes.length > 0) replaceExactly(tr, tr.doc.content.size, tr.doc.content.size, nodes);
    return nodes.length > 0 || place ? { places: null, isAtEnd: nodes.length > 0 } : null;
  }

  const edits = editsFor(blocks.slice(found.from, found.to), found.markdown, reader)
    .map(({ from, to, nodes }) => ({ from: from + found.from, to: to + found.from, nodes }))
    .filter(({ from, to, nodes }) => !isSameAs(blocks.slice(from, to), nodes));
  if (edits.length === 0) return { places: null };
  // A note is never without a line.
  if (rewritten(blocks.map(asOld), edits).length === 0) {
    edits.at(-1)!.nodes = [reader.schema.nodes.paragraph!.create()];
  }
  const groups = groupsOf(blocks, edits);
  const after = rewritten(blocks.map(asOld), groups);

  // On a copy, so that half of a change is never in the note.
  const copy = new Transform(tr.doc);
  for (const group of groups.toReversed()) putBlocks(copy, group);
  if (!isSameAs(childrenOf(copy.doc), after)) throw new WouldLose();
  for (const step of copy.steps) tr.step(step);

  let moved = 0;
  return {
    places: groups.map(({ from, to, nodes }): NoteSwapPlace => {
      const at = from + moved;
      moved += nodes.length - (to - from);
      const before = blocks.slice(from, to);
      return {
        at,
        before: before.map(asJson),
        after: nodes.map(asJson),
        left: after
          .slice(Math.max(0, at - BESIDE), at)
          .toReversed()
          .map(asJson),
        right: after.slice(at + nodes.length, at + nodes.length + BESIDE).map(asJson),
        elsewhere: runsOf(after, before).length,
      };
    }),
  };
}

/**
 * Tells one note from any other. Empty lines at its end say nothing, as the editor puts one there by
 * itself, and neither does the picture of a sketch, which the app changes.
 */
function signOf(blocks: readonly ProseMirrorNode[]): string {
  let last = blocks.length;
  while (last > 0 && blocks[last - 1]!.type.name === 'paragraph' && !blocks[last - 1]!.childCount) {
    last--;
  }
  const said = JSON.stringify(blocks.slice(0, last), function (this: unknown, key, value: unknown) {
    const isOfSketch = key === 'drawingId' && Boolean((this as { itemId?: unknown }).itemId);
    return isOfSketch ? undefined : value;
  });
  // FNV-1a, twice, from two beginnings.
  let [a, b] = [0x811c9dc5, 0x01000193];
  for (let i = 0; i < said.length; i++) {
    a = Math.imul(a ^ said.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ said.charCodeAt(i), 0x85ebca6b);
  }
  return `${said.length}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

/** Writes all of it into the note, in this order. What can't be put in changes nothing. */
export function writeInNote(
  tr: Transform,
  writings: readonly NoteWriting[],
  reader: NoteReader,
): Written[] {
  let reply: string | null | undefined;
  return writings.map(({ id, turnId, ...writing }): Written => {
    const blocks = childrenOf(tr.doc);
    try {
      const done = writeOne(tr, writing, reader);
      if (!done) return { id, error: 'The note does not have that passage.' };
      if (!done.places) return { id, swap: null, isAtEnd: done.isAtEnd === true };
      // Undo is for a whole reply, so the note from before is kept once for each.
      const isFirst = reply === undefined || reply !== turnId;
      reply = turnId;
      return {
        id,
        isAtEnd: false,
        swap: {
          places: done.places,
          note: isFirst ? blocks.map(asJson) : null,
          was: signOf(blocks),
          is: signOf(childrenOf(tr.doc)),
        },
      };
    } catch (err) {
      const said = err instanceof Error ? err.message : 'Could not insert Markdown.';
      return { id, error: said.slice(0, NOTE_ADDITION_ERROR_MAX_CHARS) };
    }
  });
}

const asOld = (node: ProseMirrorNode) => ({ node });
const asJson = (node: ProseMirrorNode): unknown => node.toJSON();
const isSameAs = (a: readonly ProseMirrorNode[], b: readonly ProseMirrorNode[]) =>
  a.length === b.length && a.every((node, i) => node.eq(b[i]!));

/** Where these blocks stand one after the other. */
function runsOf(blocks: readonly ProseMirrorNode[], wanted: readonly ProseMirrorNode[]): number[] {
  if (wanted.length === 0) return [];
  return blocks.flatMap((_, at) =>
    at + wanted.length <= blocks.length &&
    wanted.every((node, i) => isSameBlock(node, blocks[at + i]!))
      ? [at]
      : [],
  );
}

interface Place {
  at: number;
  before: ProseMirrorNode[];
  after: ProseMirrorNode[];
  /** The nearest first. */
  left: ProseMirrorNode[];
  right: ProseMirrorNode[];
  elsewhere: number;
}

/** For each editor its own: what one made of it is nothing to another. */
const placesIn = new WeakMap<Schema, WeakMap<NoteSwap, Place[]>>();
/** Looked at with every change in the note. One that this editor does not know is left out. */
function placesOf(schema: Schema, swap: NoteSwap): Place[] {
  let known = placesIn.get(schema);
  if (!known) placesIn.set(schema, (known = new WeakMap()));
  let places = known.get(swap);
  if (!places) {
    const toNode = (json: unknown) => schema.nodeFromJSON(json);
    places = swap.places.flatMap(({ before, after, left, right, ...place }) => {
      try {
        return {
          ...place,
          before: before.map(toNode),
          after: after.map(toNode),
          left: left.map(toNode),
          right: right.map(toNode),
        };
      } catch {
        return [];
      }
    });
    known.set(swap, places);
  }
  return places;
}

/** As much as a block with words on one side says. */
const SURE = 4;

/** How sure it is that something stood here, by what is beside it. An edge or a blank line says little. */
function weigh(is: readonly ProseMirrorNode[], was: readonly ProseMirrorNode[]): number {
  let weight = 0;
  for (let i = 0; i < BESIDE; i++) {
    const [now, then] = [is[i], was[i]];
    if (!now || !then) return weight + (!now && !then ? 2 : 0);
    if (!isSameBlock(now, then)) return weight;
    if (inMarkdown(now)) return weight + 4;
    weight++;
  }
  return weight;
}

type Standing =
  /** As the tutor made it, from one block to before another. */
  | { is: 'there'; from: number; to: number }
  /** What was there before is there again. */
  | { is: 'back' }
  /** The learner wrote in it since, or took it out. */
  | { is: 'gone' };

function standingOf(blocks: readonly ProseMirrorNode[], place: Place): Standing {
  if (runsOf(blocks, place.before).length > place.elsewhere) return { is: 'back' };
  const found = foundAgain(blocks, place);
  if (!found) return { is: 'gone' };
  return { is: 'there', from: found.from, to: found.from + place.after.length };
}

/** Where what the tutor made most likely stands, and how much beside it says so. */
function foundAgain(
  blocks: readonly ProseMirrorNode[],
  { at, after, left, right }: Place,
): { from: number; weight: number } | null {
  const candidates =
    after.length > 0
      ? runsOf(blocks, after)
      : Array.from({ length: blocks.length + 1 }, (_, i) => i);
  let best: { from: number; weight: number } | null = null;
  for (const from of candidates) {
    const end = from + after.length;
    const weight =
      weigh(blocks.slice(Math.max(0, from - BESIDE), from).toReversed(), left) +
      weigh(blocks.slice(end, end + BESIDE), right);
    // Where only something is missing, what stands beside it is all that tells the place.
    if (after.length === 0 && weight < 2) continue;
    const isCloser = best !== null && Math.abs(from - at) < Math.abs(best.from - at);
    if (!best || weight > best.weight || (weight === best.weight && isCloser)) {
      best = { from, weight };
    }
  }
  return best;
}

/**
 * Which places of a change were taken back. That is remembered and not looked up anew: once they write
 * there again, it looks as if they had written over the change.
 */
export type TakenBack = ReadonlySet<number>;

/** What can be told of that when a note opens, when nobody has seen how it came about. */
export function takenBackAtOpening(
  doc: ProseMirrorNode,
  changes: readonly { swap: NoteSwap; isUndone: boolean }[],
): TakenBack[] {
  const { schema } = doc.type;
  const blocks = childrenOf(doc);
  return changes.map(({ swap, isUndone }, i) => {
    const later = changes.slice(i + 1).filter((one) => !one.isUndone);
    const madeLater = later.flatMap((one) =>
      placesOf(schema, one.swap).flatMap(({ after }) => after),
    );
    const places = placesOf(schema, swap).map((place) => {
      const { is } = standingOf(blocks, place);
      // What is only missing tells little by itself.
      const isSure = place.after.length > 0 && (foundAgain(blocks, place)?.weight ?? 0) >= SURE;
      // The server may not have heard that it came back. Another reply can have done the same since.
      const isBySomeOther = place.after.every((node) => hasBlock(madeLater, node));
      if (isUndone) return !(is === 'there' && isSure && !isBySomeOther);
      // The old words can stand somewhere else as well, while the change is where it was.
      return is === 'back' && !isSure;
    });
    return new Set(places.flatMap((isBack, k) => (isBack ? [k] : [])));
  });
}

/** What one step in the note did to each place of a change, and null where it did nothing. */
export function didStep(
  was: ProseMirrorNode,
  now: ProseMirrorNode,
  swap: NoteSwap,
): ('came in' | 'went back' | null)[] {
  const [before, after] = [childrenOf(was), childrenOf(now)];
  return placesOf(now.type.schema, swap).map((place) => {
    const more = (nodes: readonly ProseMirrorNode[]) =>
      runsOf(after, nodes).length - runsOf(before, nodes).length;
    const [made, old] = [more(place.after), more(place.before)];
    if (made > 0 || old < 0) return 'came in';
    // The old words elsewhere say nothing, as long as the change stands where it did.
    const isOut = place.after.length === 0 || made < 0;
    return isOut && (old > 0 || place.before.length === 0) ? 'went back' : null;
  });
}

/** Whether all that a change did was taken back. */
export const isAllBack = ({ places }: NoteSwap, back: TakenBack | undefined): boolean =>
  places.length > 0 && places.every((_, k) => back?.has(k));

/** Whether anything that says something stood there before, and would be lost with the place. */
const hadWords = ({ before }: Place): boolean => before.some((node) => inMarkdown(node) !== '');

/** Those of the changes, first to last, of which taking them back would do anything. */
export function canTakeBack(
  doc: ProseMirrorNode,
  swaps: readonly NoteSwap[],
  back: readonly TakenBack[] = [],
): number[] {
  const { schema } = doc.type;
  const blocks = childrenOf(doc);
  return swaps.flatMap((swap, i) => {
    const isAny = placesOf(schema, swap).some((place, k) => {
      if (back[i]?.has(k)) return false;
      const { is } = standingOf(blocks, place);
      return is === 'there' || (is === 'gone' && hadWords(place));
    });
    return isAny ? [i] : [];
  });
}

/** One note made another with the smallest steps there are. */
function turnInto(tr: Transform, now: readonly ProseMirrorNode[]): void {
  const was = childrenOf(tr.doc);
  for (const { from, to, start, end } of differences(was, now, (a, b) => a.eq(b)).toReversed()) {
    const [a, b] = [was.slice(from, to), now.slice(start, end)];
    if (a.length === b.length && a.every((node, i) => node.type === b[i]!.type)) {
      for (let i = a.length - 1; i >= 0; i--) {
        putBlocks(tr, { from: from + i, to: from + i + 1, nodes: [b[i]!] });
      }
    } else putBlocks(tr, { from, to, nodes: b });
  }
}

/** The note from before these changes, when it is still as the last of them left it. */
function noteBefore(doc: ProseMirrorNode, swaps: readonly NoteSwap[]): ProseMirrorNode[] | null {
  const [first, last] = [swaps[0], swaps.at(-1)];
  if (!first?.note || last!.is !== signOf(childrenOf(doc))) return null;
  // Nobody wrote between two of them either.
  if (swaps.some(({ was }, i) => i > 0 && was !== swaps[i - 1]!.is)) return null;
  try {
    const blocks = first.note.map((json) => doc.type.schema.nodeFromJSON(json));
    return blocks.length > 0 ? blocks : null;
  } catch {
    return null;
  }
}

export interface TakingBack {
  /** Of how many places the learner wrote in since. What stood there is at the end of the note. */
  atEnd: number;
  /** It was not sure that nothing would be lost by it, so the note is as it was. */
  isLeft: boolean;
}

/**
 * Puts back what stood there before some of the changes. When nobody wrote in the note since, it is
 * the one from before again. Else it goes place by place, the last one first, and what the learner
 * wrote stays. Where that was in such a place, what stood there goes to the end of the note.
 */
export function takeBackChanges(
  tr: Transform,
  swaps: readonly NoteSwap[],
  which: readonly number[],
  back: readonly TakenBack[] = [],
): TakingBack {
  const sorted = which.toSorted((a, b) => a - b);
  const chosen = sorted.map((i) => swaps[i]!);
  const copy = new Transform(tr.doc);
  const before = noteBefore(tr.doc, chosen);
  if (before) {
    turnInto(copy, before);
    if (isSameAs(childrenOf(copy.doc), before)) {
      for (const step of copy.steps) tr.step(step);
      return { atEnd: 0, isLeft: false };
    }
  }

  let taken: ByPlace | null = null;
  try {
    taken = takeBackByPlace(tr.doc, swaps, sorted, back);
  } catch (err) {
    console.error('[fairuz] a change in a note could not be taken back:', err);
  }
  if (!taken) return { atEnd: 0, isLeft: true };
  for (const step of taken.steps) tr.step(step);
  return { atEnd: taken.atEnd, isLeft: false };
}

interface ByPlace {
  steps: Transform['steps'];
  atEnd: number;
}

/** Null when it is not sure that nothing is lost by it. */
function takeBackByPlace(
  doc: ProseMirrorNode,
  swaps: readonly NoteSwap[],
  sorted: readonly number[],
  isBack: readonly TakenBack[],
): ByPlace | null {
  const { schema } = doc.type;
  let atEnd = 0;
  const [put, out]: [ProseMirrorNode[], ProseMirrorNode[]] = [[], []];
  const byPlace = new Transform(doc);
  for (const i of sorted.toReversed()) {
    const back: ProseMirrorNode[] = [];
    const places = placesOf(schema, swaps[i]!);
    // One of them has something that this editor does not know.
    if (places.length < swaps[i]!.places.length) return null;
    for (const [k, place] of [...places.entries()].toReversed()) {
      if (isBack[i]?.has(k)) continue;
      const standing = standingOf(childrenOf(byPlace.doc), place);
      if (standing.is === 'there') {
        const { from, to } = standing;
        // A note is never without a line.
        const isAll = place.before.length === 0 && to - from === byPlace.doc.childCount;
        const nodes = isAll ? [schema.nodes.paragraph!.create()] : place.before;
        putBlocks(byPlace, { from, to, nodes });
        put.push(...place.after);
        back.unshift(...place.before);
      } else if (standing.is === 'gone' && hadWords(place)) {
        const end = byPlace.doc.childCount;
        putBlocks(byPlace, { from: end, to: end, nodes: place.before });
        back.push(...place.before);
        atEnd++;
      }
    }
    // What an earlier one of them put there went again with that.
    out.splice(0, out.length, ...back, ...out.filter((node) => !hasBlock(put, node)));
  }
  const [now, after] = [childrenOf(doc), childrenOf(byPlace.doc)];
  const isInPlace = atEnd === 0 && sorted.length === 1;
  return isTakenBack({ now, after, put, out, isInPlace }) ? { steps: byPlace.steps, atEnd } : null;
}

const hasBlock = (blocks: readonly ProseMirrorNode[], wanted: ProseMirrorNode): boolean =>
  blocks.some((block) => isSameBlock(block, wanted));

/** A block that is different because of a change, or where one is missing: beside it. */
export interface ChangeMark {
  from: number;
  to: number;
  is: 'changed' | 'cut-before' | 'cut-after';
}

export function changeMarks(
  doc: ProseMirrorNode,
  swaps: readonly NoteSwap[],
  back: readonly TakenBack[] = [],
): ChangeMark[] {
  const blocks = childrenOf(doc);
  const markOf = (block: number, is: ChangeMark['is']): ChangeMark => {
    const from = positionOf(doc, block);
    return { from, to: from + blocks[block]!.nodeSize, is };
  };
  return swaps
    .flatMap((swap, i) => placesOf(doc.type.schema, swap).filter((_, k) => !back[i]?.has(k)))
    .flatMap((place) => {
      const standing = standingOf(blocks, place);
      if (standing.is !== 'there') return [];
      const { from, to } = standing;
      if (to > from) return blocks.slice(from, to).map((_, i) => markOf(from + i, 'changed'));
      if (from < blocks.length) return markOf(from, 'cut-before');
      return from > 0 ? markOf(from - 1, 'cut-after') : [];
    });
}
