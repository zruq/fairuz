import { describe, expect, it } from 'vite-plus/test';
import { comparePlaced, type Placed, SpotSchema } from './spots.ts';
import { TutorMarkInputSchema } from './tutor-marks.ts';

const box = (y: number) => ({ x: 0.1, y, width: 0.5, height: 0.02 });
const onPage = (pageNum: number, y: number): Placed => ({
  pageNum,
  spot: { in: 'page', bbox: box(y), boxes: [] },
});
const inText = (pageNum: number, part: number, start: number, more: object = {}): Placed => ({
  pageNum,
  spot: { in: 'text', part, start, end: start + 5, ...more },
});

describe('where something is in a file', () => {
  it('says what it counts in, and is nothing in between', () => {
    expect(SpotSchema.parse({ in: 'page', bbox: box(0.1) })).toMatchObject({ boxes: [] });
    expect(SpotSchema.parse({ in: 'text', part: 0, start: 1, end: 2 })).toBeTruthy();
    expect(SpotSchema.safeParse({ bbox: box(0.1) }).success).toBe(false);
    expect(SpotSchema.safeParse({ in: 'text', bbox: box(0.1) }).success).toBe(false);
  });

  it('has the order of the file', () => {
    const pages = [onPage(2, 0.1), onPage(1, 0.8), onPage(1, 0.2)];
    expect(pages.toSorted(comparePlaced)).toEqual([pages[2], pages[1], pages[0]]);
    const picture = inText(3, 1, 40, { end: 40, picture: 2 });
    const places = [inText(3, 1, 40), inText(3, 0, 90), picture, inText(2, 0, 9)];
    // A picture comes before the letters that follow it.
    expect(places.toSorted(comparePlaced)).toEqual([places[3], places[1], picture, places[0]]);
  });
});

it('takes what the tutor names on a page: words, an area, or a picture by its number', () => {
  const parse = (mark: object) => TutorMarkInputSchema.parse({ pageNum: 3, ...mark });
  expect(parse({ firstWords: 'A cell', picture: 2, bbox: box(0.1) })).toEqual({
    pageNum: 3,
    firstWords: 'A cell',
  });
  expect(parse({ firstWords: '', picture: '2', bbox: null })).toEqual({ pageNum: 3, picture: 2 });
  expect(parse({ bbox: box(0.1) })).toEqual({ pageNum: 3, bbox: box(0.1) });
  expect(TutorMarkInputSchema.safeParse({ pageNum: 3, picture: 0 }).success).toBe(false);
});
