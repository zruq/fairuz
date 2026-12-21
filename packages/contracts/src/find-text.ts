import { firstFrom } from './in-order.ts';

/** How “Find in this file” compares text, on the pages, in the text of a file and in a note alike. */

/** Nobody goes through more matches than this, and a letter has more in any book. */
export const MOST_FOUND = 5000;

/**
 * What is compared: capitals, accents, vowel marks, ligatures and the many kinds of dash and quote
 * don't count, so “theoreme” finds “Théorème” and “finite” finds “ﬁnite”.
 */
export function foldForFind(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}\u0640]/gu, '')
    .toLowerCase()
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    .replaceAll('\u0649', '\u064a')
    .replace(/[‘’ʼ′]/gu, "'")
    .replace(/[“”«»„]/gu, '"')
    .replace(/[\p{Pd}−]/gu, '-')
    .replace(/[⋅∙•]/gu, '·')
    .replace(/(?<=\p{L})-(?=\p{L})/gu, '');
}

const WORDLIKE_END = /[\p{L}\p{N}]$/u;
const WORDLIKE_START = /^[\p{L}\p{N}]/u;
/** Only between letters and numbers: how a formula is spaced depends on who typeset it. */
export const needsSpace = (before: string, after: string): boolean =>
  WORDLIKE_END.test(before) && WORDLIKE_START.test(after);

/** The query as it is compared; empty when there is nothing to look for. */
export function foldQuery(query: string): string {
  return foldForFind(query)
    .split(/\s+/u)
    .filter(Boolean)
    .reduce((out, part) => out + (needsSpace(out.slice(-2), part) ? ' ' : '') + part, '');
}

/** A point in a text: which of its words, and how many characters of that word come before it. */
export interface WordPoint {
  word: number;
  at: number;
}

/** A text as it is compared, which can tell where in the text itself something was found. */
export class FoldedText {
  readonly words: readonly string[];
  private readonly text: string;
  /** Where each word is in `text`. */
  private readonly starts: number[] = [];
  private readonly ends: number[] = [];

  /** `known`: words that were folded before, for texts that share many. */
  constructor(text: string, known = new Map<string, string>()) {
    this.words = text.split(/\s+/u).filter(Boolean);
    let folded = '';
    let before = '';
    for (const word of this.words) {
      let same = known.get(word);
      if (same === undefined) known.set(word, (same = foldForFind(word)));
      if (needsSpace(before, same)) folded += ' ';
      this.starts.push(folded.length);
      folded += same;
      this.ends.push(folded.length);
      // Two characters: the last letter can be one of a pair.
      if (same) before = same.slice(-2);
    }
    this.text = folded;
  }

  /** Every place of `needle`, a query as `foldQuery` gives it, from the first on. */
  *find(needle: string): Generator<{ start: WordPoint; end: WordPoint }> {
    if (!needle) return;
    const { text, ends } = this;
    let word = 0;
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
      const end = at + needle.length;
      while (ends[word]! <= at) word += 1;
      let last = word;
      while (ends[last]! < end) last += 1;
      yield { start: this.pointAt(word, at, 'start'), end: this.pointAt(last, end, 'end') };
    }
  }

  private pointAt(index: number, place: number, edge: 'start' | 'end'): WordPoint {
    const word = this.words[index]!;
    const within = place - this.starts[index]!;
    if (within <= 0) return { word: index, at: 0 };
    if (place >= this.ends[index]!) return { word: index, at: word.length };
    const { at, foldedEnds } = lettersOf(word);
    const letter = firstFrom(foldedEnds, edge === 'start' ? within + 1 : within);
    return { word: index, at: at[edge === 'start' ? letter : letter + 1] ?? word.length };
  }
}

interface FoldedLetters {
  /** Where each letter of the word is in it. */
  at: number[];
  /** How long the folded word is up to the end of each. */
  foldedEnds: number[];
}

const foldedAlone = new Map<string, string>();
/** Without spaces between words, a whole paragraph is one, with many matches in it. */
let latest: { word: string; letters: FoldedLetters } | null = null;

function lettersOf(word: string): FoldedLetters {
  if (latest?.word !== word) latest = { word, letters: foldLetters(word) };
  return latest.letters;
}

function foldLetters(word: string): FoldedLetters {
  const letters = Array.from(word);
  const folded = letters.map((letter) => {
    let same = foldedAlone.get(letter);
    if (same === undefined) foldedAlone.set(letter, (same = foldForFind(letter)));
    return same;
  });
  let at = 0;
  let end = 0;
  let before = '';
  // A hyphen between two letters does not count, which a letter alone can't tell.
  const seen = folded.map((_, i) => i).filter((i) => folded[i]);
  seen.forEach((i, k) => {
    const isHyphen = folded[i] === '-' && /\p{L}$/u.test(before);
    before = folded[i]!;
    if (isHyphen && /^\p{L}/u.test(folded[seen[k + 1]!] ?? '')) folded[i] = '';
  });
  return {
    at: letters.map((letter) => (at += letter.length) - letter.length),
    foldedEnds: folded.map((letter) => (end += letter.length)),
  };
}
