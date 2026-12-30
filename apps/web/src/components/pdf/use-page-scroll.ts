import type { NormalizedBBox } from '@fairuz/contracts';
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  currentPage,
  type HeldPoint,
  holdPoint,
  layOutPages,
  type PageColumn,
  type PageRange,
  pageStart,
  scrollHolding,
  scrollTopFor,
  usualWidth,
  visiblePages,
  wheelZoom,
} from '../../lib/page-layout.ts';
import type { PdfPageSize } from '../../lib/pdfium-browser.ts';
import { keepSpot, takeSpot } from '../../lib/reader-spots.ts';
import type { Zoom } from './reader-toolbar.tsx';

/** CSS pixels per PDF point at 100%: the page at its printed size. */
const FULL_SIZE = 96 / 72;
/** Fitting the width stops here, in CSS pixels: longer lines are harder to follow, not easier. */
const FIT_MAX_WIDTH = 940;
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.15;
/** Pages flown past faster than this are not worth a history update each. */
const REPORT_DELAY_MS = 150;

/** Where each PDF was left in this window, so going to another tab and back loses nothing. */
const places = new Map<string, { page: number; top: number; zoom: Zoom }>();

interface PageScrollOptions {
  resourceId: string;
  sizes: PdfPageSize[] | null;
  padding: number;
  /** The page the URL or the tab names. */
  pageNum: number;
  onPageChange: (page: number, options?: { replace?: boolean }) => void;
}

export interface PageScroll {
  viewport: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  /** The learner moved the view, rather than the reader. */
  onUserScroll: () => void;
  /** Whether the view is where the learner moved it, and not where a jump put it. */
  isByHand: () => boolean;
  /** Turning to the next page is moving it by hand as well. */
  turnToPage: (page: number) => void;
  column: PageColumn;
  page: number;
  /** `null` until the pages are laid out. */
  visible: PageRange | null;
  goToPage: (page: number, options?: { replace?: boolean }) => void;
  /** Goes to a spot on a page, a share of its height from the top. */
  goToSpot: (page: number, spot: number) => void;
  /** Where the view is, measured from the page being read: below 0 when a little above it. */
  spot: () => { page: number; spot: number };
  /**
   * Scrolls part of a page into view, no further than needed. With `history`, that page becomes
   * the one being read.
   */
  reveal: (page: number, area: NormalizedBBox, history?: { replace?: boolean }) => void;
  zoom: Zoom;
  zoomTo: (zoom: Zoom) => void;
  zoomStep: (direction: 1 | -1) => void;
}

/**
 * The reader's column of pages: where it is scrolled, which page is being read, and zoom.
 *
 * `pageNum` works both ways. Scrolling reports the page being read, and a page that did not come
 * from here (a citation, Back, the tutor) scrolls to that page.
 */
