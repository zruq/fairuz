// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import type { ConceptMap } from './map';
import { partAt, partsOf } from './parts';

/** Ideas by their pages, each named by its place in the list. */
const map = (pages: (number | [string, number] | null)[], more: Partial<ConceptMap> = {}) => ({
  ideas: pages.map((page, i) => {
    const [fileId, on] = Array.isArray(page) ? page : ['book', page];
    return {
      id: `${i}`,
      name: `${i}`,
      gist: '',
      places: on === null ? [] : [{ fileId, page: on }],
    };
  }),
  links: [],
  ...more,
});
const entry = (title: string, page: number, level = 1) => ({
  title,
  page,
  pageName: String(page - 10),
  level,
});
const book = (...contents: ReturnType<typeof entry>[]) => ({ id: 'book', title: 'Book', contents });
const parted = (of: Parameters<typeof partsOf>[0], files: ReturnType<typeof book>[]) =>
  partsOf(of, files, files[0]?.contents ?? []);
const shown = (parts: ReturnType<typeof partsOf>) =>
  parts.map(({ name, page, ideas }) => [name, page, ideas.join('')]);

describe('the parts of a map', () => {
  it('are the sections that tell its ideas apart, in the order of the book', () => {
    const file = book(
      entry('5 Eigenvalues', 130),
      entry('5A', 132, 2),
      entry('5B', 141, 2),
      entry('5C', 154, 2),
      entry('6 Products', 182),
      entry('6A', 183, 2),
    );
    expect(shown(parted(map([155, 133, 150, 134]), [file]))).toEqual([
      ['5A', 132, '13'],
      ['5B', 141, '2'],
      ['5C', 154, '0'],
    ]);
  });

  it('are not so many that each has one idea', () => {
    const chapters = [1, 11, 21].map((page, i) => entry(`Chapter ${i + 1}`, page));
    const sections = Array.from({ length: 30 }, (_, i) => entry(`Section ${i}`, i + 1, 2));
    const file = book(...[...chapters, ...sections].toSorted((a, b) => a.page - b.page));
    const parts = parted(map([1, 3, 5, 7, 12, 14, 16, 22, 24]), [file]);
    expect(shown(parts).map(([name]) => name)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3']);
  });

  it('are stretches of pages where the book names none, cut at its longest gaps', () => {
    const parts = parted(map([3, 5, 6, 60, 61, 140]), [book()]);
    expect(shown(parts)).toEqual([
      [null, 3, '012'],
      [null, 60, '34'],
      [null, 140, '5'],
    ]);
  });

  it('keep their names when an idea comes before the first of them', () => {
    const file = book(entry('One', 10), entry('Two', 20));
    expect(shown(parted(map([2, 12, 25]), [file]))).toEqual([
      [null, 2, '0'],
      ['One', 10, '1'],
      ['Two', 20, '2'],
    ]);
  });

  it('are one stretch for all that comes in on one page', () => {
    expect(shown(parted(map(Array.from({ length: 9 }, () => 7)), [book()]))).toEqual([
      [null, 7, '012345678'],
    ]);
  });

  it('have an idea without a page beside one it is linked to', () => {
    const file = book(entry('One', 1), entry('Two', 20));
    const links = [{ from: '2', to: '1', says: 'is a kind of' }];
    expect(shown(parted(map([5, 25, null], { links }), [file]))).toEqual([
      ['One', 1, '0'],
      ['Two', 20, '12'],
    ]);
  });

  it('are followed by what is from other files', () => {
    const file = book(entry('One', 1), entry('Two', 20));
    const notes = { id: 'notes', title: 'Lecture 3', contents: [] };
    expect(shown(parted(map([5, ['notes', 2], 25]), [file, notes]))).toEqual([
      ['One', 1, '0'],
      ['Two', 20, '2'],
      ['Lecture 3', 2, '1'],
    ]);
  });

  it('are there for a map of no file, or of one that is gone', () => {
    expect(shown(parted(map([null, null]), []))).toEqual([[null, null, '01']]);
    expect(shown(parted(map([5, 7]), []))).toEqual([[null, null, '01']]);
  });
});

it('knows the part that a page is in, and pages that are in none', () => {
  const file = book(entry('5A', 132), entry('5B', 141), entry('6A', 183), entry('7A', 220));
  const parts = parted(map([133, 142, 230]), [file]);
  const at = (page: number) => parts[partAt(parts, 'book', page)]?.name;
  expect([132, 140, 141, 182, 183, 219, 220, 400].map(at)).toEqual([
    '5A',
    '5A',
    '5B',
    '5B',
    undefined,
    undefined,
    '7A',
    '7A',
  ]);
  expect(partAt(parts, 'other', 140)).toBe(-1);
  expect(partAt(parts, 'book', null)).toBe(-1);
});
