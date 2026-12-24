// @vitest-environment jsdom
import type { DrawnItem, TutorDrawing } from '@fairuz/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { sheetOnPaper } from '../../lib/drawn/sheets.ts';
import { lightNumber } from '../../state/tutor-drawings.ts';
import { DrawingLayer } from './drawing-layer.tsx';

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => {
    root.unmount();
    lightNumber(null);
  });
  host.remove();
  vi.unstubAllGlobals();
});

const PAPER = { picture: null, aspect: 1.4, columns: 1, cells: '0' };
const ring = (x: number, more: Partial<DrawnItem> = {}) =>
  ({
    kind: 'ring',
    on: { in: 'page', box: { x, y: 0.3, width: 0.1, height: 0.1 } },
    ...more,
  }) as DrawnItem;
const seen = (id: string, items: DrawnItem[]) => {
  const drawing: TutorDrawing = {
    id,
    resourceId: 'book',
    pageNum: 1,
    threadId: null,
    state: 'pointed',
    items,
    papers: [PAPER],
    createdAt: '2026-12-26T00:00:00.000Z',
  };
  return { drawing, sheets: [sheetOnPaper(drawing, PAPER, { x: 0, y: 0, width: 640 })] };
};
const show = (props: Parameters<typeof DrawingLayer>[0]) =>
  act(() => root.render(<DrawingLayer {...props} />));
const svg = () => host.querySelector('svg.drawn')!;

it('draws the lines, words and numbers, with one stone', () => {
  show({
    seen: [seen('d', [ring(0.2, { label: 'النواة' }), ring(0.6, { label: 'b', number: 2 })])],
  });
  expect(host.querySelectorAll('path.drawn-edge')).toHaveLength(2);
  const [first] = host.querySelectorAll('text');
  expect(first!.textContent).toBe('النواة');
  expect(first!.getAttribute('direction')).toBe('rtl');
  expect(host.querySelector('.drawn-number text')!.textContent).toBe('2');
  expect(host.querySelectorAll('.drawn-stone')).toHaveLength(1);
});

it('has its stone too when it says nothing', () => {
  show({ seen: [seen('d', [ring(0.2), ring(0.6)])] });
  expect(host.querySelectorAll('.drawn-stone')).toHaveLength(1);
  show({ seen: [seen('e', [ring(0.2, { number: 1 })])] });
  expect(host.querySelectorAll('.drawn-stone')).toHaveLength(0);
});

it('is drawn line by line when it is shown, and not again when it only stays', () => {
  const one = [seen('d', [ring(0.2)])];
  show({ seen: one, playing: new Map([['d', 4]]) });
  const drawn = svg();
  expect(drawn.hasAttribute('data-plays')).toBe(true);
  // Kept, and no longer what is being shown.
  show({ seen: one });
  expect(svg()).toBe(drawn);
  // Another one beside it changes nothing.
  show({ seen: [...one, seen('e', [ring(0.5)])], playing: new Map([['e', 5]]) });
  expect(svg()).toBe(drawn);
  show({ seen: one, playing: new Map([['d', 6]]) });
  expect(svg()).not.toBe(drawn);
});

it('is simply there when the page comes into view', () => {
  show({ seen: [seen('d', [ring(0.2)])] });
  expect(svg().hasAttribute('data-plays')).toBe(false);
});

it('is light on the dark text of a book, and not on its pictures', () => {
  const { drawing, sheets } = seen('d', [ring(0.2)]);
  const words = { ...sheets[0]!, isText: true };
  show({ seen: [{ drawing, sheets: [...sheets, words] }], isDark: true });
  expect(host.querySelectorAll('.drawn > g')).toHaveLength(2);
  expect(host.querySelectorAll('.drawn > g[data-dark]')).toHaveLength(1);
});

it('dims the others while a number is pointed at in the reply', () => {
  show({
    seen: [seen('d', [ring(0.2, { number: 1 }), ring(0.6, { number: 2 })]), seen('e', [ring(0.4)])],
  });
  act(() => lightNumber('d', 2));
  // Its own first one, and what another drawing has on the page.
  expect(host.querySelectorAll('[data-faint]')).toHaveLength(2);
  // One that is not on this page dims nothing here.
  act(() => lightNumber('elsewhere', 1));
  expect(host.querySelectorAll('[data-faint]')).toHaveLength(0);
  act(() => lightNumber('e', 1));
  act(() => lightNumber(null));
  expect(host.querySelectorAll('[data-faint]')).toHaveLength(0);
});
