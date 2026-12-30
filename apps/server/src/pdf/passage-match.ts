import { latinDigits, type NormalizedBBox, type Passage } from '@fairuz/contracts';

/**
 * Finds the passage the tutor wants to show on a PDF page, from its first and last words.
 * The tutor's text never equals the page's: lines break, words are hyphenated, ligatures and
 * symbols may have no readable character, accents are composed differently. So both are reduced
 * to their letters and compared, strictest way first. Whatever stays unclear is not guessed: a
 * wrong highlight is worse than none.
 */

/** One character of a page, with its box as a share of the page (origin top left). */
export interface PageChar {
  text: string;
  /** Flat for a space the PDF stores; none for a space PDFium adds where it sees a gap. */
  box: NormalizedBBox | null;
  /** The room its font gives it, when known: ink of neighbours overlaps, their cells do not. */
  cell?: NormalizedBBox | null;
}

type End = 'firstWords' | 'lastWords';

/** Why a passage was not found. */
export type NoPassage =
  | { status: 'no_text' }
  | { status: 'not_found'; part: End }
  | {
      status: 'repeated';
      part: End;
      /**
       * Those it can be, each with some words around it, and which it is of all on the page, from 1. Only of
       * a passage without `lastWords`.
       */
      places?: { number: number; around: string }[];
    };

export type PassageMatch =
  | {
      status: 'found';
      /** One box per line, in reading order. */
      boxes: NormalizedBBox[];
      /** Its words as the page has them, on one line. */
      text: string;
      /** The last words are on the next page; the boxes run to the end of this one. */
      continues: boolean;
      /** How many characters of the page come before it, in reading order. */
      at: number;
    }
  | NoPassage;

const LETTER = /(?![\u02b0-\u02ff])[\p{L}\p{N}]/u;
/** Accents, including the spacing kind that TeX-made PDFs store beside a letter: "mˆeme". */
const MARK = /[\p{M}\u02b0-\u02ff]/u;
const SYMBOL = /\p{S}/u;
const PUNCTUATION = /\p{P}/u;
const RTL_LETTER =
  /(?!\p{N})[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;
/** Scripts written without spaces: words have no visible edges to check. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** PDFium's mark for a word hyphenated at a line end, and the soft hyphen some PDFs use. */
const LINE_BREAK_HYPHEN = new Set(['\u0002', '\u00ad']);
/** A glyph the PDF gives no readable character for, like this book's "\u001f" for "⩽". */
const UNREADABLE = /[\p{Cc}\p{Co}\p{Cn}\ufffd]/u;

/** Letters and signs that PDFs and keyboards swap freely. */
const SAME: Record<string, string> = {
  '−': '-',
  '⩽': '≤',
  '⩾': '≥',
  ی: 'ي',
  ى: 'ي',
  ک: 'ك',
};

/** With fewer letters than this, a quote made of symbols says too little once they are ignored. */
const MIN_LETTERS_WITHOUT_SYMBOLS = 8;

interface Unit {
  /** One UTF-16 unit of folded text. */
  ch: string;
  /** Index of the page character it comes from. */
  at: number;
  /** Continues the word of the letter before it. */
  joined: boolean;
}

interface Folded {
  /** Letters, digits, accents and symbols. */
  exact: Unit[];
  /** Letters and digits only. */
  plain: Unit[];
  /** `plain` without f-ligatures, which some PDFs drop: "Définitions" is stored as "Dénitions". */
  noLigatures: Unit[];
}

/** What a text comes down to when it is compared. */
export function fold(chars: readonly string[]): Folded {
  const exact: Unit[] = [];
  let joined = false;
  let afterHyphen = false;
  chars.forEach((raw, at) => {
    // The second half of a character that stands before it.
    if (raw === '') return;
    if (LINE_BREAK_HYPHEN.has(raw)) {
      afterHyphen = true;
      return;
    }
    if (/^\s*$/u.test(raw)) {
      if (!afterHyphen) joined = false;
      return;
    }
    afterHyphen = false;
    // Upper case first, so that "ß" equals "SS" and both Greek sigmas are one letter.
    const folded = latinDigits(raw.normalize('NFKD').toUpperCase().toLowerCase());
    for (const c of folded.normalize('NFKD')) {
      // A spacing accent decomposes into a space and the accent.
      if (c === ' ') continue;
      const ch = SAME[c] ?? c;
      const letter = LETTER.test(ch);
      if (!letter && !MARK.test(ch)) joined = false;
      if (!letter && !MARK.test(ch) && !SYMBOL.test(ch)) continue;
      // Tatweel only stretches a word.
      if (ch === '\u0640') continue;
      for (const unit of ch.split('')) exact.push({ ch: unit, at, joined });
      if (letter) joined = true;
    }
  });
  const plain = exact.filter(({ ch }) => LETTER.test(ch) || /\p{Cs}/u.test(ch));
  const noLigatures: Unit[] = [];
  for (let i = 0; i < plain.length;) {
    let ligature = '';
    for (const candidate of ['ffi', 'ffl', 'ff', 'fi', 'fl']) {
      const units = plain.slice(i, i + candidate.length);
      if (textOf(units) === candidate && units.slice(1).every((u) => u.joined)) {
        ligature = candidate;
        break;
      }
    }
    if (ligature) i += ligature.length;
    else noLigatures.push(plain[i++] as Unit);
  }
  return { exact, plain, noLigatures };
}

function textOf(units: readonly Unit[]): string {
  return units.map((u) => u.ch).join('');
}

/** A stretch of page characters, both ends included. */
interface Range {
  from: number;
  to: number;
}

function occurrences(page: readonly Unit[], quote: readonly Unit[]): Range[] {
  if (quote.length === 0) return [];
  const haystack = textOf(page);
  const needle = textOf(quote);
  const out: Range[] = [];
  for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + 1)) {
    const first = page[i] as Unit;
    const last = page[i + needle.length - 1] as Unit;
    const next = page[i + needle.length];
    // Whole words only: "ring" is not in "string".
    const startsWord = !first.joined || UNSPACED.test(first.ch);
    const endsWord = !next?.joined || UNSPACED.test(last.ch) || UNSPACED.test(next.ch);
    if (startsWord && endsWord) out.push({ from: first.at, to: last.at });
  }
  return out;
}

