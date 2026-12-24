import { READ_PAGES_PER_CALL } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { seenText } from './use-pdf-document.ts';
import { nextToFetch } from './use-read-pages.ts';

it('asks for the pages around the learner first, and never twice', () => {
  const has = (page: number) => page === 21;
  expect(nextToFetch([1, 2, 19, 20, 21, 22, 90], has, 21)).toEqual([20, 22, 19, 2, 1, 90]);
  const book = Array.from({ length: 400 }, (_, i) => i + 1);
  const asked = nextToFetch(book, () => false, 200);
  expect(asked).toHaveLength(READ_PAGES_PER_CALL);
  expect(Math.max(...asked.map((page) => Math.abs(page - 200)))).toBe(READ_PAGES_PER_CALL / 2);
  expect(nextToFetch(book, () => true, 200)).toEqual([]);
});

it('keeps the lines of a page as they were read, also when they are not level', () => {
  const { words, lines } = seenText({
    pageNum: 1,
    adds: false,
    lines: [
      [
        ['نشأت', 0.8, 0.1, 0.1, 0.02],
        ['فكرة', 0.2, 0.09, 0.1, 0.02],
      ],
      [
        ['في', 0.85, 0.12, 0.05, 0.02],
        ['عدد', 0.1, 0.105, 0.1, 0.02],
      ],
    ],
  });
  expect(words.map(({ text }) => text)).toEqual(['نشأت', 'فكرة', 'في', 'عدد']);
  expect(lines.map(({ from, to }) => [from, to])).toEqual([
    [0, 1],
    [2, 3],
  ]);
  expect(lines[0]?.box.x).toBe(0.2);
});

it('puts what is only in the pictures of a page after its own text', () => {
  const own = {
    words: [{ text: 'Exact', bbox: { x: 0, y: 0, width: 0.1, height: 0.1 } }],
    lines: [{ box: { x: 0, y: 0, width: 0.1, height: 0.1 }, from: 0, to: 0 }],
  };
  const { words, lines } = seenText(
    { pageNum: 1, adds: true, lines: [[['picture', 0.5, 0.5, 0.2, 0.02]]] },
    own,
  );
  expect(words.map(({ text }) => text)).toEqual(['Exact', 'picture']);
  expect(lines.map(({ from, to }) => [from, to])).toEqual([
    [0, 0],
    [1, 1],
  ]);
  // The page's own text is used again when it changes once more.
  expect(own.words).toHaveLength(1);
});
