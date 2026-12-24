import { expect, it } from 'vite-plus/test';
import { findIn, indexPage } from '../../lib/page-search.ts';
import { foundAgain, nearestPage } from './use-pdf-search.ts';

const wordsOf = (text: string) =>
  text
    .split(' ')
    .map((word, i) => ({ text: word, bbox: { x: i / 10, y: 0, width: 0.1, height: 0.1 } }));
const findOn = (texts: Record<number, string>, needle: string) => (page: number) => {
  const words = wordsOf(texts[page] ?? '');
  const index = indexPage(words);
  const matches = findIn(index, needle);
  return matches.length > 0 ? { matches, words, index } : null;
};

it('looks again only at pages that got another text, and keeps what it found on the others', () => {
  const find = findOn({ 1: 'jstor stamp', 2: 'a ring', 3: 'jstor' }, 'jstor');
  const before = new Map([1, 3].map((page) => [page, find(page)!]));
  const after = foundAgain(before, [1, 2], findOn({ 1: 'exact words', 2: 'jstor here' }, 'jstor'));
  expect(new Set(after.keys())).toEqual(new Set([2, 3]));
  // The words a match was found in go with it.
  expect(after.get(3)).toBe(before.get(3));
  expect(after.get(2)?.words[0]?.text).toBe('jstor');
});

it('goes on from where the learner is, and round at the end', () => {
  expect(nearestPage([3, 201, 340], 240, 1)).toBe(340);
  expect(nearestPage([3, 201, 340], 240, -1)).toBe(201);
  expect(nearestPage([3, 201], 240, 1)).toBe(3);
  expect(nearestPage([201, 340], 100, -1)).toBe(340);
});
