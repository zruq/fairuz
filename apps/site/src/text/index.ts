import { ar } from './ar.ts';
import { en } from './en.ts';
import { fr } from './fr.ts';

export type SiteText = typeof en;

/**
 * The languages of the site. The first is at `/`, the others at `/fr/`, `/ar/` and so on: add the
 * file here and its pages, links and place in the sitemap follow.
 */
export const TEXTS = { en, fr, ar } satisfies Record<string, SiteText>;

export type Locale = keyof typeof TEXTS;
export const LOCALES = Object.keys(TEXTS) as Locale[];
export const FIRST: Locale = 'en';

/** For `Astro.currentLocale`, which Astro reads from the address of the page. */
export const localeOf = (locale: string | undefined) => (locale ?? FIRST) as Locale;
export const textIn = (locale: string | undefined): SiteText => TEXTS[localeOf(locale)];

/** Pages of nothing but words, all made by `[page].astro`. */
export type PlainPage = keyof SiteText['pages'];
export const PLAIN_PAGES = Object.keys(en.pages) as PlainPage[];

/** Each is also the address of the page, except the first. */
export type PageName =
  | 'home'
  | 'get-started'
  | 'plugins'
  | 'privacy'
  | 'questions'
  | 'take-part'
  | PlainPage;