function symbolsIn(units: readonly Unit[]): Set<string> {
  return new Set(units.flatMap((u) => (SYMBOL.test(u.ch) ? [u.ch] : [])));
}

/** Both sides are readable and each has a symbol the other lacks: "x < y" is not "x > y". */
function symbolsDiffer(
  page: Folded,
  chars: readonly string[],
  { from, to }: Range,
  quoted: ReadonlySet<string>,
): boolean {
  if (quoted.size === 0) return false;
  const passage = chars.slice(from, to + 1);
  if (passage.some((c) => UNREADABLE.test(c) && !/\s/u.test(c) && !LINE_BREAK_HYPHEN.has(c))) {
    return false;
  }
  const there = symbolsIn(page.exact.filter((u) => u.at >= from && u.at <= to));
  return [...quoted].some((s) => !there.has(s)) && [...there].some((s) => !quoted.has(s));
}

/** Where a quote is on the page, by the strictest comparison that finds it. */
function locate(page: Folded, chars: readonly string[], quote: string): Range[] {
  const wanted = fold(Array.from(quote));
  const exact = occurrences(page.exact, wanted.exact);
  if (exact.length > 0) return exact;
  const quoted = symbolsIn(wanted.exact);
  if (quoted.size > 0 && wanted.plain.length < MIN_LETTERS_WITHOUT_SYMBOLS) return [];
  for (const way of ['plain', 'noLigatures'] as const) {
    const found = occurrences(page[way], wanted[way]).filter(
      (range) => !symbolsDiffer(page, chars, range, quoted),
    );
    if (found.length > 0) return found;
  }
  return [];
}

