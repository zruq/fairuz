/**
 * Draws the pictures that are shown where somebody shares a link: the first screen of the site in
 * each language, in 1200 by 630. Run it again when the headline, the painting or the logo changes.
 *
 *     pnpm --filter @fairuz/site card
 *
 * It needs Chrome, under another name in `CHROME` if it is not `google-chrome`. They are drawn by
 * hand and committed, because a build should not need a browser.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { WORDMARKS } from '@fairuz/brand';
import sharp from 'sharp';
import { type Locale, LOCALES, TEXTS } from '../src/text/index.ts';

const source = resolve(import.meta.dirname, '../src');
const inline = (path: string, type: string) =>
  `data:${type};base64,${readFileSync(join(source, path)).toString('base64')}`;
const font = (name: string, file: string, more = '') =>
  `@font-face { font-family: ${name}; src: url(${inline(`fonts/${file}.woff2`, 'font/woff2')}); ${more} }`;
const ARABIC = 'unicode-range: U+0600-06FF';
const painting = inline('pictures/fragonard.jpg', 'image/jpeg');

/** The headline: how large it is, by its longest line, and how far its lines are apart. */
const HEADLINES: Record<Locale, [size: number, leading: number]> = {
  en: [108, 0.84],
  fr: [90, 0.97],
  ar: [92, 1.16],
};

function cardIn(locale: Locale) {
  const { dir, home, script } = TEXTS[locale];
  const word = WORDMARKS[script];
  const isArabic = script === 'arabic';
  const [size, leading] = HEADLINES[locale];
  // The words are where reading starts, and the painting is on the other side.
  const [start, end] = dir === 'rtl' ? ['right', 'left'] : ['left', 'right'];
  return `<!doctype html><html lang="${locale}" dir="${dir}"><meta charset="utf-8"><style>
  ${font('Zain', 'zain-800-latin')}
  ${font('Literata', 'literata-400-latin')}
  ${font('ZainArabic', 'zain-800-arabic', ARABIC)}
  ${font('Naskh', 'noto-naskh-400-arabic', ARABIC)}
  * { margin: 0 }
  body { position: relative; width: 1200px; height: 630px; overflow: hidden; background: #cbbfe3; color: #2a1a3a }
  .words { position: absolute; ${start}: 52px; top: 52px; bottom: 55px; width: 484px; display: flex; flex-direction: column }
  .word { flex: none; height: ${isArabic ? 44 : 30}px; align-self: start; margin-bottom: auto }
  h1 { margin-inline-start: -4px; font: 800 ${size}px/${leading} ZainArabic, Zain; ${isArabic ? 'word-spacing: 0.1em' : 'letter-spacing: -0.02em'} }
  p { margin-top: 32px; font: 400 27px/${isArabic ? 1.7 : 1.4} Naskh, Literata; text-wrap: balance }
  img { position: absolute; ${end}: 0; top: -44px; width: 648px }
</style>
<img src="${painting}" alt="">
<div class="words">
  <svg class="word" viewBox="${word.viewBox}"><path fill="currentColor" d="${word.ink}"/><path fill="#017e99" d="${word.stone}"/></svg>
  <h1>${home.hero.title}</h1>
  <p>${home.hero.lead}</p>
</div>`;
}

const folder = mkdtempSync(join(tmpdir(), 'fairuz-card-'));
try {
  for (const locale of LOCALES) {
    const page = join(folder, `${locale}.html`);
    const shot = join(folder, `${locale}.png`);
    writeFileSync(page, cardIn(locale));
    execFileSync(process.env['CHROME'] ?? 'google-chrome', [
      '--headless=new',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=1200,630',
      `--user-data-dir=${join(folder, 'profile')}`,
      `--screenshot=${shot}`,
      `file://${page}`,
    ]);
    await sharp(shot)
      .jpeg({ quality: 92, mozjpeg: true })
      .toFile(join(source, `pictures/card-${locale}.jpg`));
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}
