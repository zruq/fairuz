import { latinDigits } from './page-labels.ts';

/**
 * How search compares text. What a PDF stores and what people type rarely agree: accents and
 * vowel marks are left out, words are split at line ends, the same letter has several codes. So
 * the index, the query, the excerpts and the tint on the page all reduce text to words here. Another
 * way to do that needs a step for the databases there are, or old files are no longer found (`steps.ts`
 * in the server).
 */

/** A word as search compares it, and where it is in the text it comes from. */
export interface SearchWord {
  text: string;
  start: number;
  end: number;
}

/** Scripts written without spaces: each character counts as a word, and a query as a phrase. */
const UNSPACED =
  '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}';
const HAS_UNSPACED = new RegExp(`[${UNSPACED}]`, 'u');
const UNSPACED_PARTS = new RegExp(`[${UNSPACED}]\\p{M}*|[^${UNSPACED}]+`, 'gu');

/** PDFium's marks for a word split at a line end, and the soft hyphen some PDFs use instead. */
const LINE_BREAK_HYPHEN = '\\u0002\\u00ad\\ufffe';
/** Glyphs a font numbered its own way: inside a word, most often an "fi" that no one can read. */
const UNREADABLE = '\\ue000-\\uf8ff';
/** Letters and digits; also what splits a word without ending it (TeX puts "´" beside its "e"). */
const WORD = `(?:[\\p{L}\\p{N}\\p{M}]|(?<=\\p{L})(?:[${LINE_BREAK_HYPHEN}]\\s*|[\`´¨¸${UNREADABLE}])(?=\\p{L}))+`;
const WORDS = new RegExp(WORD, 'gu');
/** "sous-groupe", "e-mail". */
const COMPOUNDS = new RegExp(`${WORD}(?:\\p{Pd}${WORD})*`, 'gu');

/**
 * Accents and vowel marks that readers leave out when they type (Latin, Greek, Cyrillic, Hebrew,
 * Arabic), spacing accents, and tatweel. Marks of other scripts spell the word, so they stay. The keys
 * of topics are made with these too, and are saved.
 */
export const OPTIONAL_MARKS = new RegExp(
  '[\\u02b0-\\u036f\\u0591-\\u05c7\\u0610-\\u061a\\u0640\\u064b-\\u065f\\u0670\\u06d6-\\u06ed' +
    '\\u1ab0-\\u1aff\\u1dc0-\\u1dff\\u20d0-\\u20ff\\ufe20-\\ufe2f]',
  'gu',
);

/** Letters that decomposing leaves apart although people type one for the other. */
const SAME: Record<string, string> = {
  œ: 'oe',
  æ: 'ae',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ς: 'σ',
  ة: 'ه',
  ى: 'ي',
  ی: 'ي',
  ک: 'ك',
  ٱ: 'ا',
};
const SAME_LETTERS = new RegExp(`[${Object.keys(SAME).join('')}]`, 'gu');

/** The Arabic article, alone or after "and", "with", "like", "for": "والجبر" is found as "جبر". */
const ARABIC_ARTICLE = /^[وف]?(?:[بك]?ال|لل)/u;
const ARTICLE_MIN_REST = 3;
/** The usual ways a page writes the article before a word: "the", "for the", "with the", "and the". */
const ARTICLES = ['ال', 'لل', 'بال', 'وال'];
/**
 * Two-letter words that never take the article, as `foldLetters` leaves them. What looks like one
 * with it is another word: "الله" is not "له", "الآن" not "أن", "ألفي" not "في".
 */
const NEVER_WITH_ARTICLE = new Set(
  'من في عن ما لا هو هي هم ان او اي اذ قد لم لن ثم مع به له لي لك بي ذا ذي تي لو كي بل يا'.split(
    ' ',
  ),
);

function foldLetters(raw: string): string {
  if (/^[A-Za-z0-9]+$/.test(raw)) return raw.toLowerCase();
  const folded = raw
    .normalize('NFKD')
    // Upper case first, so that "ß" equals "SS".
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKD')
    .replace(OPTIONAL_MARKS, '')
    .replace(SAME_LETTERS, (c) => SAME[c] ?? c);
  return latinDigits(folded).replace(/[^\p{L}\p{N}\p{M}]/gu, '');
}

function foldWord(raw: string): string {
  const folded = foldLetters(raw);
  const rest = folded.replace(ARABIC_ARTICLE, '');
  return rest.length >= ARTICLE_MIN_REST ? rest : folded;
}

