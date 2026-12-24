import { foldForFind, needsSpace, type NormalizedBBox } from '@fairuz/contracts';
import { stripsOf } from './page-text.ts';
import { isRtl } from './pdf-words.ts';
import type { PdfTextBox } from './pdfium-browser.ts';

/** A page's text prepared for searching, and which part of it each word is. */
export interface PageIndex {
  text: string;
  /** Start and end of each word in `text`, in turn. */
  spans: Uint32Array;
}

/** Start and end of a match in `PageIndex.text`. */
export type Match = readonly [start: number, end: number];

/** `words` in reading order. */
export function indexPage(words: readonly PdfTextBox[]): PageIndex {
  let text = '';
  const spans = new Uint32Array(words.length * 2);
  words.forEach((word, i) => {
    const folded = foldForFind(word.text);
    const above = words[i - 1]?.bbox;
    const nextLine = above !== undefined && word.bbox.y > above.y + above.height / 2;
    if (nextLine && /\p{L}-$/u.test(text) && /^\p{L}/u.test(folded)) {
      // A word broken over two lines.
      text = text.slice(0, -1);
    } else if (needsSpace(text.slice(-2), folded)) {
      text += ' ';
    }
    spans[i * 2] = text.length;
    text += folded;
    spans[i * 2 + 1] = text.length;
  });
  return { text, spans };
}

export function findIn({ text }: PageIndex, needle: string): Match[] {
  const found: Match[] = [];
  if (!needle) return found;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
    found.push([at, at + needle.length]);
  }
  return found;
}

/** Where a match is on the page: one box per line, cut to the letters that match. */
export function boxesOfMatch(
  words: readonly PdfTextBox[],
  { spans }: PageIndex,
  [start, end]: Match,
): NormalizedBBox[] {
  /** The part of a word that matches, as shares of its letters. */
  const partOf = (i: number): [first: number, last: number] => {
    const from = spans[i * 2] ?? 0;
    const length = (spans[i * 2 + 1] ?? 0) - from;
    return length > 0
      ? [Math.max(0, start - from) / length, Math.min(length, end - from) / length]
      : [0, 0];
  };
  const matches = (i: number) => {
    const [first, last] = partOf(i);
    return last > first;
  };
  const from = words.findIndex((_, i) => matches(i));
  if (from < 0) return [];
  let to = from;
  while (to + 1 < words.length && (spans[(to + 1) * 2] ?? Infinity) < end) to++;
  return stripsOf(words, from, to, (i) => {
    const word = words[i];
    const [first, last] = partOf(i);
    if (!word || last <= first) return undefined;
    const { x, width } = word.bbox;
    return {
      ...word.bbox,
      x: x + width * (isRtl(word.text) ? 1 - last : first),
      width: width * (last - first),
    };
  });
}
