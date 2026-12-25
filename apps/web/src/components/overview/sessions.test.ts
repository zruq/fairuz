import type { Resource } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { mostTelling, partOf, sessionsOf } from './sessions.ts';
import type { ItemThing, NoteThing, Thing } from './things.ts';

const file = (id: string) => ({ id }) as Resource;
const BOOK = file('book');
const SLIDES = file('slides');
/** On 26 December in local time, whatever the zone of the computer. */
const at = (hour: number, minute = 0, day = 26) =>
  new Date(2026, 11, day, hour, minute).toISOString();

const thing = (key: string, when: string, fileId: string | null, page: number | null = null) =>
  ({ kind: 'highlight', key, title: key, fileId, page, at: when }) as Thing;
const shown = (things: Thing[], reading: Parameters<typeof sessionsOf>[2] = []) =>
  sessionsOf([BOOK, SLIDES], things, reading).map(({ day, file: of, things: all, pages }) => ({
    day: day.slice(-2),
    file: of?.id ?? null,
    things: all.map(({ key }) => key),
    pages,
  }));

describe('study sessions', () => {
  it('are one file at a time, broken by a long break, newest first', () => {
    const things = [
      thing('a', at(9), 'book', 180),
      thing('b', at(9, 50), 'book', 187),
      thing('c', at(9, 20), 'slides', 6),
      thing('d', at(14), 'book', 200),
      thing('e', at(20, 0, 25), 'book', 171),
    ];
    expect(shown(things)).toEqual([
      { day: '26', file: 'book', things: ['d'], pages: [200, 200] },
      { day: '26', file: 'book', things: ['a', 'b'], pages: [180, 187] },
      { day: '26', file: 'slides', things: ['c'], pages: [6, 6] },
      { day: '25', file: 'book', things: ['e'], pages: [171, 171] },
    ]);
  });

  it('do not go on past midnight', () => {
    const things = [thing('a', at(23, 40, 25), 'book', 1), thing('b', at(0, 10), 'book', 2)];
    expect(shown(things).map(({ day }) => day)).toEqual(['26', '25']);
  });

  it('take in what is about no file, when it came right after', () => {
    const things = [
      thing('mark', at(9), 'book', 3),
      thing('note', at(9, 30), null),
      thing('late note', at(13), null),
    ];
    expect(shown(things)).toEqual([
      { day: '26', file: null, things: ['late note'], pages: null },
      { day: '26', file: 'book', things: ['mark', 'note'], pages: [3, 3] },
    ]);
  });

  it('have the pages that were read, and days on which nothing else was done', () => {
    const reading = [
      { resourceId: 'book', day: '2026-12-26', from: 178, to: 186 },
      { resourceId: 'slides', day: '2026-12-24', from: 1, to: 9 },
      { resourceId: 'gone', day: '2026-12-24', from: 1, to: 9 },
    ];
    expect(shown([thing('a', at(9), 'book', 187)], reading)).toEqual([
      { day: '26', file: 'book', things: ['a'], pages: [178, 187] },
      { day: '24', file: 'slides', things: [], pages: [1, 9] },
    ]);
  });

  it('claim no pages in between, and none that could belong to another session', () => {
    const far = [{ resourceId: 'book', day: '2026-12-26', from: 10, to: 20 }];
    expect(shown([thing('a', at(9), 'book', 187)], far)[0]?.pages).toEqual([187, 187]);
    const apart = [
      thing('a', at(9), 'book', 14),
      thing('b', at(9, 10), 'book', 14),
      thing('c', at(9, 20), 'book', 64),
    ];
    expect(shown(apart)[0]?.pages).toEqual([14, 14]);
    const read = [{ resourceId: 'book', day: '2026-12-26', from: 58, to: 63 }];
    expect(shown(apart, read)[0]?.pages).toEqual([58, 64]);
    const twice = [thing('a', at(8), 'book', 11), thing('b', at(15), 'book', 19)];
    expect(shown(twice, far).map(({ pages }) => pages)).toEqual([
      [19, 19],
      [11, 11],
    ]);
  });
});

describe('the part a session was in', () => {
  const heading = (title: string, pageNum: number, level = 1) => ({ title, pageNum, level });
  const file = {
    ...BOOK,
    title: 'Heart',
    pageCount: 100,
    toc: [heading('Loops', 1), heading('Valves', 20), heading('Failure', 50)],
  };

  it('is the one that has most of its pages', () => {
    expect(partOf({ file, pages: [15, 40] })).toBe('Valves');
    expect(partOf({ file, pages: [5, 22] })).toBeNull();
    expect(partOf({ file, pages: null })).toBeNull();
  });

  it('is not the file by another name', () => {
    const toc = [heading('Heart', 1), heading('Loops', 1, 2), heading('Valves', 20, 2)];
    expect(partOf({ file: { ...file, toc }, pages: [2, 3] })).toBe('Loops');
    expect(partOf({ file: { ...file, toc: [heading('Heart', 1)] }, pages: [2, 3] })).toBeNull();
  });
});

describe('what one knows a session by', () => {
  const board = {
    ...thing('board', at(9), 'book'),
    kind: 'item',
    item: { imageDrawingId: 'd' },
  } as ItemThing;
  const note = { ...thing('note', at(9), null), kind: 'note' } as NoteThing;

  it('is a drawing, else the last page that was marked', () => {
    const marks = [thing('a', at(9), 'book', 1), thing('b', at(10), 'book', 2)];
    expect(mostTelling({ things: [board, ...marks, note] })).toBe(board);
    expect(mostTelling({ things: [...marks, note] })?.key).toBe('b');
    expect(mostTelling({ things: [note] })).toBeNull();
  });
});
