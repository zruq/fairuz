import type { Element } from 'domhandler';
import {
  findSearchMatches,
  firstFrom,
  type InkPlace,
  isSpace,
  pageOfPlace,
  parseSearchQuery,
  type Passage,
  type ReadingText,
  startOfPlace,
  type TextPlace,
  type TextStart,
  type PageSize,
} from '@fairuz/contracts';
import { TextFinder } from '../documents/find-in-text.ts';
import { bodyOf } from '../documents/reading-text.ts';
import { type NoPassage, onOneLine } from '../pdf/passage-match.ts';
import { findPassage, type SearchedText } from './find-passage.ts';
import type { SavedPart, SavedSheet, SavedText } from './saved-text.ts';
import {
  firstBeginning,
  offsetOf,
  piece,
  stretchAt,
  writePart,
  type WrittenPart,
} from './written.ts';

type PageStart = Required<TextStart>;

/** About a line. */
const HEAD_CHARACTERS = 50;

/**
 * A power or an index, without which 10⁶ is 106. Not the sign of a note, `[^1]`, nor letters that
 * end a word: XIXᵉ.
 */
const INDEX = /_|(?<!\[)\^(?:[^\p{L}\s]|(?<=(?:(?<!\p{L})\p{L}|\d)\^)\p{L}(?!\p{L}))/gu;

/** Where another row of a table begins. */
const ROW = /\n[> ]*\|/g;
const IS_ROW = /^([> ]*)\|(.*)\|\s*$/;
const IS_RULE = /^[> ]*\|(?: --- \|)+$/;

const cellsIn = (row: string): number => row.split(/(?<!\\)\|/).length - 2;

/**
 * Markdown has no table without a header: rows from the middle of one get an empty one, or that of
 * the table where it is known.
 */
function withHeaders(markdown: string, known?: string): string {
  const lines = markdown.split('\n');
  return lines
    .flatMap((line, i) => {
      const [, prefix = '', cells] = IS_ROW.exec(line) ?? [];
      const isFirst = cells !== undefined && !IS_ROW.test(lines[i - 1] ?? '');
      if (!isFirst || IS_RULE.test(lines[i + 1] ?? '')) return [line];
      const count = IS_RULE.test(line) ? 0 : cellsIn(line);
      if (count === 0) return [];
      const head = known ?? `|${'  |'.repeat(count)}`;
      return [prefix + head, `${prefix}|${' --- |'.repeat(cellsIn(head))}`, line];
    })
    .join('\n');
}

/** What stands above the columns of a table, in one line. */
const headOf = ({ columns }: SavedSheet): string =>
  `|  | ${columns
    .map(({ letter, name }) => (name ? `${letter}: ${name.replaceAll('|', '\\|')}` : letter))
    .join(' | ')} |`;

/** A line of code begins with the spaces before its first letter. */
function startOfLine({ markdown, codes }: WrittenPart, from: number): number {
  const code = stretchAt(codes, from);
  if (!code) return from;
  let start = from;
  while (start > code.from && markdown[start - 1] === ' ') start -= 1;
  return start === code.from || markdown[start - 1] === '\n' ? start : from;
}

/** What a page is, or a passage: a stretch of a part, and which of its pictures. */
export interface Extent {
  part: number;
  start: number;
  end: number;
  /** From the first to after the last. */
  pictures: readonly [number, number];
}

/** A page far into a long part is found from the nearest of these. */
const STEP = 1000;

/** Where in a text the first character is, after each `STEP` of them. */
function stepsIn(text: string): number[] {
  const steps = [0];
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (isSpace(text.charCodeAt(i))) continue;
    count += 1;
    if (count % STEP === 0) steps.push(i + 1);
  }
  return steps;
}

/** What can be seen of a text, each character with its place. Spaces come along. */
class ShownText {
  private readonly part: Pick<SavedPart, 'text' | 'unseen'>;
  private readonly steps: readonly number[];
  private readonly unseenEnds: readonly number[];

  constructor(part: Pick<SavedPart, 'text' | 'unseen'>) {
    this.part = part;
    this.steps = stepsIn(part.text);
    this.unseenEnds = part.unseen.map(([, end]) => end);
  }

  between(start: number, end: number): { text: string; at: number[]; to: number[] } {
    const { text, unseen } = this.part;
    let shown = '';
    const at: number[] = [];
    const to: number[] = [];
    const step = Math.min(Math.floor(start / STEP), this.steps.length - 1);
    let count = step * STEP;
    let next = firstFrom(this.unseenEnds, start + 1);
    for (let i = this.steps[step]!; i < text.length && count < end; i++) {
      const isLetter = !isSpace(text.charCodeAt(i));
      while ((unseen[next]?.[1] ?? Infinity) <= count) next += 1;
      if (count >= start && count < (unseen[next]?.[0] ?? Infinity)) {
        shown += text[i];
        at.push(count);
        to.push(isLetter ? count + 1 : count);
      }
      if (isLetter) count += 1;
    }
    return { text: shown, at, to };
  }
}

