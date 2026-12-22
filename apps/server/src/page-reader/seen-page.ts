import { type NormalizedBBox, type ReadLines, type ReadWord, searchWords } from '@fairuz/contracts';
import { setImmediate as pause } from 'node:timers/promises';
import type { PageChar } from '../pdf/passage-match.ts';
import type { Area } from './protocol.ts';

/** A line of a page as it was read, in dots of the picture. */
interface SeenLine {
  /** Of the areas that were asked for, which one it is in. */
  block: number;
  area: Area;
  words: Array<{ text: string; area: Area; confidence: number; isOnText: boolean }>;
}

/** What was read off the picture of a page. */
export interface SeenPage {
  lines: ReadLines;
  /** How sure the reader is of its words, 0 to 100. */
  confidence: number;
  /** The words that say something, as search compares them. */
  words: string[];
  /** Those of them it is quite sure of that stand where the file has a text. */
  sureOnText: string[];
  /** As read, for what is read once more. */
  raw: SeenLine[];
  size: Size;
}
interface Size {
  width: number;
  height: number;
}

/**
 * Below this a “word” is a drawing or a smudge, when it has no letters or its line is as unsure on
 * the whole. A single word in a clear line stays: without it there would be a hole in the text.
 */
const WORD_MIN = 30;
const LINE_MIN = 50;
const SURE_WORD = 75;
/** Letters that say something: “a” and “of” are on every page. */
const TELLING_LETTERS = 3;
/** Words on either side whose height a word takes over: “a” is as tall as the “b” beside it. */
const NEIGHBOURS = 3;

/** Columns of Tesseract's table. */
const [LEVEL, BLOCK, LEFT, CONFIDENCE, TEXT, ON_TEXT] = [0, 2, 6, 10, 11, 12];
const LINE_LEVEL = '4';
const WORD_LEVEL = '5';

const ARABIC = /\p{Script=Arabic}/u;
const isTelling = (word: string) => /^\p{L}+$/u.test(word) && word.length >= TELLING_LETTERS;

const mean = (numbers: readonly number[]) =>
  numbers.reduce((sum, number) => sum + number, 0) / Math.max(1, numbers.length);
const sureness = (line: SeenLine) => mean(line.words.map(({ confidence }) => confidence));

export function seenPage(table: string, size: Size): SeenPage {
  const lines: SeenLine[] = [];
  for (const row of table.split('\n')) {
    const cells = row.split('\t');
    const isLine = cells[LEVEL] === LINE_LEVEL;
    if (!isLine && cells[LEVEL] !== WORD_LEVEL) continue;
    const [x = 0, y = 0, width = 0, height = 0] = cells.slice(LEFT, LEFT + 4).map(Number);
    const area = { x, y, width, height };
    if (![x, y, width, height].every(Number.isFinite)) continue;
    if (isLine) {
      lines.push({ block: Number(cells[BLOCK]), area, words: [] });
      continue;
    }
    const text = cells[TEXT]?.trim();
    const confidence = Number(cells[CONFIDENCE]);
    const isOnText = cells[ON_TEXT] === '1';
    if (text && confidence >= 0) lines.at(-1)?.words.push({ text, area, confidence, isOnText });
  }
  return pageOf(
    lines.filter(({ words }) => words.length > 0),
    size,
  );
}

function pageOf(raw: SeenLine[], size: Size): SeenPage {
  const share = (part: number, whole: number) =>
    Math.round(Math.min(1, Math.max(0, part / whole)) * 10_000) / 10_000;
  const confidences: number[] = [];
  const telling: string[] = [];
  const sureOnText: string[] = [];
  const lines: ReadLines = [];
  for (const line of raw) {
    const isClear = sureness(line) >= LINE_MIN;
    const kept = line.words.filter(({ text, confidence, isOnText }) => {
      const words = searchWords(text).map((word) => word.text);
      // Signs alone say little about how well the page was read.
      if (words.length > 0) confidences.push(confidence);
      telling.push(...words.filter(isTelling));
      if (isOnText && confidence >= SURE_WORD) sureOnText.push(...words.filter(isTelling));
      return confidence >= WORD_MIN || (isClear && words.length > 0);
    });
    if (kept.length === 0) continue;
    lines.push(
      kept.map(({ text, area }, i): ReadWord => {
        // Line by line, but following one that is not quite level.
        const near = kept.slice(Math.max(0, i - NEIGHBOURS), i + NEIGHBOURS + 1);
        const top = Math.min(...near.map((word) => word.area.y));
        const bottom = Math.max(...near.map((word) => word.area.y + word.area.height));
        return [
          text,
          share(area.x, size.width),
          share(top, size.height),
          share(area.width, size.width),
          share(bottom - top, size.height),
        ];
      }),
    );
  }
  return { lines, confidence: mean(confidences), words: telling, sureOnText, raw, size };
}

/** Lines this unsure may be in another script. A line in the right one is far above it. */
const UNCLEAR_LINE = 60;
/** A line read for Arabic is Arabic from here on; formulas read that way stay below 70. */
const SURE_LINE = 75;
/** Narrower than this it is a page number or a sign. */
const NARROW = 0.05;

export const unclearLines = ({ raw, size }: SeenPage): Area[] =>
  raw
    .filter((line) => sureness(line) < UNCLEAR_LINE && line.area.width > size.width * NARROW)
    .map((line) => line.area);

