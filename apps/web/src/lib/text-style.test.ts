// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dressingOf, frameDocument as documentOf, TEXT_FONTS } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import {
  dressFrame,
  frameDocument,
  framePolicy,
  nextTextSize,
  pageWidth,
  TEXT_SIZES,
  USUAL_TEXT,
} from './text-style.ts';

const FILES = 'http://127.0.0.1:4100/reading/res_1/key/files/';
const THEME = { dark: false, text: '', link: '', line: '', serif: '', sans: '', fontFaces: '' };

describe('the document of a part', () => {
  it('may load the pictures and styles of its own file, and nothing else', () => {
    const policy = framePolicy(FILES, 'fairuz://app');
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toMatch(/script-src|connect-src|frame-src|\*|https:/);
    const addresses = policy.match(/\w+:\/\/[^\s;]+/g)!;
    expect(new Set(addresses)).toEqual(new Set([FILES, 'fairuz://app']));
  });

  it('has the policy before anything that comes from the file', () => {
    const part = {
      path: 'text/a "b".xhtml',
      root: { lang: '"><script>' },
      head: '<link rel="stylesheet" href="a.css">',
      body: '<body>text</body>',
      page: null,
      isTable: false,
    };
    const html = frameDocument(part, { files: FILES, policy: "default-src 'none'", theme: THEME });
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<link'));
    expect(html).toContain('lang="&quot;>&lt;script>"');
    expect(html).toContain(`<base href="${FILES}text/a%20%22b%22.xhtml">`);
  });

  it('leaves a page of a fixed size as it is laid out, and only that', () => {
    const part = { path: 'a.xhtml', root: {}, head: '', body: '<body></body>', isTable: false };
    const document = (page: { width: number; height: number } | null) =>
      frameDocument({ ...part, page }, { files: FILES, policy: '', theme: THEME });
    expect(document({ width: 800, height: 600 })).toContain('width: 800px !important; height: 600');
    expect(document({ width: 800, height: 600 })).not.toContain('--fairuz-zoom');
    expect(document(null)).toContain('--fairuz-zoom');
  });

  it('shows such a page as wide as a column of text, and inside the view', () => {
    expect(pageWidth(USUAL_TEXT, 1600)).toBe(18 * 42);
    expect(pageWidth({ ...USUAL_TEXT, size: 64 }, 1600)).toBeLessThan(1600);
    expect(pageWidth(USUAL_TEXT, 400)).toBeLessThan(400);
  });
});

it('steps through the sizes, also from one that is not among them', () => {
  expect(nextTextSize(18, 1)).toBe(20);
  expect(nextTextSize(19, -1)).toBe(18);
  expect(nextTextSize(TEXT_SIZES.at(-1)!, 1)).toBe(TEXT_SIZES.at(-1));
  expect(nextTextSize(TEXT_SIZES[0]!, -1)).toBe(TEXT_SIZES[0]);
});

describe('a part that is dressed', () => {
  const part = {
    path: 'a.xhtml',
    root: { style: 'margin: 0' },
    head: '',
    body: '',
    page: null,
    isTable: false,
  };
  const look = {
    settings: { size: 24, font: 'sans', spacing: 'wide' },
    theme: { ...THEME, serif: 'Serif', sans: 'Sans' },
    ratio: 1.2,
    windowHeight: 900,
  } as const;

  it('is the same whether it is dressed in the window or comes dressed', () => {
    const root = document.createElement('html');
    dressFrame(root, { ...look, width: 812.5 });
    const html = documentOf(part, {
      mathFont: '/math.woff2',
      fontFaces: '',
      dressing: dressingOf({ ...look, width: 812.5 }),
    });
    const made = new DOMParser().parseFromString(html, 'text/html').documentElement;
    for (const name of ['--fairuz-zoom', '--fairuz-window-height', '--fairuz-width']) {
      expect(root.style.getPropertyValue(name)).not.toBe('');
      expect(made.style.getPropertyValue(name)).toBe(root.style.getPropertyValue(name));
    }
    expect(made.dataset).toEqual(root.dataset);
    // What the file says of its own stays.
    expect(made.style.margin).toBe('0px');
  });

  it('goes by the window again when it is dressed without a width', () => {
    const root = document.createElement('html');
    dressFrame(root, { ...look, width: 700 });
    dressFrame(root, look);
    expect(root.style.getPropertyValue('--fairuz-width')).toBe('auto');
  });
});

it('names the fonts that the window has', () => {
  const css = readFileSync(`${import.meta.dirname}/../styles/app.css`, 'utf8');
  const valueOf = (name: string) =>
    new RegExp(`${name}:([^;]+);`).exec(css)![1]!.replace(/\s+/g, ' ').trim();
  expect(valueOf('--font-reading')).toBe(TEXT_FONTS.serif);
  expect(valueOf('--font-sans')).toBe(TEXT_FONTS.sans);
});
