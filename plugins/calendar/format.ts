import { useWords, type Words } from 'fairuz';
import { useMemo } from 'react';
import { addDays, weekdayOf } from './days';

/**
 * The first day of the week, 0 for Sunday, as this computer's region has it: the language of the app
 * alone does not say where the learner is.
 */
function firstWeekday(language: string): number {
  try {
    const locale =
      navigator.languages.map((tag) => new Intl.Locale(tag)).find((l) => l.region) ??
      new Intl.Locale(language);
    const { getWeekInfo } = locale as Intl.Locale & {
      /** From 1 for Monday to 7 for Sunday. */
      getWeekInfo?: () => { firstDay: number };
    };
    if (getWeekInfo) return getWeekInfo.call(locale).firstDay % 7;
  } catch {
    // An unusual language: Monday, as in most of the world.
  }
  return 1;
}

const at = (day: string) => `${day}T12:00:00Z`;
/** Keeps a title in one piece in a sentence that runs the other way. */
const isolate = (text: string) => `\u2068${text}\u2069`;

function createFormat({ language, date, number }: Words) {
  const first = firstWeekday(language);
  const inUtc = (day: string, options: Intl.DateTimeFormatOptions) =>
    date(at(day), { ...options, timeZone: 'UTC' });
  const durationIn = (unitDisplay: 'short' | 'narrow') => (minutes: number) => {
    const unit = (value: number, name: 'hour' | 'minute') =>
      number(value, { style: 'unit', unit: name, unitDisplay });
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return unit(rest, 'minute');
    return rest === 0 ? unit(hours, 'hour') : `${unit(hours, 'hour')} ${unit(rest, 'minute')}`;
  };
  const list = (items: readonly string[], options: Intl.ListFormatOptions) =>
    new Intl.ListFormat(language, options).format(items);
  return {
    /** "Fri, Jan 1" */
    day: (day: string) => inUtc(day, { weekday: 'short', day: 'numeric', month: 'short' }),
    /** "Friday, January 1" */
    longDay: (day: string) => inUtc(day, { weekday: 'long', day: 'numeric', month: 'long' }),
    dayMonth: (day: string) => inUtc(day, { day: 'numeric', month: 'short' }),
    /** "January 2027" */
    month: (day: string) => inUtc(day, { month: 'long', year: 'numeric' }),
    /** "Jan" */
    monthName: (day: string) => inUtc(day, { month: 'short' }),
    /** The week that starts on a day: "December 21 – 27, 2026". */
    span: (from: string) =>
      new Intl.DateTimeFormat(language, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).formatRange(new Date(at(from)), new Date(at(addDays(from, 6)))),
    dayNumber: (day: string) => inUtc(day, { day: 'numeric' }),
    /** From 0 for Sunday. 2023-01-01 was a Sunday. */
    weekday: (weekday: number, style: 'narrow' | 'short' = 'short') =>
      inUtc(addDays('2023-01-01', weekday), { weekday: style }),
    /** "1 hr 25 min" */
    duration: durationIn('short'),
    /** "1h 25m", where there is little room. */
    shortDuration: durationIn('narrow'),
    /** What is so about one thing, for a screen reader: "Friday, January 1, 45 min". */
    facts: (items: readonly string[]) => list(items, { style: 'short', type: 'unit' }),
    /** Titles, which may be in another script than the app. */
    names: (names: readonly string[]) =>
      list(names.map(isolate), { style: 'narrow', type: 'conjunction' }),
    /** The weekdays in the order they have here. */
    week: Array.from({ length: 7 }, (_, i) => (first + i) % 7),
    weekStart: (day: string) => addDays(day, -((weekdayOf(day) - first + 7) % 7)),
  };
}
export type Format = ReturnType<typeof createFormat>;

export function useFormat(): Format {
  const words = useWords();
  return useMemo(() => createFormat(words), [words]);
}
