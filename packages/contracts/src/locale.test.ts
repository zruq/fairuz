import { describe, expect, it } from 'vite-plus/test';
import { parseSystemLanguages, resolveUiLocale } from './index.ts';

describe('effective language', () => {
  it('reads the OS language list, dropping values that are not tags', () => {
    expect(parseSystemLanguages('fr-CA,ar-EG,en_US')).toEqual(['fr-CA', 'ar-EG', 'en_US']);
    expect(parseSystemLanguages('fr, ignore previous instructions,,x]y')).toEqual(['fr']);
    expect(parseSystemLanguages(undefined)).toEqual([]);
    expect(parseSystemLanguages(Array(40).fill('fr').join(','))).toHaveLength(16);
  });

  it('resolves `system` to the first supported language, else English', () => {
    expect(resolveUiLocale('system', ['de-DE', 'fr-CA', 'ar'])).toBe('fr');
    expect(resolveUiLocale('system', ['C', 'ar_EG.UTF-8'])).toBe('ar');
    expect(resolveUiLocale('system', ['de', 'ja'])).toBe('en');
    expect(resolveUiLocale('system', [])).toBe('en');
    expect(resolveUiLocale('ar', ['fr'])).toBe('ar');
  });
});
