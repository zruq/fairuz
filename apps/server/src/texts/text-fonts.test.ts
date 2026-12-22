import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vite-plus/test';
import { textFonts } from './text-fonts.ts';

const plain = (css: string) => css.replace(/["'\s]/g, '').replace(/;}/g, '}');
const facesOf = (css: string) => plain(css).match(/@font-face{[^}]*}/g) ?? [];

it('declares the Arabic fonts as the window does', () => {
  const app = readFileSync(`${import.meta.dirname}/../../../web/src/styles/app.css`, 'utf8');
  const isArabic = (face: string) => face.includes('Arabic');
  // Only where the files are differs.
  const withoutFolders = (face: string) => face.replace(/url\([^)]*\//, 'url(');
  const ofWindow = facesOf(app).filter(isArabic).map(withoutFolders).sort();
  expect(ofWindow).toHaveLength(2);
  expect(facesOf(textFonts('sans').css).filter(isArabic).map(withoutFolders).sort()).toEqual(
    ofWindow,
  );
});

it('has every file that it names', () => {
  const { css, files } = textFonts('sans');
  const named = [...css.matchAll(/url\('\/([^']+)'\)/g)].map(([, path]) => path!);
  expect(new Set(named)).toEqual(new Set(files.keys()));
  expect(files.size).toBeGreaterThan(20);
  for (const file of files.values()) expect(existsSync(file)).toBe(true);
});
