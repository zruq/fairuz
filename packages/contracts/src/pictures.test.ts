import { describe, expect, it } from 'vite-plus/test';
import { picturesIn } from './pictures.ts';

describe('pictures in a text', () => {
  it('are found behind an escaped backslash, and not when they are escaped themselves', () => {
    const count = (text: string) => picturesIn(text).length;
    expect(count('![A](fairuz-drawing:drw_1)')).toBe(1);
    expect(count('\\![A](fairuz-drawing:drw_1)')).toBe(0);
    expect(count('\\\\![A](fairuz-drawing:drw_1)')).toBe(1);
    expect(count('\\\\\\![A](fairuz-drawing:drw_1)')).toBe(0);
  });
});
