import { addDays, dayOf, weekdayOf } from '@fairuz/contracts';
import { useEffect, useMemo, useState } from 'react';
import { type Formatters, useFormatters } from '../i18n/format.ts';
import { isolate } from './isolate.ts';

interface WeekInfo {
  /** 1 Monday to 7 Sunday, as `Intl` counts them. */
  firstDay: number;
  weekend: number[];
}

/**
 * The week as this computer's region has it: the interface language alone does not say where the
 * learner is.
 */
function weekInfo(uiLocale: string): WeekInfo {
  const languages = typeof navigator === 'undefined' ? [] : navigator.languages;
  try {
    const locale =
      languages.map((tag) => new Intl.Locale(tag)).find((l) => l.region) ??
      new Intl.Locale(uiLocale);
    const { getWeekInfo } = locale as Intl.Locale & { getWeekInfo?: () => WeekInfo };
    if (getWeekInfo) return getWeekInfo.call(locale);
  } catch {
    // An unusual language tag: use the common week below.
  }
  return { firstDay: 1, weekend: [6, 7] };
}

const at = (day: string) => `${day}T12:00:00Z`;

export function createDayFormat(format: Formatters, info: WeekInfo) {
  const first = info.firstDay % 7;
  const weekend = new Set(info.weekend.map((d) => d % 7));
  const date = (day: string, options: Intl.DateTimeFormatOptions) =>
    format.date(at(day), { ...options, timeZone: 'UTC' });
  const durationIn = (unitDisplay: 'short' | 'narrow') => (minutes: number) => {
    const unit = (value: number, name: 'hour' | 'minute') =>
      format.number(value, { style: 'unit', unit: name, unitDisplay });
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return unit(rest, 'minute');
    return rest === 0 ? unit(hours, 'hour') : `${unit(hours, 'hour')} ${unit(rest, 'minute')}`;
  };
  const week = Array.from({ length: 7 }, (_, i) => (first + i) % 7);
  return {
    locale: format.locale,
    /** "Fri, Jan 1" */
    day: (day: string) => date(day, { weekday: 'short', day: 'numeric', month: 'short' }),
    /** "Friday, January 1" */
    longDay: (day: string) => date(day, { weekday: 'long', day: 'numeric', month: 'long' }),
    /** "January 14, 2027" */
    fullDay: (day: string) => date(day, { dateStyle: 'long' }),
    dayMonth: (day: string) => date(day, { day: 'numeric', month: 'short' }),
    /** "January 2027" */
    month: (day: string) => date(day, { month: 'long', year: 'numeric' }),
    /** "2027" */
    year: (day: string) => date(day, { year: 'numeric' }),
    /** "Jan" */
    monthName: (day: string) => date(day, { month: 'short' }),
    /** The week that starts on a day: "December 21 – 27, 2026". */
    span: (first: string) =>
      new Intl.DateTimeFormat(format.locale, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).formatRange(new Date(at(first)), new Date(at(addDays(first, 6)))),
    dayNumber: (day: string) => date(day, { day: 'numeric' }),
    /** 0 Sunday to 6 Saturday. 2023-01-01 was a Sunday. */
    weekday: (weekday: number, style: 'narrow' | 'short' | 'long' = 'short') =>
      date(addDays('2023-01-01', weekday), { weekday: style }),
    /** "1 hr 25 min" */
    duration: durationIn('short'),
    /** "1h 25m", where there is little room. */
    shortDuration: durationIn('narrow'),
    inDays: (days: number) => format.relative(days, 'day', { numeric: 'auto' }),
    list: (items: readonly string[]) =>
      format.list(items, { style: 'narrow', type: 'conjunction' }),
    /** Facts about one thing side by side, for a screen reader: "Friday, January 1, 45 min". */
    facts: (items: readonly string[]) => format.list(items, { style: 'short', type: 'unit' }),
    /** Titles, which may be in another script than the interface. */
    names: (names: readonly string[]) =>
      format.list(names.map(isolate), { style: 'narrow', type: 'conjunction' }),
    /** The weekdays in local order. */
    week,
    /** Some of the weekdays: "Monday – Friday" for days in a row, else "Mon, Wed, Sat". `long` has “and”. */
    weekdays: (days: readonly number[], style: 'narrow' | 'long' = 'narrow') => {
      const places = week.flatMap((d, place) => (days.includes(d) ? [place] : []));
      const from = places[0] ?? 0;
      const to = places.at(-1) ?? 0;
      if (places.length > 2 && to - from === places.length - 1) {
        // 2023-01-01 was a Sunday, so this is a week in local order.
        const dayAt = (place: number) => new Date(at(addDays('2023-01-01', first + place)));
        return new Intl.DateTimeFormat(format.locale, {
          weekday: 'long',
          timeZone: 'UTC',
        }).formatRange(dayAt(from), dayAt(to));
      }
      return format.list(
        places.map((place) => date(addDays('2023-01-01', first + place), { weekday: 'short' })),
        { style, type: 'conjunction' },
      );
    },
    isWeekend: (day: string) => weekend.has(weekdayOf(day)),
    weekStart: (day: string) => addDays(day, -((weekdayOf(day) - first + 7) % 7)),
  };
}
export type DayFormat = ReturnType<typeof createDayFormat>;

export function useDayFormat(): DayFormat {
  const format = useFormatters();
  return useMemo(() => createDayFormat(format, weekInfo(format.locale)), [format]);
}

/** The learner's day, which changes while a plan stays open past midnight. */
export function useToday(): string {
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const check = () => setToday(dayOf(new Date()));
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}