type Located =
  /** `isMeant`: it is where `around` says, or nothing was said about that. */
  | { status: 'found'; range: Range; isMeant: boolean }
  | { status: 'not_found'; part: End; start?: Range }
  | Extract<NoPassage, { status: 'repeated' }>;

const isWithin = (inner: Range, outer: Range) => outer.from <= inner.from && inner.to <= outer.to;

/** The places that `around` can mean. In a table, only their numbers may tell them apart. */
function amid(page: Folded, chars: readonly string[], places: Range[], around: string): Range[] {
  const number = /^[("“]?(\d+)["”).:]*$/u.exec(latinDigits(around.trim()))?.[1];
  const listed = places.length > 1 && number ? places[Number(number) - 1] : undefined;
  if (listed) return [listed];
  const stretches = locate(page, chars, around);
  return places.filter((place) => stretches.some((stretch) => isWithin(place, stretch)));
}

/** How many words are taken on each side of a place, until it can be told from the others. */
const WORDS_AROUND = [3, 6, 12, 20];
/** In scripts without spaces, as many characters stand for a word. */
const CHARS_PER_WORD = 12;

/** Each place with what is around it, so that these words lead to it and to no other one if they can. */
function inTheirPlaces(page: Folded, chars: readonly string[], places: Range[]) {
  const outwards = (at: number, step: 1 | -1, words: number, end: number) => {
    let left = words;
    let isInWord = false;
    for (let n = words * CHARS_PER_WORD; n > 0 && at !== end; n--) {
      const char = chars[at + step]!;
      // Not the second half of a character that stands before it.
      const isBlank = char !== '' && /^\s*$/u.test(char);
      if (isBlank && isInWord && --left === 0) break;
      if (!isBlank) isInWord = true;
      at += step;
    }
    return at;
  };
  return places.map(({ from, to }, i) => {
    // Up to the next one: with two of them in it, it would lead to both.
    const [before, after] = [places[i - 1]?.to ?? -1, places[i + 1]?.from ?? chars.length];
    const texts = WORDS_AROUND.map((words) => {
      const start = outwards(from, -1, words, Math.min(from, before + 1));
      const end = outwards(to, 1, words, Math.max(to, after - 1));
      return onOneLine(chars.slice(start, end + 1).join(''));
    });
    const own = texts.find((text) => amid(page, chars, places, text).length === 1);
    return { number: i + 1, around: own ?? texts.at(-1)! };
  });
}

/**
 * `startsBefore`: only what begins before this character. It may end after it. `takesFirst`: where it
 * fits several places, the first of them will do.
 */
export function locatePassage(
  page: Folded,
  chars: readonly string[],
  passage: Passage,
  {
    startsBefore = Infinity,
    takesFirst = false,
  }: { startsBefore?: number; takesFirst?: boolean } = {},
): Located {
  const all = locate(page, chars, passage.firstWords).filter(({ from }) => from < startsBefore);
  const meant = passage.around ? amid(page, chars, all, passage.around) : [];
  const isMeant = !passage.around || meant.length > 0;
  const starts = meant.length > 0 ? meant : all;
  const [start] = starts;
  if (!start) return { status: 'not_found', part: 'firstWords' };
  if (!passage.lastWords) {
    return starts.length === 1 || takesFirst
      ? { status: 'found', range: start, isMeant }
      : {
          status: 'repeated',
          part: 'firstWords',
          places: inTheirPlaces(page, chars, all).filter((_, i) => starts.includes(all[i]!)),
        };
  }
  const ends = locate(page, chars, passage.lastWords);
  const pairs = starts.flatMap(({ from, to }) =>
    ends.flatMap((end) => (end.from >= from && end.to >= to ? [{ from, to: end.to }] : [])),
  );
  const [range] = pairs;
  if (range && (pairs.length === 1 || takesFirst)) return { status: 'found', range, isMeant };
  // Never the nearest one: of two possible ends, it would often cut the passage short.
  if (range) {
    const oneStart = pairs.every((p) => p.from === range.from);
    return { status: 'repeated', part: oneStart ? 'lastWords' : 'firstWords' };
  }
  return starts.length === 1 || takesFirst
    ? { status: 'not_found', part: 'lastWords', start }
    : { status: 'repeated', part: 'firstWords' };
}

