import { describe, expect, it } from 'vite-plus/test';
import { resolveLocale } from './locale.ts';

describe('resolveLocale', () => {
  it('uses an explicit preference as is', () => {
    expect(resolveLocale('fr', ['ar-EG'])).toBe('fr');
    expect(resolveLocale('ar', [])).toBe('ar');
    expect(resolveLocale('en', ['fr-FR'])).toBe('en');
  });

  it('takes the first supported language in system order', () => {
    expect(resolveLocale('system', ['de-DE', 'ar-EG', 'fr-FR'])).toBe('ar');
    expect(resolveLocale('system', ['fr', 'ar'])).toBe('fr');
    expect(resolveLocale('system', ['en-GB', 'fr'])).toBe('en');
  });

  it('matches region tags to their base language', () => {
    expect(resolveLocale('system', ['fr-CA'])).toBe('fr');
    expect(resolveLocale('system', ['ar-EG'])).toBe('ar');
    expect(resolveLocale('system', ['ar-SA-u-nu-arab'])).toBe('ar');
  });

  it('tolerates POSIX locale names from Linux', () => {
    expect(resolveLocale('system', ['C', 'POSIX', 'fr_CA.UTF-8'])).toBe('fr');
    expect(resolveLocale('system', ['ar_EG@latin'])).toBe('ar');
    expect(resolveLocale('system', ['C.UTF-8', ''])).toBe('en');
  });

  it('falls back to English when nothing is supported', () => {
    expect(resolveLocale('system', ['de-DE', 'ja'])).toBe('en');
    expect(resolveLocale('system', [])).toBe('en');
  });
});
