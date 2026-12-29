import type { Crop } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import type { FairuzDatabase } from './db.ts';
import { asRead, highlightSentences, markedIn } from './highlight-sentences.ts';

const PAGE =
  'span(𝑣).\r\nThen 𝑈 is a one-dimensional subspace of 𝑉 (and every one-dimensional subspace\r\nof 𝑉 is of this form). The prefix means “own” in the sense of charac\ufffeterizing an\r\nintrinsic property. A line. Then a line. And no more.';

const marked = (id: string, extractedText: string, y = 0, more: Partial<Crop> = {}) =>
  ({
    id,
    resourceId: 'book',
    pageNum: 1,
    captureKind: 'text_highlight',
    written: null,
    extractedText,
    spot: { in: 'page', bbox: { x: 0, y, width: 1, height: 0 }, boxes: [] },
    ...more,
  }) as Crop;

/** With the words that are marked in brackets. */
async function read(crops: Crop[], page: string | null = PAGE, open: () => unknown = () => null) {
  const db = { listCrops: () => crops, getPageText: () => page } as unknown as FairuzDatabase;
  const sentences = await highlightSentences(db, { open: async () => open() as never }, 'p');
  return sentences.map(({ text, highlights }) =>
    highlights.reduceRight(
      (all, { from, to }) => `${all.slice(0, from)}[${all.slice(from, to)}]${all.slice(to)}`,
      text,
    ),
  );
}

describe('the sentence of a highlight', () => {
  it('has all in it that was highlighted there', async () => {
    const crops = [
      marked('a', 'is a one-dimensional subspace of'),
      marked('b', 'every one-dimensional subspace'),
    ];
    expect(await read(crops)).toEqual([
      'Then 𝑈 [is a one-dimensional subspace of] 𝑉 (and [every one-dimensional subspace] of 𝑉 is of this form).',
    ]);
  });

  it('is found over the end of a line, also in the middle of a word', async () => {
    expect(await read([marked('a', 'characterizing an intrinsic')])).toEqual([
      'The prefix means “own” in the sense of [characterizing an intrinsic] property.',
    ]);
  });

  it('goes by where it is on the page when the same words are there twice', async () => {
    const page = `One line here. ${'So it goes on and on. '.repeat(20)}Another line there.`;
    expect(await read([marked('a', 'line', 0.97)], page)).toEqual(['Another [line] there.']);
    expect(await read([marked('a', 'line', 0.02)], page)).toEqual(['One [line] here.']);
    // In between it could be either.
    expect(await read([marked('a', 'line', 0.5)], page)).toEqual([]);
  });

  it('is none for a scan, for words that are not there, and for a formula', async () => {
    expect(await read([marked('a', 'subspace')], null)).toEqual([]);
    expect(await read([marked('a', 'no such words')])).toEqual([]);
    expect(await read([marked('a', 'intrinsic', 0, { written: '$x$' })])).toEqual([]);
    expect(await read([marked('a', 'intrinsic', 0, { captureKind: 'crop' })])).toEqual([]);
  });

  it('is exact in a file with a text of its own', async () => {
    const text = 'He slept. He read.\nHe slept.';
    const file = { extentOf: () => ({ part: 2, start: 100, end: 124 }), wordsAt: () => text };
    const spot = (start: number) =>
      ({ in: 'text', part: 2, start, end: start + 5 }) as Crop['spot'];
    const at = (start: number) =>
      read([marked('a', 'slept', 0, { spot: spot(start) })], null, () => ({ file }));
    expect(await at(102)).toEqual(['He [slept].']);
    expect(await at(117)).toEqual(['He [slept].']);
  });
});

it('stops in a sentence that goes on for too long, between two words', () => {
  const text = `${'before '.repeat(80)}here ${'after '.repeat(80)}.`;
  const from = text.indexOf('here');
  const [one] = markedIn(text, [{ id: 'a', from, to: from + 4 }]);
  expect(one!.text).toMatch(/^…before .* here after .*after…$/);
  expect(one!.text.length).toBeLessThan(560);
  const [{ from: start, to } = { from: 0, to: 0 }] = one!.highlights;
  expect(one!.text.slice(start, to)).toBe('here');
});

it('reads a page on one line', () => {
  expect(asRead(' a\r\nb charac\u0002\r\nter ')).toBe('a b character');
});