/**
 * A file with a text of its own, opened: its pages, and what is where in them. Everything is said in
 * places of the text, which no size and no window changes.
 */
export class TextFile {
  readonly parts: readonly SavedPart[];
  readonly pageStarts: readonly PageStart[];
  private readonly saved: SavedText;
  private readonly written: Array<WrittenPart | undefined> = [];
  private readonly shown: Array<ShownText | undefined> = [];
  private readonly finder: TextFinder;

  constructor(saved: SavedText, pageStarts: readonly PageStart[]) {
    this.saved = saved;
    this.parts = saved.parts;
    this.pageStarts = pageStarts;
    this.finder = new TextFinder(saved.parts);
  }

  /** What the window is told of it. */
  forWindow(root: string): ReadingText {
    return {
      root,
      parts: this.parts.map(({ ids, page }, i) => ({ length: this.lengthOf(i), ids, page })),
      outline: this.saved.outline,
      pageStarts: [...this.pageStarts],
      printedPages: this.saved.printedPages,
      sheets: this.saved.sheets.map(
        // The window has their pages, and needs no more.
        ({ title: _title, csv: _csv, about: _about, ...sheet }) => sheet,
      ),
    };
  }

  /** The tables of the file, with all of their rows. */
  get sheets(): readonly SavedSheet[] {
    return this.saved.sheets;
  }

  /** The table that a part is a page of. */
  sheetOf(part: number): SavedSheet | undefined {
    return this.sheets.find((sheet) => part >= sheet.part && part < sheet.part + sheet.parts);
  }

  bodyOf(part: number): Element {
    return bodyOf(this.parts[part]!.body);
  }

  pageOf(place: TextPlace): number {
    return pageOfPlace(this.pageStarts, startOfPlace(place));
  }

  /** Null for a page that is not there. */
  extentOf(pageNum: number): Extent | null {
    const start = this.pageStarts[pageNum - 1];
    if (!start) return null;
    const after = this.pageStarts[pageNum];
    const isLast = after?.part !== start.part;
    return {
      part: start.part,
      start: start.at,
      end: isLast ? this.lengthOf(start.part) : after.at,
      pictures: [start.picture, isLast ? this.parts[start.part]!.pictures.length : after.picture],
    };
  }

  /** Of a page that the book lays out itself, as in a comic. Null for running text. */
  sizeOfPage(pageNum: number): PageSize | null {
    const extent = this.extentOf(pageNum);
    return (extent && this.parts[extent.part]!.page) ?? null;
  }

  /**
   * The first and the last page under a stroke that begins on one. Null when it cannot be there: a
   * page of a fixed size has its ink on the page.
   */
  pagesUnder(on: InkPlace, pageNum: number): readonly [first: number, last: number] | null {
    const known = this.parts[on.part];
    if (!known || known.page || this.extentOf(pageNum)?.part !== on.part) return null;
    const pageOf = (start: TextStart) => pageOfPlace(this.pageStarts, start);
    if (on.in === 'picture') {
      const at = known.pictures[on.picture];
      if (at === undefined) return null;
      const page = pageOf({ part: on.part, at, picture: on.picture });
      return [page, page];
    }
    const { part, start, end, near } = on;
    if (start > end || Math.max(end, near?.at ?? 0) > this.lengthOf(part)) return null;
    // Between pictures with no letters it has none, but it began somewhere.
    if (start === end) return [pageNum, pageNum];
    const [first, last] = [pageOf({ part, at: start }), pageOf({ part, at: end - 1 })];
    return [Math.min(pageNum, first), Math.max(pageNum, last)];
  }

  /** Whether something drawn on a part lies over a passage of it, or over a picture. */
  isUnder(on: InkPlace, place: TextPlace): boolean {
    const { part, start, end, picture } = place;
    if (on.part !== part) return false;
    if (on.in === 'picture') {
      const [first, last] = this.extentOfPlace(place).pictures;
      return on.picture >= first && on.picture < last;
    }
    // A picture stands between two letters, and what goes over it has some on both sides.
    if (picture !== undefined) return on.start <= start && on.end >= start;
    return on.start < end && on.end > start;
  }

  extentOfPlace({ part, start, end, picture }: TextPlace): Extent {
    if (picture !== undefined) return { part, start, end, pictures: [picture, picture + 1] };
    const { pictures } = this.parts[part]!;
    // Those before its first letter stand above it.
    return {
      part,
      start,
      end,
      pictures: [firstFrom(pictures, start + 1), firstFrom(pictures, end)],
    };
  }

