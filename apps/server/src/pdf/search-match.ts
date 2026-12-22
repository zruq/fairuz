import { findSearchMatches, type NormalizedBBox, parseSearchQuery } from '@fairuz/contracts';
import { lineBoxes, type PageChar, readings, scaleOf } from './passage-match.ts';

/**
 * Where a search finds something on a page, one box per line: the same places its excerpt
 * was taken from, because both read the page's text with `findSearchMatches`.
 */
export function matchSearch(
  chars: readonly PageChar[],
  typed: string,
  aspect = 1,
): NormalizedBBox[] {
  const query = parseSearchQuery(typed);
  const scale = scaleOf(chars, aspect);
  for (const reading of readings(chars, scale)) {
    // A character of the page can be several units of text.
    const charAt = reading.flatMap((char, i) => Array.from({ length: char.text.length }, () => i));
    const text = reading.map((char) => char.text).join('');
    const matches = findSearchMatches(text, query);
    if (!matches) continue;
    return matches.ranges.flatMap(({ start, end }) => {
      const from = charAt[start] ?? 0;
      const to = charAt[end - 1] ?? from;
      return lineBoxes(reading.slice(from, to + 1), scale);
    });
  }
  return [];
}
