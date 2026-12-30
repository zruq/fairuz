import { setImmediate } from 'node:timers/promises';
import { textIn } from '../documents/written-text.ts';
import { userError } from '../user-error.ts';
import {
  KIND,
  MOST_CHARACTERS,
  type RawRow,
  Room,
  type Sheet,
  sheetOf,
  tooLarge,
} from './sheet.ts';
import { kindOfText } from './values.ts';

/**
 * What can stand between two values. Where a file fits several, it is the first of them: in French,
 * `1,5;2,5` is two numbers.
 */
const DELIMITERS = ['\t', ';', '|', ','] as const;
type Delimiter = (typeof DELIMITERS)[number];

/** How much of a file is enough to tell its delimiter. */
const SAMPLE = 64 * 1024;
/** Excel writes this line, and doesn't show it. */
const SAYS_DELIMITER = /^"?sep=([\t;|,])"?\n/i;
/** Others get a turn after so many. */
const ROWS_IN_ONE_GO = 20_000;

const NEW_LINE = 0x0a;
const QUOTE = 0x22;

/**
 * The records of a CSV file, one after another. A value in quotes can hold everything, also line
 * breaks. A quote that is never closed is an ordinary sign: otherwise it would swallow the rest.
 */
function* recordsOf(text: string, delimiter: Delimiter): Generator<string[]> {
  const between = delimiter.charCodeAt(0);
  let hasQuotes = true;
  let record: string[] = [];
  let at = 0;
  while (at < text.length) {
    let from = at;
    let value: string | null = null;
    if (hasQuotes) {
      // Written by hand, a space often stands before the quote.
      while (text.charCodeAt(from) === 0x20) from += 1;
      if (text.charCodeAt(from) === QUOTE) {
        const quoted = quotedAt(text, from);
        if (quoted) {
          ({ value } = quoted);
          at = quoted.to;
        } else hasQuotes = false;
      }
    }
    let end = at;
    while (end < text.length) {
      const code = text.charCodeAt(end);
      if (code === between || code === NEW_LINE) break;
      end += 1;
    }
    // What follows a closing quote belongs to the value, whoever wrote it.
    record.push(value === null ? text.slice(at, end) : value + text.slice(at, end).trimEnd());
    at = end + 1;
    if (end === text.length || text.charCodeAt(end) === NEW_LINE) {
      yield record;
      record = [];
    } else if (at === text.length) {
      // The last value of the file is empty.
      record.push('');
      yield record;
    }
  }
}

/** The value in the quotes that begin there, and where it ends. Null when nothing closes them. */
function quotedAt(text: string, quote: number): { value: string; to: number } | null {
  let from = quote + 1;
  let value = '';
  while (true) {
    const next = text.indexOf('"', from);
    if (next < 0) return null;
    value += text.slice(from, next);
    if (text.charCodeAt(next + 1) !== QUOTE) return { value, to: next + 1 };
    value += '"';
    from = next + 2;
  }
}

const isEmpty = (record: readonly string[]): boolean => record.every((value) => !value.trim());

/**
 * How well a file fits a delimiter, or null when it is none. Above the table there can be lines about
 * it, as in what a bank or an instrument writes, and some of them can have the sign in them, too.
 */
function fit(sample: string, delimiter: Delimiter): number | null {
  const records = [...recordsOf(sample, delimiter)].filter((record) => !isEmpty(record));
  // There is nothing but signs in it.
  if (records.length === 0) return Infinity;
  const counts = Map.groupBy(records, ({ length }) => length);
  const [width = 0] =
    [...counts]
      .filter(([length]) => length > 1)
      .toSorted(([a, x], [b, y]) => y.length - x.length || b - a)[0] ?? [];
  if (width === 0) return null;
  // One too many at the end of each row is common.
  const header = records.findIndex(({ length }) => length > 1 && length >= width - 1);
  const table = records.slice(header);
  const even = counts.get(width)!.length / table.length;
  // A sign that only some rows have is none. A header may have fewer than its rows, if any.
  if (header > 0 && (even < 0.75 || table.length < 2)) return null;
  const others = DELIMITERS.filter((one) => one !== delimiter);
  const values = table.flat();
  const torn = values.filter(
    (value) =>
      value.includes('"') ||
      // The comma in 1,5 is in its place.
      (others.some((one) => value.includes(one)) && kindOfText(value) === KIND.text),
  );
  // Cut by the wrong sign, most values have the right one in them. Lines above are less likely than none.
  return even - torn.length / values.length - (header > 0 ? 0.1 : 0);
}

/** Numbers one under the other, with a comma in each: `3,14` is one value and not two. */
function isListOfNumbers(sample: string): boolean {
  const [first = '', ...rest] = sample.split('\n').filter((line) => line.trim());
  const withComma = rest.filter((line) => line.includes(','));
  return !first.includes(',') && withComma.every((line) => /^\s*[+-]?\d+,\d+\s*$/.test(line));
}

function delimiterOf(text: string): Delimiter {
  const cut = text.lastIndexOf('\n', SAMPLE);
  const sample = text.length > SAMPLE && cut > 0 ? text.slice(0, cut) : text;
  let best: { delimiter: Delimiter; fit: number } | null = null;
  for (const delimiter of DELIMITERS) {
    if (!sample.includes(delimiter) || (delimiter === ',' && isListOfNumbers(sample))) continue;
    const own = fit(sample, delimiter);
    if (own !== null && (!best || own > best.fit)) best = { delimiter, fit: own };
  }
  // With none of them it is one column. A tab is in hardly any value.
  return best?.delimiter ?? '\t';
}

/** Whether what is written goes from right to left, by the first rows. */
function isRtlText(rows: readonly RawRow[]): boolean {
  let balance = 0;
  for (const { cells } of rows.slice(0, 20)) {
    for (const cell of cells) {
      const letter = /\p{L}/u.exec(cell)?.[0];
      if (letter) balance += /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(letter) ? 1 : -1;
    }
  }
  return balance > 0;
}

/** Reads a CSV file, whatever stands between its values and whatever its encoding is. */
export async function readCsv(bytes: Uint8Array): Promise<Sheet[]> {
  // No sign takes more than four.
  if (bytes.length > 4 * MOST_CHARACTERS) throw tooLarge(`${bytes.length} bytes`);
  let text = textIn(bytes);
  if (text.includes('\0')) throw userError('file_unreadable', {}, 'Not a text file');
  const said = SAYS_DELIMITER.exec(text);
  if (said) text = text.slice(said[0].length);
  const delimiter = (said?.[1] as Delimiter | undefined) ?? delimiterOf(text);
  const room = new Room();
  const rows: RawRow[] = [];
  let number = 0;
  for (const cells of recordsOf(text, delimiter)) {
    number += 1;
    if (number % ROWS_IN_ONE_GO === 0) await setImmediate();
    if (isEmpty(cells)) continue;
    room.takeRow();
    const row: RawRow = { number, columns: [], cells: [], kinds: [] };
    cells.forEach((cell, column) => {
      room.take(cell);
      const kind = kindOfText(cell);
      if (kind === KIND.empty) return;
      row.columns.push(column);
      row.cells.push(cell);
      row.kinds.push(kind);
    });
    rows.push(row);
  }
  if (rows.length === 0) throw userError('file_unreadable', {}, 'Nothing in the table');
  const isRtl = isRtlText(rows);
  return [sheetOf(rows, room, { title: null, isRtl, merged: [], unsolved: 0 })];
}
