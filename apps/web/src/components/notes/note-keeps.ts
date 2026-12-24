import { serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { BEGINS, isWithin, sameUnits, STANDS_IN, type Unit, unitsOf } from './note-units.ts';

/**
 * The last look at a change of the tutor before it is made, and at one that is taken back. It
 * knows nothing of how that was done (`note-merge.ts`, `note-changes.ts`): both have to be wrong at
 * once for something to be lost.
 */

interface Expected {
  is: string;
  seen: readonly string[];
  /** Null when it can be anything: a word of the tutor's own. */
  unseen: string | null;
}

/**
 * What has to stand in the note, word by word. `before` are its blocks, `read` what their Markdown
 * says, and `written` what the tutor made of that. What the tutor left as it reads stays as it is,
 * with all that Markdown does not say of it. What reads otherwise is as the tutor wrote it, and each
 * thing that can be said of a word is looked at by itself.
 */
function expected(before: Unit[], read: Unit[], written: Unit[]): Expected[] {
  const [readIs, writtenIs] = [sameUnits(before, read), sameUnits(read, written)];
  const isRead = new Set(readIs);
  const kept = new Set<number>();
  for (const inRead of writtenIs) if (inRead >= 0) kept.add(readIs[inRead]!);

  /** What no Markdown has, such as a line break in a cell, stays with what stands beside it. */
  const [with_, ahead] = [new Map<number, Unit[]>(), new Map<number, Unit[]>()];
  const next = (from: number, step: 1 | -1, isIt: (k: number) => boolean) => {
    for (let k = from + step; before[k]; k += step) if (isIt(k)) return k;
    return null;
  };
  for (const [k, unit] of before.entries()) {
    if (isRead.has(k)) continue;
    const isOfLine = (i: number) => before[i]!.line === unit.line && isRead.has(i);
    const hasLine = next(k, -1, isOfLine) !== null || next(k, 1, isOfLine) !== null;
    // One in a line goes with that. One that is a line itself stays while either side of it does.
    const isIt = (i: number) => kept.has(i) && isOfLine(i);
    const beside = (step: 1 | -1) => {
      if (hasLine) return next(k, step, isIt);
      const i = next(k, step, (one) => isRead.has(one));
      return i !== null && kept.has(i) ? i : null;
    };
    const [left, right] = [beside(-1), beside(1)];
    if (left !== null) with_.set(left, [...(with_.get(left) ?? []), unit]);
    else if (right !== null) ahead.set(right, [...(ahead.get(right) ?? []), unit]);
  }

  /** What is said of a word: as the tutor wrote it where that is new, and else as it is. */
  const said = (now: Unit, inRead: number, parts = now.seen.length): string[] => {
    const [reads, old] = [read[inRead]!.seen, before[readIs[inRead]!]!.seen];
    // In a list that became a paragraph nothing begins as it did.
    const depthOf = (seen: readonly string[]) => seen[STANDS_IN]!.split(' > ').length;
    const isMoved = reads[STANDS_IN] !== now.seen[STANDS_IN] && depthOf(old) !== depthOf(now.seen);
    return now.seen.map((one, i) =>
      i < parts && one === reads[i] && !(isMoved && i === BEGINS) ? old[i]! : one,
    );
  };
  const isThere = (inRead: number | undefined): inRead is number =>
    inRead !== undefined && inRead >= 0 && readIs[inRead]! >= 0;
  const stoodThere = replacedBy(read, written, writtenIs);

  return written.flatMap((unit, j): Expected[] => {
    const inRead = writtenIs[j]!;
    if (inRead < 0) {
      const { is } = unit;
      const place = stoodThere[j];
      if (isThere(place) && read[place]!.seen[STANDS_IN] === unit.seen[STANDS_IN]) {
        return [{ is, seen: said(unit, place), unseen: null }];
      }
      // What it stands in is what the word beside it does.
      const beside = [j - 1, j + 1].find(
        (k) => written[k]?.line === unit.line && isThere(writtenIs[k]),
      );
      const seen = beside === undefined ? unit.seen : said(unit, writtenIs[beside]!, STANDS_IN + 1);
      return [{ is, seen, unseen: null }];
    }
    const was = readIs[inRead]!;
    // A sign that only reading the Markdown made of something, such as the box of a checklist.
    if (was < 0) return [];
    const old = before[was]!;
    const seen = said(unit, inRead);
    const withIt = (hidden: Unit[] | undefined): Expected[] =>
      (hidden ?? []).map((one) =>
        one.seen[STANDS_IN] === old.seen[STANDS_IN]
          ? { ...one, seen: [seen[STANDS_IN]!, ...one.seen.slice(1)] }
          : one,
      );
    return [...withIt(ahead.get(was)), { ...old, seen }, ...withIt(with_.get(was))];
  });
}

/** For each new word the one it was written in place of, where there is one. */
function replacedBy(
  read: readonly Unit[],
  written: readonly Unit[],
  writtenIs: Int32Array,
): (number | undefined)[] {
  const isKept = new Set(writtenIs);
  const all: (number | undefined)[] = written.map(() => undefined);
  let j = 0;
  while (j < written.length) {
    if (writtenIs[j]! >= 0) {
      j++;
      continue;
    }
    let end = j;
    while (end < written.length && writtenIs[end]! < 0) end++;
    const from = j > 0 ? writtenIs[j - 1]! + 1 : 0;
    let to = from;
    while (to < read.length && !isKept.has(to)) to++;
    for (let k = j; k < end && to > from; k++) all[k] = Math.min(from + k - j, to - 1);
    j = end;
  }
  return all;
}

/** An item of a list: what sign it has, and the words that stand after that. */
interface Item {
  sign: 'ticked' | 'open' | 'none';
  /** What it is counted as, in a list with numbers. */
  number?: number;
  words: string;
}
const signOf = (box: string | null | undefined): Item['sign'] =>
  box ? (box === ' ' ? 'open' : 'ticked') : 'none';
const ADDRESS = /\]\((?:[^()\n"]|"[^"\n]*"|\([^()\n]*\))*\)/g;
const wordsOnly = (markdown: string) =>
  (markdown.replace(ADDRESS, ']').match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).join(' ');

const FENCED = /(`{3,}|~{3,})[^\n`]*\n(?:[\s\S]*?\n)??[ \t>]*\1[`~]*[ \t]*$/gm;
const FORMULA = /^[ \t>]*\$\$[ \t]*\n[\s\S]*?\n[ \t>]*\$\$[ \t]*$/gm;

/** The items that a text in Markdown has by the look of its lines, whatever reading it makes of them. */
function itemsBySign(markdown: string): Item[] {
  const items: Item[] = [];
  /** How far in the paragraph begins that a line goes on with, where it does. */
  let paragraph: number | null = null;
  let isAfterBlank = true;
  for (const line of markdown.replace(FENCED, '').replace(FORMULA, '').split('\n')) {
    let rest = line.replace(/^[ \t>]+/, '');
    const at = line.length - rest.length;
    const isNumbered = /^\d{1,9}[.)](?:[ \t]|$)/.test(rest);
    // In a paragraph only `1.` begins a list with numbers: `3. Stock` in an address does not.
    const isBlock = /^(?:[-*+]|1[.)])(?:[ \t]|$)|^#{1,6}[ \t]/.test(rest);
    if (isNumbered && !isBlock && paragraph !== null && at >= paragraph) continue;
    const isText = rest !== '' && !isNumbered && !isBlock;
    paragraph = isText ? (isAfterBlank ? at : paragraph) : null;
    isAfterBlank = rest === '';
    if (/^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(rest)) continue;
    for (;;) {
      const [marker] = /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)/.exec(rest) ?? [];
      if (!marker) break;
      rest = rest.slice(marker.length);
      const [box, sign] = /^\[([ xX])\](?:[ \t]+|$)/.exec(rest) ?? [];
      rest = rest.slice(box?.length ?? 0);
      const number = /^\d/.test(marker) ? { number: Number.parseInt(marker, 10) } : {};
      items.push({ sign: signOf(sign), ...number, words: wordsOnly(rest) });
    }
  }
  return items;
}

function itemOf(node: ProseMirrorNode): Item {
  const { checked } = node.attrs as { checked?: boolean };
  const content = node.children.map((child) => child.toJSON() as unknown);
  return {
    sign: node.type.name === 'listItem' ? 'none' : checked ? 'ticked' : 'open',
    words: wordsOnly(serializeProseMirrorToMarkdown({ type: 'doc', content })),
  };
}

function itemsIn(blocks: readonly ProseMirrorNode[]): Item[] {
  const items: Item[] = [];
  for (const block of blocks) {
    block.descendants((node) => {
      if (/^(?:list|task)Item$/.test(node.type.name)) items.push(itemOf(node));
    });
  }
  return items;
}

/** An item can go on after the words of its first line. */
const beginsWith = (item: Item, words: string) => `${item.words} `.startsWith(words && `${words} `);

/** How many of these are not among the others. */
function missing(items: readonly Item[], from: readonly Item[]): number {
  const left = [...from];
  let count = 0;
  for (const { sign, words } of items.toSorted((a, b) => b.words.length - a.words.length)) {
    const i = left.findIndex((one) => one.sign === sign && beginsWith(one, words));
    if (i < 0) count++;
    else left.splice(i, 1);
  }
  return count;
}

const codeIn = (blocks: readonly ProseMirrorNode[]) => {
  let count = 0;
  const look = ({ type }: ProseMirrorNode) => {
    if (type.spec.code || type.name === 'mermaidBlock') count++;
  };
  for (const block of blocks) {
    look(block);
    block.descendants(look);
  }
  return count;
};

/**
 * Whether each line that begins an item is one in the note, with its box as it was written, and
 * nothing became code that was not written as that. Reading a list can go wrong as a whole: one line
 * too far in is words of the line above it, or code.
 */
function hasLists(
  markdown: { before: string; written: string },
  blocks: Record<'before' | 'read' | 'after', readonly ProseMirrorNode[]>,
): boolean {
  const unread = missing(itemsBySign(markdown.before), itemsIn(blocks.read));
  if (missing(itemsBySign(markdown.written), itemsIn(blocks.after)) > unread) return false;
  const fences = (text: string) => text.match(FENCED)?.length ?? 0;
  const fresh = fences(markdown.written) - fences(markdown.before);
  return codeIn(blocks.after) - codeIn(blocks.before) <= fresh;
}

/** The items of each list with numbers. */
function numberedIn(blocks: readonly ProseMirrorNode[]): Item[][] {
  const lists: Item[][] = [];
  const look = (node: ProseMirrorNode) => {
    if (node.type.name !== 'orderedList') return;
    const start = (node.attrs as { start?: number }).start ?? 1;
    lists.push(node.children.map((item, i) => ({ ...itemOf(item), number: start + i })));
  };
  for (const block of blocks) {
    look(block);
    block.descendants(look);
  }
  return lists;
}

/**
 * Whether each number that the tutor wrote before an item is the one that is shown. In a list of the
 * note they are counted anew, as when one is taken out, and so they are where all have the same.
 */
function showsNumbers(
  markdown: { written: string },
  blocks: Record<'before' | 'after', readonly ProseMirrorNode[]>,
): boolean {
  const wasIn = new Set(
    numberedIn(blocks.before).flatMap((list) => list.map(({ words }) => words)),
  );
  const said = itemsBySign(markdown.written).filter(({ number }) => number !== undefined);
  const places = numberedIn(blocks.after).map((items) => ({
    isOld: items.some(({ words }) => wasIn.has(words)),
    wrong: new Set<number>(),
    items,
  }));
  for (const { number, words } of said) {
    const all = places.filter(({ items }) => items.some((one) => beginsWith(one, words)));
    const isShown = all.some(({ items }) =>
      items.some((one) => one.number === number && beginsWith(one, words)),
    );
    if (isShown || all.length === 0 || all.some(({ isOld }) => isOld)) continue;
    // Written `1.` for each, the first is shown so and the others count on.
    if (all.some(({ items }) => items[0]!.number === number)) continue;
    return false;
  }
  return true;
}

/** The words of a text and how often it has each. */
const wordsIn = (markdown: string) => {
  const counts = new Map<string, number>();
  for (const [word] of markdown.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
};

/**
 * Whether reading the tutor's text dropped a word of the note, which it does without a word itself: a
 * row of a table can have more cells than the first one, as with a `|` in a formula. What is dropped
 * of the note's own Markdown does not count.
 */
function dropsWords(
  markdown: { before: string; written: string },
  blocks: Record<'before' | 'read' | 'written' | 'after', readonly ProseMirrorNode[]>,
): boolean {
  const [says, ...others] = [blocks.before, blocks.read, blocks.written, blocks.after]
    .map((nodes) => ({ type: 'doc', content: nodes.map((node) => node.toJSON() as unknown) }))
    .map((doc) => serializeProseMirrorToMarkdown(doc));
  // The number of an item is no word of theirs. One that they typed is, and has a backslash.
  const before = wordsIn(says!.replace(/^([ \t>]*)\d{1,9}[.)](?=[ \t]|$)/gm, '$1'));
  const [read, written, after] = others.map(wordsIn);
  const [own, theirs] = [wordsIn(markdown.before), wordsIn(markdown.written)];
  return [...before].some(([word, count]) => {
    if ((after!.get(word) ?? 0) >= count) return false;
    const dropped = (theirs.get(word) ?? 0) - (written!.get(word) ?? 0);
    return dropped > Math.max(0, (own.get(word) ?? 0) - (read!.get(word) ?? 0));
  });
}

/** Whether the note has all that it should after a change, and nothing else. */
export function isAsWritten(blocks: {
  /** What the blocks say, and what the tutor made of that. */
  markdown: { before: string; written: string };
  before: readonly ProseMirrorNode[];
  read: readonly ProseMirrorNode[];
  written: readonly ProseMirrorNode[];
  after: readonly ProseMirrorNode[];
}): boolean {
  if (!hasLists(blocks.markdown, blocks) || !showsNumbers(blocks.markdown, blocks)) return false;
  if (dropsWords(blocks.markdown, blocks)) return false;
  const [before, read, written, after] = [
    unitsOf(blocks.before),
    unitsOf(blocks.read),
    unitsOf(blocks.written),
    unitsOf(blocks.after),
  ];
  const wanted = expected(before, read, written);

  return (
    wanted.length === after.length &&
    wanted.every(({ is, seen, unseen }, i) => {
      const one = after[i]!;
      const isSeen = seen.every((says, k) => says === one.seen[k]);
      return is === one.is && isSeen && (unseen === null || unseen === one.unseen);
    })
  );
}

const countOf = (units: readonly Unit[]) => {
  const counts = new Map<string, number>();
  for (const { is } of units) counts.set(is, (counts.get(is) ?? 0) + 1);
  return counts;
};

/**
 * Whether taking changes back lost nothing: all that they took out is there again, in its order when
 * it went back to its places, and all that was in the note but for what they had put there.
 */
export function isTakenBack(blocks: {
  now: readonly ProseMirrorNode[];
  after: readonly ProseMirrorNode[];
  /** What the changes had put in the note, and what they had taken out. */
  put: readonly ProseMirrorNode[];
  out: readonly ProseMirrorNode[];
  isInPlace: boolean;
}): boolean {
  const [after, out] = [unitsOf(blocks.after), unitsOf(blocks.out)];
  const [counts, put] = [countOf(after), countOf(unitsOf(blocks.put))];
  const has = (is: string, count: number) => (counts.get(is) ?? 0) >= count;
  return (
    [...countOf(out)].every(([is, count]) => has(is, count)) &&
    [...countOf(unitsOf(blocks.now))].every(([is, count]) => has(is, count - (put.get(is) ?? 0))) &&
    (!blocks.isInPlace || isWithin(out, after))
  );
}
