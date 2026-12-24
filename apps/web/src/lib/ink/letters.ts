import type { TextIndex } from '../text-index.ts';

/** Which letters of a chapter are under something that was drawn, in CSS pixels of its document. */

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LettersUnder {
  /** From the first to after the last. */
  start: number;
  end: number;
  /** The one next to the middle, and where it is. */
  near: { at: number; x: number; y: number } | null;
}

/** The letters before a point. Beside the text, it is the end of the line there. */
export function lettersBefore(document: Document, index: TextIndex, x: number, y: number): number {
  const { left, right } = document.body.getBoundingClientRect();
  const { bottom } = document.documentElement.getBoundingClientRect();
  const across = Math.max(left + 1, Math.min(right - 1, x));
  const down = Math.max(0, Math.min(bottom - 1, y));
  const point = document.caretPositionFromPoint(across, down);
  return point ? index.placeOf(point.offsetNode, point.offset) : 0;
}

/** Where a letter is. */
export function placeOfLetter(index: TextIndex, at: number): { x: number; y: number } | null {
  const box = index.rangeOf({ start: at, end: at + 1 })?.getBoundingClientRect();
  return box && box.height > 0 ? { x: box.x, y: box.y } : null;
}

/**
 * `size`: of the text. A line under words belongs to them and not to those below it, and what goes
 * round a word a little into the lines beside it is not on those.
 */
export function lettersUnder(
  document: Document,
  index: TextIndex,
  { x, y, width, height }: Area,
  size: number,
): LettersUnder {
  const isFlat = height < size * 0.6;
  const beside = Math.min(size * 0.4, height * 0.3);
  const top = isFlat ? y - size * 0.45 : y + beside;
  const bottom = isFlat ? top + height : y + height - beside;
  const corners = [x, x + width].flatMap((across) =>
    [top, bottom].map((down) => lettersBefore(document, index, across, down)),
  );
  const start = Math.min(...corners);
  // A dot is on one letter, or between two.
  const end = Math.min(index.length, Math.max(...corners, start + 1));
  if (index.length === 0) return { start: 0, end: 0, near: null };
  const middle = lettersBefore(document, index, x + width / 2, (top + bottom) / 2);
  const at = Math.min(middle, index.length - 1);
  const place = placeOfLetter(index, at);
  return { start: Math.min(start, end), end, near: place && { at, ...place } };
}

/** Whether a letter is out of sight in a table that is scrolled sideways (`fitWide`). */
export function isScrolledAway(index: TextIndex, at: number): boolean {
  const range = index.rangeOf({ start: at, end: at + 1 });
  const box = range?.startContainer.parentElement?.closest('[data-fairuz-wide="scrolls"]');
  if (!range || !box) return false;
  const [letter, room] = [range.getBoundingClientRect(), box.getBoundingClientRect()];
  return letter.right <= room.left + 1 || letter.left >= room.right - 1;
}