  /** Whether a place can be in this text at all. */
  has({ part, start, end, picture }: TextPlace): boolean {
    const known = this.parts[part];
    if (!known || start > end || end > this.lengthOf(part)) return false;
    return picture === undefined ? end > start : known.pictures[picture] === start;
  }

  /** A page as the tutor reads it: Markdown. */
  markdownOf(pageNum: number): string {
    const range = this.rangeOf(pageNum);
    return range ? piece(range.written, range.from, range.to) : '';
  }

  /** The words of a page, as they are seen: for search. */
  wordsOf(pageNum: number): string {
    const extent = this.extentOf(pageNum);
    if (!extent) return '';
    const { text } = this.shownIn(extent.part, extent.start, extent.end);
    return text
      .replace(/[^\S\n]+/g, ' ')
      .replace(/\s*\n\s*/g, '\n')
      .trim();
  }

  /** The words of a passage as they are seen, a line for each paragraph and each line of code. */
  wordsAt({ part, start, end }: TextPlace): string {
    if (!this.parts[part]) return '';
    const written = this.writtenPart(part);
    const { markdown, at, to: ends, formulas, codes } = written;
    const from = startOfLine(written, firstFrom(ends, start + 1));
    const to = firstFrom(at, end);
    let formula = firstBeginning(formulas, from);
    let code = stretchAt(codes, from);
    let words = '';
    let line = '';
    const endLine = () => {
      const plain = code ? line.trimEnd() : onOneLine(line);
      if (plain) words += `${words && '\n'}${plain}`;
      line = '';
    };
    for (let i = from; i < to; i++) {
      const now = stretchAt(codes, i);
      if (now !== code) {
        endLine();
        code = now;
      }
      if (formulas[formula]?.from === i) {
        line += this.shownIn(part, at[i]!, ends[i]!).text;
        i = formulas[formula]!.to - 1;
        formula += 1;
      } else if (markdown[i] === '\n') endLine();
      else if (at[i] !== ends[i] || markdown[i] === ' ') {
        // A sign of money has one of Markdown before it, for the same letter.
        if (markdown[i] !== '\\' || at[i + 1] !== at[i]) line += markdown[i];
      }
    }
    endLine();
    return words;
  }

  /** So many characters of the page, with a passage of it or a picture in the middle, as Markdown. */
  around(place: TextPlace, characters: number): string {
    const range = this.rangeOf(this.pageOf(place));
    if (!range) return '';
    const { written, from, to } = range;
    const picture = place.picture === undefined ? undefined : written.pictures[place.picture];
    const middle = picture?.from ?? firstFrom(written.to, place.start + 1);
    const start = Math.max(from, Math.min(middle - characters / 2, to - characters));
    const text = piece(written, Math.floor(start), Math.min(to, Math.floor(start) + characters));
    return start > from ? text.replace(/^\S*\s+/, '') : text;
  }

  /** A passage in Markdown, for one whose words alone lose something; null for plain prose. */
  markdownAt({ part, start, end }: TextPlace): string | null {
    const written = this.writtenPart(part);
    let from = startOfLine(written, firstFrom(written.to, start + 1));
    let to = firstFrom(written.at, end);
    if (to <= from) return null;
    const { markdown, at, to: ends, formulas, pictures, codes } = written;
    const isSign = (i: number) => at[i] === ends[i];
    const isIn = (atom: { from: number; to: number }) =>
      atom.to > atom.from && atom.from < to && atom.to > from;
    const passage = markdown.slice(from, to);
    const sheet = this.sheetOf(part);
    const isInTable = /^[> ]*\|/.test(
      markdown.slice(markdown.lastIndexOf('\n', from - 1) + 1, from),
    );
    // A cell of a table says little without its row, and what is above it.
    const hasRows =
      (sheet !== undefined && isInTable) ||
      [...passage.matchAll(ROW)].some(({ index }) => isSign(from + index));
    const hasIndex = [...passage.matchAll(INDEX)].some(({ index }) => isSign(from + index));
    if (!hasRows && !hasIndex && !formulas.some(isIn) && !pictures.some(isIn)) return null;
    if (hasRows) {
      // Half a row is no table.
      const lineStart = markdown.lastIndexOf('\n', from) + 1;
      if (/^[> ]*\|/.test(markdown.slice(lineStart, from))) from = lineStart;
      const lineEnd = markdown.indexOf('\n', to);
      const isInRow = /^[> ]*\|/.test(markdown.slice(markdown.lastIndexOf('\n', to - 1) + 1, to));
      if (isInRow) to = lineEnd < 0 ? markdown.length : lineEnd;
    }
    // A passage can begin or end in the middle of emphasis.
    let text = '';
    for (let i = from; i < to; i++) if (markdown[i] !== '*' || !isSign(i)) text += markdown[i];
    // …or of code, which has its fences outside of it then.
    if (stretchAt(codes, from)) text = `\`\`\`\n${text}`;
    if (stretchAt(codes, to - 1)) text = `${text.trimEnd()}\n\`\`\``;
    return (hasRows ? withHeaders(text, sheet && headOf(sheet)) : text)
      .replace(/!\[(.*?)\]\(picture:\d+\)/g, (_all, alt: string) => alt || '[picture]')
      .trim();
  }

