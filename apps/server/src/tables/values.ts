import { KIND, type Kind, saysMissing } from './sheet.ts';

/**
 * What a text of a CSV file is, by how it is written. A number can have a comma or a point in it, and
 * a date can begin with the day or the month: one cell alone may not tell, so that is decided later,
 * by all of them (`about.ts`).
 */

/** What Python reads as a number. */
const PLAIN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
/** Not an amount: a number has no zeros in front, and `09.2023` is a month. `05.25` can be measured. */
const CODE = /^(?:[+-]?0\d+|0[1-9]\.(?:19|20)\d\d)$/;
export const isCode = (text: string): boolean => CODE.test(text.trim());
export const isMonth = (text: string): boolean =>
  /^(?:0[1-9]|1[0-2])\.(?:19|20)\d\d$/.test(text.trim());
const WITH_COMMA = /^[+-]?\d*,\d+(?:[eE][+-]?\d+)?$/;
const COMMA_GROUPS = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
const POINT_GROUPS = /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/;
const SPACE_GROUPS = /^[+-]?[1-9]\d{0,2}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?$/;

/** What a number says about the signs in it. Of one with a single group, `1,250`, nothing is known. */
export interface NumberSigns {
  comma: 'decimal' | 'groups' | 'unclear' | null;
  point: 'decimal' | 'groups' | 'unclear' | null;
  hasSpaces: boolean;
}

/** Null for what is no number. */
export function signsOf(text: string): NumberSigns | null {
  const none: NumberSigns = { comma: null, point: null, hasSpaces: false };
  if (CODE.test(text)) return null;
  if (SPACE_GROUPS.test(text)) {
    const comma = text.includes(',') ? 'decimal' : null;
    return { comma, point: text.includes('.') ? 'decimal' : null, hasSpaces: true };
  }
  if (COMMA_GROUPS.test(text)) {
    if (text.includes('.')) return { ...none, comma: 'groups', point: 'decimal' };
    return { ...none, comma: text.split(',').length > 2 ? 'groups' : 'unclear' };
  }
  if (POINT_GROUPS.test(text)) {
    if (text.includes(',')) return { ...none, comma: 'decimal', point: 'groups' };
    return { ...none, point: text.split('.').length > 2 ? 'groups' : 'unclear' };
  }
  if (PLAIN.test(text)) return { ...none, point: text.includes('.') ? 'decimal' : null };
  return WITH_COMMA.test(text) ? { ...none, comma: 'decimal' } : null;
}

/** Digits that Python would make a number of, though they may be the number of a house or a phone. */
export const looksLikeNumber = (text: string): boolean => PLAIN.test(text.trim());

const YEAR_FIRST =
  /^\d{4}([-/])\d{1,2}\1\d{1,2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const YEAR_LAST =
  /^(\d{1,2})([./-])(\d{1,2})\2(?:\d{4}|\d{2})(?:,? \d{1,2}:\d{2}(?::\d{2})?(?: ?[AaPp][Mm])?)?$/;
const TIME = /^\d{1,4}:[0-5]\d(?::[0-5]\d(?:[.,]\d+)?)?$/;
const ERROR = /^#(?:DIV\/0!|REF!|VALUE!|NAME\?|NUM!|NULL!)$/;

/** Which of day and month a date begins with; null for what is no date. */
export function orderOf(text: string): 'year' | 'day' | 'month' | 'unclear' | null {
  if (YEAR_FIRST.test(text)) return 'year';
  const [, first = '', sign, second = ''] = YEAR_LAST.exec(text) ?? [];
  if (!sign) return null;
  const [a, b] = [Number(first), Number(second)];
  if (a < 1 || b < 1 || a > 31 || b > 31 || (a > 12 && b > 12)) return null;
  // Nobody writes the month first with points.
  if (a > 12 || (sign === '.' && b <= 12)) return 'day';
  return b > 12 ? 'month' : 'unclear';
}

export function kindOfText(written: string): Kind {
  const text = written.trim();
  if (!text) return KIND.empty;
  if (saysMissing(text)) return KIND.missing;
  if (signsOf(text)) return KIND.number;
  if (/^(?:true|false)$/i.test(text)) return KIND.truth;
  const first = text.charCodeAt(0);
  // Most cells are words. A date or a time begins with a digit.
  if (first >= 0x30 && first <= 0x39) {
    if (orderOf(text)) return KIND.date;
    if (TIME.test(text)) return KIND.time;
  }
  return first === 0x23 && ERROR.test(text) ? KIND.error : KIND.text;
}
