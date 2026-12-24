import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import type { UiLocale } from '@fairuz/contracts';
import { messages as ar } from '../locales/ar.po';
import { messages as en } from '../locales/en.po';
import { messages as fr } from '../locales/fr.po';

// All catalogs load statically so activation is synchronous and the first paint is translated.
// They are small; revisit with dynamic imports if they grow past a few hundred kB.
i18n.load({ en, fr, ar });
i18n.activate('en');

const RTL_LANGUAGES = new Set(['ar', 'fa', 'he', 'ur']);

export type TextDirection = 'ltr' | 'rtl';

export function dirOf(locale: string): TextDirection {
  try {
    return RTL_LANGUAGES.has(new Intl.Locale(locale).language) ? 'rtl' : 'ltr';
  } catch {
    return 'ltr';
  }
}

const APP_TITLE = msg({
  message: 'Fairuz',
  comment:
    'Window and taskbar title. Fairuz is the product name: keep it as it is, except in Arabic, which writes فيروز.',
});

/** Switches the UI language live: messages, `<html lang dir>`, and the window title. */
export function activateLocale(locale: UiLocale): void {
  if (i18n.locale !== locale) i18n.activate(locale);
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.lang = locale;
  root.dir = dirOf(locale);
  document.title = i18n._(APP_TITLE);
}

export { i18n };