function right(box: NormalizedBBox): number {
  return box.x + box.width;
}

function bottom(box: NormalizedBBox): number {
  return box.y + box.height;
}

export function union(a: NormalizedBBox, b: NormalizedBBox): NormalizedBBox {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(right(a), right(b)) - x,
    height: Math.max(bottom(a), bottom(b)) - y,
  };
}

interface Scale {
  /** The page's width divided by its height. */
  aspect: number;
  /** Half the height of its letters is above this, half below. */
  letterHeight: number;
}

export function scaleOf(chars: readonly PageChar[], aspect: number): Scale {
  const heights = chars
    .flatMap((c) => (c.box && LETTER.test(c.text) ? [c.box.height] : []))
    .toSorted((a, b) => a - b);
  return { aspect, letterHeight: heights[Math.floor(heights.length / 2)] ?? 0 };
}

/** The horizontal gap between two boxes, as a share of the page's height; negative on overlap. */
function gapBetween(a: NormalizedBBox, b: NormalizedBBox, { aspect }: Scale): number {
  return (Math.max(a.x, b.x) - Math.min(right(a), right(b))) * aspect;
}

/** Whether two boxes are neighbours on one line. */
function onSameLine(a: NormalizedBBox, b: NormalizedBBox, scale: Scale): boolean {
  const overlap = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  if (overlap < Math.min(a.height, b.height) / 2) return false;
  // Wider than the space between two words, narrower than the one between two columns.
  return gapBetween(a, b, scale) <= Math.max(a.height, b.height, scale.letterHeight * 2);
}

/** The box with its axes swapped, so that text running down the page can be handled as lines. */
function flipped({ x, y, width, height }: NormalizedBBox): NormalizedBBox {
  return { x: y, y: x, width: height, height: width };
}

/**
 * A gap wider than this share of a letter's height separates two words. Inside Arabic and Hebrew
 * words it reaches 0.24 with the usual fonts, and spaces start at 0.28.
 */
const WORD_GAP = 0.26;
/** Columns are at least this share of a letter's height apart, more than two words mostly are. */
const COLUMN_GAP = 0.8;
/** Parts of one line have fewer characters stored between them: spaces and marks. */
const STORED_APART = 20;
/** A letter carries no more marks than this. */
const MAX_MARKS = 8;
/** Lam-alef, and the name of God with or without its alef, from end to start. */
const TURNED_LIGATURE = /^(?:[\u0622\u0623\u0625\u0627]\u0644|\u0647\u0644\u0644\u0627?)$/u;

/** A character with its place on the page, and in the stored order. */
type Placed = PageChar & { box: NormalizedBBox; at: number };
interface PlacedLine {
  box: NormalizedBBox;
  chars: Placed[];
}

function isRtl(char: Pick<PageChar, 'text'>): boolean {
  return RTL_LETTER.test(char.text);
}

function isSpace(char: Pick<PageChar, 'text'>): boolean {
  return /^\s*$/u.test(char.text);
}

