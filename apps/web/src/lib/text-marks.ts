import type { NormalizedBBox } from '@fairuz/contracts';
import { union } from './page-text.ts';
import type { Span, TextIndex } from './text-index.ts';

/** What is tinted in a text, from the bottom up. */
export const TINTS = [
  'mark',
  'passage',
  'saved',
  'open',
  'found',
  'current',
  'pending',
  'covered',
] as const;
export type Tint = (typeof TINTS)[number];

/** A tint's name in a frame's styles. */
export const tintName = (tint: Tint): string => `fairuz-${tint}`;

export interface Mark {
  start: number;
  end: number;
  tint: Tint;
}

/** Tints passages without touching the document: a book's own structure stays as it is. */
export function tintText(document: Document, index: TextIndex, marks: readonly Mark[]): void {
  const window = document.defaultView as (Window & typeof globalThis) | null;
  if (!window) return;
  TINTS.forEach((tint, priority) => {
    const ranges = marks.flatMap((mark) =>
      mark.tint === tint && mark.end > mark.start ? (index.rangeOf(mark) ?? []) : [],
    );
    if (ranges.length === 0) {
      window.CSS.highlights.delete(tintName(tint));
      return;
    }
    const highlight = new window.Highlight(...ranges);
    highlight.priority = priority;
    window.CSS.highlights.set(tintName(tint), highlight);
  });
}

/** Whether a passage is under a point of its document, rather than beside its last line. */
export function isUnder(range: Range, x: number, y: number): boolean {
  return Array.from(range.getClientRects()).some(
    (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
  );
}

/** Higher than this many of its lines, and a box is one of a whole paragraph. */
const MOST_OF_LINE = 1.8;

/** The lines of a passage, a box for each, in CSS pixels of its document. */
export function linesAt(
  document: Document,
  index: TextIndex,
  { start, end }: { start: number; end: number },
): Array<{ x: number; y: number; width: number; height: number }> {
  const range = end > start ? index.rangeOf({ start, end }) : null;
  const last = index.rangeOf({ start: end - 1, end })?.getBoundingClientRect();
  if (!range || !last) return [];
  const root = document.documentElement.getBoundingClientRect();
  const lines: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (const box of range.getClientRects()) {
    if (box.width < 1 || box.height < 1 || box.height > last.height * MOST_OF_LINE) continue;
    const [x, y] = [box.left - root.left, box.top - root.top];
    const middle = y + box.height / 2;
    const line = lines.at(-1);
    // A word in italics has a box of its own on the same line.
    if (line && middle > line.y && middle < line.y + line.height) {
      const right = Math.max(line.x + line.width, x + box.width);
      const foot = Math.max(line.y + line.height, y + box.height);
      line.x = Math.min(line.x, x);
      line.y = Math.min(line.y, y);
      line.width = right - line.x;
      line.height = foot - line.y;
    } else lines.push({ x, y, width: box.width, height: box.height });
  }
  return lines;
}

/** Where a passage is in its part: around all of it, and along its last line. */
export function boxesOf(
  document: Document,
  index: TextIndex,
  { start, end, picture }: Span,
): { bbox: NormalizedBBox; lastLine: NormalizedBBox | undefined } | null {
  const root = document.documentElement.getBoundingClientRect();
  if (root.width === 0 || root.height === 0) return null;
  const share = ({ left, top, width, height }: DOMRect): NormalizedBBox => ({
    x: (left - root.left) / root.width,
    y: (top - root.top) / root.height,
    width: width / root.width,
    height: height / root.height,
  });
  const shown = index.pictureAt({ picture });
  const range = !shown && end > start ? index.rangeOf({ start, end }) : null;
  const lines = range ? Array.from(range.getClientRects()) : [];
  const [first, ...others] = (shown ? [shown.element.getBoundingClientRect()] : lines)
    .filter((box) => box.width > 0 && box.height > 0)
    .map(share);
  if (!first) return null;
  const last = index.rangeOf({ start: end - 1, end })?.getBoundingClientRect();
  const middle = last && (last.top + last.height / 2 - root.top) / root.height;
  const lastLine =
    range && last && middle !== undefined
      ? lines
          // Not the boxes of whole paragraphs, which are among them too.
          .filter((box) => box.height < last.height * MOST_OF_LINE)
          .map(share)
          .filter((box) => middle > box.y && middle < box.y + box.height)
      : [];
  return {
    bbox: others.reduce(union, first),
    lastLine: lastLine.length > 0 ? lastLine.reduce(union) : undefined,
  };
}

/** Where the paragraph that a passage begins in starts, beside the passage's first line. */
export function startOf(
  document: Document,
  index: TextIndex,
  span: Span,
): { x: number; y: number; height: number; rtl: boolean; end: number } | null {
  const window = document.defaultView;
  const root = document.documentElement.getBoundingClientRect();
  const range = span.end > span.start ? index.rangeOf(span) : null;
  const line = range && Array.from(range.getClientRects()).find((box) => box.width > 0);
  const around = range?.startContainer;
  let block =
    around?.nodeType === Node.ELEMENT_NODE ? (around as Element) : (around?.parentElement ?? null);
  while (block && window?.getComputedStyle(block).display.startsWith('inline')) {
    block = block.parentElement;
  }
  if (!window || !line || !block || root.width === 0 || root.height === 0) return null;
  const rtl = window.getComputedStyle(block).direction === 'rtl';
  const box = block.getBoundingClientRect();
  return {
    x: ((rtl ? box.right : box.left) - root.left) / root.width,
    y: (line.top - root.top) / root.height,
    height: line.height / root.height,
    rtl,
    // Where its lines end.
    end: ((rtl ? box.left : box.right) - root.left) / root.width,
  };
}
