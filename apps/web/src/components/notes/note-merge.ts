import { differences, serializeEachBlock, serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import { Fragment, type Mark, type Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import type { Schema } from '@tiptap/pm/model';
import { Transform } from '@tiptap/pm/transform';
import { isAsWritten } from './note-keeps.ts';
import { markdownToBlocks, markdownToWords } from './note-markdown.ts';
import { sameUnits, SEEN_MARKS, unitsOf } from './note-units.ts';

/**
 * Puts what the tutor wrote in Markdown into blocks of a note that say more than Markdown can: a
 * sketch in a list, underlined words, a list in a table. So a block is never made anew from its
 * Markdown where that can be helped. Only the words that differ are written into it, and what comes
 * out has to read as the tutor wrote it. Whatever way it was done, `note-keeps.ts` has the last look:
 * where something of the note would be lost, nothing is changed (`WouldLose`).
 */
export class WouldLose extends Error {
  constructor() {
    super('This can’t be changed without losing something else that is there.');
  }
}

/** A block as the tutor wrote it. */
export interface NewBlock {
  node: ProseMirrorNode;
  /** Null for one within another. */
  markdown: string | null;
  /** It is a block of the note, which has moved. */
  isOld?: boolean;
}

export interface NoteReader {
  schema: Schema;
  blocks: (markdown: string) => NewBlock[];
  /** What stands in a line, without a look at whether it begins like a list. */
  words: (markdown: string) => ProseMirrorNode[];
  /** What the Markdown of a block says when it is read again. None when it can't be read. */
  again: (block: ProseMirrorNode) => readonly ProseMirrorNode[];
}

export function noteReader(
  schema: Schema,
  options: Parameters<typeof markdownToBlocks>[1] = {},
): NoteReader {
  const toNode = (json: unknown) => {
    const node = schema.nodeFromJSON(json);
    node.check();
    return node;
  };
  const known = new WeakMap<ProseMirrorNode, readonly ProseMirrorNode[]>();
  const blocks = (markdown: string) =>
    markdownToBlocks(markdown, options).map((one) => ({
      node: toNode(one.node),
      markdown: one.markdown,
    }));
  return {
    schema,
    blocks,
    words: (markdown) => markdownToWords(markdown, options).map(toNode),
    again: (block) => {
      let read = known.get(block);
      if (read === undefined) {
        try {
          read = blocks(inMarkdown(block)).map(({ node }) => node);
        } catch {
          // Then it is one that Markdown can't say.
          read = [];
        }
        known.set(block, read);
      }
      return read;
    },
  };
}

const markdownOf = new WeakMap<ProseMirrorNode, string>();
/** A block never changes: one that is written in is another one. */
export function inMarkdown(block: ProseMirrorNode): string {
  let markdown = markdownOf.get(block);
  if (markdown === undefined) {
    markdown = serializeProseMirrorToMarkdown({ type: 'doc', content: [block.toJSON()] });
    markdownOf.set(block, markdown);
  }
  return markdown;
}

export function childrenOf(parent: ProseMirrorNode | Fragment): ProseMirrorNode[] {
  const children: ProseMirrorNode[] = [];
  parent.forEach((child) => children.push(child));
  return children;
}

const idOf = ({ attrs }: ProseMirrorNode): unknown =>
  attrs.itemId ?? attrs.drawingId ?? attrs.cropId ?? null;

/** The same block. The picture of a sketch is the app's to change, and says nothing about that. */
export function isSameBlock(a: ProseMirrorNode, b: ProseMirrorNode): boolean {
  if (a === b) return true;
  if (a.type !== b.type || a.childCount !== b.childCount || a.nodeSize !== b.nodeSize) return false;
  if (a.type.name === 'pluginItem') {
    return a.attrs.itemId === b.attrs.itemId && a.attrs.caption === b.attrs.caption;
  }
  if (a.isText || a.isLeaf) return a.eq(b);
  return a.sameMarkup(b) && childrenOf(a).every((child, i) => isSameBlock(child, b.child(i)));
}

/** What each block says beside the others: two lists in a row have signs of their own. */
export const eachInMarkdown = (blocks: readonly ProseMirrorNode[]): string[] =>
  serializeEachBlock({ type: 'doc', content: blocks.map((block) => block.toJSON() as unknown) });

/** Any space is as good as another, but for a blank line. */
const folded = (markdown: string) =>
  markdown.replace(/\s+/g, (space) => (space.split('\n').length > 2 ? '\n\n' : ' ')).trim();

const WORDS = /[\p{L}\p{N}\p{M}]+|\s+|[^\p{L}\p{N}\p{M}\s]/gu;
const wordsOf = (markdown: string) =>
  [...markdown.matchAll(WORDS)].map(({ 0: word, index }) => ({
    at: index,
    end: index + word.length,
    word: word.trim() ? word : folded(`a${word}b`),
  }));

/** Other text in place of what is from one place to another in the Markdown of a block. */
interface Rewrite {
  from: number;
  to: number;
  text: string;
}

function rewrites(was: string, now: string): Rewrite[] {
  const [a, b] = [wordsOf(was), wordsOf(now)];
  const place = (words: typeof a, i: number, end: number) => words[i]?.at ?? end;
  return differences(a, b, (x, y) => x.word === y.word).map(({ from, to, start, end }) => ({
    from: place(a, from, was.length),
    to: to > from ? a[to - 1]!.end : place(a, from, was.length),
    text: end > start ? now.slice(b[start]!.at, b[end - 1]!.end) : '',
  }));
}

// From the private use area, so no note holds it.
const MARKER = '\uE020';

/** Where text can stand in a block, in the order of the text. */
function placesFor(block: ProseMirrorNode): number[] {
  const places: number[] = [];
  const add = (textblock: ProseMirrorNode, start: number) => {
    for (let at = 0; at <= textblock.content.size; at++) places.push(start + at);
  };
  if (block.isTextblock) add(block, 0);
  else {
    block.descendants((child, at) => {
      if (child.isTextblock) add(child, at + 1);
      return !child.isTextblock;
    });
  }
  return places;
}

type Side = 'left' | 'right';
function marksAt(block: ProseMirrorNode, at: number, side: Side): readonly Mark[] {
  const { nodeBefore, nodeAfter } = block.resolve(at);
  const beside = side === 'left' ? (nodeBefore ?? nodeAfter) : (nodeAfter ?? nodeBefore);
  return beside?.isText ? beside.marks : [];
}

const textIn = (schema: Schema, text: string, marks: readonly Mark[] = []) =>
  new Slice(Fragment.from(schema.text(text, marks)), 0, 0);

/** Where a place in the block is in its Markdown, on this side of the signs that stand between. */
function offsetOf(block: ProseMirrorNode, at: number, side: Side): number {
  const marker = textIn(block.type.schema, MARKER, marksAt(block, at, side));
  return inMarkdown(block.replace(at, at, marker)).indexOf(MARKER);
}

/** The first of the sorted places for which this holds; their number when there is none. */
function firstOf(places: readonly number[], holds: (at: number) => boolean): number {
  let [low, high] = [0, places.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (holds(places[middle]!)) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** With more of them the block says something else altogether. */
const MOST_REWRITES = 60;
/** Whose marks new words take on: of those they stand for, of those beside them, or none. */
const MARKS_OF = ['replaced', 'left', 'right', 'none'] as const;

/**
 * The block with nothing underlined in a line of which no word stays, unless all of it was. In a
 * translation nobody can tell which words those are now.
 */
function plainWhereAllOther(
  block: ProseMirrorNode,
  rewritten: readonly { from: number; to: number }[],
): ProseMirrorNode {
  const isUnseen = ({ type }: Mark) => !SEEN_MARKS.has(type.name);
  const visit = (node: ProseMirrorNode, inside: number): ProseMirrorNode => {
    const children = childrenOf(node);
    let at = inside;
    if (!node.isTextblock) {
      const seen = children.map((child) => {
        const from = at;
        at += child.nodeSize;
        return child.isLeaf ? child : visit(child, from + 1);
      });
      return seen.every((child, i) => child === children[i])
        ? node
        : node.copy(Fragment.fromArray(seen));
    }
    const unseen = new Set<string>();
    let [isTouched, isKept] = [false, false];
    for (const child of children) {
      for (const { 0: word, index } of child.text?.matchAll(/[\p{L}\p{N}\p{M}]+/gu) ?? []) {
        const [from, to] = [at + index, at + index + word.length];
        const isOther = rewritten.some((one) => one.from < to && from < one.to);
        isTouched ||= isOther;
        isKept ||= !isOther;
        unseen.add(JSON.stringify(child.marks.filter(isUnseen)));
      }
      at += child.nodeSize;
    }
    if (!isTouched || isKept || unseen.size < 2) return node;
    const plain = children.map((child) =>
      child.mark(child.marks.filter((mark) => !isUnseen(mark))),
    );
    return node.copy(Fragment.fromArray(plain));
  };
  return visit(block, 0);
}

/** The block with other words in places of its Markdown, when each is within one line of text. */
function withRewrites(
  block: ProseMirrorNode,
  all: readonly Rewrite[],
  reader: NoteReader,
  isRight: (block: ProseMirrorNode) => boolean,
): ProseMirrorNode | null {
  if (all.length > MOST_REWRITES) return null;
  const places = placesFor(block);
  const found: { from: number; to: number; text: string }[] = [];
  for (const { from, to, text } of all) {
    const start = places[firstOf(places, (at) => offsetOf(block, at, 'right') >= from)];
    const after = firstOf(places, (at) => offsetOf(block, at, 'left') > to);
    if (start === undefined) return null;
    const end = Math.max(start, places[after - 1] ?? start);
    if (!block.resolve(start).sameParent(block.resolve(end))) return null;
    found.push({ from: start, to: end, text });
  }

  const plain = plainWhereAllOther(block, found);
  for (const whose of MARKS_OF) {
    let result = plain;
    try {
      for (const { from, to, text } of found.toReversed()) {
        const marks =
          whose === 'none'
            ? []
            : whose === 'replaced' && to > from
              ? marksAt(result, from, 'right')
              : marksAt(
                  result,
                  whose === 'right' ? to : from,
                  whose === 'right' ? 'right' : 'left',
                );
        const { parent, parentOffset } = result.resolve(from);
        const isCode = parent.type.spec.code === true;
        // The space after a box is none of its text.
        const line = parentOffset === 0 ? text.trimStart() : text;
        const words = isCode ? (text ? [reader.schema.text(text)] : []) : inLine(line, reader);
        // Words that stand for others take on all of theirs. Those that only stand beside them are not
        // underlined for that.
        const isUnder = result.resolve(to).nodeAfter?.marks ?? [];
        const taken = marks.filter(
          (mark) => to > from || SEEN_MARKS.has(mark.type.name) || mark.isInSet(isUnder),
        );
        const marked = words.map((word) =>
          word.mark(taken.reduce((set, mark) => mark.addToSet(set), word.marks)),
        );
        result = result.replace(from, to, new Slice(Fragment.fromArray(marked), 0, 0));
      }
    } catch {
      continue;
    }
    if (isRight(result)) return result;
  }
  return null;
}

/** Words of a line with the spaces around them, which reading Markdown drops. */
function inLine(text: string, reader: NoteReader): ProseMirrorNode[] {
  const [, before = '', words = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
  const space = (is: string) => (is ? [reader.schema.text(' ')] : []);
  return [...space(before), ...(words ? reader.words(words) : []), ...space(after)];
}

/** A block of the note, with what its Markdown says. */
interface OldBlock {
  node: ProseMirrorNode;
  again: ProseMirrorNode | null;
  /** The Markdown of the block reads as several, and `again` is only one of them. */
  isPart?: boolean;
}

/** What stands in what, without the words. */
const frameOf = (node: ProseMirrorNode): string =>
  node.isTextblock || node.isLeaf
    ? node.type.name
    : `${node.type.name}(${childrenOf(node).map(frameOf).join()})`;

/** Whether nothing would be mangled if the block were made anew from its Markdown. */
const isFaithful = ({ node, again, isPart }: OldBlock): boolean =>
  !isPart && again !== null && folded(inMarkdown(again)) === folded(inMarkdown(node));

/** Whether a new block says all that the tutor wrote, so that nothing it kept of the old is mangled. */
const isWhole = ({ node, markdown, isOld }: NewBlock): boolean =>
  isOld === true || (markdown !== null && folded(inMarkdown(node)) === folded(markdown));

/** The block with the attributes that the tutor changed, such as a box that is ticked. */
function withAttrs({ node, again }: OldBlock, now: ProseMirrorNode): ProseMirrorNode {
  if (!again || again.sameMarkup(now)) return node;
  const changed = Object.fromEntries(
    Object.entries(now.attrs).filter(([name, value]) => again.attrs[name] !== value),
  );
  return node.type.create({ ...node.attrs, ...changed }, node.content, node.marks);
}

function merged(old: OldBlock, now: NewBlock, reader: NoteReader): ProseMirrorNode {
  const { node, again } = old;
  if (isLineOfText(node) && isLineOfText(now.node) && node.type !== now.node.type) {
    // A paragraph that becomes a heading, with the same words but for some.
    const inOther = now.node.type.create(now.node.attrs, node.content);
    return merged(
      { node: inOther, again: now.node.type.create(now.node.attrs, again?.content) },
      now,
      reader,
    );
  }
  if (node.type === now.node.type) {
    // Only what is said of the block itself, such as a box that is ticked.
    if (again && !node.isLeaf && again.content.eq(now.node.content))
      return withAttrs(old, now.node);
    // A picture or a sketch keeps what Markdown does not say of it, such as its size.
    if (node.isLeaf) {
      if (idOf(node) === null || idOf(node) !== idOf(now.node)) return now.node;
      const { caption, alt } = now.node.attrs as { caption?: string; alt?: string };
      const said = node.type.name === 'noteImage' ? { caption, alt } : { caption };
      return node.type.create({ ...node.attrs, ...said });
    }
    if (node.type.spec.code) return now.node;

    const base = withAttrs(old, now.node);
    // Other words altogether take on nothing of those that stood there.
    if (isLineOfText(node) && !haveWordsInCommon(base, now.node)) return now.node;
    const wanted = now.markdown ?? (isFaithful(old) ? inMarkdown(now.node) : null);
    if (wanted !== null) {
      const all = rewrites(inMarkdown(base), wanted);
      // Another line can be another item of a list, which only reading it tells.
      const isInLine = all.every((one) => isWithinLine(one, inMarkdown(base)));
      const isRight = (result: ProseMirrorNode) => {
        const reads = reader.again(result);
        if (isInLine && folded(inMarkdown(result)) === folded(wanted)) {
          // Only spaces tell which list an item is in.
          return reads.length !== 1 || frameOf(reads[0]!) === frameOf(now.node);
        }
        const read = isFaithful(old) ? reads : [];
        return read.length === 1 && isSameBlock(read[0]!, now.node);
      };
      if (all.length === 0 && isRight(base)) return base;
      const written = withRewrites(base, all, reader, isRight);
      if (written) return written;
      if (!isFaithful(old) && all.length > 1) {
        const span = [wholeOf(all, inMarkdown(base), wanted)];
        const inOne = withRewrites(base, span, reader, isRight);
        if (inOne) return inOne;
      }
    }
    if (node.isTextblock && (isFaithful(old) || isWhole(now))) return base.copy(now.node.content);

    const isAligned =
      !node.isTextblock &&
      again?.type === node.type &&
      again.childCount === node.childCount &&
      childrenOf(node).every((child, i) => child.type === again.child(i).type);
    if (isAligned) {
      const inside = childrenOf(node).map((child, i) => ({ node: child, again: again.child(i) }));
      const blocks = childrenOf(now.node).map((child) => ({ node: child, markdown: null }));
      const content = Fragment.fromArray(rewritten(inside, mergeBlocks(inside, blocks, reader)));
      if (!node.type.validContent(content)) throw new WouldLose();
      return base.copy(content);
    }
  }
  if (!isFaithful(old) && !isWhole(now)) throw new WouldLose();
  return now.node;
}

function haveWordsInCommon(a: ProseMirrorNode, b: ProseMirrorNode): boolean {
  const wordsIn = (node: ProseMirrorNode) => node.textContent.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const words = new Set(wordsIn(a));
  return wordsIn(b).some((word) => words.has(word));
}

const isLineOfText = ({ isTextblock, type }: ProseMirrorNode) => isTextblock && !type.spec.code;

const isWithinLine = ({ from, to, text }: Rewrite, was: string): boolean =>
  !text.includes('\n') && !was.slice(from, to).includes('\n');

/** From the first rewrite to the last, as one. */
function wholeOf(all: readonly Rewrite[], was: string, now: string): Rewrite {
  const [{ from }, { to }] = [all[0]!, all.at(-1)!];
  return { from, to, text: now.slice(from, now.length - (was.length - to)) };
}

/** Other blocks in place of those from one to before another. */
export interface BlockEdit {
  from: number;
  to: number;
  nodes: ProseMirrorNode[];
}

function mergeBlocks(
  olds: readonly OldBlock[],
  news: readonly NewBlock[],
  reader: NoteReader,
): BlockEdit[] {
  const isSame = ({ again }: OldBlock, { node }: NewBlock) =>
    again !== null && isSameBlock(again, node);
  const edits: BlockEdit[] = [];
  const all = differences(olds, news, isSame);
  /** Those that went from their place. One that says the same elsewhere has only moved. */
  const gone = all.flatMap(({ from, to }) => olds.slice(from, to)).filter(({ isPart }) => !isPart);
  const moved = (now: NewBlock): NewBlock => {
    const i = gone.findIndex((old) => isSame(old, now));
    const [old] = i < 0 ? [] : gone.splice(i, 1);
    return old ? { node: old.node, markdown: null, isOld: true } : now;
  };
  for (const { from, to, start, end } of all) {
    const [was, now] = [olds.slice(from, to), news.slice(start, end).map(moved)];
    if (was.some(({ isPart }) => isPart)) {
      // It goes as a whole or not at all.
      const isCut = [olds[from - 1], olds[to]].some((beside) =>
        was.some(({ node }) => beside?.node === node),
      );
      if (isCut || !now.every(isWhole)) throw new WouldLose();
      edits.push({ from, to, nodes: now.map(({ node }) => node) });
      continue;
    }
    let at = 0;
    const takeOut = (until: number) => {
      for (; at < until; at++) edits.push({ from: from + at, to: from + at + 1, nodes: [] });
    };
    for (const one of now) {
      // The one it stands for: at the same place, or else the next of its kind.
      const i = one.isOld
        ? -1
        : was.length === now.length
          ? at
          : was.findIndex(({ node }, k) => k >= at && node.type === one.node.type);
      if (i < 0) {
        edits.push({ from: from + at, to: from + at, nodes: [one.node] });
        continue;
      }
      takeOut(i);
      edits.push({ from: from + i, to: from + i + 1, nodes: [merged(was[i]!, one, reader)] });
      at = i + 1;
    }
    takeOut(was.length);
  }
  return edits;
}

/** The blocks with these edits made. */
export function rewritten(
  olds: readonly Pick<OldBlock, 'node'>[],
  edits: readonly BlockEdit[],
): ProseMirrorNode[] {
  const nodes: ProseMirrorNode[] = [];
  let at = 0;
  for (const edit of edits) {
    for (; at < edit.from; at++) nodes.push(olds[at]!.node);
    nodes.push(...edit.nodes);
    at = edit.to;
  }
  for (; at < olds.length; at++) nodes.push(olds[at]!.node);
  return nodes;
}

/** The blocks where only words within lines are different, or null when more is. */
function inPlaces(
  blocks: readonly ProseMirrorNode[],
  markdown: string,
  reader: NoteReader,
): BlockEdit[] | null {
  let text = '';
  const each = eachInMarkdown(blocks);
  const parts = blocks.flatMap((node, block) => {
    const own = each[block]!;
    if (!own) return [];
    if (text) text += '\n\n';
    const at = text.length;
    text += own;
    // By itself a list has the usual signs, which are as long as the others.
    return [
      { block, node, own: inMarkdown(node), at, end: text.length, rewrites: [] as Rewrite[] },
    ];
  });
  for (const one of rewrites(text, markdown)) {
    const part = parts.find(({ at, end }) => at <= one.from && one.to <= end);
    if (!part || !isWithinLine(one, text)) return null;
    part.rewrites.push({ ...one, from: one.from - part.at, to: one.to - part.at });
  }
  const edits: BlockEdit[] = [];
  for (const { block, node, own, rewrites: all } of parts) {
    if (all.length === 0) continue;
    const wanted = folded(
      all.reduceRight((now, { from, to, text: words }) => {
        return now.slice(0, from) + words + now.slice(to);
      }, own),
    );
    // Without any words it is no block any more.
    if (!wanted) return null;
    const written = withRewrites(node, all, reader, (now) => folded(inMarkdown(now)) === wanted);
    if (!written) return null;
    edits.push({ from: block, to: block + 1, nodes: [written] });
  }
  return edits;
}

/** Words and things of the note keep what Markdown does not say of them, wherever they stand now. */
function withUnseen(
  before: readonly ProseMirrorNode[],
  read: readonly ProseMirrorNode[],
  after: readonly ProseMirrorNode[],
  { schema }: NoteReader,
): ProseMirrorNode[] {
  if (after.length === 0) return [];
  const [was, is] = [unitsOf(before), unitsOf(after)];
  const same = sameUnits(was, is);
  const reads = new Map(unitsOf(read).map((unit) => [unit.is, unit]));
  const tr = new Transform(schema.topNodeType.create(null, [...after]));
  const unseenOf = (node: ProseMirrorNode) =>
    node.marks.filter(({ type }) => !SEEN_MARKS.has(type.name));
  for (const [j, now] of is.entries()) {
    const old = same[j]! < 0 ? null : was[same[j]!]!;
    if (!old || (old.unseen === now.unseen && old.seen.at(-1) === now.seen.at(-1))) continue;
    if (now.node.isText) {
      // With the space up to the next word, when that was underlined with it.
      const [nextOld, next] = [was[same[j]! + 1], is[j + 1]];
      const isOn = next && same[j + 1] === same[j]! + 1 && nextOld!.node === old.parts.at(-1)!.node;
      let at = now.at;
      for (const [i, { node, size }] of old.parts.entries()) {
        const isLast = i === old.parts.length - 1;
        const end = isLast && isOn && next.line === now.line ? next.at : at + size;
        for (const mark of unseenOf(node)) tr.addMark(at, end, mark);
        at += size;
      }
      continue;
    }
    const { caption, alt, pageNum, label, resourceId, language } = now.node.attrs as Record<
      string,
      unknown
    >;
    const said =
      now.node.type.name === 'pluginItem'
        ? { caption }
        : now.node.type.name === 'noteImage'
          ? { caption, alt, pageNum }
          : now.node.type.name === 'codeBlock'
            ? { language }
            : { label, pageNum, resourceId };
    // A caption that only reading the Markdown made is none of the tutor's.
    const isAsRead = reads.get(now.is)?.seen.at(-1) === now.seen.at(-1);
    tr.setNodeMarkup(now.at, null, { ...old.node.attrs, ...(isAsRead ? {} : said) });
  }
  return tr.doc.children.slice();
}

/** The ids of all pictures and sketches in the blocks. */
function picturesIn(blocks: readonly ProseMirrorNode[]): string[] {
  const ids: string[] = [];
  const add = (node: ProseMirrorNode) => {
    const id = /^(?:pluginItem|noteImage)$/.test(node.type.name) ? idOf(node) : null;
    if (typeof id === 'string') ids.push(id);
  };
  for (const block of blocks) {
    add(block);
    block.descendants(add);
  }
  return ids;
}

/** What to change in these blocks for them to read like this. Blank lines stay where they are. */
export function editsFor(
  blocks: readonly ProseMirrorNode[],
  markdown: string,
  reader: NoteReader,
): BlockEdit[] {
  const nodesOf = (all: readonly NewBlock[]) => all.map(({ node }) => node);
  const own = eachInMarkdown(blocks).filter(Boolean).join('\n\n');
  const read = nodesOf(reader.blocks(own));
  const written = nodesOf(reader.blocks(markdown));
  /** The edits with what Markdown does not say, or null when something would be lost with them. */
  const whole = (edits: readonly BlockEdit[]): BlockEdit[] | null => {
    const all = rewritten(
      blocks.map((node) => ({ node })),
      edits,
    );
    const after = withUnseen(blocks, read, all, reader);
    // One that the tutor still names is not to go, though its link can't be read any more.
    const left = picturesIn(after);
    const isGone = (id: string) => !left.includes(id) && markdown.includes(id);
    if (picturesIn(blocks).some(isGone)) return null;
    const says = { before: own, written: markdown };
    if (!isAsWritten({ markdown: says, before: blocks, read, written, after })) return null;
    let moved = 0;
    return edits.map(({ from, to, nodes }) => {
      const start = from + moved;
      moved += nodes.length - (to - from);
      return { from, to, nodes: after.slice(start, start + nodes.length) };
    });
  };

  // Words can be the same where spaces are not, as when an item of a list moves in.
  const inLines = inPlaces(blocks, markdown, reader);
  const edits = (inLines && whole(inLines)) ?? whole(anew(blocks, markdown, reader));
  if (!edits) throw new WouldLose();
  return edits;
}

function anew(
  blocks: readonly ProseMirrorNode[],
  markdown: string,
  reader: NoteReader,
): BlockEdit[] {
  const written = blocks.flatMap((node, block): (OldBlock & { block: number })[] => {
    if (!inMarkdown(node)) return [];
    const again = reader.again(node);
    if (again.length < 2) return [{ block, node, again: again[0] ?? null }];
    return again.map((one) => ({ block, node, again: one, isPart: true }));
  });
  return mergeBlocks(written, reader.blocks(markdown), reader).map(({ from, to, nodes }) => {
    if (to > from) return { from: written[from]!.block, to: written[to - 1]!.block + 1, nodes };
    const before = written[from - 1];
    const at = before ? before.block + 1 : 0;
    return { from: at, to: at, nodes };
  });
}
