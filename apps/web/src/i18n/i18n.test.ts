import { msg } from '@lingui/core/macro';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { activateLocale, dirOf, i18n } from './i18n.ts';

describe('i18n runtime', () => {
  afterEach(() => activateLocale('en'));

  it('compiles macros and .po catalogs under the test runner', () => {
    const settings = msg`Settings`;
    activateLocale('fr');
    expect(i18n._(settings)).toBe('Paramètres');
    activateLocale('ar');
    expect(i18n._(settings)).toBe('الإعدادات');
    activateLocale('en');
    expect(i18n._(settings)).toBe('Settings');
  });

  it('picks the text direction from the base language', () => {
    expect(dirOf('ar')).toBe('rtl');
    expect(dirOf('ar-EG')).toBe('rtl');
    expect(dirOf('he')).toBe('rtl');
    expect(dirOf('fr-CA')).toBe('ltr');
    expect(dirOf('en')).toBe('ltr');
    expect(dirOf('not a tag')).toBe('ltr');
  });
});
