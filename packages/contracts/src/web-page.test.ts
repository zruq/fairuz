import { describe, expect, it } from 'vite-plus/test';
import { ImportWebPageInputSchema } from './domain.ts';
import { shownWebAddress, webAddressIn } from './web-page.ts';

describe('web addresses', () => {
  it('knows one with or without its beginning', () => {
    expect(webAddressIn(' https://a.example/b?c=1#d ')).toBe('https://a.example/b?c=1#d');
    expect(webAddressIn('en.wikipedia.org/wiki/Cell')).toBe('https://en.wikipedia.org/wiki/Cell');
    expect(webAddressIn('مثال.السعودية/صفحة')).toMatch(/^https:\/\/xn--/);
    expect(webAddressIn('http://library/catalog')).toBe('http://library/catalog');
  });

  it('takes nothing else for one', () => {
    for (const text of [
      '',
      'cells',
      'two words.com',
      'ftp://a.example/b',
      'file:///etc/hosts',
      'javascript:alert(1)',
      'https://user:pass@a.example/',
      '3.14',
    ]) {
      expect(webAddressIn(text), text).toBeNull();
    }
  });

  it('is only sent as it will be opened', () => {
    const input = { projectId: 'p', address: 'https://a.example/' };
    expect(ImportWebPageInputSchema.parse(input).address).toBe('https://a.example/');
    expect(ImportWebPageInputSchema.safeParse({ ...input, address: 'a.example' }).success).toBe(
      false,
    );
  });

  it('is shown as people read it', () => {
    expect(shownWebAddress('https://ar.wikipedia.org/wiki/%D8%AE%D9%84%D9%8A%D8%A9')).toBe(
      'ar.wikipedia.org/wiki/خلية',
    );
    expect(shownWebAddress('https://www.a.example/')).toBe('a.example');
    expect(shownWebAddress('https://a.example/100%')).toBe('a.example/100%');
  });
});
