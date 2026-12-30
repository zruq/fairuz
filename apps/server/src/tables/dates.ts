import { KIND, type Kind, type RawRow } from './sheet.ts';

/** How a workbook shows a number that means a time: `span` goes on after 24 hours. */
export type DateStyle = 'date' | 'time' | 'span';

/** The formats that every workbook has without naming them. Those from 27 to 58 are East Asian. */
function builtIn(id: number): DateStyle | null {
  if (id === 46) return 'span';
  if ((id >= 18 && id <= 21) || id === 45 || id === 47) return 'time';
  const isDate = (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58);
  return isDate ? 'date' : null;
}

/** What is in a format besides its own signs: words in quotes, single letters, colours, currencies. */
const NOT_SIGNS = /"[^"]*"?|\\.|[_*].|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi;

/** Whether a format makes a date of a number, or null when the number is meant. */
export function dateStyleOf(id: number, code: string | undefined): DateStyle | null {
  if (code === undefined) return builtIn(id);
  // The parts after the first are for negative numbers, for zero and for text.
  const [first = ''] = code.replace(NOT_SIGNS, '').split(';');
  if (/\[(?:h+|m+|s+)\]/i.test(first)) return 'span';
  if (/general|standard/i.test(first)) return null;
  // A date has no places for digits but those of a second. Beside them, the S of US$ or Rs. is none.
  if (/[#0?]/.test(first.replace(/(?<![a-z])(ss?)\.0+/gi, '$1'))) return null;
  if (/[yd]/i.test(first)) return 'date';
  // On its own, an M is a month, and beside hours it is minutes.
  return /[hs]/i.test(first) ? 'time' : /m/i.test(first) ? 'date' : null;
}

const DAY_MS = 86_400_000;
/** 31 December 9999, counted from 1900. */
const LAST_DAY = 2_958_465;
const DAYS_TO_1904 = 1462;
const pad = (number: number, digits = 2) => String(number).padStart(digits, '0');

/** Hours, minutes and seconds, and thousandths where there are any. */
function clock(ms: number): string {
  const [hours, minutes] = [Math.floor(ms / 3_600_000), Math.floor(ms / 60_000) % 60];
  const [seconds, rest] = [Math.floor(ms / 1000) % 60, ms % 1000];
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${rest ? `.${pad(rest, 3)}` : ''}`;
}

/**
 * What a number means as a date. It counts days, from 1900 or on old Macs from 1904. The count from
 * 1900 has a 29 February that there never was, so what comes before it is a day off. Null for one
 * that no spreadsheet shows as a date.
 */
export function dateOf(
  number: number,
  style: DateStyle,
  countsFrom1904: boolean,
): [string, Kind] | null {
  const last = countsFrom1904 ? LAST_DAY - DAYS_TO_1904 : LAST_DAY;
  if (number < 0 || number >= last + 1) return null;
  // More digits than there are say nothing: a day in a number of this size is right to a microsecond.
  // But never up to the next day where that is none, or no time any more.
  const rounded = Math.round(number * DAY_MS);
  const isEnd = rounded % DAY_MS === 0 && rounded / DAY_MS > number;
  const ms = isEnd && (number < 1 || number > last) ? rounded - 1 : rounded;
  if (style === 'span') return [clock(ms), KIND.time];
  if (ms < DAY_MS && (style === 'time' || !countsFrom1904)) {
    // An empty result that was given the look of a date.
    return ms === 0 && style === 'date' ? null : [clock(ms), KIND.time];
  }
  const days = Math.floor(ms / DAY_MS);
  if (!countsFrom1904 && days === 60) return null;
  const start = countsFrom1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30);
  const date = new Date(start + days * DAY_MS).toISOString().slice(0, 10);
  const time = ms % DAY_MS;
  return [time ? `${date} ${clock(time)}` : date, KIND.date];
}

/** In a column where some dates have a time, all get one: pandas goes by the first of them. */
export function padDates(rows: readonly RawRow[]): void {
  const withTime = new Set<number>();
  for (const { columns, cells, kinds } of rows) {
    columns.forEach((column, i) => {
      if (kinds[i] === KIND.date && cells[i]!.length > 10) withTime.add(column);
    });
  }
  if (withTime.size === 0) return;
  for (const { columns, cells, kinds } of rows) {
    columns.forEach((column, i) => {
      if (kinds[i] !== KIND.date || cells[i]!.length !== 10) return;
      if (withTime.has(column)) cells[i] += ' 00:00:00';
    });
  }
}
