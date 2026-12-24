import { differences } from '@fairuz/contracts';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/** Where these are in `seen`. */
export const STANDS_IN = 0;
export const BEGINS = 1;

/** One word, sign, picture or sketch of a note, with all that is true of it. */
export interface Unit {
  /** What it is: the same word, or the same picture. */
  is: string;
  /** What Markdown says of it: what it stands in, what begins with it, a space before it, its marks. */
  seen: readonly string[];
  /** What Markdown can't say: that it is underlined, the size of a sketch. */
  unseen: string;
  /** The line it is in. */
  line: number;
  /** Where it is among the blocks, and what has it. */
  at: number;
  size: number;
  node: ProseMirrorNode;
  /** Of a word: the text it is in, or several when its marks change within it. */
  parts: readonly Part[];
}
interface Part {
  node: ProseMirrorNode;
  size: number;
}

export const SEEN_MARKS: ReadonlySet<string> = new Set([
  'bold',
  'italic',
  'strike',
  'highlight',
  'code',
  'link',
]);
const WORDS = /[\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}\s]/gu;

const nameOf = ({ type, attrs }: ProseMirrorNode): string => {
  const { level, checked, tone, start, colspan, rowspan } = attrs as Record<string, unknown>;
  return `${type.name} ${JSON.stringify([level, checked, tone, start, colspan, rowspan])}`;
};

/** `seen` is only what is true of the thing itself, without where it stands. */
interface Said {
  is: string;
  seen: string;
  unseen: string;
}

/** What a thing is, and what is true of it. Null for what is only a frame for others. */
function thing(node: ProseMirrorNode): Said | null {
  const attrs = node.attrs as Record<string, unknown>;
  const say = (...values: unknown[]) => JSON.stringify(values.map((value) => value ?? ''));
  switch (node.type.name) {
    case 'pluginItem':
      return {
        is: `item ${String(attrs.itemId)}`,
        seen: say(attrs.caption),
        unseen: say(attrs.height, attrs.title),
      };
    case 'noteImage':
      return {
        is: `picture ${String(attrs.drawingId ?? attrs.cropId)}`,
        seen: say(attrs.caption, attrs.alt, attrs.pageNum),
        unseen: say(attrs.resourceId),
      };
    case 'pdfCitation':
      return {
        is: say('page', attrs.resourceId, attrs.pageNum, attrs.label, attrs.passage),
        seen: '',
        unseen: say(attrs.cropId),
      };
    case 'codeBlock':
      return { is: say('code', node.textContent), seen: say(attrs.language), unseen: '' };
    default:
      return node.isLeaf ? { is: say(node.type.name, attrs), seen: '', unseen: '' } : null;
  }
}

/** What of a text goes from one place to another. */
function partsWithin(run: readonly Part[], from: number, to: number): Part[] {
  let at = 0;
  return run.flatMap(({ node, size }) => {
    const [start, end] = [Math.max(at, from), Math.min(at + size, to)];
    at += size;
    return end > start ? [{ node, size: end - start }] : [];
  });
}

/** The marks of a word, with how many letters have them where that is not all of it. */
function marksOf(parts: readonly Part[], isSeen: boolean): string {
  const all: { marks: string; size: number }[] = [];
  for (const { node, size } of parts) {
    const marks = node.marks
      .filter(({ type }) => SEEN_MARKS.has(type.name) === isSeen)
      .map(({ type, attrs }) => (type.name === 'link' ? `link ${String(attrs.href)}` : type.name))
      .toSorted()
      .join();
    const last = all.at(-1);
    if (last?.marks === marks) last.size += size;
    else all.push({ marks, size });
  }
  return all.length === 1
    ? all[0]!.marks
    : all.map(({ marks, size }) => `${marks}:${size}`).join('|');
}

