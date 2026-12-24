import type { TextMenu } from '@fairuz/contracts';
import { selectedRange } from './copy-formulas.ts';
import { sentencesAround } from './sentences.ts';
import { type Piece, rangeOf, readText } from './text-matches.ts';

/** Words outside a file that a right click is about. */
export interface Words {
  /** A line for each paragraph and each line of code, and formulas as TeX. */
  text: string;
  /** The sentences they stand in, with them. */
  sentences: string;
  /** Where they are, when nothing is selected and it is the word under the pointer. */
  pointedAt?: Range;
}

/**
 * What is there to be read has `data-words`: rendered Markdown, saved work, and also the editor of a
 * note, though no other field.
 */
const READ = '[data-words]';
const FIELDS = 'input, textarea, [contenteditable="true"]';
/** The name of one is nothing to point at, but an answer to pick is, which has `data-words` in it. */
const BUTTONS = 'button, [role="button"]';
const BLOCKS = 'p, li, dt, dd, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, td, th, div';
const LETTER = /\p{L}/u;

const elementOf = (node: Node): Element | null =>
  node instanceof Element ? node : node.parentElement;

const isToRead = (node: Node, others = FIELDS): boolean =>
  elementOf(node)?.closest(`${READ}, ${others}`)?.matches(READ) ?? false;

/** What a right click is about: the selected words, else the word it is on. */
export function wordsAt({
  x,
  y,
  isField,
  isByKeyboard,
}: Pick<TextMenu, 'x' | 'y' | 'isField' | 'isByKeyboard'>): Words | null {
  const selection = document.getSelection();
  if (selection?.rangeCount && selection.toString().trim()) return selectedWords();
  if (isByKeyboard) {
    const node = isField ? selection?.focusNode : null;
    return node instanceof Text ? wordAt(node, selection!.focusOffset, () => true) : null;
  }
  const caret = document.caretPositionFromPoint(x, y);
  if (!(caret?.offsetNode instanceof Text)) return null;
  // Beside the text it is the nearest word, which nobody pointed at.
  return wordAt(caret.offsetNode, caret.offset, (range) =>
    [...range.getClientRects()].some(
      ({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom,
    ),
  );
}

/** Null when they are in no place with text to read. */
export function selectedWords(): Words | null {
  const selection = document.getSelection();
  if (!selection?.rangeCount) return null;
  // Only up to the last word: three clicks on a paragraph select up to the start of what comes after.
  const range = selectedRange(selection.getRangeAt(0));
  if (!isToRead(range.startContainer) || !isToRead(range.endContainer)) return null;
  const block = blockAround(range.commonAncestorContainer);
  if (!block) return null;
  const read = readLines(block, isSelectable);
  const covered = read.pieces.filter(({ node }) => range.intersectsNode(node));
  const [first] = covered;
  const last = covered.at(-1);
  if (!first || !last) return null;
  const { startContainer, startOffset, endContainer, endOffset } = range;
  return wordsIn(read, {
    start: first.start + (first.node === startContainer ? startOffset : 0),
    end: last.node === endContainer ? last.start + endOffset : last.end,
  });
}

function wordAt(node: Text, offset: number, isMeant: (word: Range) => boolean): Words | null {
  const block = blockAround(node);
  if (!block || !isToRead(node, `${FIELDS}, ${BUTTONS}`)) return null;
  const read = readLines(block);
  const piece = read.pieces.find((one) => one.node === node);
  if (!piece) return null;
  const words = new Intl.Segmenter(undefined, { granularity: 'word' }).segment(read.text);
  // On the second half of a letter, the place is the one after it.
  for (const at of [piece.start + offset, piece.start + offset - 1]) {
    const { segment = '', index = 0 } = words.containing(at) ?? {};
    if (!LETTER.test(segment)) continue;
    const place = { start: index, end: index + segment.length };
    const pointedAt = rangeOf(read.pieces, place);
    if (isMeant(pointedAt)) return { ...wordsIn(read, place)!, pointedAt };
  }
  return null;
}

const blockAround = (node: Node): Element | null => elementOf(node)?.closest(BLOCKS) ?? null;

interface Read {
  text: string;
  pieces: Piece[];
}

/**
 * The text as it reads: outside code, a line break in the page's source is a space. What is not
 * wanted is only spaces, so that every place stays where it is.
 */
function readLines(block: Element, isWanted: (node: Node) => boolean = () => true): Read {
  const { text, pieces } = readText(block, { formulas: 'tex', isApart: isBox });
  let lines = '';
  for (const { node, start, end } of pieces) {
    const words = isWanted(node) ? text.slice(start, end) : ' '.repeat(end - start);
    lines += text.slice(lines.length, start);
    lines += isCode(node) ? words : words.replace(/\s/g, ' ');
  }
  return { text: lines + text.slice(lines.length), pieces };
}

/** Such as a term and its other names side by side, with no space between them in the page's source. */
const isBox = (element: Element): boolean =>
  !/^(inline|contents|none|ruby)/.test(getComputedStyle(element).display);

/** The names of buttons mostly are not. */
const isSelectable = (node: Node): boolean => {
  const element = elementOf(node);
  return !element || getComputedStyle(element).userSelect !== 'none';
};

const isCode = (node: Node): boolean =>
  node instanceof Text && !!node.parentElement?.closest('pre');

function wordsIn(read: Read, { start, end }: { start: number; end: number }): Words | null {
  const text = tidy(read, start, end);
  if (!text) return null;
  // Sentences come without the spaces before them, which may be selected.
  const begin = start + read.text.slice(start, end).search(/\S/);
  const around = sentencesAround(read.text, begin, end);
  const from = read.text.lastIndexOf(around, begin);
  return { text, sentences: tidy(read, Math.min(start, from), from + around.length) };
}

/** Without empty lines, and with single spaces. A line of code keeps what it begins with. */
function tidy({ text, pieces }: Read, start: number, end: number): string {
  let at = start;
  const lines = text
    .slice(start, end)
    .split('\n')
    .map((line) => {
      const piece = pieces.find((one) => one.start <= at && one.end > at);
      at += line.length + 1;
      return piece && isCode(piece.node) ? line.trimEnd() : line.replace(/\s+/g, ' ').trim();
    });
  return lines.filter(Boolean).join('\n');
}
