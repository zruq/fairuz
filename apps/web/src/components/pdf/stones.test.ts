import { describe, expect, it } from 'vite-plus/test';
import { nearestStone, type StonePlace, stonesBefore, withStones } from './stones.ts';

const place = (id: string, y: number, more: Partial<StonePlace> = {}): StonePlace => ({
  id,
  at: { y, height: 0.02 },
  start: { x: 0.1, rtl: false },
  ...more,
});
const before = (...stones: StonePlace[]) => [...stonesBefore(stones).values()];

describe('stones in the margin', () => {
  it('stand one beside the other when they are of the same line', () => {
    expect(before(place('a', 0.2), place('b', 0.2), place('c', 0.203))).toEqual([0, 1, 2]);
  });

  it('stay where they are beside lines, columns and sides of their own', () => {
    const otherColumn = place('c', 0.2, { start: { x: 0.55, rtl: false } });
    const otherSide = place('d', 0.2, { start: { x: 0.1, rtl: true } });
    expect(before(place('a', 0.2), place('b', 0.225), otherColumn, otherSide)).toEqual([
      0, 0, 0, 0,
    ]);
  });

  it('go by the top of an area, however high it is', () => {
    const area = (id: string, y: number) => place(id, y, { at: { y, height: 0.4 }, isArea: true });
    expect(before(area('a', 0.2), area('b', 0.3), area('c', 0.2))).toEqual([0, 0, 1]);
    expect(before(area('a', 0.21), place('b', 0.2))).toEqual([0, 1]);
  });
});

describe('which marks have a stone', () => {
  const on = (pageNum: number, id: string, y = 0.2) => {
    const bbox = { x: 0.1, y, width: 0.1, height: 0.02 };
    return { id, crop: { pageNum, spot: { in: 'page' as const, bbox, boxes: [bbox] } } };
  };
  const shown = (...marks: ReturnType<typeof on>[]) => withStones(marks).map(({ id }) => id);

  it('those of a page with one or two places, and none beside many', () => {
    const [a, b, c] = [on(1, 'a', 0.1), on(1, 'b', 0.2), on(1, 'c', 0.3)];
    expect(shown(a, b)).toEqual(['a', 'b']);
    expect(shown(a, b, c)).toEqual([]);
    // Another page of the same text goes by its own.
    expect(shown(a, b, c, on(2, 'd'))).toEqual(['d']);
    // A mark and a comment on the same words.
    expect(shown(a, on(1, 'said at a', 0.1), b)).toEqual(['a', 'said at a', 'b']);
  });
});

describe('a press on the stones', () => {
  /** As small as beside a list: its lines are 8 pixels apart. */
  const PAGE = { width: 350, height: 460 };
  const pressed = (stones: StonePlace[], x: number, y: number) =>
    nearestStone(stones, { x, y }, PAGE)?.id;

  it('goes to the nearest, not to the one whose room lies on top', () => {
    const lines = ['a', 'b', 'c'].map((id, i) =>
      place(id, (100 + i * 8) / 460, { at: { y: (100 + i * 8) / 460, height: 8 / 460 } }),
    );
    // The stones stand 20 pixels out from the start of the text, at 35.
    expect([104, 112, 120].map((y) => pressed(lines, 19.5, y))).toEqual(['a', 'b', 'c']);
    expect(pressed(lines, 12, 90)).toBe('a');
  });

  it('knows those that stand further out, on either side, and those held at the edge', () => {
    const row = [0, 1, 2].map((before) => place(`${before}`, 0.2, { before }));
    expect([19.5, 6, 3].map((x) => pressed(row, x, 96.6))).toEqual(['0', '1', '1']);
    const rtl = row.map((stone) => ({ ...stone, start: { x: 0.9, rtl: true } }));
    expect([330.5, 344].map((x) => pressed(rtl, x, 96.6))).toEqual(['0', '1']);
    const wide = { width: 700, height: 920 };
    const at = (x: number) => nearestStone(row, { x, y: 193 }, wide)?.id;
    expect([54.5, 40.5, 26.5].map(at)).toEqual(['0', '1', '2']);
  });

  it('goes on to the next where the margin has no room for them side by side', () => {
    const slide = { x: 0.02, rtl: false };
    const stones = [0, 1, 2].map((n) => place(`${n}`, 0.2, { start: slide, before: n }));
    const next = (openId: string | null) => nearestStone(stones, { x: 6, y: 96 }, PAGE, openId)?.id;
    expect([null, '0', '1', '2', 'elsewhere'].map(next)).toEqual(['0', '1', '2', '0', '0']);
    const [only] = stones;
    expect(nearestStone([only!], { x: 6, y: 96 }, PAGE, '0')?.id).toBe('0');
  });

  it('goes by the top of an area, and is for nothing where there is none', () => {
    const area = place('area', 0.2, { at: { y: 0.2, height: 0.5 }, isArea: true });
    expect(pressed([area, place('line', 0.4)], 16, 95)).toBe('area');
    expect(pressed([], 1, 1)).toBeUndefined();
  });
});
