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
export const isolate = (text: string) => `\u2068${text}\u2069`;

export function createFormat({ language, date, number }: Words) {
  const first = firstWeekday(language);
  const week = Array.from({ length: 7 }, (_, i) => (first + i) % 7);
  const inUtc = (day: string, options: Intl.DateTimeFormatOptions) =>
    date(at(day), { ...options, timeZone: 'UTC' });
  /** "1 hr 25 min" */
  const duration = (minutes: number) => {
    const unit = (value: number, name: 'hour' | 'minute') =>
      number(value, { style: 'unit', unit: name, unitDisplay: 'short' });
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
    /** "Jan 1" */
    shortDay: (day: string) => inUtc(day, { day: 'numeric', month: 'short' }),
    /** "Friday, January 1" */
    longDay: (day: string) => inUtc(day, { weekday: 'long', day: 'numeric', month: 'long' }),
    /** "January 2027" */
    month: (day: string) => inUtc(day, { month: 'long', year: 'numeric' }),
    /** From 0 for Sunday. 2023-01-01 was a Sunday. */
    weekday: (weekday: number, style: 'narrow' | 'short' | 'long' = 'short') =>
      inUtc(addDays('2023-01-01', weekday), { weekday: style }),
    duration,
    /** "in 3 days", "tomorrow" */
    inDays: (days: number) =>
      new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
        .format(days, 'day')
        // In Arabic it says “within 17 days”, where everybody says “after” them.
        .replace(/^خلال /, 'بعد '),
    list: (items: readonly string[]) => list(items, { style: 'narrow', type: 'conjunction' }),
    /** What is so about one thing: "Subgroups, Shaky". */
    facts: (items: readonly string[]) => list(items, { style: 'short', type: 'unit' }),
    /** Titles, which may be in another script than the app. Each once: some work comes back often. */
    names: (names: readonly string[]) =>
      list([...new Set(names)].map(isolate), { style: 'narrow', type: 'conjunction' }),
    /** The weekdays in the order they have here. */
    week,
    /** Some of the weekdays: "Monday – Friday" for days in a row, else "Mon, Wed and Sat". */
    weekdays: (days: readonly number[]) => {
      const places = week.flatMap((d, place) => (days.includes(d) ? [place] : []));
      const [from = 0, to = 0] = [places[0], places.at(-1)];
      // 2023-01-01 was a Sunday, so this is a week in the order they have here.
      const dayAt = (place: number) => addDays('2023-01-01', first + place);
      if (places.length > 2 && to - from === places.length - 1) {
        return new Intl.DateTimeFormat(language, {
          weekday: 'long',
          timeZone: 'UTC',
        }).formatRange(new Date(at(dayAt(from))), new Date(at(dayAt(to))));
      }
      return list(
        places.map((place) => inUtc(dayAt(place), { weekday: 'short' })),
        { style: 'long', type: 'conjunction' },
      );
    },
    weekStart: (day: string) => addDays(day, -((weekdayOf(day) - first + 7) % 7)),
  };
}
export type Format = ReturnType<typeof createFormat>;

export function useFormat(): Format {
  const words = useWords();
  return useMemo(() => createFormat(words), [words]);
}
