import type { Words } from 'fairuz';
import { sameWordForms, searchWords } from '@fairuz/contracts';
import { useLingui } from '@lingui/react';
import { createFormatters } from '../../i18n/format.ts';
import { dirOf, i18n } from '../../i18n/i18n.ts';
import { formFor, textIn } from '../added/words.ts';

/** The words of a plugin's code. Those of its `plugin.json` are core's to show. */
function wordsNow(): Words {
  const { locale } = i18n;
  const { number, date } = createFormatters(locale);
  const filled = (text: string, values: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (all, name: string) => {
      const value = values[name];
      if (value === undefined) return all;
      return typeof value === 'number' ? number(value) : value;
    });
  return {
    say: (text, values = {}) => filled(textIn(text), values),
    count: (text, count, values = {}) => filled(formFor(text, count), { ...values, count }),
    number,
    date: (value, options) => {
      const isDay = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value);
      // JavaScript takes it for midnight in Greenwich, which is the evening before in America.
      return date(isDay ? `${value}T12:00:00` : value, options);
    },
    language: locale,
    direction: dirOf(i18n.locale as Parameters<typeof dirOf>[0]),
  };
}

let words: { of: string; are: Words } | null = null;

/** The same ones until the language changes, so that an effect can name them. */
export function getWords(): Words {
  if (words?.of !== i18n.locale) words = { of: i18n.locale, are: wordsNow() };
  return words.are;
}

/** For what is looked up by name, as search compares words. */
export function nameKeys(name: string): string[] {
  const words = searchWords(name).map(({ text }) => text);
  const last = words.pop();
  return last ? sameWordForms(last).map((form) => [...words, form].join(' ')) : [];
}

export function useWords(): Words {
  // Draws again when the language changes.
  useLingui();
  return getWords();
}
