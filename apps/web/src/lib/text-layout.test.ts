import { describe, expect, it } from 'vite-plus/test';
import { layOutParts, partAt, partsNear } from './text-layout.ts';

const lengths = [10, 4000, 8000, 0, 2000];

describe('the column of a text', () => {
  it('guesses the height of parts nobody has seen from those that were', () => {
    const guessed = layOutParts({ lengths, measured: new Map(), usual: 0.5 });
    expect(guessed.tops).toEqual([0, 125, 2245, 6365, 6485, 7605]);
    expect(guessed.height).toBe(7605);
    const seen = layOutParts({ lengths, measured: new Map([[1, 4120]]), usual: 0.5 });
    expect(seen.tops).toEqual([0, 130, 4250, 12370, 12490, 14610]);
    // A cover is no measure of the text.
    const cover = layOutParts({ lengths, measured: new Map([[0, 900]]), usual: 0.5 });
    expect(cover.tops[2]! - cover.tops[1]!).toBe(2120);
  });

  it('knows how tall a page of a fixed size is, which is no measure of the text', () => {
    const fixed = [900, null, null, 900, null];
    const { tops } = layOutParts({ lengths, measured: new Map([[0, 5]]), usual: 0.5, fixed });
    expect(tops.slice(0, 3)).toEqual([0, 900, 3020]);
    expect(tops[4]! - tops[3]!).toBe(900);
  });

  it('says which part is at a height, and which to have ready around the screen', () => {
    const column = layOutParts({ lengths, measured: new Map(), usual: 0.5 });
    expect([0, 124, 125, 6400, 7604, 9999].map((y) => partAt(column, y))).toEqual([
      0, 0, 1, 3, 4, 4,
    ]);
    expect(partsNear(column, 2300, 600, 1.5)).toEqual({ first: 1, last: 2 });
    expect(partsNear(column, 0, 600, 1.5)).toEqual({ first: 0, last: 1 });
    expect(partsNear(column, 7005, 600, 1.5)).toEqual({ first: 2, last: 4 });
  });
});
