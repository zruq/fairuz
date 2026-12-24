import type { NormalizedBBox } from '@fairuz/contracts';
import { scrollToShow } from './scroll-to-show.ts';

/** Where a page sits in the reader's column of pages, in CSS pixels. */
export interface PlacedPage {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface PageColumn {
  pages: PlacedPage[];
  width: number;
  height: number;
}

/** Pages by number, both ends included. */
export interface PageRange {
  first: number;
  last: number;
}

export const PAGE_GAP = 14;
/** The page crossing this height of the view is the one being read. */
const READING_LINE = 0.35;

/**
 * The width most pages have. Fitting the widest one instead would shrink a whole book to a third
 * for one fold-out map.
 */
export function usualWidth(sizes: ReadonlyArray<{ width: number }>): number {
  const counts = new Map<number, number>();
  let usual = 1;
  let most = 0;
  for (const { width } of sizes) {
    const count = (counts.get(Math.round(width)) ?? 0) + 1;
    counts.set(Math.round(width), count);
    if (count > most) {
      most = count;
      usual = width;
    }
  }
  return usual;
}

/**
 * One page under the other, centred, at `scale` CSS pixels per PDF point. A page that would be
 * wider than `maxWidth` is made smaller, on its own.
 */
export function layOutPages(
  sizes: ReadonlyArray<{ width: number; height: number }>,
  scale: number,
  padding: number,
  viewWidth: number,
  maxWidth = Infinity,
): PageColumn {
  const scaleOf = (size: { width: number }) => Math.min(scale, maxWidth / size.width);
  const widest = sizes.reduce((max, size) => Math.max(max, size.width * scaleOf(size)), 0);
  const width = Math.max(viewWidth, widest + padding * 2);
  let top = padding;
  const pages = sizes.map((size) => {
    const page = {
      top,
      left: (width - size.width * scaleOf(size)) / 2,
      width: size.width * scaleOf(size),
      height: size.height * scaleOf(size),
    };
    top += page.height + PAGE_GAP;
    return page;
  });
  return { pages, width, height: pages.length > 0 ? top - PAGE_GAP + padding : 0 };
}

/** Index of the last page that starts at or above `y`; a long book is searched in a few steps. */
function indexAt(pages: readonly PlacedPage[], y: number): number {
  let low = 0;
  let high = pages.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((pages[middle]?.top ?? Infinity) <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The pages at least partly on screen. */
export function visiblePages(column: PageColumn, scrollTop: number, viewHeight: number): PageRange {
  const { pages } = column;
  const from = indexAt(pages, scrollTop);
  const page = pages[from];
  const passed = page !== undefined && page.top + page.height <= scrollTop;
  const last = indexAt(pages, scrollTop + viewHeight - 1);
  return { first: Math.min(from + (passed ? 1 : 0), last) + 1, last: last + 1 };
}

/** The page being read. The last page counts once its end is reached, however short it is. */
export function currentPage(column: PageColumn, scrollTop: number, viewHeight: number): number {
  if (scrollTop > 0 && scrollTop + viewHeight >= column.height - 2) return column.pages.length;
  return indexAt(column.pages, scrollTop + viewHeight * READING_LINE) + 1;
}

/** Where to scroll so that a page starts at the top of the view. */
export function pageStart(column: PageColumn, page: number): number {
  const placed = column.pages[page - 1];
  return !placed || page === 1 ? 0 : placed.top - PAGE_GAP / 2;
}

/**
 * Where to scroll so that part of a page is in view, moving no further than needed from
 * `scrollTop`. Never above the page's own start, so the page named is the page shown.
 */
export function scrollTopFor(
  column: PageColumn,
  page: number,
  area: NormalizedBBox,
  scrollTop: number,
  viewHeight: number,
): number {
  const placed = column.pages[page - 1];
  if (!placed) return scrollTop;
  const by = scrollToShow(
    { start: placed.top + area.y * placed.height - scrollTop, size: area.height * placed.height },
    viewHeight,
  );
  return by === 0 ? scrollTop : Math.max(pageStart(column, page), scrollTop + by);
}

/** A point of the view, or how far it is scrolled, in CSS pixels. */
interface Spot {
  x: number;
  y: number;
}

/** A point of the document that stays put while the zoom or the width changes. */
export interface HeldPoint {
  index: number;
  /** Shares of the page's width and height; outside 0–1 in the space around pages. */
  part: Spot;
  /** Where the point is in the view. */
  at: Spot;
}

export function holdPoint(column: PageColumn, scroll: Spot, at: Spot): HeldPoint {
  const index = indexAt(column.pages, scroll.y + at.y);
  const page = column.pages[index];
  return {
    index,
    part: page
      ? {
          x: (scroll.x + at.x - page.left) / page.width,
          y: (scroll.y + at.y - page.top) / page.height,
        }
      : { x: 0.5, y: 0 },
    at,
  };
}

export function scrollHolding(column: PageColumn, held: HeldPoint): Spot {
  const page = column.pages[held.index];
  // The PDF was replaced by a shorter one.
  if (!page) return { x: 0, y: pageStart(column, column.pages.length) };
  return {
    x: Math.max(0, page.left + held.part.x * page.width - held.at.x),
    y: Math.max(0, page.top + held.part.y * page.height - held.at.y),
  };
}

/**
 * How much one wheel event with Ctrl zooms. Chromium sends a trackpad pinch this way, with 100
 * times the logarithm of its size; a notch of a mouse wheel is far more than that, and counts as
 * one step.
 */
export function wheelZoom(deltaY: number): number {
  return Math.exp(-Math.max(-14, Math.min(14, deltaY)) / 100);
}

/** A drag scrolls the view from this close to its edge, in CSS pixels... */
const EDGE = 16;
/** ...and fastest once this much further out. */
const EDGE_RAMP = 48;
const EDGE_SPEED = 18;

/** How far a drag at `at` scrolls the view in one frame. */
export function edgeScroll(at: number, start: number, end: number): number {
  const speed = (into: number) => Math.ceil(EDGE_SPEED * Math.min(1, into / EDGE_RAMP));
  if (at < start + EDGE) return -speed(start + EDGE - at);
  if (at > end - EDGE) return speed(at - end + EDGE);
  return 0;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Drawn around the part in view, as a share of the view, so that a short scroll needs no more. */
const AROUND = 0.15;

/**
 * The part of a page to draw for what is in view, as shares of its size. `null` when the page is
 * out of view, or when `drawn` already covers it.
 */
export function partInView(
  page: Box,
  view: Box,
  drawn: NormalizedBBox | null,
): NormalizedBBox | null {
  const width = page.right - page.left;
  const height = page.bottom - page.top;
  const within = (value: number) => Math.max(0, Math.min(1, value));
  const part = (more: number): NormalizedBBox => {
    const dx = (view.right - view.left) * more;
    const dy = (view.bottom - view.top) * more;
    const x = within((view.left - dx - page.left) / width);
    const y = within((view.top - dy - page.top) / height);
    return {
      x,
      y,
      width: within((view.right + dx - page.left) / width) - x,
      height: within((view.bottom + dy - page.top) / height) - y,
    };
  };
  const seen = part(0);
  if (!(seen.width > 0 && seen.height > 0)) return null;
  const covered =
    drawn !== null &&
    drawn.x <= seen.x + 1e-6 &&
    drawn.y <= seen.y + 1e-6 &&
    drawn.x + drawn.width >= seen.x + seen.width - 1e-6 &&
    drawn.y + drawn.height >= seen.y + seen.height - 1e-6;
  return covered ? null : part(AROUND);
}