/** All that blocks have in them, in the order of the text. */
export function unitsOf(blocks: readonly ProseMirrorNode[]): Unit[] {
  const units: Unit[] = [];
  let line = 0;
  const walk = (node: ProseMirrorNode, at: number, path: readonly string[], begins: number) => {
    const add = (
      one: Said,
      from: number,
      size: number,
      has: ProseMirrorNode,
      starts: number | null,
      isApart = false,
      parts: Part[] = [],
    ) => {
      const seen = [path.join(' > '), String(starts ?? 'within'), String(isApart), one.seen];
      units.push({ ...one, seen, line, at: from, size, node: has, parts });
    };
    const whole = thing(node);
    if (whole) {
      line++;
      add(whole, at, node.nodeSize, node, begins);
      return;
    }
    const inside = at + 1;
    if (!node.isTextblock) {
      node.forEach((child, offset, i) => {
        walk(child, inside + offset, [...path, nameOf(node)], i === 0 ? begins : path.length + 1);
      });
      return;
    }

    line++;
    path = [...path, nameOf(node)];
    let isFirst = true;
    let isApart = false;
    const put = (one: Said, start: number, size: number, has: ProseMirrorNode, parts?: Part[]) => {
      add(one, start, size, has, isFirst ? begins : null, isApart && !isFirst, parts);
      isFirst = false;
      isApart = false;
    };
    /** Text that goes on from one node to the next, where a mark can end in the middle of a word. */
    let run: Part[] = [];
    let from = inside;
    const putRun = () => {
      const text = run.map((part) => part.node.text!).join('');
      let end = 0;
      for (const { 0: word, index } of text.matchAll(WORDS)) {
        if (index > end) isApart = true;
        end = index + word.length;
        const parts = partsWithin(run, index, end);
        const said = {
          is: `word ${word}`,
          seen: marksOf(parts, true),
          unseen: marksOf(parts, false),
        };
        put(said, from + index, word.length, parts[0]!.node, parts);
      }
      if (end < text.length) isApart = true;
      run = [];
    };
    node.forEach((child, offset) => {
      if (child.isText) {
        if (run.length === 0) from = inside + offset;
        run.push({ node: child, size: child.nodeSize });
        return;
      }
      putRun();
      const inline = thing(child);
      if (inline) put(inline, inside + offset, child.nodeSize, child);
    });
    putRun();
  };
  let at = 0;
  for (const block of blocks) {
    walk(block, at, [], 0);
    at += block.nodeSize;
  }
  return units;
}

interface Line {
  says: string;
  from: number;
  to: number;
}
function linesOf(units: readonly Unit[]): Line[] {
  const lines: Line[] = [];
  for (const [i, { line, is }] of units.entries()) {
    if (i > 0 && units[i - 1]!.line === line) {
      const last = lines.at(-1)!;
      last.says += `\n${is}`;
      last.to = i + 1;
    } else lines.push({ says: is, from: i, to: i + 1 });
  }
  return lines;
}

/**
 * For each unit of the second list, which one of the first it is, or -1 for a new one. Lines that are
 * the same go together first, then the words between them, and at last lines that moved.
 */
export function sameUnits(a: readonly Unit[], b: readonly Unit[]): Int32Array {
  const isOf = new Int32Array(b.length).fill(-1);
  const [linesA, linesB] = [linesOf(a), linesOf(b)];
  const match = (from: number, start: number, length: number) => {
    for (let i = 0; i < length; i++) isOf[start + i] = from + i;
  };
  let [doneA, doneB] = [0, 0];
  const same = (untilA: number) => {
    for (; doneA < untilA; doneA++, doneB++) {
      const [lineA, lineB] = [linesA[doneA]!, linesB[doneB]!];
      match(lineA.from, lineB.from, lineA.to - lineA.from);
    }
  };
  const [leftA, leftB]: [Line[], Line[]] = [[], []];
  for (const gap of differences(linesA, linesB, (x, y) => x.says === y.says)) {
    same(gap.from);
    const [inA, inB] = [linesA.slice(gap.from, gap.to), linesB.slice(gap.start, gap.end)];
    const isLeft = ({ says }: Line, others: readonly Line[]) =>
      !others.some((other) => other.says === says);
    // One that is there whole elsewhere has moved, and its words are none of its neighbours.
    const [movedA, movedB] = [
      inA.filter((line) => linesB.some((other) => other.says === line.says)),
      inB.filter((line) => linesA.some((other) => other.says === line.says)),
    ];
    const wordsOf = (lines: readonly Line[], moved: readonly Line[]) =>
      lines
        .filter((line) => isLeft(line, moved))
        .flatMap(({ from, to }) => Array.from({ length: to - from }, (_, i) => from + i));
    const [wordsA, wordsB] = [wordsOf(inA, movedA), wordsOf(inB, movedB)];
    let [atA, atB] = [0, 0];
    const words = differences(wordsA, wordsB, (x, y) => a[x]!.is === b[y]!.is);
    for (const { from, to, end } of [
      ...words,
      { from: wordsA.length, to: wordsA.length, end: wordsB.length },
    ]) {
      for (; atA < from; atA++, atB++) isOf[wordsB[atB]!] = wordsA[atA]!;
      [atA, atB] = [to, end];
    }
    leftA.push(...movedA);
    leftB.push(...movedB);
    [doneA, doneB] = [gap.to, gap.end];
  }
  same(linesA.length);
  for (const line of leftB) {
    const i = leftA.findIndex(({ says }) => says === line.says);
    if (i < 0) continue;
    const [was] = leftA.splice(i, 1);
    match(was!.from, line.from, line.to - line.from);
  }
  return isOf;
}

/** Whether each of these stands among the others, in the same order. */
export function isWithin(few: readonly Unit[], many: readonly Unit[]): boolean {
  let at = 0;
  for (const { is } of few) {
    while (at < many.length && many[at]!.is !== is) at++;
    if (at === many.length) return false;
    at++;
  }
  return true;
}
