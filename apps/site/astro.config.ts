import sitemap from '@astrojs/sitemap';
import { defineConfig, fontProviders, sharpImageService } from 'astro/config';
import { ADDRESS } from './src/site.ts';
import { FIRST, LOCALES } from './src/text/index.ts';

/** Only on the pages in Arabic, where it stands before the Latin of the same kind (`base.css`). */
const ARABIC: { unicodeRange: [string]; fallbacks: string[] } = {
  unicodeRange: ['U+0600-06FF'],
  fallbacks: [],
};

export default defineConfig({
  site: ADDRESS,
  trailingSlash: 'always',
  // The pages are small enough to bring their styles with them, so nothing holds up the first paint.
  build: { inlineStylesheets: 'always' },
  // At the default effort of 4 a picture takes ten times as long and is no smaller.
  image: { service: sharpImageService({ avif: { effort: 2 } }) },
  // The first language is at `/`, the others at `/fr/` and so on.
  i18n: { locales: LOCALES, defaultLocale: FIRST },
  integrations: [
    sitemap({
      i18n: {
        defaultLocale: FIRST,
        locales: Object.fromEntries(LOCALES.map((locale) => [locale, locale])),
      },
    }),
  ],
  devToolbar: { enabled: false },
  // What the scenes share stays in one file. In several it would compress less well, and a visitor needs
  // it all anyway.
  vite: {
    build: {
      rollupOptions: {
        output: {
          manualChunks: (id: string) =>
            /\/src\/scripts\/(scene|sound|schedule|plan-words)\.ts$/.test(id) ? 'scene' : undefined,
        },
      },
    },
  },
  server: { host: '127.0.0.1', port: 4321 },
  // Files of our own, so that no build asks another server for them. See src/fonts/README.md.
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Zain',
      cssVariable: '--font-display-latin',
      fallbacks: ['sans-serif'],
      options: {
        variants: [{ weight: 800, style: 'normal', src: ['./src/fonts/zain-800-latin.woff2'] }],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Literata',
      cssVariable: '--font-text-latin',
      fallbacks: ['Georgia', 'serif'],
      options: {
        variants: [
          { weight: 400, style: 'normal', src: ['./src/fonts/literata-400-latin.woff2'] },
          { weight: 400, style: 'italic', src: ['./src/fonts/literata-400-italic-latin.woff2'] },
        ],
      },
    },
    {
      ...ARABIC,
      provider: fontProviders.local(),
      name: 'Zain Arabic',
      cssVariable: '--font-display-arabic',
      options: {
        variants: [{ weight: 800, style: 'normal', src: ['./src/fonts/zain-800-arabic.woff2'] }],
      },
    },
    {
      ...ARABIC,
      provider: fontProviders.local(),
      name: 'Noto Naskh Arabic',
      cssVariable: '--font-text-arabic',
      options: {
        variants: [
          { weight: 400, style: 'normal', src: ['./src/fonts/noto-naskh-400-arabic.woff2'] },
        ],
      },
    },
  ],
});
