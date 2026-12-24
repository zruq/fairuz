import { describe, expect, it } from 'vite-plus/test';
import { groupCharsIntoWords, type PdfChar } from './pdf-words.ts';

/** Lays out text left to right from `x`, one glyph every `advance` points. */
function run(text: string, x: number, advance = 6, bottom = 100, fontSize = 16): PdfChar[] {
  return Array.from(text, (c, i) => ({
    text: c,
    left: x + i * advance,
    right: c === ' ' ? x + i * advance : x + i * advance + advance - 1,
    bottom,
    top: c === ' ' ? bottom : bottom + 11,
    fontSize: c === ' ' ? 1 : fontSize,
  }));
}

describe('groupCharsIntoWords', () => {
  it('joins letter-spaced glyphs into words and splits on (generated) spaces', () => {
    const words = groupCharsIntoWords(run('Groupes, sous-groupes', 130));
    expect(words.map((w) => w.text)).toEqual(['Groupes,', 'sous-groupes']);
    expect(words[0]?.left).toBe(130);
  });

  it('keeps words whole when PDFium reports a raw 1 pt font size (text-matrix scaling)', () => {
    // Glyph boxes 11 pt tall, about 0.5 pt apart: normal letter spacing, not word breaks.
    const chars = run('Groupes finis', 20, 6.5, 100, 1);
    expect(groupCharsIntoWords(chars).map((w) => w.text)).toEqual(['Groupes', 'finis']);
  });

  it('splits on a wide gap even without a space character', () => {
    const chars = [...run('Theorem', 50), ...run('1.1', 50 + 7 * 6 + 8)];
    expect(groupCharsIntoWords(chars).map((w) => w.text)).toEqual(['Theorem', '1.1']);
  });

  it('starts a new word on a new line', () => {
    const chars = [...run('end', 400), ...run('next', 50, 6, 80)];
    expect(groupCharsIntoWords(chars).map((w) => w.text)).toEqual(['end', 'next']);
  });

  it('keeps right-to-left runs together', () => {
    // Arabic laid out right to left: each glyph sits just left of the previous one.
    const chars: PdfChar[] = Array.from('زمرة', (c, i) => ({
      text: c,
      left: 200 - (i + 1) * 6,
      right: 200 - i * 6 - 1,
      bottom: 100,
      top: 111,
      fontSize: 16,
    }));
    expect(groupCharsIntoWords(chars).map((w) => w.text)).toEqual(['زمرة']);
  });

  it('keeps a superscript with its base', () => {
    const chars: PdfChar[] = [
      ...run('x', 10),
      { text: '2', left: 16, right: 19, bottom: 106, top: 112, fontSize: 11 },
    ];
    expect(groupCharsIntoWords(chars).map((w) => w.text)).toEqual(['x2']);
  });

  it('joins a word hyphenated across a line break and drops the mark', () => {
    const chars: PdfChar[] = [
      ...run('compo', 400),
      { text: '\u0002', left: 430, right: 433, bottom: 100, top: 104, fontSize: 16 },
      { text: '\r', left: 0, right: 0, bottom: 0, top: 0, fontSize: 0 },
      { text: '\n', left: 0, right: 0, bottom: 0, top: 0, fontSize: 0 },
      ...run('sition interne', 50, 6, 80),
    ];
    expect(groupCharsIntoWords(chars).map((w) => w.text)).toEqual(['composition', 'interne']);
  });

  it('keeps an exponent right after a closing bracket with it', () => {
    const chars: PdfChar[] = [
      ...run('(x))', 10),
      { text: '−', left: 34.5, right: 39, bottom: 108, top: 113, fontSize: 11 },
      { text: '1', left: 39.5, right: 42, bottom: 108, top: 115, fontSize: 11 },
    ];
    expect(groupCharsIntoWords(chars).map((w) => w.text)).toEqual(['(x))−1']);
  });

  it('tells on which side of an Arabic word the PDF has a space', () => {
    /** Glyphs of one word, right to left from `right`. */
    const arabic = (text: string, right: number): PdfChar[] =>
      Array.from(text, (c, i) => ({
        text: c,
        left: right - (i + 1) * 6,
        right: right - i * 6 - 1,
        bottom: 100,
        top: 111,
        fontSize: 16,
      }));
    const space = (left: number, generated: boolean): PdfChar => ({
      text: ' ',
      left,
      right: generated ? left : left + 4,
      bottom: 100,
      top: 100,
      fontSize: 1,
      generated,
    });
    const words = (generated: boolean) =>
      groupCharsIntoWords([
        ...arabic('كان', 200),
        space(177, generated),
        ...arabic('عدد', 176),
        // A break that PDFium made up, in the middle of a word.
        space(158, true),
        ...arabic('ها', 157),
      ]);
    expect(words(false)).toMatchObject([
      { text: 'كان', openRight: true },
      { text: 'عدد', openLeft: true },
      { text: 'ها', openLeft: true, openRight: true },
    ]);
    expect(words(false)[0]?.openLeft).toBeUndefined();
    expect(words(false)[1]?.openRight).toBeUndefined();
    // A file without a single space of its own says nothing about where words end.
    expect(words(true).some((w) => w.openLeft || w.openRight)).toBe(false);
  });
});