  /** Where the tutor's quotation is. It begins on the page, and can end on the next. */
  findPassage(pageNum: number, passage: Passage, takesFirst = false): TextPlace | NoPassage {
    const range = this.rangeOf(pageNum);
    const extent = this.extentOf(pageNum);
    if (!range || !extent) return { status: 'no_text' };
    const next = this.rangeOf(pageNum + 1);
    const nextExtent = this.extentOf(pageNum + 1);
    const goesOn = nextExtent?.part === extent.part;
    const until = goesOn ? nextExtent.end : extent.end;
    const shown: SearchedText = this.shownIn(extent.part, extent.start, until);
    const own = this.shownIn(extent.part, extent.start, extent.end).text.length;
    const found = findPassage(
      range.written,
      { from: range.from, to: range.to, next: goesOn ? next!.to : range.to },
      { ...shown, ownLength: own },
      passage,
      takesFirst,
    );
    return found.status === 'found'
      ? { part: extent.part, start: found.start, end: found.end }
      : found;
  }

  /** A picture by its number on a page, from 1. Null for one that is not there, or not shown. */
  pictureOn(pageNum: number, number: number): TextPlace | null {
    const extent = this.extentOf(pageNum);
    if (!extent) return null;
    const [first, last] = extent.pictures;
    const picture = first + number - 1;
    if (number < 1 || picture >= last) return null;
    const { from, to } = this.writtenPart(extent.part).pictures[picture]!;
    if (to <= from) return null;
    const at = this.parts[extent.part]!.pictures[picture]!;
    return { part: extent.part, start: at, end: at, picture };
  }

  /** A picture by which it is of its part, from 0. */
  placeOfPicture({ part, picture }: { part: number; picture: number }): TextPlace | null {
    const at = this.parts[part]?.pictures[picture];
    return at === undefined ? null : { part, start: at, end: at, picture };
  }

  /** The first words of a page, or its first picture. */
  headOf(pageNum: number): TextPlace | null {
    const extent = this.extentOf(pageNum);
    if (!extent) return null;
    const { part, start, end } = extent;
    if (end > start) return { part, start, end: Math.min(end, start + HEAD_CHARACTERS) };
    return this.pictureOn(pageNum, 1);
  }

  /** The number a picture has on its page. */
  numberOf(place: TextPlace): number | null {
    if (place.picture === undefined) return null;
    return place.picture - this.pageStarts[this.pageOf(place) - 1]!.picture + 1;
  }

  /** What a picture is said to show, in the file. */
  altOf({ part, picture }: TextPlace): string {
    const written = this.writtenPart(part);
    const known = picture === undefined ? undefined : written.pictures[picture];
    const text = known ? written.markdown.slice(known.from, known.to) : '';
    return /^!\[(.*)\]\(/s.exec(text)?.[1] ?? '';
  }

  /** Where a search finds something on a page, as its excerpt says. */
  matchesOn(pageNum: number, query: string): TextPlace[] {
    const extent = this.extentOf(pageNum);
    if (!extent) return [];
    const shown = this.shownIn(extent.part, extent.start, extent.end);
    const matches = findSearchMatches(shown.text, parseSearchQuery(query));
    return (matches?.ranges ?? []).flatMap(({ start, end }) => {
      const [from, to] = [shown.at[start], shown.to[end - 1]];
      return from !== undefined && to !== undefined && to > from
        ? [{ part: extent.part, start: from, end: to }]
        : [];
    });
  }

  /** “Find in this file”. */
  find(query: string) {
    return this.finder.find(query);
  }

  private shownIn(part: number, start: number, end: number) {
    return (this.shown[part] ??= new ShownText(this.parts[part]!)).between(start, end);
  }

  private lengthOf(part: number): number {
    return this.writtenPart(part).length;
  }

  private writtenPart(part: number): WrittenPart {
    const { unseen, isTable } = this.parts[part]!;
    return (this.written[part] ??= writePart(this.bodyOf(part), unseen, isTable));
  }

  /** Where a page is in the Markdown of its part. */
  private rangeOf(pageNum: number): { written: WrittenPart; from: number; to: number } | null {
    const start = this.pageStarts[pageNum - 1];
    if (!start) return null;
    const written = this.writtenPart(start.part);
    const after = this.pageStarts[pageNum];
    const to = after?.part === start.part ? offsetOf(written, after) : written.markdown.length;
    return { written, from: offsetOf(written, start), to };
  }
}