/** The words of a text, in order. */
export function searchWords(text: string): SearchWord[] {
  const words: SearchWord[] = [];
  const add = (raw: string, start: number) => {
    const folded = foldWord(raw);
    if (folded) words.push({ text: folded, start, end: start + raw.length });
  };
  for (const { 0: raw, index } of text.matchAll(WORDS)) {
    if (!HAS_UNSPACED.test(raw)) {
      add(raw, index);
      continue;
    }
    for (const part of raw.matchAll(UNSPACED_PARTS)) add(part[0], index + part.index);
  }
  return words;
}

/** One way a term may be written: one or more words in a row. */
export interface SearchVariant {
  words: string[];
  /** The last word may go on: "group" finds "groups", and a word still being typed is found. */
  open: boolean;
  /** Could be another word: comes after pages with the word itself. */
  unsure?: boolean;
}

export interface SearchTerm {
  variants: SearchVariant[];
  /** "de", "of", a lone letter: brings a result up, but is not needed for one. */
  minor: boolean;
}

export type SearchQuery = readonly SearchTerm[];

/**
 * Plurals that are more than an added "s", in both directions, as `foldLetters` leaves the words.
 * English first, then French; what only looks like one gives a word that no page has.
 */
const PLURALS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  // Classes, boxes, matches.
  [/(ss|x|zz|[cst]h|us)es$/, ['$1']],
  [/(ss|x|zz|[cst]h|us)$/, ['$1es']],
  // Categories.
  [/([^aeiou])ies$/, ['$1y']],
  [/([^aeiou])y$/, ['$1ies']],
  // Analyses, axes.
  [/([^s])ses$/, ['$1sis']],
  [/([^s])sis$/, ['$1ses']],
  [/^axes$/, ['axis']],
  [/^axis$/, ['axes']],
  // Matrices, vertices.
  [/(..)ices$/, ['$1ix', '$1ex']],
  [/(..)[ei]x$/, ['$1ices']],
  // Noyaux, idéaux, travaux.
  [/(au|eu|ou)x$/, ['$1']],
  [/(au|eu|ou)$/, ['$1x']],
  [/(..)aux$/, ['$1al']],
  [/(..)al$/, ['$1aux']],
  [/(...)aux$/, ['$1ail']],
  [/(...)ail$/, ['$1aux']],
];

function irregularNumber(word: string): string[] {
  if (!/^[a-z]{3,}$/.test(word)) return [];
  return PLURALS.flatMap(([ending, others]) =>
    ending.test(word) ? others.map((other) => word.replace(ending, other)) : [],
  );
}

/** A word and its plural: "group" and "groups" fit before "grouping" does. */
export function sameWordForms(word: string): string[] {
  return [word, ...(/[a-rt-z]$/.test(word) ? [`${word}s`] : []), ...irregularNumber(word)];
}

const MAX_TERMS = 12;
/** From this many letters on, a word also finds longer forms of itself. */
const OPEN_MIN_LETTERS = 4;
const MINOR_MAX_LETTERS = 2;

/**
 * A two-letter Arabic word with and without its article. Texts keep the article on words this
 * short, since what is left of a longer word can be two letters as well: "والدة" is not "دة".
 */
function shortArabicForms(word: string): string[] {
  const bare = Array.from(word).length === 2 ? word : word.replace(ARABIC_ARTICLE, '');
  if (!/^\p{Script=Arabic}{2}$/u.test(bare) || NEVER_WITH_ARTICLE.has(bare)) return [];
  return [bare, ...ARTICLES.map((article) => article + bare)].filter((form) => form !== word);
}

/**
 * An Arabic word after "and", "so", "with", "for" or "like", which are written on to it:
 * "ومجموعة". One that begins with the same letter by chance is found too, so they come last.
 */
function prefixedArabicForms(word: string): string[] {
  const letters = Array.from(word).length;
  if (letters < 3 || !/^\p{Script=Arabic}+$/u.test(word)) return [];
  return ['و', 'ف', 'ب', 'ل', ...(letters > 3 ? ['ك'] : [])].map((prefix) => prefix + word);
}

interface WordVariant extends Omit<SearchVariant, 'words'> {
  word: string;
}