/** Groups characters into lines by where they sit, whatever order they are stored in. */
function linesOf(chars: readonly PageChar[], scale: Scale): PlacedLine[] {
  // Accents float above or below their line, and only the letters are compared.
  const placed = chars.flatMap(({ box, ...char }, at) =>
    box && !isSpace(char) && !MARK.test(char.text) && !LINE_BREAK_HYPHEN.has(char.text)
      ? [{ ...char, box, at }]
      : [],
  );
  // Some fonts give a dotted letter the box of its dot. Such small boxes don't make lines: they
  // join the nearest one.
  const isSmall = (c: Placed) => c.box.height < scale.letterHeight * 0.6;
  let lines: PlacedLine[] = [];
  const add = (piece: PlacedLine) => {
    // The new piece may close the gap between two others.
    const near = lines.filter((l) => onSameLine(l.box, piece.box, scale));
    const line = near[0] ?? { box: piece.box, chars: [] };
    if (near.length === 0) lines.push(line);
    for (const other of [...near.slice(1), piece]) {
      line.chars.push(...other.chars);
      line.box = union(line.box, other.box);
    }
    if (near.length > 1) lines = lines.filter((l) => l === line || !near.includes(l));
  };
  const nearestLine = ({ box }: Placed): PlacedLine | undefined => {
    const middle = box.y + box.height / 2;
    const distance = (l: PlacedLine) => Math.max(l.box.y - middle, middle - bottom(l.box));
    return lines
      .filter(
        (l) =>
          distance(l) <= scale.letterHeight / 2 &&
          gapBetween(l.box, box, scale) <= Math.max(l.box.height, scale.letterHeight * 2),
      )
      .toSorted((a, b) => distance(a) - distance(b))[0];
  };

  for (const c of placed) if (!isSmall(c)) add({ box: c.box, chars: [c] });
  // So does the last letter of a short Arabic line that hangs below the others.
  const isAlone = (l: PlacedLine) => l.chars.length === 1 && l.chars.some(isRtl);
  let small = [...placed.filter(isSmall), ...lines.filter(isAlone).flatMap((l) => l.chars)];
  lines = lines.filter((l) => !isAlone(l));
  // Every character that joins a line may bring it next to another piece or character.
  for (let left = Number.POSITIVE_INFINITY; lines.length + small.length < left;) {
    left = lines.length + small.length;
    small = small.filter((c) => {
      const line = nearestLine(c);
      if (!line) return true;
      line.chars.push(c);
      // Only wider: dots must not make a line reach the next one.
      const x = Math.min(line.box.x, c.box.x);
      line.box = { ...line.box, x, width: Math.max(right(line.box), right(c.box)) - x };
      return false;
    });
    const pieces = lines;
    lines = [];
    pieces.forEach(add);
  }
  for (const c of small) add({ box: c.box, chars: [c] });
  return lines;
}

/** One box per line; also for text that runs down the page (Japanese, or a table on its side). */
export function lineBoxes(chars: readonly PageChar[], scale: Scale): NormalizedBBox[] {
  const boxesOf = (lines: PlacedLine[]) =>
    lines.map((l) => l.chars.map((c) => c.box).reduce((a, b) => union(a, b)));
  const across = linesOf(chars, scale);
  if (across.length * 2 <= across.reduce((n, l) => n + l.chars.length, 0)) return boxesOf(across);
  const turned = chars.map(({ text, box }) => ({ text, box: box && flipped(box) }));
  const down = linesOf(turned, scaleOf(turned, 1 / scale.aspect));
  return down.length < across.length ? boxesOf(down).map(flipped) : boxesOf(across);
}

/** How wide a line of running text is at least, in heights of its letters, and one that ends it. */
const LONG_LINE = 14;
const LAST_LINE = 2;

/**
 * The lines of running text on a page: paragraphs, and not the labels of a figure or a number.
 * Between them there is no room to draw.
 */
export function runningLines(chars: readonly PageChar[], aspect: number): NormalizedBBox[] {
  const widthOf = ({ width, height }: NormalizedBBox) => (width * aspect) / height;
  const lines = lineBoxes(chars, scaleOf(chars, aspect)).filter(
    (line) => line.height > 0 && widthOf(line) >= LAST_LINE,
  );
  const areTogether = (a: NormalizedBBox, b: NormalizedBBox) => {
    const gap = Math.max(a.y, b.y) - Math.min(bottom(a), bottom(b));
    const start = Math.min(Math.abs(a.x - b.x), Math.abs(right(a) - right(b)));
    return gap <= Math.max(a.height, b.height) * 1.1 && start < 0.05;
  };
  return lines.filter((line) =>
    lines.some(
      (other) =>
        other !== line &&
        Math.max(widthOf(line), widthOf(other)) >= LONG_LINE &&
        areTogether(line, other),
    ),
  );
}

