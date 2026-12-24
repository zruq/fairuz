import {
  isSpace,
  lengthWithoutSpaces,
  type TextPlace,
  UNCOUNTED_ELEMENTS,
} from '@fairuz/contracts';
import { sentencesAround } from './sentences.ts';

/** A figure or a drawing, and how many characters come before it. */
export interface Picture {
  element: Element;
  at: number;
}

export type Span = Pick<TextPlace, 'start' | 'end' | 'picture'>;

/** How much of the text on each side of a passage its sentences are looked for in. */
const AROUND = 1_000;

/** What a new line of text starts with. */
const BLOCKS =
  'p, li, dt, dd, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, caption, tr, div, section, article, aside, body';
/** Written without spaces between words, so where a word ends can't be told from the letters. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const IN_WORD = /[\p{L}\p{M}\p{N}]/u;
const isInWord = (character: string | undefined): boolean =>
  character !== undefined && IN_WORD.test(character) && !UNSPACED.test(character);

/** Where in a text the character is that has so many before it. */
function indexWithoutSpaces(text: string, count: number): number {
  let left = count;
  for (let i = 0; i < text.length; i++) {
    if (isSpace(text.charCodeAt(i))) continue;
    if (left === 0) return i;
    left -= 1;
  }
  return text.length;
}

/**
 * The text of a document by places: characters counted from its beginning, without spaces.
 * The server counts the same way, so a place means the same passage on both sides.
 */
export class TextIndex {
  readonly length: number;
  readonly pictures: Picture[] = [];
  private readonly body: HTMLElement;
  private readonly nodes: Text[] = [];
  /** How many characters come before each node. */
  private readonly starts: number[] = [];
  /** What to write between a node and the one before, when both are in one paragraph. */
  private readonly gaps: string[] = [];
  private readonly order = new Map<Node, number>();

  constructor(body: HTMLElement) {
    this.body = body;
    let count = 0;
    let gap = '';
    const walk = (parent: Node) => {
      for (const node of parent.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node as Text;
          const length = lengthWithoutSpaces(text.data);
          if (length === 0) {
            if (text.data) gap ||= ' ';
            continue;
          }
          this.order.set(text, this.nodes.length);
          this.nodes.push(text);
          this.starts.push(count);
          this.gaps.push(gap);
          gap = '';
          count += length;
        } else {
          const name = node.nodeName.toLowerCase();
          if (UNCOUNTED_ELEMENTS.has(name)) continue;
          if (name === 'br') gap = '\n';
          else if (name === 'td' || name === 'th') gap ||= ' ';
          const element = node as Element;
          if (name === 'img' || (name === 'svg' && !element.parentElement?.closest('svg'))) {
            this.pictures.push({ element, at: count });
          }
          walk(node);
        }
      }
    };
    walk(body);
    this.length = count;
  }

  /** The text from one place up to another; null when there is none. */
  rangeOf({ start, end }: Span): Range | null {
    const from = this.pointAt(start);
    // Up to the last character, not to the first of what comes after.
    const to = this.pointAt(Math.max(start, end - 1));
    if (!from || !to) return null;
    const range = this.body.ownerDocument.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, end > start ? to.offset + 1 : to.offset);
    return range;
  }

  /** How many characters come before a point of the document. */
  placeOf(container: Node, offset: number): number {
    const index = this.order.get(container);
    if (index !== undefined) {
      const before = this.nodes[index]!.data.slice(0, offset);
      return this.starts[index]! + lengthWithoutSpaces(before);
    }
    // Between elements, or in a node of spaces: up to the first text after it.
    const point = this.body.ownerDocument.createRange();
    point.setStart(container, offset);
    let low = 0;
    let high = this.nodes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (point.comparePoint(this.nodes[middle]!, 0) < 0) low = middle + 1;
      else high = middle;
    }
    return this.starts[low] ?? this.length;
  }

  /** What a passage says, a line for each paragraph. Code keeps its lines, and what they begin with. */
  textOf({ start, end }: Span): string {
    const range = this.rangeOf({ start, end });
    if (!range || end <= start) return '';
    const lines: string[] = [];
    let line = '';
    let block: Element | null = null;
    const endLine = () => {
      if (line.trim()) lines.push(line.replace(/^\s*\n|\s+$/g, ''));
      line = '';
    };
    const last = this.order.get(range.endContainer)!;
    for (let i = this.order.get(range.startContainer)!; i <= last; i++) {
      const node = this.nodes[i]!;
      const now = node.parentElement?.closest(BLOCKS) ?? null;
      const isCode = node.parentElement?.closest('pre') != null;
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : node.data.length;
      const text = node.data.slice(from, to);
      const gap = this.gaps[i]!;
      if (now !== block || gap === '\n') endLine();
      else line += gap;
      line += isCode ? text : text.replace(/\s+/g, ' ');
      if (!isCode) line = line.replace(/ {2,}/g, ' ').trimStart();
      block = now;
    }
    endLine();
    return lines.join('\n');
  }

  /** The sentences that a passage stands in, with it. */
  sentencesAt({ start, end }: Span): string {
    const from = Math.max(0, start - AROUND);
    const text = this.textOf({ start: from, end: Math.min(this.length, end + AROUND) });
    const first = indexWithoutSpaces(text, start - from);
    return sentencesAround(text, first, indexWithoutSpaces(text, end - from - 1) + 1);
  }

  /** The picture a place names. */
  pictureAt({ picture }: Pick<Span, 'picture'>): Picture | undefined {
    return picture === undefined ? undefined : this.pictures[picture];
  }

  /** What a selection covers, up to the ends of its first and last words. */
  passageOf(range: Range): Span {
    const { startContainer, endContainer } = range;
    let { startOffset, endOffset } = range;
    if (startContainer.nodeType === Node.TEXT_NODE) {
      const { data } = startContainer as Text;
      if (isInWord(data[startOffset])) while (isInWord(data[startOffset - 1])) startOffset -= 1;
    }
    if (endContainer.nodeType === Node.TEXT_NODE) {
      const { data } = endContainer as Text;
      if (isInWord(data[endOffset - 1])) while (isInWord(data[endOffset])) endOffset += 1;
    }
    return {
      start: this.placeOf(startContainer, startOffset),
      end: this.placeOf(endContainer, endOffset),
    };
  }

  private pointAt(place: number): { node: Text; offset: number } | null {
    let low = 0;
    let high = this.nodes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.starts[middle]! <= place) low = middle + 1;
      else high = middle;
    }
    const node = this.nodes[low - 1];
    if (!node) return null;
    let left = place - this.starts[low - 1]!;
    let last = 0;
    for (let i = 0; i < node.data.length; i++) {
      if (isSpace(node.data.charCodeAt(i))) continue;
      last = i;
      if (left === 0) return { node, offset: i };
      left -= 1;
    }
    return { node, offset: last };
  }
}
