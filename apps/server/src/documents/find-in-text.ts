import {
  FoldedText,
  type FoldedWord,
  foldQuery,
  type FoundInText,
  MOST_FOUND,
  type TextPlace,
  type WordPoint,
} from '@fairuz/contracts';

/** Finds words in the text of a file, compared as “Find in this file” compares them on pages. */
export class TextFinder {
  private readonly parts: readonly { text: string }[];
  private readonly folded: FoldedText[] = [];
  /** A book has few words, many times each. */
  private readonly known = new Map<string, FoldedWord>();

  constructor(parts: readonly { text: string }[]) {
    this.parts = parts;
  }

  find(query: string): FoundInText {
    const needle = foldQuery(query);
    const places: TextPlace[] = [];
    if (!needle) return { places, more: false };
    for (let part = 0; part < this.parts.length; part++) {
      const folded = (this.folded[part] ??= new FoldedText(this.parts[part]!.text, this.known));
      const placeOf = ({ word, at }: WordPoint) => folded.places[word]! + at;
      for (const { start, end } of folded.find(needle)) {
        if (places.length === MOST_FOUND) return { places, more: true };
        places.push({ part, start: placeOf(start), end: placeOf(end) });
      }
    }
    return { places, more: false };
  }
}
