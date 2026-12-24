// @vitest-environment jsdom
import type { ChapterLayout, InkStroke } from '@fairuz/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { type DrawingsAside, useDrawingsAside } from './use-drawings-aside.ts';
import type { InkOfPart } from './use-ink-of-parts.ts';

const layout: ChapterLayout = {
  size: 18,
  font: 'book',
  spacing: 'normal',
  ratio: 1,
  width: 749,
  windowHeight: 700,
  density: 1,
};
const [onWords, onPicture] = ['words', 'picture'].map((id) => ({ id }) as InkStroke);
const drawnIn: InkOfPart = {
  strokes: [onWords!, onPicture!],
  onPictures: [onPicture!],
  kept: { layout, ink: null },
};
const inkOf = new Map<number, InkOfPart>([
  [1, drawnIn],
  [2, { strokes: [onPicture!], onPictures: [onPicture!], kept: null }],
  [3, drawnIn],
]);

let root: Root;
let drawings: DrawingsAside;
/** What the reader shows: chapter 1 at the size it was drawn at, with no room to grow. */
let now: Parameters<typeof useDrawingsAside>[0];
function Reader() {
  drawings = useDrawingsAside(now);
  return null;
}
const show = (more: Partial<typeof now> = {}) => {
  now = { ...now, ...more };
  act(() => root.render(<Reader />));
};
const at = (part: number, more: Partial<typeof now.seen> = {}) => ({
  reading: part,
  seen: { first: part, middle: part, last: part, isEnd: false, ...more },
});
const larger = (more: Partial<typeof now> = {}) => {
  act(() => drawings.ask(1));
  show(more);
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.createElement('div'));
  now = { ...at(1), inkOf, scaleOf: () => 1, size: 18, width: 749 };
  show();
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it('offers nothing while the text gets larger', () => {
  larger({ size: 20, scaleOf: () => 20 / 18 });
  expect([drawings.hasNoRoom, drawings.isAskedInVain]).toEqual([false, false]);
  larger({ size: 22 });
  expect([drawings.hasNoRoom, drawings.isAskedInVain]).toEqual([true, true]);
  act(() => drawings.ask(-1));
  expect(drawings.isAskedInVain).toBe(false);
});

it('offers nothing because a panel was opened, also after larger text was asked for', () => {
  larger({ size: 20, scaleOf: () => 20 / 18 });
  show({ width: 470, scaleOf: () => 0.6 });
  expect([drawings.hasNoRoom, drawings.isAskedInVain]).toEqual([true, false]);
  larger({ size: 22 });
  expect(drawings.isAskedInVain).toBe(true);
});

it('offers it only in the chapter where it was asked for', () => {
  larger({ size: 24 });
  expect(drawings.isAskedInVain).toBe(true);
  show(at(3));
  expect(drawings.isAskedInVain).toBe(false);
  // Without drawings on its words, text gets as large as it is wanted.
  show(at(2));
  larger();
  expect([drawings.here, drawings.isAskedInVain]).toEqual(['none', false]);
});

it('offers it in a last chapter that never gets to the top of the view', () => {
  show({ ...at(2, { last: 3 }), size: 24 });
  larger();
  // It only looks in at the foot, and there is more to come.
  expect([drawings.here, drawings.isAskedInVain]).toEqual(['none', false]);
  show(at(2, { last: 3, isEnd: true }));
  larger();
  expect([drawings.here, drawings.isAskedInVain]).toEqual(['shown', true]);
  act(() => drawings.putAside());
  expect(drawings.shownOf(3).kept).toBeNull();
});

it('puts aside what is on the words of one chapter, and brings it back', () => {
  larger({ size: 24 });
  act(() => drawings.putAside());
  expect([drawings.here, drawings.isAskedInVain]).toEqual(['aside', false]);
  expect(drawings.shownOf(1)).toEqual({ strokes: [onPicture], kept: null });
  expect(drawings.shownOf(3).kept).toBe(drawnIn.kept);
  act(() => drawings.show());
  expect(drawings.here).toBe('shown');
  expect(drawings.shownOf(1).strokes).toBe(drawnIn.strokes);
  // It was answered: the offer does not come again by itself.
  expect(drawings.isAskedInVain).toBe(false);
});

it('has a way back wherever something that is put aside can be seen', () => {
  show(at(3));
  act(() => drawings.putAside());
  for (const place of [at(1, { last: 3 }), at(2, { last: 3, isEnd: true }), at(3)]) {
    show(place);
    expect(drawings.here).toBe('aside');
  }
  show(at(1));
  expect(drawings.here).toBe('shown');
  act(() => drawings.show(3));
  show(at(3));
  expect(drawings.here).toBe('shown');
});

it('brings all of them back for the pen', () => {
  act(() => drawings.putAside());
  show(at(3));
  act(() => drawings.putAside());
  act(() => drawings.showAll());
  expect([1, 3].map((part) => drawings.shownOf(part).kept)).toEqual([drawnIn.kept, drawnIn.kept]);
});

it('has nothing to say once the drawings are erased', () => {
  act(() => drawings.putAside());
  show({ inkOf: new Map() });
  expect(drawings.here).toBe('none');
});