/** A query's word, and other spellings of it that a page may hold instead. */
function wordVariants(word: string, open: boolean): WordVariant[] {
  const variants: WordVariant[] = [{ word, open }];
  // "groupes" also finds "groupe", but no longer word: "basis" is not the start of "basic".
  if (/^[a-z]{2,}[a-rt-z]s$/.test(word)) variants.push({ word: word.slice(0, -1), open: false });
  for (const form of irregularNumber(word)) variants.push({ word: form, open: false });
  // Some PDFs drop their f-ligatures: "définition" is stored as "dénition".
  const withoutLigatures = variants
    .map((variant) => ({ ...variant, word: variant.word.replace(/ff?[il]|ff/g, '') }))
    .filter((variant, i) => variant.word !== variants[i]?.word)
    .filter((variant) => variant.word.length >= OPEN_MIN_LETTERS);
  const short = shortArabicForms(word).map((form) => ({ word: form, open: false }));
  const prefixed = prefixedArabicForms(word).map((form) => ({ word: form, open, unsure: true }));
  return [...variants, ...withoutLigatures, ...short, ...prefixed];
}

/** What someone typed, as the terms to look for. Empty when there are no letters or digits. */
export function parseSearchQuery(typed: string): SearchQuery {
  const terms: SearchTerm[] = [];
  const seen = new Set<string>();
  for (const { 0: raw, index } of typed.matchAll(COMPOUNDS)) {
    const words = searchWords(raw).map((word) => word.text);
    const last = words.at(-1);
    if (!last) continue;
    const letters = Array.from(last).length;
    const isNumber = /^\p{N}+$/u.test(last);
    // Korean words take endings, so any of them may go on.
    const open =
      !isNumber &&
      (index + raw.length === typed.length ||
        letters >= OPEN_MIN_LETTERS ||
        /\p{Script=Hangul}/u.test(last));
    const spellings = [words];
    // "sous-groupe" is one word on pages that split it at the end of a line, "e-mail" may be.
    if (/\p{Pd}/u.test(raw)) spellings.push([foldWord(raw.replace(/\p{Pd}/gu, ''))]);
    const variants = spellings.flatMap((spelling) =>
      wordVariants(spelling.at(-1) ?? '', open).map(({ word, ...variant }) => ({
        ...variant,
        words: [...spelling.slice(0, -1), word],
      })),
    );
    const key = JSON.stringify(variants);
    if (seen.has(key)) continue;
    seen.add(key);
    const minor =
      words.length === 1 && !isNumber && !HAS_UNSPACED.test(last) && letters <= MINOR_MAX_LETTERS;
    terms.push({ variants, minor });
    if (terms.length === MAX_TERMS) break;
  }
  return terms.some((term) => !term.minor) ? terms : terms.map((t) => ({ ...t, minor: false }));
}

/** A stretch of the text, as offsets into it. */
export interface TextRange {
  start: number;
  end: number;
}

export interface SearchMatches {
  /** Where the query's words are, in order. Words side by side are one stretch. */
  ranges: TextRange[];
  /** The one of `ranges` where they are closest together. */
  best: TextRange;
  /** How many words that takes; the fewer, the better the fit. */
  spread: number;
}

interface Occurrence {
  term: number;
  /** Word indexes, both ends included. */
  from: number;
  to: number;
  /** The word itself rather than a longer one that begins with it. */
  whole: boolean;
}

