import { describe, expect, it } from 'vite-plus/test';
import { resolveLocale } from './locale.ts';

describe('resolveLocale', () => {
  it('uses an explicit preference as is', () => {
    expect(resolveLocale('fr', ['ar-EG'])).toBe('fr');
    expect(resolveLocale('ar', [])).toBe('ar');
    expect(resolveLocale('en', ['fr-FR'])).toBe('en');
  });

  it('tolerates POSIX locale names from Linux', () => {
    expect(resolveLocale('system', ['C', 'POSIX', 'fr_CA.UTF-8'])).toBe('fr');
    expect(resolveLocale('system', ['ar_EG@latin'])).toBe('ar');
    expect(resolveLocale('system', ['C.UTF-8', ''])).toBe('en');
  });
});
