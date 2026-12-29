import type { MarkedText } from '@fairuz/contracts';
import type { HighlightThing } from './things.ts';

/** Highlights that are read together, in the sentence they stand in. One alone where that is not known. */
export interface Entry {
  things: HighlightThing[];
  sentence: MarkedText | null;
}

/** In the order of the highlights. */
export function entriesOf(
  things: readonly HighlightThing[],
  sentences: readonly MarkedText[],
): Entry[] {
  const seen = new Set<string>();
  return things.flatMap((thing) => {
    if (seen.has(thing.key)) return [];
    const sentence = sentences.find(({ highlights }) =>
      highlights.some(({ id }) => id === thing.key),
    );
    const own = sentence
      ? things.filter(({ key }) => sentence.highlights.some(({ id }) => id === key))
      : [thing];
    for (const { key } of own) seen.add(key);
    return [{ things: own, sentence: sentence ?? null }];
  });
}

/** A sentence cut where a highlight begins or ends. What is in two of them is of the first. */
export function piecesOf({ text, highlights }: MarkedText): { words: string; id: string | null }[] {
  const pieces: { words: string; id: string | null }[] = [];
  let at = 0;
  for (const { id, from, to } of highlights) {
    if (to <= at) continue;
    if (from > at) pieces.push({ words: text.slice(at, from), id: null });
    pieces.push({ words: text.slice(Math.max(at, from), to), id });
    at = to;
  }
  if (at < text.length) pieces.push({ words: text.slice(at), id: null });
  return pieces;
}
