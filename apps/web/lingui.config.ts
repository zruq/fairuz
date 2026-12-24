import { defineConfig } from '@lingui/cli';
import { formatter } from '@lingui/format-po';

/**
 * UI string catalogs. English source text is the message id; `pnpm i18n:extract` rewrites
 * `src/locales/{locale}.po` and translators fill in `fr.po` / `ar.po`.
 *
 * - Outside of a component, a text is `msg`, and is translated where it is shown. A `t` at the top of a
 *   file would keep the language that the app started with.
 * - A short text that can mean several things (“Open”, “Light”) gets a `context`, and one with a
 *   placeholder that doesn't explain itself a `comment`.
 * - What is counted goes through `plural`. Arabic has six forms.
 * - Leave Fairuz's name out where a sentence works without it. It is feminine in French and masculine in
 *   Arabic.
 */
export default defineConfig({
  sourceLocale: 'en',
  locales: ['en', 'fr', 'ar'],
  fallbackLocales: { default: 'en' },
  catalogs: [
    {
      path: '<rootDir>/src/locales/{locale}',
      include: ['<rootDir>/src'],
      exclude: ['**/*.test.ts', '**/*.test.tsx', '**/*.gen.ts'],
    },
  ],
  format: formatter({ lineNumbers: false }),
});
