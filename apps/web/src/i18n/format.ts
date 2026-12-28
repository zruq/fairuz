import { useLingui } from '@lingui/react';
import { useMemo } from 'react';

/**
 * Locale-aware formatting for UI chrome (dates, numbers, relative times, lists). Never call bare
 * `toLocaleString()` / `toLocaleDateString()`: they follow the OS, not the chosen UI language.
 * Plain `ar` keeps Latin digits, which suits math and code next to the numbers.
 */
export interface Formatters {
  locale: string;
  date: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  number: (value: number, options?: Intl.NumberFormatOptions) => string;
  relative: (
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options?: Intl.RelativeTimeFormatOptions,
  ) => string;
  /** "3 minutes ago" / "in 2 days", picking the largest unit that fits. */
  relativeFrom: (value: Date | number | string, now?: Date | number) => string;
  list: (items: readonly string[], options?: Intl.ListFormatOptions) => string;
}

const DATE_DEFAULTS: Intl.DateTimeFormatOptions = { dateStyle: 'medium' };

const RELATIVE_UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 60 * 60 * 1000],
  ['month', 30 * 24 * 60 * 60 * 1000],
  ['week', 7 * 24 * 60 * 60 * 1000],
  ['day', 24 * 60 * 60 * 1000],
  ['hour', 60 * 60 * 1000],
  ['minute', 60 * 1000],
];

function cached<F>(make: (options: object | undefined) => F) {
  const cache = new Map<string, F>();
  return (options: object | undefined): F => {
    const key = options ? JSON.stringify(options) : '';
    let formatter = cache.get(key);
    if (!formatter) {
      formatter = make(options);
      cache.set(key, formatter);
    }
    return formatter;
  };
}

function toDate(value: Date | number | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/** Formatters for one locale; Intl instances are cached per options object shape. */
export function createFormatters(locale: string): Formatters {
  const dateFormat = cached(
    (o) => new Intl.DateTimeFormat(locale, (o as Intl.DateTimeFormatOptions) ?? DATE_DEFAULTS),
  );
  const numberFormat = cached((o) => new Intl.NumberFormat(locale, o));
  const relativeFormat = cached(
    (o) =>
      new Intl.RelativeTimeFormat(
        locale,
        (o as Intl.RelativeTimeFormatOptions) ?? { numeric: 'auto' },
      ),
  );
  const listFormat = cached((o) => new Intl.ListFormat(locale, o));

  const relative: Formatters['relative'] = (value, unit, options) =>
    // In Arabic it says “within 17 days”, where everybody says “after” them.
    relativeFormat(options).format(value, unit).replace(/^خلال /, 'بعد ');

  return {
    locale,
    date: (value, options) => dateFormat(options).format(toDate(value)),
    number: (value, options) => numberFormat(options).format(value),
    relative,
    relativeFrom: (value, now = Date.now()) => {
      const diff = toDate(value).getTime() - toDate(now).getTime();
      for (const [unit, ms] of RELATIVE_UNITS) {
        if (Math.abs(diff) >= ms) return relative(Math.round(diff / ms), unit);
      }
      return relative(Math.round(diff / 1000), 'second');
    },
    list: (items, options) => listFormat(options).format(items),
  };
}

/** Formatters for the active UI language; re-created only when the language changes. */
export function useFormatters(): Formatters {
  const { i18n } = useLingui();
  return useMemo(() => createFormatters(i18n.locale), [i18n.locale]);
}
