import { firstFrom } from './in-order.ts';
import { isSpace } from './reading-text.ts';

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

/** A word as it is compared, and whether a letter or a number is first and last in it. */
export interface FoldedWord {
  same: string;
  begins: boolean;
  ends: boolean;
}

/** A text as it is compared, which can tell where in the text itself something was found. */
export class FoldedText {
  /** Where each word begins in the text. */
  readonly starts: number[] = [];
  /** The same without counting spaces. */
  readonly places: number[] = [];
  private readonly ends: number[] = [];
  private readonly text: string;
  private readonly folded: string;
  /** Where each word is in `folded`. */
  private readonly foldedStarts: number[] = [];
  private readonly foldedEnds: number[] = [];

  /** `known`: words that were folded before, for texts that share many. */
  constructor(text: string, known = new Map<string, FoldedWord>()) {
    this.text = text;
    let folded = '';
    let place = 0;
    let isAfterWord = false;
    for (let at = 0; at < text.length; at++) {
      if (isSpace(text.charCodeAt(at))) continue;
      const start = at;
      let isPlain = true;
      for (; at < text.length; at++) {
        const code = text.charCodeAt(at);
        if (isSpace(code)) break;
        if (code >= 0x80 || code === HYPHEN) isPlain = false;
      }
      const word = text.slice(start, at);
      let same: string;
      let begins: boolean;
      let ends: boolean;
      if (isPlain) {
        // Most words of an English book. To look each of them up takes longer than all the rest.
        same = word.toLowerCase();
        begins = isPlainLetter(same.charCodeAt(0));
        ends = isPlainLetter(same.charCodeAt(same.length - 1));
      } else {
        ({ same, begins, ends } = knownWord(word, known));
      }
      if (isAfterWord && begins) folded += ' ';
      this.starts.push(start);
      this.ends.push(at);
      this.places.push(place);
      place += at - start;
      this.foldedStarts.push(folded.length);
      folded += same;
      this.foldedEnds.push(folded.length);
      if (same) isAfterWord = ends;
    }
    this.folded = folded;
  }

  /** Every place of `needle`, a query as `foldQuery` gives it, from the first on. */
  *find(needle: string): Generator<{ start: WordPoint; end: WordPoint }> {
    if (!needle) return;
    const { folded, foldedEnds: ends } = this;
    let word = 0;
    for (
      let at = folded.indexOf(needle);
      at >= 0;
      at = folded.indexOf(needle, at + needle.length)
    ) {
      const end = at + needle.length;
      while (ends[word]! <= at) word += 1;
      let last = word;
      while (ends[last]! < end) last += 1;
      yield { start: this.pointAt(word, at, 'start'), end: this.pointAt(last, end, 'end') };
    }
  }

  private pointAt(index: number, place: number, edge: 'start' | 'end'): WordPoint {
    const within = place - this.foldedStarts[index]!;
    if (within <= 0) return { word: index, at: 0 };
    const word = this.text.slice(this.starts[index], this.ends[index]);
    if (place >= this.foldedEnds[index]!) return { word: index, at: word.length };
    const { at, foldedEnds } = lettersOf(word);
    const letter = firstFrom(foldedEnds, edge === 'start' ? within + 1 : within);
    return { word: index, at: at[edge === 'start' ? letter : letter + 1] ?? word.length };
  }
}

const HYPHEN = 0x2d;
/** Of a word without accents and capitals. */
const isPlainLetter = (code: number): boolean =>
  (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39);

function knownWord(word: string, known: Map<string, FoldedWord>): FoldedWord {
  let folded = known.get(word);
  if (!folded) {
    const same = foldForFind(word);
    folded = { same, begins: WORDLIKE_START.test(same), ends: WORDLIKE_END.test(same) };
    known.set(word, folded);
  }
  return folded;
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
