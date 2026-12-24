import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fontFaces } from './use-text-theme.ts';

class FontFace {
  readonly cssText: string;
  constructor(family: string, file: string) {
    this.cssText = `@font-face { font-family: "${family}"; src: url("${file}"); }`;
  }
}

afterEach(() => vi.unstubAllGlobals());

it('takes the fonts of the window, whatever stylesheets others put into it', () => {
  const refused = (href: string) => ({
    href,
    get cssRules(): never {
      throw new DOMException('Cannot access rules', 'SecurityError');
    },
  });
  vi.stubGlobal('CSSFontFaceRule', FontFace);
  vi.stubGlobal('window', { location: { origin: 'https://app.test' } });
  vi.stubGlobal('document', {
    baseURI: 'https://app.test/index.html',
    styleSheets: [
      refused('fairuz-plugin://verbs/plugin.css'),
      {
        href: 'https://app.test/assets/app.css',
        cssRules: [
          { cssText: 'p { color: tan }' },
          new FontFace('Literata', './literata.woff2'),
          new FontFace('Something Else', './else.woff2'),
        ],
      },
      refused('https://fonts.test/more.css'),
      // One from elsewhere that can be read.
      { href: 'https://cdn.test/a.css', cssRules: [new FontFace('Literata', './theirs.woff2')] },
      // While Fairuz is being worked on, its styles have no file.
      { href: null, cssRules: [new FontFace('Onest', '/onest.woff2')] },
    ],
  });
  const files = [...fontFaces().matchAll(/url\("([^"]+)"\)/g)].map(([, file]) => file);
  expect(files).toEqual(['https://app.test/assets/literata.woff2', 'https://app.test/onest.woff2']);
});