/** A line's characters in the order they are read, from where they sit. */
function inOrder(
  line: PlacedLine,
  rtlPage: boolean,
  isSpaced: (before: Placed, c: Placed) => boolean,
): Placed[] {
  // Sorting is stable: a ligature's letters share one box and keep the order they are stored in.
  const leftToRight = (a: Placed, b: Placed) => cellOf(a).x - cellOf(b).x;
  const rightToLeft = (a: Placed, b: Placed) => right(cellOf(b)) - right(cellOf(a));
  const row = line.chars.toSorted(rtlPage ? rightToLeft : leftToRight);
  // Runs of the other direction (a formula in Arabic text) are read the other way.
  const isOther = (c: Placed) => (rtlPage ? LETTER.test(c.text) && !isRtl(c) : isRtl(c));
  const isMain = (c: Placed) => LETTER.test(c.text) && !isOther(c);
  const ordered: Placed[] = [];
  for (let i = 0; i < row.length;) {
    if (!isOther(row[i] as Placed)) {
      ordered.push(row[i++] as Placed);
      continue;
    }
    let end = i;
    for (let j = i; j < row.length && !isMain(row[j] as Placed); j++) {
      if (isOther(row[j] as Placed)) end = j;
    }
    // "[0, 25]" in Arabic starts at the right; only within a number are digits turned round.
    if (rtlPage && row.slice(i, end + 1).every((c) => !/[\p{L}\p{S}\p{Pd}/*]/u.test(c.text))) {
      for (let j = i + 1; j <= end; j++) {
        const [before, c] = [row[j - 1] as Placed, row[j] as Placed];
        const inNumber = isOther(c) || (isOther(before) && isOther(row[j + 1] as Placed));
        if (inNumber && !isSpaced(before, c)) continue;
        end = isOther(before) ? j - 1 : j - 2;
      }
    }
    const run = new Set(row.slice(i, end + 1));
    ordered.push(
      ...line.chars.filter((c) => run.has(c)).toSorted(rtlPage ? leftToRight : rightToLeft),
    );
    i = end + 1;
  }
  // PDFium turns round the letters of a ligature it is told the letters of: lam-alef, "الله".
  const oneGlyph = (a: Placed, b: Placed) => a.box.x === b.box.x && a.box.width === b.box.width;
  for (let i = 0; i < ordered.length;) {
    let end = i + 1;
    while (end < ordered.length && oneGlyph(ordered[i] as Placed, ordered[end] as Placed)) end++;
    const letters = ordered.slice(i, end);
    if (TURNED_LIGATURE.test(letters.map((c) => c.text).join(''))) {
      ordered.splice(i, letters.length, ...letters.toReversed());
    }
    i = end;
  }
  return ordered;
}

function cellOf(c: Placed): NormalizedBBox {
  return c.cell ?? c.box;
}

/**
 * The parts of a line that runs over a narrow gap between two columns: they are stored apart, with
 * the rest of a column between them.
 */
function columnsOf(line: PlacedLine, scale: Scale): PlacedLine[] {
  const row = line.chars.toSorted((a, b) => cellOf(a).x - cellOf(b).x);
  const parts: PlacedLine[] = [];
  row.forEach((c, i) => {
    const part = parts.at(-1);
    const gap = part ? gapBetween(part.box, cellOf(c), scale) : 0;
    if (
      part &&
      (gap <= scale.letterHeight * COLUMN_GAP || !isStoredApart(part.chars, row.slice(i)))
    ) {
      part.box = union(part.box, cellOf(c));
      part.chars.push(c);
    } else {
      parts.push({ box: cellOf(c), chars: [c] });
    }
  });
  if (parts.length === 1) return [line];
  // The characters keep the order they have in the line, see `inOrder`.
  return parts.map(({ box, chars }) => {
    const own = new Set(chars);
    return { box, chars: line.chars.filter((c) => own.has(c)) };
  });
}

function isStoredApart(a: readonly Placed[], b: readonly Placed[]): boolean {
  const ends = (part: readonly Placed[]) => {
    const at = part.map((c) => c.at);
    return [Math.min(...at), Math.max(...at)] as const;
  };
  const [[aFrom, aTo], [bFrom, bTo]] = [ends(a), ends(b)];
  return Math.max(aFrom - bTo, bFrom - aTo) > STORED_APART;
}

function centre({ x, width }: NormalizedBBox): number {
  return x + width / 2;
}

/**
 * The page with its right-to-left lines in the order they are read. PDFs often store those in
 * pieces from left to right, which leaves their words scrambled. Everything else stays as stored,
 * and nothing is left out.
 */
function visualOrder(chars: readonly PageChar[], scale: Scale, rtlPage: boolean): PageChar[] {
  const lines = linesOf(chars, scale).flatMap((line) =>
    line.chars.some(isRtl) ? columnsOf(line, scale) : [line],
  );
  const lineAt = new Map(lines.flatMap((line) => line.chars.map((c) => [c.at, line] as const)));
  const rtlLines = lines.filter((line) => line.chars.some(isRtl));
  // A space the page stores may be next to either letter, and also where it does not belong.
  const isSpaced = (before: Placed, c: Placed) =>
    gapBetween(cellOf(before), cellOf(c), scale) > scale.letterHeight * WORD_GAP ||
    [before.at - 1, before.at + 1, c.at - 1, c.at + 1].some((at) => {
      const space = chars[at];
      if (!space?.box || !isSpace(space)) return false;
      const middle = centre(space.box);
      return middle > centre(c.box) !== middle > centre(before.box);
    });
  const rows = new Map(rtlLines.map((line) => [line, inOrder(line, rtlPage, isSpaced)] as const));

  const attached = new Map<number, PageChar[]>();
  const isAttached = new Set<number>();
  chars.forEach((char, at) => {
    if (lineAt.has(at) || isSpace(char)) return;
    const owner = ownerOf(chars, at, (i) => lineAt.has(i));
    const line = owner === null ? undefined : lineAt.get(owner);
    if (owner === null || !line || !rows.has(line)) return;
    attached.set(owner, [...(attached.get(owner) ?? []), char]);
    isAttached.add(at);
  });

  const out: PageChar[] = [];
  const written = new Set<PlacedLine>();
  let afterRtl = false;
  chars.forEach((char, at) => {
    const line = lineAt.get(at);
    if (line) afterRtl = rows.has(line);
    const row = line && rows.get(line);
    if (!line || !row) {
      if (!isAttached.has(at) && !(afterRtl && isSpace(char))) out.push(char);
      return;
    }
    if (written.has(line)) return;
    written.add(line);
    if (out.length > 0 && !/[\r\n]/u.test(out.at(-1)?.text ?? '')) out.push(LINE_END);
    row.forEach((c, i) => {
      const before = row[i - 1];
      if (before && isSpaced(before, c)) out.push({ text: ' ', box: null });
      out.push(c, ...(attached.get(c.at) ?? []));
    });
    out.push(LINE_END);
  });
  return out;
}

const LINE_END: PageChar = { text: '\n', box: null };

/**
 * The character that one without a place on a line goes with: a vowel mark with its letter, which
 * may be stored on either side of it.
 */
function ownerOf(
  chars: readonly PageChar[],
  at: number,
  isPlaced: (at: number) => boolean,
): number | null {
  const next = (step: 1 | -1): number | null => {
    for (let i = at + step; Math.abs(i - at) <= MAX_MARKS; i += step) {
      if (isPlaced(i)) return i;
      if (!chars[i] || isSpace(chars[i] as PageChar)) return null;
    }
    return null;
  };
  const [before, after] = [next(-1), next(1)];
  const box = chars[at]?.box;
  if (before === null || after === null || !box) return before ?? after;
  const away = (i: number) => Math.abs(centre(chars[i]?.box ?? box) - centre(box));
  return away(after) < away(before) ? after : before;
}

/** The orders a page's text may be read in, most trustworthy first. */
export function readings(chars: readonly PageChar[], scale: Scale): Array<readonly PageChar[]> {
  const letters = chars.filter((c) => LETTER.test(c.text));
  const rtl = letters.filter(isRtl).length;
  return rtl === 0 ? [chars] : [visualOrder(chars, scale, rtl * 2 >= letters.length), chars];
}

/** Whether PDFium's own text of a page may be scrambled; see `pageText`. */
export function hasRtlLetters(text: string): boolean {
  return RTL_LETTER.test(text);
}

/**
 * A page's text in the order it is read: what search, the tutor and the tint on the page use. It is
 * saved, so another order needs a step that has files read again (`steps.ts`).
 */
export function pageText(chars: readonly PageChar[], aspect: number): string {
  const [reading = chars] = readings(chars, scaleOf(chars, aspect));
  return reading.map((c) => c.text).join('');
}

/** Takes in the bracket or full stop right next to the passage. */
export function withPunctuation(chars: readonly string[], { from, to }: Range): Range {
  while (PUNCTUATION.test(chars[from - 1] ?? '')) from--;
  while (PUNCTUATION.test(chars[to + 1] ?? '')) to++;
  return { from, to };
}

/** With words that a line break cut in two put together again. */
export function onOneLine(text: string): string {
  return (
    text
      // oxlint-disable-next-line no-control-regex
      .replace(/[\u0002\u00ad]\s*/gu, '')
      .replace(/(?!\s)\p{Cc}/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
  );
}

/** The last line with words on it, up to `end`; page numbers and blank lines are passed over. */
function lastLine(chars: readonly PageChar[], end = chars.length - 1) {
  while (end >= 0) {
    let from = end;
    while (from > 0 && !/[\r\n]/u.test(chars[from - 1]?.text ?? '')) from--;
    const letters = textOf(fold(chars.slice(from, end + 1).map((c) => c.text)).plain);
    const words = letters.replace(/\p{N}/gu, '');
    if (words) return { from, end, words };
    end = from - 1;
  }
  return null;
}

/** The last character of the page's own text: a footer is the line that ends the next page too. */
function endOfText(chars: readonly PageChar[], next: readonly PageChar[]): number {
  const line = lastLine(chars);
  const isFooter = line !== null && line.words === lastLine(next)?.words;
  return (isFooter ? lastLine(chars, line.from - 1) : line)?.end ?? -1;
}

/**
 * Finds `passage` on a page. `next` is the following page, where a passage may end. `aspect` is
 * the page's width divided by its height.
 */
export function matchPassage(
  chars: readonly PageChar[],
  passage: Passage,
  {
    next = [],
    aspect = 1,
    takesFirst = false,
  }: { next?: readonly PageChar[]; aspect?: number; takesFirst?: boolean } = {},
): PassageMatch {
  if (!chars.some((c) => LETTER.test(c.text))) return { status: 'no_text' };
  const scale = scaleOf(chars, aspect);
  const nextReadings = readings(next, scaleOf(next, aspect));
  let missing: PassageMatch | null = null;
  for (const [i, reading] of readings(chars, scale).entries()) {
    const texts = reading.map((c) => c.text);
    const found = locatePassage(fold(texts), texts, passage, { takesFirst });
    let range = found.status === 'found' ? found.range : null;
    let continues = false;
    if (found.status === 'not_found' && found.start && passage.lastWords) {
      const nextReading = nextReadings[i] ?? next;
      const nextTexts = nextReading.map((c) => c.text);
      const end = endOfText(reading, nextReading);
      const ends = locate(fold(nextTexts), nextTexts, passage.lastWords).length;
      continues = end >= found.start.to && (ends === 1 || (takesFirst && ends > 0));
      if (continues) range = { from: found.start.from, to: end };
    }
    if (range) {
      const { from, to } = withPunctuation(texts, range);
      const boxes = lineBoxes(reading.slice(from, to + 1), scale);
      const text = onOneLine(texts.slice(from, to + 1).join(''));
      if (boxes.length > 0) return { status: 'found', boxes, text, continues, at: from };
    }
    if (found.status === 'repeated') return found;
    if (found.status === 'not_found') missing ??= { status: 'not_found', part: found.part };
  }
  return missing ?? { status: 'not_found', part: 'firstWords' };
}
