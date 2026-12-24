import { describe, expect, it } from 'vite-plus/test';
import { needsCheck, siteIn } from './link-check.ts';

const word = [{ x: 0.1, y: 0.1, width: 0.2, height: 0.02 }];

describe('a link of a PDF', () => {
  it('opens straight away when its text hides nothing', () => {
    for (const [url, text] of [
      ['https://example.org/paper', 'the original paper'],
      ['https://www.example.org/paper', 'example.org/paper'],
      ['https://doi.org/10.1000/182', 'https://doi.org/10.1000/182'],
      ['https://dx.doi.org/10.1000/182', 'doi.org/10.1000/182'],
      ['https://very-long-name.org/a/b', 'https://very-long- name.org/a/b'],
      ['https://example.org/', 'e.g. Fig. 2.1 and 3.14'],
      ['https://example.org/', 'see README.md or node.js'],
      ['https://example.org/', ''],
    ] as const) {
      expect(needsCheck(url, text, word), text).toBe(false);
    }
  });

  it('is shown first when it reads as another site', () => {
    expect(needsCheck('https://evil.example/', 'https://bank.example', word)).toBe(true);
    expect(needsCheck('https://bank.example.evil.example/', 'bank.example', word)).toBe(true);
    // The first letter of the real one is Cyrillic.
    expect(needsCheck(new URL('https://ехample.org').href, 'example.org', word)).toBe(true);
  });

  it('is shown first when its address hides the site, or it covers the page', () => {
    expect(needsCheck('https://bank.example@evil.example/login', 'log in', word)).toBe(true);
    expect(needsCheck('https://a.example/', '', [{ x: 0, y: 0, width: 1, height: 1 }])).toBe(true);
  });

  it('is cut around the site it really leads to', () => {
    expect(siteIn('https://bank.example@evil.example/login')).toEqual([
      'https://bank.example@',
      'evil.example',
      '/login',
    ]);
    expect(siteIn('http://a.example:8080/x@y')).toEqual(['http://', 'a.example:8080', '/x@y']);
  });
});
