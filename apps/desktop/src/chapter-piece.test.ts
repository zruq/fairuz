import { describe, expect, it } from 'vite-plus/test';
import { inPlace, pieceWith } from './chapter-piece.ts';

const bounds = { left: 100, top: 1000, right: 200, bottom: 1040 };
const UNIT = 700;
const near = { at: 7, x: 0.15, y: 1.02 };

describe('where ink goes', () => {
  const onChapter = { picture: null, near, paths: '', bounds };
  const at = (x: number, y: number) =>
    inPlace([onChapter], { letters: [{ x, y }], pictures: [null] }, UNIT)[0];

  it('is where it was drawn while its letter is there', () => {
    expect(at(0.15 * UNIT + 0.4, 1.02 * UNIT)).toMatchObject({ x: 0, y: 0, unit: UNIT });
  });

  it('is with its letter when that is elsewhere', () => {
    const moved = at(0.15 * UNIT + 90, 1.02 * UNIT + 27)!;
    expect(moved.x).toBeCloseTo(90);
    expect(moved.y).toBeCloseTo(27);
  });

  it('is on its picture, as large as that is, or nowhere without it', () => {
    const area = { x: 40, y: 900, width: 320, height: 200 };
    const ink = { ...onChapter, picture: 3, near: null };
    const on = (picture: typeof area | null) =>
      inPlace([ink], { letters: [null], pictures: [picture] }, UNIT);
    expect(on(area)).toMatchObject([{ x: 40, y: 900, unit: 320 }]);
    expect(on(null)).toEqual([]);
  });
});

describe('what is shown of a chapter', () => {
  const laid = { height: 5000, left: 100, right: 800, room: 20 };
  const lines = { top: 700, bottom: 900 };
  const ink = (more: Partial<typeof bounds>) => ({
    paths: '',
    bounds: { ...bounds, ...more },
    x: 0,
    y: 0,
    unit: 1000,
  });

  it('is the lines with some room, and all of the column', () => {
    expect(pieceWith(lines, [], laid)).toEqual({ left: 100, right: 800, top: 680, bottom: 920 });
  });

  it('is ink on them too, as far as it goes beside the column or past the lines', () => {
    const over = ink({ left: -30, right: 300, top: 890, bottom: 1000 });
    expect(pieceWith(lines, [over], laid)).toEqual({
      left: -30,
      right: 800,
      top: 680,
      bottom: 1000,
    });
  });

  it('is not all of a line down the whole chapter, nor ink elsewhere', () => {
    const long = ink({ top: 100, bottom: 4000 });
    expect(pieceWith(lines, [long], laid)).toMatchObject({ top: 300, bottom: 1300 });
    const away = ink({ left: -500, top: 2000, bottom: 2100 });
    expect(pieceWith(lines, [away], laid)).toMatchObject({ left: 100, bottom: 920 });
  });

  it('ends with the chapter', () => {
    expect(pieceWith({ top: 5, bottom: 4995 }, [], laid)).toMatchObject({ top: 0, bottom: 5000 });
  });
});
