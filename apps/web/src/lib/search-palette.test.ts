import { type ProjectSearchResult, SEARCH_LIST_MAX } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { entersNow, isQuestion, resultCount, typedPage, wordList } from './search-palette.ts';

describe('isQuestion', () => {
  it('goes by the question mark, in any script', () => {
    expect(isQuestion('What is a group?')).toBe(true);
    expect(isQuestion('Qu’est-ce qu’un groupe ? ')).toBe(true);
    expect(isQuestion('ما هي الزمرة؟')).toBe(true);
    expect(isQuestion('什么是群？')).toBe(true);
    expect(isQuestion('« Pourquoi ? »')).toBe(true);
  });

  it('is not guessed from the words', () => {
    expect(isQuestion('what is a group')).toBe(false);
    expect(isQuestion('a ? b : c')).toBe(false);
    expect(isQuestion('?')).toBe(false);
  });
});

describe('entersNow', () => {
  const ask = { key: 'ask', ready: true };
  const page = { key: 'page:a:12' };

  it('waits for the row chosen last time, whatever is highlighted until it is there', () => {
    const reopened = { settled: false, selected: 'page:a:12' };
    expect(entersNow(ask, reopened)).toBe(false);
    expect(entersNow({ key: 'aid:quiz' }, reopened)).toBe(false);
    expect(entersNow(page, reopened)).toBe(true);
  });

  it('opens what does not depend on the results before they are in', () => {
    expect(entersNow(ask, { settled: false, selected: null })).toBe(true);
    expect(entersNow(page, { settled: false, selected: null })).toBe(false);
    expect(entersNow(page, { settled: true, selected: null })).toBe(true);
  });
});

describe('resultCount', () => {
  const line = { resourceId: 'a', pageNum: 1, title: 'Kernels' };
  const found = (contents: number): ProjectSearchResult => ({
    pdfs: ['a'],
    contents: Array(contents).fill(line),
    pages: [
      { resourceId: 'a', total: 12, hits: [{ pageNum: 1, excerpt: '' }] },
      { resourceId: 'b', total: 1, hits: [{ pageNum: 1, excerpt: '' }] },
    ],
    items: [],
    unsearchable: [],
  });

  it('counts pages that are not shown yet', () => {
    expect(resultCount(found(2), 1)).toEqual({ count: 17, isAll: true });
  });

  it('knows when a list was cut short', () => {
    expect(resultCount(found(SEARCH_LIST_MAX), 0)).toEqual({ count: 64, isAll: false });
  });
});

describe('typedPage', () => {
  const words = ['p', 'page', 'صفحة'];
  const plain = { labels: [], pageCount: 200, currentPage: 1 };

  it('reads a number, with or without a word for page', () => {
    for (const typed of ['89', ' 89 ', 'page 89', 'Page 89', 'p. 89', 'p.89', 'p89', 'صفحة ٨٩']) {
      expect(typedPage(typed, plain, words)).toBe(89);
    }
  });

  it('leaves other text alone', () => {
    for (const typed of ['', 'page', 'theorem 89', '89 groups', 'p', '0']) {
      expect(typedPage(typed, plain, words)).toBeNull();
    }
  });

  it('knows how long the PDF is', () => {
    expect(typedPage('201', plain, words)).toBeNull();
    expect(typedPage('page 201', plain, words)).toBe(200);
  });

  it('means the printed number, or the page of the file when it is printed on none', () => {
    const labels = ['i', 'ii', '1', '2', '3', '4'];
    const book = { labels, pageCount: 6, currentPage: 1 };
    expect(typedPage('page 2', book, words)).toBe(4);
    expect(typedPage('ii', book, words)).toBe(2);
    expect(typedPage('6', book, words)).toBe(6);
  });
});

it('splits the words for page', () => {
  expect(wordList('p, Page')).toEqual(['p', 'page']);
  expect(wordList('ص، صفحة')).toEqual(['ص', 'صفحة']);
});