/** The page with those of its lines that turned out to be Arabic. `again` has a block for each area. */
export function withArabicLines(page: SeenPage, areas: readonly Area[], again: SeenPage): SeenPage {
  const raw = page.raw.flatMap((line) => {
    const block = areas.indexOf(line.area) + 1;
    const read = block > 0 ? again.raw.filter((one) => one.block === block) : [];
    const isBetter =
      read.length > 0 &&
      mean(read.map(sureness)) >= SURE_LINE &&
      read.some(({ words }) => words.some(({ text }) => ARABIC.test(text)));
    return isBetter ? read : [line];
  });
  return pageOf(raw, page.size);
}

/** Whether a page is best read for Arabic from the start. */
export const isMostlyArabic = ({ words }: SeenPage): boolean =>
  words.filter((word) => ARABIC.test(word)).length * 2 > words.length;

/** So much of a word of a few letters has to agree with one of the text to be taken for it. */
const LIKE = 2 / 3;
/**
 * Comparing words letter by letter takes long, and a file can be made to make it take for ever: all
 * of what goes into it has an end. No word of a language is longer than this on the whole.
 */
const [FEWEST_LETTERS, MOST_LETTERS] = [4, 24];
const MOST_COMPARED = 40;
const MOST_STORED = 2000;
/** The densest page has a fifth of it. */
const MOST_TEXT = 100_000;

/** How many letters two words have in common, in the same order. */
function lettersInCommon(a: string, b: string): number {
  let above = Array.from({ length: b.length + 1 }, () => 0);
  for (const letter of a) {
    const row = [0];
    for (let i = 1; i <= b.length; i++) {
      row.push(letter === b[i - 1] ? above[i - 1]! + 1 : Math.max(above[i]!, row[i - 1]!));
    }
    above = row;
  }
  return above[b.length]!;
}

const isLike = (a: string, b: string) =>
  Math.abs(a.length - b.length) <= Math.max(a.length, b.length) * (1 - LIKE) &&
  lettersInCommon(a, b) >= Math.max(a.length, b.length) * LIKE;

/**
 * Of the words that are clearly seen where a page has text, how many that text has, or nearly has: a
 * letter can be read as one that looks like it. What is seen elsewhere, such as in a screenshot,
 * says nothing about the text.
 */
export async function agreementOf(
  { sureOnText }: SeenPage,
  text: string,
): Promise<{ clear: number; found: number }> {
  const stored = new Set(searchWords(text.slice(0, MOST_TEXT)).map((word) => word.text));
  const missing = sureOnText.filter((word) => !stored.has(word));
  const found = sureOnText.length - missing.length;
  const hasSomeLetters = (word: string) =>
    word.length >= FEWEST_LETTERS && word.length <= MOST_LETTERS;
  const words = [...stored].filter(hasSomeLetters).slice(0, MOST_STORED);
  const compared = missing.slice(0, MOST_COMPARED);
  let like = 0;
  for (const word of compared.filter(hasSomeLetters)) {
    if (words.some((other) => isLike(word, other))) like++;
    // The server has other things to do in between.
    await pause();
  }
  // The words that were not compared are taken to be like those that were.
  const rest = missing.length - compared.length;
  return {
    clear: sureOnText.length,
    found: found + like + Math.round((rest * like) / Math.max(1, compared.length)),
  };
}

/** A word that goes on in the next line. PDFium marks those the same way. */
const LINE_BREAK_HYPHEN = '\u0002';
const goesOn = (word: string, next: string | undefined) =>
  /\p{L}[-\u2010]$/u.test(word) && next !== undefined && /^\p{Ll}/u.test(next);
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

/** The page as PDFium would hand it over: character by character, each with its place. */
export function charsOf(lines: ReadLines): PageChar[] {
  return lines.flatMap((line, i) => {
    const next = lines[i + 1]?.[0]?.[0];
    return line.flatMap(([word, x, y, width, height], j): PageChar[] => {
      const isLast = j === line.length - 1;
      const breaks = isLast && goesOn(word, next);
      const letters = Array.from(breaks ? word.slice(0, -1) : word);
      const each = width / letters.length;
      const chars = letters.map((text, at): PageChar => {
        const place = RTL.test(word) ? letters.length - 1 - at : at;
        return { text, box: { x: x + place * each, y, width: each, height } };
      });
      const end = breaks ? LINE_BREAK_HYPHEN : isLast ? '\n' : ' ';
      return [...chars, { text: end, box: null }];
    });
  });
}

export const textOf = (lines: ReadLines): string =>
  charsOf(lines)
    .map(({ text }) => text)
    .join('')
    .trim();

/** The words whose middle is in a part of the page. */
export const textIn = (lines: ReadLines, area: NormalizedBBox): string =>
  lines
    .map((line) =>
      line.filter(([, x, y, width, height]) => {
        const [middleX, middleY] = [x + width / 2, y + height / 2];
        return (
          middleX >= area.x &&
          middleX <= area.x + area.width &&
          middleY >= area.y &&
          middleY <= area.y + area.height
        );
      }),
    )
    .filter((line) => line.length > 0)
    .map((line) => line.map(([word]) => word).join(' '))
    .join('\n');
