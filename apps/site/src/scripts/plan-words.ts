import { addDays, daysBetween, weekdayOf } from './schedule.ts';

/** Days, times and lists, as the app writes them, but for the first of a month in French. */
export function formatOf(locale: string) {
  const date = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
      .formatToParts(new Date(`${day}T12:00:00Z`))
      // “1er février”, which `Intl` does not know.
      .map(({ type, value }) =>
        locale === 'fr' && type === 'day' && value === '1' ? '1er' : value,
      )
      .join('');
  const unit = (value: number, name: 'hour' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short' }).format(
      value,
    );
  /** 2023-01-01 was a Sunday. */
  const weekday = (number: number, style: 'narrow' | 'short' | 'long' = 'short') =>
    date(addDays('2023-01-01', number), { weekday: style });
  const list = (words: string[]) =>
    new Intl.ListFormat(locale, { style: 'narrow', type: 'conjunction' }).format(words);
  return {
    /** Fri, Jan 1 */
    day: (day: string) => date(day, { weekday: 'short', day: 'numeric', month: 'short' }),
    /** Friday, January 1 */
    longDay: (day: string) => date(day, { weekday: 'long', day: 'numeric', month: 'long' }),
    /** January 1 */
    monthDay: (day: string) => date(day, { day: 'numeric', month: 'long' }),
    /** January 1, 2027 */
    fullDay: (day: string) => date(day, { dateStyle: 'long' }),
    /** January 2027 */
    month: (day: string) => date(day, { month: 'long', year: 'numeric' }),
    /** In a calendar, where the first is a number like the others. */
    dayNumber: (day: string) => new Intl.NumberFormat(locale).format(Number(day.slice(8))),
    duration(minutes: number) {
      const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
      return [hours > 0 && unit(hours, 'hour'), (rest > 0 || hours === 0) && unit(rest, 'minute')]
        .filter(Boolean)
        .join(' ');
    },
    inDays: (from: string, to: string) =>
      new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(daysBetween(from, to), 'day'),
    weekday,
    /** From Monday on: “Monday – Friday” for days in a row, else “Mon, Wed, Sat”. */
    weekdays(days: readonly number[]) {
      const places = WEEK.flatMap((day, place) => (days.includes(day) ? [place] : []));
      const [from, to] = [places[0]!, places.at(-1)!];
      if (places.length < 3 || to - from >= places.length) {
        return list(places.map((place) => weekday(WEEK[place]!)));
      }
      // 2023-01-02 was a Monday.
      const [first, last] = [from, to].map((place) => new Date(`2023-01-0${place + 2}T12:00:00Z`));
      return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).formatRange(
        first!,
        last!,
      );
    },
    list,
  };
}

export type PlanFormat = ReturnType<typeof formatOf>;

export const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** Fills in the places in curly brackets. */
export const fill = (words: string, values: Record<string, string>) =>
  words.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');

/** How many days a plan shows in full from today on: this week and the next, from Monday. */
export const nearFrom = (today: string) => 14 - ((weekdayOf(today) + 6) % 7);
