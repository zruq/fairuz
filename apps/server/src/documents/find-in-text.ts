import {
  FoldedText,
  foldQuery,
  type FoundInText,
  MOST_FOUND,
  type TextPlace,
  type WordPoint,
} from '@fairuz/contracts';

interface Part {
  folded: FoldedText;
  /** How many characters of the part come before each word, spaces aside. */
  places: number[];
}

/** Finds words in the text of a file, compared as “Find in this file” compares them on pages. */
export class TextFinder {
  private readonly parts: readonly { text: string }[];
  private readonly folded: Part[] = [];
  /** A book has few words, many times each. */
  private readonly known = new Map<string, string>();

  constructor(parts: readonly { text: string }[]) {
    this.parts = parts;
  }

  find(query: string): FoundInText {
    const needle = foldQuery(query);
    const places: TextPlace[] = [];
    if (!needle) return { places, more: false };
    for (let part = 0; part < this.parts.length; part++) {
      const { folded, places: before } = (this.folded[part] ??= this.fold(this.parts[part]!.text));
      const placeOf = ({ word, at }: WordPoint) => before[word]! + at;
      for (const { start, end } of folded.find(needle)) {
        if (places.length === MOST_FOUND) return { places, more: true };
        places.push({ part, start: placeOf(start), end: placeOf(end) });
      }
    }
    return { places, more: false };
  }

  private fold(text: string): Part {
    const folded = new FoldedText(text, this.known);
    let place = 0;
    return { folded, places: folded.words.map((word) => (place += word.length) - word.length) };
  }
}
