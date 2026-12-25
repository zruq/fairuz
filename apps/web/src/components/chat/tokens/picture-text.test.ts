import { describe, expect, it } from 'vite-plus/test';
import {
  baselineOf,
  insideFrame,
  keepFormulas,
  linesInPicture,
  type PictureWord,
  printedRows,
  readingScale,
  spaceBetweenWords,
  wordsOnLine,
  wrapWords,
} from './picture-text.ts';

const line = { x: 0, y: 0, w: 100, h: 20 };
const word = (x: number, w: number, on = 0): PictureWord => ({ line: on, x, w });

describe('reading a passage from its picture', () => {
  it('finds the lines, kept inside the picture', () => {
    const lines = linesInPicture(
      {
        captureKind: 'crop',
        spot: {
          in: 'page',
          bbox: { x: 0.1, y: 0.2, width: 0.5, height: 0.1 },
          boxes: [
            { x: 0.1, y: 0.2, width: 0.5, height: 0.05 },
            { x: 0.35, y: 0.25, width: 0.4, height: 0.05 },
          ],
        },
      },
      { width: 1000, height: 200 },
    );
    const rounded = lines.map(({ x, y, w, h }) => [x, y, w, h].map(Math.round));
    expect(rounded).toEqual([
      [0, 0, 1000, 100],
      [500, 100, 500, 100],
    ]);
  });

  it('knows about the paper left around the picture of a passage', () => {
    const box = { x: 0.1, y: 0.2, width: 0.5, height: 0.05 };
    const [only] = linesInPicture(
      { captureKind: 'text_highlight', spot: { in: 'page', bbox: box, boxes: [box] } },
      { width: 510, height: 60 },
    );
    const { x, y, w, h } = only!;
    expect([x, y, w, h].map(Math.round)).toEqual([5, 5, 500, 50]);
  });

  it('separates words at blanks wide enough to be spaces, not between letters', () => {
    // Letters at 2-9 and 11-20 are one word; the blank up to 30 is a space.
    const inked = (c: number) => (c >= 2 && c < 10) || (c >= 11 && c <= 20) || (c >= 30 && c < 40);
    expect(wordsOnLine(line, 0, inked)).toEqual([word(2, 19), word(30, 10)]);
    expect(wordsOnLine(line, 0, () => false)).toEqual([]);
  });

  it('tells two printed lines in one box apart, but not a letter from its accent', () => {
    const letters = Array.from({ length: 14 }, () => 80);
    const two = [0, 2, 0, ...letters, 0, 0, 0, 0, ...letters, 0, 0];
    expect(printedRows(two, 400)).toEqual([
      { from: 0, to: 19 },
      { from: 19, to: two.length },
    ]);
    const accented = [0, 3, 3, 0, ...letters, 0];
    expect(printedRows(accented, 400)).toEqual([{ from: 0, to: accented.length }]);
    // A fraction alone.
    expect(printedRows(two, 60)).toEqual([{ from: 0, to: two.length }]);
  });

  it('takes as many blanks for spaces as the text has, within reason', () => {
    const blanks = [0.03, 0.25, 0.13, 0.2, 0.04, 0.24];
    expect(spaceBetweenWords(blanks, 3)).toBeCloseTo(0.165);
    expect(spaceBetweenWords(blanks, 5)).toBeCloseTo(0.1);
    expect(spaceBetweenWords(blanks, 0)).toBeCloseTo(0.14);
  });

  it('finds what the letters stand on, above the tails of p and q', () => {
    const ink = Array.from({ length: 24 }, (_, row) => (row < 6 ? 5 : row < 17 ? 60 : 8));
    expect(baselineOf(ink)).toBe(17);
  });

  it('keeps a formula in one piece when text and picture agree', () => {
    const words = [word(0, 10), word(15, 5), word(24, 6), word(36, 20)];
    expect(keepFormulas(words, 'a ≠ 0 then', [line])).toEqual([word(0, 30), word(36, 20)]);
    expect(keepFormulas(words, 'a≠0 then', [line])).toEqual(words);
  });

  it('fills rows, joining neighbours and never splitting a word', () => {
    const words = [word(0, 40), word(50, 40), word(0, 30, 1), word(40, 90, 1)];
    expect(wrapWords(words, 130, 4)).toEqual([[word(0, 90), word(0, 30, 1)], [word(40, 90, 1)]]);
  });

  it('joins right-to-left neighbours the same way', () => {
    expect(wrapWords([word(60, 40), word(0, 50)], 200, 4)).toEqual([[word(0, 100)]]);
  });

  it('shows printed size, within what reads well beside the chat', () => {
    expect(readingScale([{ ...line, h: 60 }], 288)).toBeCloseTo(20 / 60);
    expect(readingScale([{ ...line, h: 20 }], 288)).toBeCloseTo(16 / 20);
    expect(readingScale([{ ...line, h: 200 }], 96)).toBeCloseTo(24 / 200);
  });

  it('leaves out the frame printed around a line, but nothing of its text', () => {
    const text = [3, 90, 200, 240, 200, 260, 30, 4];
    const framed = [400, 400, 5, 0, ...text, 0, 0, 5, 400, 400];
    const { from, to } = insideFrame(framed, 400);
    expect(framed.slice(from, to)).toEqual([0, ...text, 0, 0]);
    // Only one side of the frame falls in this line.
    expect(insideFrame([0, 0, ...text, 0, 0, 0, 400], 400)).toEqual({ from: 0, to: 12 });
    // An underline has the tails of letters under it, so it is part of the text.
    const underlined = [0, 0, 90, 200, 240, 200, 260, 400, 12, 4];
    expect(insideFrame(underlined, 400)).toEqual({ from: 0, to: 10 });
    expect(insideFrame([0, 30, 30, 0], 12)).toEqual({ from: 0, to: 4 });
  });
});
