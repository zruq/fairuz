import { describe, expect, it } from 'vite-plus/test';
import {
  currentPage,
  edgeScroll,
  holdPoint,
  layOutPages,
  PAGE_GAP,
  pageStart,
  partInView,
  scrollHolding,
  scrollTopFor,
  usualWidth,
  visiblePages,
  wheelZoom,
} from './page-layout.ts';

const VIEW = 800;
const sizes = [
  { width: 600, height: 1000 },
  { width: 900, height: 500 },
  { width: 600, height: 1000 },
  { width: 600, height: 200 },
];
const column = layOutPages(sizes, 1, 20, 1000);

describe('the column of pages', () => {
  it('stacks pages of any size and centres them', () => {
    expect(column.pages.map((p) => p.top)).toEqual([20, 1034, 1548, 2562]);
    expect(column.pages.map((p) => p.left)).toEqual([200, 50, 200, 200]);
    expect(column.height).toBe(2782);
    // Zoomed past the view, it scrolls sideways and keeps its margins.
    expect(layOutPages(sizes, 2, 20, 1000).width).toBe(1840);
  });

  it('knows which pages are on screen and which one is being read', () => {
    expect(visiblePages(column, 0, VIEW)).toEqual({ first: 1, last: 1 });
    expect(visiblePages(column, 900, VIEW)).toEqual({ first: 1, last: 3 });
    // Page 1 has just scrolled past; only the gap after it is left.
    expect(visiblePages(column, 1022, VIEW).first).toBe(2);
    expect(currentPage(column, 0, VIEW)).toBe(1);
    expect(currentPage(column, 700, VIEW)).toBe(1);
    expect(currentPage(column, 800, VIEW)).toBe(2);
    // The short last page never reaches the reading line.
    expect(currentPage(column, column.height - VIEW, VIEW)).toBe(4);
  });

  it('starts a page at the top of the view', () => {
    expect(pageStart(column, 1)).toBe(0);
    expect(pageStart(column, 3)).toBe(1548 - PAGE_GAP / 2);
    expect(currentPage(column, pageStart(column, 3), VIEW)).toBe(3);
  });

  it('shows a passage without leaving its page', () => {
    const line = (y: number) => ({ x: 0.1, y, width: 0.8, height: 0.02 });
    // Already in view: stay.
    expect(scrollTopFor(column, 3, line(0.1), pageStart(column, 3), VIEW)).toBe(
      pageStart(column, 3),
    );
    // Near the top of its page: centring it would show the page before.
    expect(scrollTopFor(column, 3, line(0.05), 0, VIEW)).toBe(pageStart(column, 3));
    // Further down: centred.
    expect(scrollTopFor(column, 3, line(0.8), 0, VIEW)).toBe(1548 + 800 + 10 - VIEW / 2);
  });

  it('keeps the same point in place when the zoom changes', () => {
    const at = { x: 620, y: 400 };
    const held = holdPoint(column, { x: 0, y: 1700 }, at);
    const zoomed = layOutPages(sizes, 1.9, 20, 1000);
    const after = holdPoint(zoomed, scrollHolding(zoomed, held), at);
    expect(after.index).toBe(held.index);
    expect(after.part.x).toBeCloseTo(held.part.x, 6);
    expect(after.part.y).toBeCloseTo(held.part.y, 6);
    expect(scrollHolding(column, held).y).toBeCloseTo(1700, 6);
  });

  it('goes to the last page when the PDF got shorter', () => {
    const shorter = layOutPages(sizes.slice(0, 2), 1, 20, 1000);
    const held = holdPoint(column, { x: 0, y: 2000 }, { x: 500, y: 0 });
    expect(scrollHolding(shorter, held).y).toBe(pageStart(shorter, 2));
  });

  it('fits the usual page, and makes only a wider one smaller', () => {
    const book = [
      ...Array.from({ length: 9 }, () => ({ width: 600, height: 800 })),
      { width: 2400, height: 1600 },
    ];
    expect(usualWidth(book)).toBe(600);
    const fit = layOutPages(book, 900 / usualWidth(book), 20, 940, 900);
    expect(fit.pages.map((p) => p.width)).toEqual(book.map(() => 900));
    expect(fit.pages[9]?.height).toBe(600);
    expect(fit.width).toBe(940);
    expect(usualWidth([])).toBe(1);
  });
});

describe('zooming with a wheel event', () => {
  it('follows a pinch exactly, however small, and takes a mouse notch as one step', () => {
    // What Chromium sends for fingers 3% further apart.
    expect(wheelZoom(-100 * Math.log(1.03))).toBeCloseTo(1.03, 6);
    expect(wheelZoom(-0.2)).toBeGreaterThan(1);
    expect(wheelZoom(-120)).toBeCloseTo(1.15, 2);
    expect(wheelZoom(-120) * wheelZoom(120)).toBeCloseTo(1, 6);
  });
});

describe('a drag near the edge of the view', () => {
  it('scrolls faster the further out it goes, and not at all inside', () => {
    expect(edgeScroll(400, 100, 900)).toBe(0);
    expect(edgeScroll(880, 100, 900)).toBe(0);
    expect(edgeScroll(890, 100, 900)).toBeGreaterThan(0);
    expect(edgeScroll(920, 100, 900)).toBeGreaterThan(edgeScroll(890, 100, 900));
    expect(edgeScroll(1200, 100, 900)).toBe(edgeScroll(1000, 100, 900));
    expect(edgeScroll(90, 100, 900)).toBeLessThan(0);
  });
});

describe('the part of a zoomed page to draw sharply', () => {
  const view = { left: 0, top: 0, right: 1000, bottom: 800 };
  const page = { left: -500, top: -2000, right: 2500, bottom: 2000 };

  it('is what is in view with some room around it, never past the page', () => {
    const part = partInView(page, view, null);
    expect(part?.x).toBeCloseTo(350 / 3000, 6);
    expect(part?.width).toBeCloseTo(1300 / 3000, 6);
    expect(part?.y).toBeCloseTo(1880 / 4000, 6);
    expect(part?.height).toBeCloseTo(1040 / 4000, 6);
    expect(partInView({ ...page, top: 100 }, view, null)?.y).toBe(0);
  });

  it('is nothing out of view, or while what was drawn still covers it', () => {
    expect(partInView({ ...page, top: 900, bottom: 4900 }, view, null)).toBeNull();
    const part = partInView(page, view, null);
    const scrolled = { ...page, top: page.top - 100, bottom: page.bottom - 100 };
    expect(partInView(scrolled, view, part)).toBeNull();
    const further = { ...page, top: page.top - 200, bottom: page.bottom - 200 };
    expect(partInView(further, view, part)).not.toBeNull();
  });
});
