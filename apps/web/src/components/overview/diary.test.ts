import type { Resource } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { diaryOf, partRead } from './diary.ts';
import type { Thing } from './things.ts';

const file = {
  id: 'book',
  title: 'Heart',
  pageCount: 100,
  toc: [
    { title: 'Loops', pageNum: 1, level: 1 },
    { title: 'Valves', pageNum: 20, level: 1 },
    { title: 'Failure', pageNum: 50, level: 1 },
  ],
} as unknown as Resource;
/** On a day of December in local time, whatever the zone of the computer. */
const thing = (key: string, day: number, hour: number, minute = 0) =>
  ({ key, at: new Date(2026, 11, day, hour, minute).toISOString() }) as Thing;

describe('the diary', () => {
  it('has each day with what was done on it, the newest first', () => {
    const things = [
      thing('a', 25, 9),
      thing('b', 26, 9),
      thing('c', 26, 10),
      thing('d', 26, 19),
      thing('e', 26, 0, 10),
    ];
    const days = diaryOf([file], things, []).map(({ day, parts }) => [
      day,
      ...parts.map(({ part, things: own }) => [part, ...own.map(({ key }) => key)]),
    ]);
    expect(days).toEqual([
      ['2026-12-26', ['evening', 'd'], ['morning', 'c', 'b'], ['night', 'e']],
      ['2026-12-25', ['morning', 'a']],
    ]);
  });

  it('has what was read, also on days on which nothing else was done', () => {
    const reading = [
      { resourceId: 'book', day: '2026-12-26', from: 20, to: 24 },
      { resourceId: 'book', day: '2026-12-24', from: 1, to: 9 },
      { resourceId: 'gone', day: '2026-12-23', from: 1, to: 9 },
    ];
    const days = diaryOf([file], [thing('a', 26, 9)], reading);
    expect(
      days.map(({ day, read, parts }) => [day, read.map((one) => one.part), parts.length]),
    ).toEqual([
      ['2026-12-26', ['Valves'], 1],
      ['2026-12-24', ['Loops'], 0],
    ]);
  });
});

describe('the part that was read', () => {
  it('is the one that has most of the pages', () => {
    expect(partRead(file, [15, 40])).toBe('Valves');
    expect(partRead(file, [5, 22])).toBeNull();
  });

  it('is not the file by another name', () => {
    const heading = (title: string, pageNum: number, level = 1) => ({ title, pageNum, level });
    const toc = [heading('Heart', 1), heading('Loops', 1, 2), heading('Valves', 20, 2)];
    expect(partRead({ ...file, toc } as Resource, [2, 3])).toBe('Loops');
    expect(partRead({ ...file, toc: [heading('Heart', 1)] } as Resource, [2, 3])).toBeNull();
  });
});
