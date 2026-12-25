import { describe, expect, it } from 'vite-plus/test';
import { parseSystemLanguagesArgument, systemLanguagesArgument } from './system-languages.ts';

describe('system language hand-off', () => {
  it('round-trips the OS language list in order', () => {
    const arg = systemLanguagesArgument(['fr-CA', 'ar-EG', 'en-US']);
    expect(arg).toBe('--fairuz-system-languages=fr-CA,ar-EG,en-US');
    expect(parseSystemLanguagesArgument(['/path/to/electron', '--type=renderer', arg])).toEqual([
      'fr-CA',
      'ar-EG',
      'en-US',
    ]);
  });

  it('returns an empty list when the argument is missing or empty', () => {
    expect(parseSystemLanguagesArgument(['--type=renderer'])).toEqual([]);
    expect(parseSystemLanguagesArgument([systemLanguagesArgument([])])).toEqual([]);
  });

  it('drops values that are not language tags', () => {
    expect(systemLanguagesArgument(['en', 'a b', '', 'x'.repeat(40), 'C'])).toBe(
      '--fairuz-system-languages=en,C',
    );
    expect(parseSystemLanguagesArgument(['--fairuz-system-languages=de,--evil=1 ,,ar'])).toEqual([
      'de',
      'ar',
    ]);
  });
});
