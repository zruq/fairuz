import { describe, expect, it } from 'vite-plus/test';
import { letterOf } from './shortcuts.ts';

describe('letterOf', () => {
  it('reads the letter written, wherever its key is', () => {
    expect(letterOf({ key: 'Z', code: 'KeyZ' })).toBe('z');
    // AZERTY.
    expect(letterOf({ key: 'z', code: 'KeyW' })).toBe('z');
    expect(letterOf({ key: ',', code: 'KeyM' })).toBe(',');
    expect(letterOf({ key: ';', code: 'Comma' })).toBe(';');
    // Dvorak.
    expect(letterOf({ key: ';', code: 'KeyZ' })).toBe(';');
    expect(letterOf({ key: 'Enter', code: 'Enter' })).toBe('enter');
  });

  it('goes by the place of the key where another script is written', () => {
    expect(letterOf({ key: 'ئ', code: 'KeyZ' })).toBe('z');
    expect(letterOf({ key: 'لا', code: 'KeyB' })).toBe('b');
    expect(letterOf({ key: 'я', code: 'KeyZ' })).toBe('z');
    expect(letterOf({ key: 'و', code: 'Comma' })).toBe(',');
    // A letter where Latin keyboards have none.
    expect(letterOf({ key: 'ك', code: 'Semicolon' })).toBe('ك');
  });
});