/** How far apart (in words) a query's words may be and still belong together. */
export const NEAR_WORDS = 8;
/** Between two matches shown as one: "groupes distingués", "sous-groupe", "l'anneau". */
const JOINS_WORDS = /^[\s\p{Pd}'’]*$/u;
/** A minor word ("de") counts only right beside a real one. */
const MINOR_REACH = 1;

function occurrencesOf(words: readonly SearchWord[], { variants }: SearchTerm, term: number) {
  const found: Occurrence[] = [];
  for (let from = 0; from < words.length; from++) {
    for (const { words: wanted, open, unsure } of variants) {
      const to = from + wanted.length - 1;
      const matches = wanted.every((part, i) => {
        const word = words[from + i]?.text;
        return i === wanted.length - 1 && open ? word?.startsWith(part) : word === part;
      });
      if (!matches) continue;
      const whole = !unsure && sameWordForms(wanted.at(-1) ?? '').includes(words[to]?.text ?? '');
      found.push({ term, from, to, whole });
      break;
    }
  }
  return found;
}

/**
 * Where a query is in a text; null unless each of its terms is there (minor ones aside). When the
 * words occur close together somewhere, only those places count: in a page about something else,
 * every single "groupe" says nothing about "groupe distingué". `words` are the text's, for a caller
 * that has them already.
 */
export function findSearchMatches(
  text: string,
  query: SearchQuery,
  words: readonly SearchWord[] = searchWords(text),
): SearchMatches | null {
  const major: Occurrence[] = [];
  const minor: Occurrence[] = [];
  let needed = 0;
  for (const [i, term] of query.entries()) {
    const found = occurrencesOf(words, term, i);
    if (term.minor) minor.push(...found);
    else if (found.length === 0) return null;
    else {
      needed++;
      major.push(...found);
    }
  }
  if (needed === 0) return null;
  major.sort((a, b) => a.from - b.from || a.to - b.to);

  let kept = new Set(major);
  let best = major.find(({ whole }) => whole) ?? (major[0] as Occurrence);
  let spread = best.to - best.from + 1;
  if (needed > 1) {
    // Every shortest stretch that holds all the terms, by its last word.
    const latest = new Map<number, Occurrence>();
    const close = new Set<Occurrence>();
    spread = Infinity;
    for (const occurrence of major) {
      latest.set(occurrence.term, occurrence);
      if (latest.size < needed) continue;
      const stretch = [...latest.values()];
      const first = stretch.reduce((a, b) => (b.from < a.from ? b : a));
      const length = occurrence.to - first.from + 1;
      if (length < spread) {
        spread = length;
        best = first;
      }
      if (length <= needed + NEAR_WORDS) for (const o of stretch) close.add(o);
    }
    if (close.size > 0) kept = close;
  }
  const near = minor.filter((m) =>
    [...kept].some((o) => m.from - o.to <= MINOR_REACH && o.from - m.to <= MINOR_REACH),
  );

  const ranges: TextRange[] = [];
  let bestRange: TextRange | null = null;
  let lastWord = -2;
  for (const { from, to } of [...kept, ...near].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const start = words[from]?.start ?? 0;
    const end = words[to]?.end ?? start;
    const previous = ranges.at(-1);
    const joined = from <= lastWord || JOINS_WORDS.test(text.slice(previous?.end ?? 0, start));
    if (previous && from <= lastWord + 1 && joined) previous.end = Math.max(previous.end, end);
    else ranges.push({ start, end });
    lastWord = Math.max(lastWord, to);
    if (from <= best.from && to >= best.from) bestRange ??= ranges.at(-1) ?? null;
  }
  const [first = { start: 0, end: 0 }] = ranges;
  return { ranges, best: bestRange ?? first, spread };
}

/** How much of an excerpt comes before the match, so that a narrow row still shows it. */
const EXCERPT_LEAD = 32;
/** What is kept after the last word, or after the place itself when no word follows it. */
const EXCERPT_TAIL = 8;

/** The text around the place that fits a query best, tidied to one line. */
export function searchExcerpt(text: string, query: SearchQuery, maxChars?: number): string {
  return excerptAt(text, findSearchMatches(text, query)?.best.start ?? 0, maxChars);
}

/** The text around an offset, cut between words and tidied to one line. */
export function excerptAt(
  text: string,
  at: number,
  maxChars = 120,
  words: readonly SearchWord[] = searchWords(text),
): string {
  let from = words.findIndex((word) => word.start >= at - EXCERPT_LEAD);
  // A sign can have no word just before it: then the last one there is, if it is close enough.
  if (from < 0 || (words[from] as SearchWord).start > at) {
    from = words.findLastIndex((word) => word.start <= at);
  }
  const first = words[from];
  if (!first || at - first.start >= maxChars) {
    const start = Math.max(0, at - EXCERPT_LEAD);
    const end = start + maxChars;
    return `${start > 0 ? '…' : ''}${tidyPageText(text.slice(start, end))}${end < text.length ? '…' : ''}`;
  }
  const start = from === 0 ? 0 : first.start;
  let { end } = first;
  let to = from;
  while (to + 1 < words.length && (words[to + 1] as SearchWord).end - start <= maxChars) {
    end = (words[++to] as SearchWord).end;
  }
  // The last word keeps what follows it, such as a full stop or a bracket.
  const atEnd = to >= words.length - 1;
  const line = tidyPageText(
    text.slice(start, Math.max(atEnd ? end + EXCERPT_TAIL : end, at + EXCERPT_TAIL)),
  );
  return `${from > 0 ? '…' : ''}${line}${atEnd ? '' : '…'}`;
}

const WORD_SPLITS = new RegExp(
  `(?<=\\p{L})(?:[${LINE_BREAK_HYPHEN}]\\s*|[${UNREADABLE}])(?=\\p{L})`,
  'gu',
);

/** Page text on one line: split words joined, unreadable glyphs and dot leaders dropped. */
function tidyPageText(text: string): string {
  return (
    text
      .replace(WORD_SPLITS, '')
      // Control characters stand for glyphs without a readable one; matched on purpose.
      // oxlint-disable-next-line no-control-regex
      .replace(/[\s\u0000-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd-\uffff]+/gu, ' ')
      // Dots that lead to a page number in a table of contents.
      .replace(/(?: ?[.·…]){4,}/gu, ' …')
      .trim()
  );
}
