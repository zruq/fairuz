import type { TocEntry } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { chaptersOf, currentEntry, partAround, sectionAt } from './outline.ts';

const entry = (title: string, pageNum: number, level = 1): TocEntry => ({ title, pageNum, level });

const BOOK = [
  entry('Part I', 9),
  entry('1  Offers', 9, 2),
  entry('1.1 What an offer is', 9, 3),
  entry('1.2 When it ends', 15, 3),
  entry('2 Acceptance', 30, 2),
  entry('Part II', 80),
  entry('3 Breach', 80, 2),
];

it('finds the heading a page is under, also when they are out of order', () => {
  expect(currentEntry(BOOK, 8)).toBe(-1);
  expect(currentEntry(BOOK, 16)).toBe(3);
  expect(currentEntry([entry('B', 20), entry('A', 5)], 7)).toBe(1);
});

it('names the widest part around a page that fits in one sitting', () => {
  // Neither the part, which is too long, nor a small section of the chapter.
  expect(sectionAt(BOOK, 9, 100)).toBe('1 Offers');
  expect(sectionAt(BOOK, 16, 100)).toBe('1 Offers');
  expect(sectionAt(BOOK, 95, 100)).toBe('Part II');
  // Chapter 2 is 50 pages and has nothing smaller in it.
  expect(sectionAt(BOOK, 31, 100)).toBe('2 Acceptance');
});

it('has no name for pages without headings', () => {
  expect(sectionAt([], 5, 100)).toBeNull();
  expect(sectionAt(BOOK, 3, 100)).toBeNull();
});

describe('the part around a page', () => {
  const outline = [
    entry('Pump', 147, 1),
    entry('Cycle', 147, 2),
    entry('Loops', 170, 2),
    entry('Output', 205, 1),
  ];

  it('says where it ends and what comes next', () => {
    expect(partAround(outline, 187, 412)).toEqual({
      title: 'Loops',
      from: 170,
      to: 204,
      next: 'Output',
    });
    expect(partAround(outline, 150, 412)).toEqual({
      title: 'Cycle',
      from: 147,
      to: 169,
      next: 'Loops',
    });
  });

  it('goes to the last page where nothing comes after it, and is not there without headings', () => {
    expect(partAround(outline, 400, 412)).toEqual({
      title: 'Output',
      from: 205,
      to: 412,
      next: null,
    });
    expect(partAround([], 3, 9)).toBeNull();
  });
});

describe('chapters', () => {
  it('are the widest headings, with their pages', () => {
    const outline = [entry('One', 5, 1), entry('One, a', 6, 2), entry('Two', 20, 1)];
    expect(chaptersOf(outline, 30)).toEqual([
      { title: null, from: 1, to: 4 },
      { title: 'One', from: 5, to: 19 },
      { title: 'Two', from: 20, to: 30 },
    ]);
  });

  it('go one deeper where all stand under the name of the book', () => {
    const outline = [entry('The book', 1, 1), entry('One', 1, 2), entry('Two', 9, 2)];
    expect(chaptersOf(outline, 12).map(({ title }) => title)).toEqual(['One', 'Two']);
  });

  it('are one part without a name in a file without headings', () => {
    expect(chaptersOf([], 6)).toEqual([{ title: null, from: 1, to: 6 }]);
  });
});
