import { describe, expect, it } from 'vite-plus/test';
import { foldQuery } from '@fairuz/contracts';
import { boxesOfMatch, findIn, indexPage } from './page-search.ts';
import type { PdfTextBox } from './pdfium-browser.ts';

/** One word per entry; each line of the page is an array. Letters are 0.01 wide. */
function page(...lines: string[][]): PdfTextBox[] {
  return lines.flatMap((line, row) => {
    let x = 0.1;
    return line.map((text) => {
      const box = { x, y: 0.1 + row * 0.03, width: text.length * 0.01, height: 0.02 };
      x += box.width + 0.01;
      return { text, bbox: box };
    });
  });
}

const count = (words: PdfTextBox[], query: string) =>
  findIn(indexPage(words), foldQuery(query)).length;

describe('searching a page', () => {
  it('ignores capitals, accents, ligatures and vowel marks', () => {
    expect(count(page(['Théorème', 'ﬁnal,', 'Cœur']), 'theoreme FINAL')).toBe(1);
    expect(count(page(['Cœur']), 'coeur')).toBe(1);
    expect(count(page(['الزُّمْرَة', 'أحمد']), 'الزمرة احمد')).toBe(1);
    expect(count(page(['theoreme']), 'théorème')).toBe(1);
  });

  it('finds a phrase over a line break, hyphenated or not', () => {
    const words = page(['the', 'associa-'], ['tive', 'law', 'of'], ['groups']);
    expect(count(words, 'associative law')).toBe(1);
    expect(count(words, 'law of groups')).toBe(1);
    expect(count(page(['sous-'], ['groupe', 'sous-groupe']), 'sous-groupe')).toBe(2);
  });

  it('does not find a word across two others', () => {
    expect(count(page(['les', 'ondes']), 'son')).toBe(0);
  });

  it('does not depend on how a formula is spaced', () => {
    expect(count(page(['f(x)', '=', 'y']), 'f (x)=y')).toBe(1);
    expect(count(page(['a', '⋅', 'b']), 'a·b')).toBe(1);
  });

  it('finds nothing for an empty query', () => {
    expect(count(page(['a', 'b']), '  ')).toBe(0);
  });

  it('marks only the letters that match, one box per line', () => {
    const words = page(['a', 'subgroup'], ['is', 'normal']);
    const index = indexPage(words);
    const boxes = (query: string) => {
      const [match] = findIn(index, foldQuery(query));
      return match ? boxesOfMatch(words, index, match) : [];
    };
    const [part] = boxes('group');
    expect(part?.x).toBeCloseTo(0.15);
    expect(part?.width).toBeCloseTo(0.05);
    const both = boxes('group is');
    expect(both).toHaveLength(2);
    expect(both[1]?.x).toBeCloseTo(0.1);
    expect(both[1]?.width).toBeCloseTo(0.02);
  });

  it('marks from the right in a right-to-left word', () => {
    const words = page(['والزمرة']);
    const index = indexPage(words);
    const [match] = findIn(index, foldQuery('وال'));
    const [box] = match ? boxesOfMatch(words, index, match) : [];
    expect(box?.x).toBeCloseTo(0.14);
    expect(box?.width).toBeCloseTo(0.03);
  });
});
