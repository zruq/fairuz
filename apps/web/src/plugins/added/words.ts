import { type PluginCountText, type PluginText, UiLocaleSchema } from '@fairuz/contracts';
import type { MessageDescriptor } from '@lingui/core';
import { i18n } from '../../i18n/i18n.ts';

let made = 0;

/**
 * Words of `plugin.json` as those of the app: they are shown with `t`, in whatever language is on.
 * English stands in for the ones that are missing.
 */
export function wordsOf(text: PluginText): MessageDescriptor {
  const id = `plugin/${++made}`;
  // As compiled ones, so that nothing in them is taken for a placeholder.
  i18n.load(
    Object.fromEntries(
      UiLocaleSchema.options.map((locale) => [locale, { [id]: [text[locale] ?? text.en] }]),
    ),
  );
  return { id };
}

/** “{count} decks”, for the number that goes in there. */
export function formFor(text: PluginCountText, count: number): string {
  const locale = text[i18n.locale] ? i18n.locale : 'en';
  const forms = text[locale]!;
  return forms[new Intl.PluralRules(locale).select(count)] ?? forms.other;
}

/** “2 decks” */
export const countedWith = (text: PluginCountText, count: number): string =>
  formFor(text, count).replaceAll('{count}', i18n.number(count));

/** The words for the language that is on. For what is not shown as part of a plugin. */
export const textIn = (text: PluginText): string => text[i18n.locale] ?? text.en;
