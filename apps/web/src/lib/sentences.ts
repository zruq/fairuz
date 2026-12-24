import { isSpace } from '@fairuz/contracts';

/** A passage is shown with no more than this before and after it, for text without sentences. */
const MOST_AROUND = 1_000;

/** The sentences that a part of a text stands in, with it. `end` is after its last character. */
export function sentencesAround(text: string, start: number, end: number): string {
  let from = Math.max(0, start - MOST_AROUND);
  let to = Math.min(text.length, end + MOST_AROUND);
  // Not in the middle of a word.
  if (from > 0) while (from < start && !isSpace(text.charCodeAt(from))) from++;
  if (to < text.length) while (to > end && !isSpace(text.charCodeAt(to))) to--;
  const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  return [...sentences.segment(text.slice(from, to))]
    .filter(({ index, segment }) => {
      const at = from + index;
      return at < end && at + segment.trimEnd().length > start;
    })
    .map(({ segment }) => segment)
    .join('')
    .trim();
}
