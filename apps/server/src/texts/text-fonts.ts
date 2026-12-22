import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { TextSettings } from '@fairuz/contracts';

/**
 * The fonts that the window shows a text in. A chapter that was drawn in is laid out in them again
 * for the tutor's picture, where every line has to break at the same word, so they are
 * declared as in `app.css`. `apps/desktop/electron-builder.yml` copies the files.
 */

const { resolve } = createRequire(import.meta.url);
/** Where they are among the files of a job. */
const FOLDER = 'fairuz/fonts/';

const ARABIC_LETTERS =
  'U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC';
const arabic = (family: string, weights: string, file: string): string =>
  `@font-face { font-family: '${family}'; font-weight: ${weights}; font-display: swap; size-adjust: 110%; src: url('@fontsource-variable/${file}') format('woff2-variations'); unicode-range: ${ARABIC_LETTERS}; }`;

/** The rules of a package, with its files named as from anywhere. */
const rulesOf = (name: string, sheet: string): string =>
  readFileSync(resolve(`${name}/${sheet}`), 'utf8').replaceAll('url(./', `url(${name}/`);

const SETS = {
  serif: () => [
    rulesOf('@fontsource-variable/literata', 'opsz.css'),
    rulesOf('@fontsource-variable/literata', 'opsz-italic.css'),
    arabic(
      'Noto Naskh Arabic Variable',
      '400 700',
      'noto-naskh-arabic/files/noto-naskh-arabic-arabic-wght-normal.woff2',
    ),
  ],
  sans: () => [
    rulesOf('@fontsource-variable/onest', 'index.css'),
    arabic(
      'Noto Sans Arabic Variable',
      '100 900',
      'noto-sans-arabic/files/noto-sans-arabic-arabic-wght-normal.woff2',
    ),
  ],
};

export interface TextFonts {
  /** `@font-face` rules. */
  css: string;
  /** The files they name: where each is among those of a job, and on the disk. */
  files: ReadonlyMap<string, string>;
}

const known = new Map<keyof typeof SETS, TextFonts>();
function setOf(name: keyof typeof SETS): TextFonts {
  let set = known.get(name);
  if (!set) {
    const files = new Map<string, string>();
    const css = SETS[name]()
      .join('\n')
      .replace(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g, (_all, file: string) => {
        const path = FOLDER + file.split('/').at(-1);
        files.set(path, resolve(file));
        return `url('/${path}')`;
      });
    known.set(name, (set = { css, files }));
  }
  return set;
}

/** Those that text can be shown in. The serif is always there, for what has no font of its own. */
export function textFonts(font: TextSettings['font']): TextFonts {
  const sets = font === 'sans' ? [setOf('serif'), setOf('sans')] : [setOf('serif')];
  return {
    css: sets.map(({ css }) => css).join('\n'),
    files: new Map(sets.flatMap(({ files }) => [...files])),
  };
}
