import { describe, expect, it } from 'vite-plus/test';
import { isSpace, lastStartBefore, lengthWithoutSpaces, pageOfPlace } from './reading-text.ts';

describe('places in a text', () => {
  it('counts characters without the spaces that a page may lay out in another way', () => {
    for (let code = 0; code <= 0xffff; code++) {
      if (isSpace(code) !== /\s/.test(String.fromCharCode(code))) throw new Error(`${code}`);
    }
    expect(lengthWithoutSpaces(' a\u00a0b\n\tc ')).toBe(3);
  });

  it('finds the last start that is not after a place', () => {
    const starts = [
      { part: 0, at: 0 },
      { part: 0, at: 40 },
      { part: 2, at: 0 },
    ];
    expect(lastStartBefore(starts, { part: 0, at: 39 })).toBe(0);
    expect(lastStartBefore(starts, { part: 0, at: 40 })).toBe(1);
    expect(lastStartBefore(starts, { part: 1, at: 7 })).toBe(1);
    expect(lastStartBefore(starts, { part: 9, at: 0 })).toBe(2);
    expect(lastStartBefore([], { part: 0, at: 0 })).toBe(-1);
  });

  it('knows the page of a place, also among pictures with no letter between them', () => {
    // A cover, a plate, and the text after them.
    const starts = [
      { part: 0, at: 0, picture: 0 },
      { part: 0, at: 0, picture: 1 },
      { part: 1, at: 5, picture: 0 },
    ];
    expect(pageOfPlace(starts, { part: 0, at: 0, picture: 0 })).toBe(1);
    expect(pageOfPlace(starts, { part: 0, at: 0, picture: 1 })).toBe(2);
    // A letter comes after the pictures that have as many before them.
    expect(pageOfPlace(starts, { part: 0, at: 0 })).toBe(2);
    expect(pageOfPlace(starts, { part: 1, at: 4 })).toBe(2);
    expect(pageOfPlace(starts, { part: 1, at: 5 })).toBe(3);
    expect(pageOfPlace([], { part: 1, at: 5 })).toBe(1);
  });
});