export function usePageScroll({
  resourceId,
  sizes,
  padding,
  pageNum,
  onPageChange,
}: PageScrollOptions): PageScroll {
  const viewport = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<Zoom>(() => places.get(resourceId)?.zoom ?? 'fit');
  const [page, setPage] = useState(pageNum);
  const [visible, setVisible] = useState<PageRange | null>(null);

  const fitWidth = Math.max(120, Math.min(FIT_MAX_WIDTH, view.width - padding * 2));
  const usual = useMemo(() => usualWidth(sizes ?? []), [sizes]);
  const scale = zoom === 'fit' ? fitWidth / usual : zoom * FULL_SIZE;
  const column = useMemo(
    () =>
      layOutPages(
        view.width > 0 ? (sizes ?? []) : [],
        scale,
        padding,
        view.width,
        zoom === 'fit' ? fitWidth : undefined,
      ),
    [sizes, scale, padding, view.width, zoom, fitWidth],
  );
  const latest = useRef(column);
  const laidOut = column.pages.length > 0;

  // Before anything is drawn, so that the pages are there with the reader when the PDF is open already.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => setView({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  /** Set while the view is where the reader put it: that page is the one meant, all along. */
  const meant = useRef<number | null>(pageNum);
  /** Where a smooth scroll is heading, so that a second one starts from there. */
  const heading = useRef<number | null>(null);
  const held = useRef<HeldPoint & { atTop: boolean }>({
    index: 0,
    part: { x: 0.5, y: 0 },
    at: { x: 0, y: 0 },
    atTop: true,
  });
  const started = useRef(false);
  /** A page asked for while the PDF is being loaded again, to go to once its pages are back. */
  const asked = useRef<number | null>(null);

  /**
   * Keeps a point of the view in place through the next layout; `x` from its middle by default. On
   * the way somewhere it is the point the view is going to.
   */
  const hold = useCallback((y: number, x?: number) => {
    const el = viewport.current;
    if (!el) return;
    const top = heading.current ?? el.scrollTop;
    held.current = {
      ...holdPoint(latest.current, { x: el.scrollLeft, y: top }, { x: x ?? el.clientWidth / 2, y }),
      atTop: top === 0 && y === 0,
    };
  }, []);

  // Reporting. What was sent comes back as `pageNum` later; only other pages are news.
  const sent = useRef<number[]>([]);
  const known = useRef(pageNum);
  const report = useRef(onPageChange);
  report.current = onPageChange;
  const timer = useRef(0);
  const send = useCallback((next: number, options: { replace?: boolean }) => {
    window.clearTimeout(timer.current);
    if (next === known.current) return;
    known.current = next;
    sent.current.push(next);
    report.current(next, options);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const look = useCallback(() => {
    const el = viewport.current;
    const { pages } = latest.current;
    if (!el || pages.length === 0) return;
    const next = meant.current ?? currentPage(latest.current, el.scrollTop, el.clientHeight);
    const range = visiblePages(latest.current, el.scrollTop, el.clientHeight);
    setPage(next);
    setVisible((prev) =>
      prev && prev.first === range.first && prev.last === range.last ? prev : range,
    );
    const top = (el.scrollTop - (pages[next - 1]?.top ?? 0)) / (pages[next - 1]?.height ?? 1);
    places.set(resourceId, { page: next, top, zoom });
    keepSpot(resourceId, next, top);
    window.clearTimeout(timer.current);
    if (meant.current === null) {
      timer.current = window.setTimeout(() => send(next, { replace: true }), REPORT_DELAY_MS);
    }
  }, [resourceId, zoom, send]);

  const onScroll = useCallback(() => {
    // The PDF is being loaded again: the empty column went to the top, not the learner.
    if (latest.current.pages.length === 0) return;
    const el = viewport.current;
    if (el && heading.current !== null && Math.abs(el.scrollTop - heading.current) < 2) {
      heading.current = null;
    }
    hold(0);
    look();
  }, [hold, look]);

  const byHand = useRef(false);
  const onUserScroll = useCallback(() => {
    byHand.current = true;
    meant.current = null;
    heading.current = null;
  }, []);

  const scrollTo = useCallback(
    (top: number) => {
      const el = viewport.current;
      if (!el) return;
      byHand.current = false;
      const to = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // Gliding over many pages only blurs past them; go straight there.
      const far = Math.abs(to - el.scrollTop) > el.clientHeight * 2;
      heading.current = Math.abs(to - el.scrollTop) < 2 ? null : to;
      // The layout can change before it is there, as when the file opens beside a chat.
      hold(0);
      el.scrollTo({ top: to, behavior: still || far ? 'auto' : 'smooth' });
    },
    [hold],
  );

  const show = useCallback(
    (next: number, spot: number | null = null) => {
      const last = latest.current.pages.length;
      if (last === 0) {
        asked.current = next;
        setPage(next);
        return;
      }
      const target = Math.min(last, next);
      meant.current = target;
      // Past the end: say which page it is instead.
      send(target, { replace: true });
      const placed = latest.current.pages[target - 1];
      scrollTo(
        spot !== null && placed
          ? placed.top + spot * placed.height
          : pageStart(latest.current, target),
      );
      look();
    },
    [send, scrollTo, look],
  );

  const goToPage = useCallback(
    (next: number, options: { replace?: boolean } = {}) => {
      const last = latest.current.pages.length;
      const target = Math.max(1, last > 0 ? Math.min(last, next) : next);
      send(target, options);
      show(target);
    },
    [send, show],
  );

  const turnToPage = useCallback(
    (next: number) => {
      goToPage(next, { replace: true });
      byHand.current = true;
    },
    [goToPage],
  );

  const goToSpot = useCallback(
    (target: number, spot: number) => {
      const placed = latest.current.pages[target - 1];
      if (!placed) return;
      send(target, {});
      meant.current = target;
      scrollTo(placed.top + spot * placed.height);
      look();
    },
    [send, scrollTo, look],
  );

  const spot = useCallback(() => {
    const el = viewport.current;
    const reading =
      meant.current ??
      (el ? currentPage(latest.current, el.scrollTop, el.clientHeight) : known.current);
    const placed = latest.current.pages[reading - 1];
    return {
      page: reading,
      spot: el && placed ? (el.scrollTop - placed.top) / placed.height : 0,
    };
  }, []);

  const reveal = useCallback(
    (target: number, area: NormalizedBBox, history?: { replace?: boolean }) => {
      const el = viewport.current;
      const placed = latest.current.pages[target - 1];
      if (!el || !placed) return;
      if (history) send(target, history);
      const from = heading.current ?? el.scrollTop;
      const to = scrollTopFor(latest.current, target, area, from, el.clientHeight);
      // A page nobody went to is only being read if that is where the view ends up.
      meant.current = target === known.current ? target : null;
      if (to !== from) scrollTo(to);
      // Zoomed in, it can also be off to one side.
      const left = placed.left + area.x * placed.width;
      if (
        left < el.scrollLeft ||
        left + area.width * placed.width > el.scrollLeft + el.clientWidth
      ) {
        el.scrollLeft = left + (area.width * placed.width - el.clientWidth) / 2;
      }
      look();
    },
    [send, scrollTo, look],
  );

  // First layout: go to the page asked for, or back to where this PDF was left. Later ones (zoom,
  // a pane opening or closing, the same PDF loaded again) keep the same line of text where it was.
  useLayoutEffect(() => {
    const el = viewport.current;
    latest.current = column;
    if (!el || column.pages.length === 0) return;
    heading.current = null;
    const last = column.pages.length;
    if (!started.current) {
      const target = Math.min(last, known.current);
      const left = places.get(resourceId);
      const placed = column.pages[target - 1];
      const spot = takeSpot(resourceId, target) ?? (left?.page === target ? left.top : null);
      meant.current = target;
      el.scrollTop =
        spot !== null && placed ? placed.top + spot * placed.height : pageStart(column, target);
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    } else if (asked.current !== null) {
      meant.current = Math.min(last, asked.current);
      el.scrollTop = pageStart(column, meant.current);
    } else {
      if (meant.current !== null) meant.current = Math.min(last, meant.current);
      const to = scrollHolding(column, held.current);
      // At the very top, stay there: the space above the first page does not grow with it.
      el.scrollTop = held.current.atTop ? 0 : to.y;
      el.scrollLeft = to.x;
    }
    if (!started.current || asked.current !== null) hold(0);
    if (meant.current !== null) send(meant.current, { replace: true });
    started.current = true;
    asked.current = null;
    look();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `look` changes with the zoom, which is in `column`
  }, [column, view.height]);

  useEffect(() => {
    const echo = sent.current.indexOf(pageNum);
    if (echo >= 0) {
      sent.current.splice(0, echo + 1);
      return;
    }
    if (pageNum === known.current) return;
    sent.current = [];
    known.current = pageNum;
    window.clearTimeout(timer.current);
    show(pageNum, takeSpot(resourceId, pageNum));
  }, [pageNum, resourceId, show]);

  // Ahead of `scale` while several steps of a pinch wait for one drawing.
  const scaleNow = useRef(scale);
  scaleNow.current = scale;
  const zoomTo = useCallback(
    (next: Zoom, at?: { x: number; y: number }) => {
      hold(at?.y ?? (viewport.current?.clientHeight ?? 0) / 2, at?.x);
      if (next === 'fit') {
        setZoom(next);
        return;
      }
      const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next));
      scaleNow.current = zoom * FULL_SIZE;
      setZoom(zoom);
    },
    [hold],
  );
  const zoomBy = useCallback(
    (factor: number, at?: { x: number; y: number }) =>
      zoomTo((scaleNow.current / FULL_SIZE) * factor, at),
    [zoomTo],
  );
  const zoomStep = useCallback(
    (direction: 1 | -1) => zoomBy(direction === 1 ? ZOOM_STEP : 1 / ZOOM_STEP),
    [zoomBy],
  );

  // Ctrl+wheel and trackpad pinch, around the pointer, and two fingers on a screen. React's
  // listeners for these are passive, so they could not stop the whole window from zooming.
  useEffect(() => {
    const el = viewport.current;
    if (!el || !laidOut) return;
    const inView = (x: number, y: number) => {
      const rect = el.getBoundingClientRect();
      return { x: x - rect.left, y: y - rect.top };
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(wheelZoom(e.deltaY), inView(e.clientX, e.clientY));
    };
    let apart = 0;
    const onTouch = (e: TouchEvent) => {
      const [a, b] = e.touches;
      if (e.touches.length !== 2 || !a || !b) {
        apart = 0;
        return;
      }
      const now = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      // Not once the browser has begun to scroll with them.
      if (e.type === 'touchmove' && apart > 0 && now > 0 && e.cancelable) {
        e.preventDefault();
        zoomBy(now / apart, inView((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2));
      }
      apart = now;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
      el.addEventListener(type, onTouch, { passive: false });
    }
    return () => {
      el.removeEventListener('wheel', onWheel);
      for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
        el.removeEventListener(type, onTouch);
      }
    };
  }, [zoomBy, laidOut]);

  return {
    viewport,
    onScroll,
    onUserScroll,
    isByHand: useCallback(() => byHand.current, []),
    turnToPage,
    column,
    page,
    visible,
    goToPage,
    goToSpot,
    spot,
    reveal,
    zoom,
    zoomTo,
    zoomStep,
  };
}
