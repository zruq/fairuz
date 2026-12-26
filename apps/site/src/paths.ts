import { getRelativeLocaleUrl } from 'astro:i18n';
import { FIRST, LOCALES, localeOf, type PageName } from './text/index.ts';

/** For `getStaticPaths` of a page under `[...locale]`. */
export const languagePaths = () =>
  LOCALES.map((locale) => ({ params: { locale: locale === FIRST ? undefined : locale } }));

/** The address of a page inside the site, in a language. */
export const pathTo = (page: PageName, locale: string | undefined) =>
  getRelativeLocaleUrl(localeOf(locale), page === 'home' ? '' : page);

/** Words with the links to other pages of the site in them, which are written `page:questions#cost`. */
export const linked = (html: string, locale: string | undefined) =>
  html.replaceAll(
    /href="page:([a-z-]+)/g,
    (_, page) => `href="${pathTo(page as PageName, locale)}`,
  );
