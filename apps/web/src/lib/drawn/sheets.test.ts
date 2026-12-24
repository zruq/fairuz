// @vitest-environment jsdom
import type { DrawnItem, LaidItem, TutorDrawing } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import {
  areaOfDrawing,
  drawingsAt,
  partsOfDrawing,
  placeOfDrawing,
  sheetOnPaper,
  sheetOnWords,
} from './sheets.ts';

const PAPER = { picture: null, aspect: 1.4, columns: 1, cells: '0' };
const ring: DrawnItem = {
  kind: 'ring',
  on: { in: 'page', box: { x: 0.25, y: 0.25, width: 0.5, height: 0.25 } },
};
const drawing = (items: DrawnItem[], more: Partial<TutorDrawing> = {}): TutorDrawing => ({
  id: 'd',
  resourceId: 'book',
  pageNum: 2,
  threadId: null,
  state: 'kept',
  items,
  papers: [PAPER],
  createdAt: '2026-12-26T00:00:00.000Z',
  ...more,
});
const inText = (start: number, end: number): DrawnItem => ({
  kind: 'underline',
  number: 1,
  on: { in: 'words', spot: { in: 'text', part: 3, start, end }, text: 'words' },
});

describe('a drawing on a page', () => {
  const seenAt = (width: number) => ({
    drawing: drawing([ring]),
    sheets: [sheetOnPaper(drawing([ring]), PAPER, { x: 0, y: 0, width })],
  });

  it('is in its place at every size of the page', () => {
    for (const width of [300, 700, 1600]) {
      const { scale, laid } = seenAt(width).sheets[0]!;
      const { x, y, width: wide } = laid[0]!.bounds;
      expect((x + wide / 2) * scale).toBeCloseTo(width / 2, -1);
      expect(y * scale).toBeLessThan(0.25 * 1.4 * width);
    }
  });

  it('has room for its words on a small picture', () => {
    const at = { x: 0, y: 0, width: 200 };
    const long = { ...ring, label: 'a'.repeat(45) };
    const [{ label }] = sheetOnPaper(drawing([long]), PAPER, at).laid as [LaidItem];
    expect(label!.box.x).toBeGreaterThan(0);
    // With a few letters, they are as large as they can be.
    const wide = (text: string) =>
      sheetOnPaper(drawing([{ ...ring, label: text }]), PAPER, at).scale;
    expect(wide('ab')).toBeGreaterThan(wide('a'.repeat(45)));
  });

  it('is in its place on a picture that a book shows in another shape', () => {
    const at = { x: 10, y: 20, width: 500, height: 250 };
    const { y, scale, laid } = sheetOnPaper(drawing([ring]), PAPER, at);
    const { y: top, height } = laid[0]!.bounds;
    expect(y + (top + height / 2) * scale).toBeCloseTo(20 + 0.375 * 250, -1);
  });

  it('keeps labels as they lie while the learner zooms a little', () => {
    const [a, b] = [seenAt(640), seenAt(660)].map(({ sheets }) => sheets[0]!.laid);
    expect(a).toEqual(b);
  });

  it('is under the eraser along its line, on the screen', () => {
    const seen = seenAt(1000);
    const { scale, laid } = seen.sheets[0]!;
    const [x, y] = laid[0]!.lines[0]!.points[10]!;
    expect(drawingsAt([seen], { x: x * scale + 5, y: y * scale }, 9)).toEqual(['d']);
    expect(drawingsAt([seen], { x: 500, y: 525 }, 9)).toEqual([]);
    // One that points goes away with the press, and is not taken off for good.
    const pointed = { ...seen, drawing: { ...seen.drawing, state: 'pointed' as const } };
    expect(drawingsAt([pointed], { x: x * scale + 5, y: y * scale }, 9)).toEqual([]);
  });

  it('has an area to bring into view', () => {
    const { x, y, width, height } = areaOfDrawing(drawing([ring]))!;
    expect(x).toBeLessThan(0.25);
    expect(x + width).toBeGreaterThan(0.75);
    expect(y).toBeLessThan(0.25);
    expect(y + height).toBeGreaterThan(0.5);
    expect(areaOfDrawing(drawing([inText(1, 5)], { papers: [] }))).toBeNull();
  });
});

describe('a drawing in a text', () => {
  const lines = [
    { x: 100, y: 200, width: 300, height: 23 },
    { x: 20, y: 230, width: 80, height: 23 },
  ];

  it('is under each line of its words, larger with larger text', () => {
    const under = (scale: number) =>
      sheetOnWords(drawing([inText(1, 5)]), { width: 700, height: 2000 }, () =>
        lines.map(({ x, y, width, height }) => ({ x, y, width, height: height * scale })),
      )!;
    expect(under(1).scale).toBe(1);
    expect(under(1.5).scale).toBe(1.5);
    const { laid } = under(1);
    expect(laid[0]!.lines).toHaveLength(2);
    expect(laid[0]!.lines[0]!.points[0]![1]).toBeCloseTo(224, 0);
  });

  it('is nowhere when its words are not here', () => {
    expect(sheetOnWords(drawing([inText(1, 5)]), { width: 700, height: 90 }, () => [])).toBeNull();
  });

  it('knows its part, and where to bring the reader', () => {
    const text = {
      pageStarts: [
        { part: 0, at: 0, picture: 0 },
        { part: 5, at: 40, picture: 1 },
      ],
    };
    expect(placeOfDrawing(drawing([inText(7, 12)]), text)).toMatchObject({ part: 3, start: 7 });
    expect([...partsOfDrawing(drawing([inText(7, 12)]), text)]).toEqual([3]);
    // On a page that the text lays out itself.
    expect(placeOfDrawing(drawing([ring]), text)).toEqual({ part: 5, start: 40, end: 40 });
    const onPicture: DrawnItem = {
      kind: 'frame',
      on: { in: 'picture', part: 4, picture: 2, at: 90, box: { x: 0, y: 0, width: 1, height: 1 } },
    };
    expect(placeOfDrawing(drawing([onPicture]), text)).toEqual({
      part: 4,
      start: 90,
      end: 90,
      picture: 2,
    });
  });
});
