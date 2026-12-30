import {
  compareStarts,
  pageOfPlace,
  type ReadingText,
  type TextPlace,
  type TextStart,
} from '@fairuz/contracts';
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PageRange } from '../../lib/page-layout.ts';
import { keepPlace, takePlace } from '../../lib/reader-spots.ts';
import type { Picture, TextIndex } from '../../lib/text-index.ts';
import { sheetAt } from '../../lib/tables.ts';
import { layOutParts, partAt, partsNear, type TextColumn } from '../../lib/text-layout.ts';
import { PAGE_GAP } from './text-frame.tsx';

/** A part that is on the screen, or near it. */
export interface OpenPart {
  part: number;
  document: Document;
  index: TextIndex;
  /**
   * How much larger it is shown than it is laid out: 1, but for a page of a fixed size and a
   * chapter that keeps its lines.
   */
  scale: number;
  /** Where such a chapter lies in the view, and how wide it is shown. Null for as wide as that. */
  left: number;
  width: number | null;
}

/** Where the view is: a place in the text, and how far below the top of the view it is. */
export interface HeldPlace extends TextStart {
  offset: number;
}

/** The parts that can be seen, and the one in the middle of the view. */
export interface SeenParts {
  first: number;
  middle: number;
  last: number;
  /** The view is as far down as it goes: what is low in it now gets no higher. */
  isEnd: boolean;
}

/** The first line on the screen, and the page being read, which can begin a little below it. */
export interface LeftPlace extends TextStart {
  page: number;
}

/** Screens of text kept ready above and below. */
const SCREENS_AHEAD = 1.5;
/** How far down the line is that counts as being read, in CSS pixels. */
const READING_LINE = 72;
/** Room above a place that a link or a page number leads to. */
const ABOVE_TARGET = 24;
/** Room below what is shown, for the bar beside it. */
const BELOW_TARGET = 80;
/** Room at each side of a passage in a wide table. */
const BESIDE_TARGET = 56;
/** How much of the view a press of PageDown or Space moves on, and for how long it moves. */
const SCREENFUL = 0.875;
const GLIDE_MS = 160;
/** Parts passed faster than this are not worth a history update each. */
const REPORT_DELAY_MS = 150;

interface TextColumnOptions {
  resourceId: string;
  text: ReadingText;
  /** Where the learner stopped the last time, if that is known. */
  left: LeftPlace | null;
  /** The page the URL or the tab names. */
  pageNum: number;
  onPageChange: (page: number, options?: { replace?: boolean }) => void;
  /** What the size of the text depends on, besides the width of the view. */
  look: unknown;
  /** Height of a character, on average, before any part has been measured. */
  usual: number;
  /** How wide a page of a fixed size is shown, in a view of this width. */
  pageWidthIn: (view: number) => number;
  /** How much of the top of the view is covered when a place is there. */
  coveredAbove: (place: TextStart) => number;
  onMove: (place: LeftPlace) => void;
}

export interface TextColumnView {
  viewport: RefObject<HTMLDivElement | null>;
  column: TextColumn;
  /** The parts to have in place. */
  near: { first: number; last: number };
  view: { width: number; height: number };
  onScroll: () => void;
  /** The learner moved the view, rather than the reader. */
  onUserScroll: () => void;
  /** Whether the view is where the learner moved it, and not where a jump put it. */
  isByHand: () => boolean;
  /** Turning to the next page is moving it by hand as well. */
  turnToPage: (page: number) => void;
  /** A part is ready, or gone. */
  attach: (part: number, open: OpenPart | null) => void;
  /** The height of a part's text, whenever it changes. */
  measure: (part: number, height: number) => void;
  /** Of the parts near the screen, those that are there. */
  openParts: ReadonlyMap<number, OpenPart>;
  /** The page being read, and the place. */
  page: number;
  reading: TextStart;
  seen: SeenParts;
  pageOf: (place: TextStart) => number;
  visible: PageRange | null;
  /** Where the view is, to come back to. */
  spot: () => HeldPlace & { page: number };
  goToSpot: (spot: HeldPlace) => void;
  goTo: (start: TextStart, options?: { replace?: boolean; offset?: number }) => void;
  goToPage: (page: number, options?: { replace?: boolean }) => void;
  /** Moves by a screen. */
  turn: (direction: 1 | -1) => void;
  goToEdge: (edge: 'start' | 'end') => void;
  /**
   * Scrolls a passage into view, no further than needed. With `history`, its page becomes the one
   * being read.
   */
  reveal: (place: TextPlace, history?: { replace?: boolean }) => void;
  /** Whether a place has reached the top of the view, or is above it. */
  isPast: (place: TextStart) => boolean | null;
}

/**
 * All parts of a text as one column that scrolls. Only those near the screen are there, and how
 * tall the others are is a guess, so what is kept is not a height but the place being read: it
 * stays where it is on the screen while text above it loads, grows, or changes its size.
 */
export function useTextColumn({
  resourceId,
  text,
  left,
  pageNum,
  onPageChange,
  look,
  usual,
  pageWidthIn,
  coveredAbove,
  onMove,
}: TextColumnOptions): TextColumnView {
  const viewport = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ width: 0, height: 0 });
  const measured = useRef(new Map<number, number>());
  /** Counts measurements. A column of an earlier count is about to be replaced. */
  const [version, setVersion] = useState(0);
  const newest = useRef(0);
  const openParts = useRef<ReadonlyMap<number, OpenPart>>(new Map());
  const [shownParts, setShownParts] = useState(openParts.current);
  const lengths = useMemo(() => text.parts.map((part) => part.length), [text]);

  const covered = useRef(coveredAbove);
  covered.current = coveredAbove;
  const roomAbove = useCallback(
    (place: TextStart): number => (place.at === 0 ? 0 : ABOVE_TARGET) + covered.current(place),
    [],
  );
  const pageOf = useCallback((place: TextStart) => pageOfPlace(text.pageStarts, place), [text]);
  const startOfPage = useCallback(
    (page: number): HeldPlace => {
      const place = text.pageStarts[page - 1] ?? { part: 0, at: 0, picture: 0 };
      return { ...place, offset: roomAbove(place) };
    },
    [roomAbove, text],
  );
  /** Where the learner was on a page they come back to. */
  const spotOnPage = useCallback(
    (page: number): HeldPlace | null => {
      const place = takePlace(resourceId, page);
      return place && lengths[place.part] !== undefined ? place : null;
    },
    [lengths, resourceId],
  );
  const [start] = useState<HeldPlace>(() => {
    const spot = spotOnPage(pageNum);
    if (spot) return spot;
    if (left?.page !== pageNum || lengths[left.part] === undefined) return startOfPage(pageNum);
    const { part, at, picture } = left;
    return { part, at, picture, offset: 0 };
  });
  const [near, setNear] = useState({ first: start.part, last: start.part });

  // What the parts that are not there measured says nothing about another size of the text.
  const lookNow = useRef(look);
  const widthNow = useRef(view.width);
  if (lookNow.current !== look || widthNow.current !== view.width) {
    lookNow.current = look;
    widthNow.current = view.width;
    for (const part of measured.current.keys()) {
      if (!openParts.current.has(part)) measured.current.delete(part);
    }
  }
  /** The heights of pages of a fixed size are known before they are there. */
  const shownWidth = pageWidthIn(view.width);
  const fixed = useMemo(
    () => text.parts.map(({ page }) => page && (page.height * shownWidth) / page.width + PAGE_GAP),
    [text, shownWidth],
  );
  const column = useMemo(
    () => layOutParts({ lengths, measured: measured.current, usual, fixed }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `measured` changes with `version`
    [lengths, usual, version, look, view.width, fixed],
  );
  const latest = useRef(column);

  const held = useRef(start);
  /**
   * Of tables wider than the view: the passage whose columns have to be in sight, or the part whose
   * first ones. Until the learner moves the view themselves.
   */
  const aside = useRef<{ place: TextPlace } | { part: number } | null>({ part: start.part });
  /** How far to the side the reader put the view. Anywhere else, the learner did. */
  const expectedLeft = useRef(0);
  /** Where the reader put the view. Anywhere else, the learner did. */
  const expected = useRef<number | null>(null);
  /** The page that was asked for, while the view is where it was put. */
  const meant = useRef<number | null>(pageNum);
  const [page, setPage] = useState(pageNum);
  const [reading, setReading] = useState<TextStart>(start);
  const [visible, setVisible] = useState<PageRange | null>(null);
  const [seen, setSeen] = useState<SeenParts>({
    first: start.part,
    middle: start.part,
    last: start.part,
    isEnd: false,
  });

  /** How far down the column a place is. */
  const heightOf = useCallback(
    ({ part, at, picture }: TextStart): number => {
      const { tops } = latest.current;
      const top = tops[part] ?? 0;
      const open = openParts.current.get(part);
      const scale = open?.scale ?? 1;
      // Where the first picture of a part is, or a part begins, is the top of it.
      if (at === 0 && !picture) return top;
      const shown = open?.index.pictureAt({ picture });
      // A page can begin with a picture, and a place can be one.
      if (shown?.at === at) return top + shown.element.getBoundingClientRect().top * scale;
      const box = open?.index.rangeOf({ start: at, end: at + 1 })?.getBoundingClientRect();
      if (box) return top + box.top * scale;
      const height = (tops[part + 1] ?? top) - top;
      return top + (at / Math.max(1, lengths[part] ?? 1)) * height;
    },
    [lengths],
  );

  /** The place in the text at a height of the column. */
  const placeAt = useCallback(
    (y: number): TextStart => {
      const { tops } = latest.current;
      const part = partAt(latest.current, y);
      const within = y - (tops[part] ?? 0);
      const open = openParts.current.get(part);
      if (open) {
        const { document, index, scale } = open;
        const area = document.body.getBoundingClientRect();
        const line = within / scale;
        const point = document.caretPositionFromPoint(area.left + area.width / 2, line);
        const at = point ? index.placeOf(point.offsetNode, point.offset) : 0;
        // Pictures can follow each other without a letter between them, a page for each.
        const isAbove = ({ element }: Picture) => element.getBoundingClientRect().bottom <= line;
        const from = index.pictures.findIndex((picture) => picture.at === at);
        if (from < 0) return point ? { part, at } : { part, at, picture: 0 };
        const next = index.pictures.findIndex(
          (picture, i) => i >= from && (picture.at > at || !isAbove(picture)),
        );
        return { part, at, picture: next < 0 ? index.pictures.length : next };
      }
      const height = (tops[part + 1] ?? 0) - (tops[part] ?? 0);
      const share = height > 0 ? Math.max(0, Math.min(1, within / height)) : 0;
      return { part, at: Math.floor(share * (lengths[part] ?? 0)) };
    },
    [lengths],
  );

  // Reporting. What was sent comes back as `pageNum` later; only other pages are news.
  const known = useRef(pageNum);
  const sent = useRef<number[]>([]);
  const report = useRef({ onPageChange, onMove });
  report.current = { onPageChange, onMove };
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const send = useCallback((next: number, options: { replace?: boolean }) => {
    window.clearTimeout(timer.current);
    if (next === known.current) return;
    known.current = next;
    sent.current.push(next);
    report.current.onPageChange(next, options);
  }, []);

  /** Works out from where the view is what to have ready, and which page is being read. */
  const lookAround = useCallback(() => {
    const el = viewport.current;
    if (!el || el.clientHeight === 0) return;
    const { scrollTop, clientHeight } = el;
    const next = partsNear(latest.current, scrollTop, clientHeight, SCREENS_AHEAD);
    setNear((now) => (now.first === next.first && now.last === next.last ? now : next));
    const line = placeAt(scrollTop + READING_LINE);
    const reading = meant.current ?? pageOf(line);
    const range = {
      first: pageOf(placeAt(scrollTop)),
      last: pageOf(placeAt(scrollTop + clientHeight - 1)),
    };
    setPage(reading);
    setReading((now) => (compareStarts(now, line) === 0 ? now : line));
    setVisible((now) =>
      now && now.first === range.first && now.last === range.last ? now : range,
    );
    const parts: SeenParts = {
      first: partAt(latest.current, scrollTop),
      middle: partAt(latest.current, scrollTop + clientHeight / 2),
      last: partAt(latest.current, scrollTop + clientHeight - 1),
      isEnd: scrollTop + clientHeight >= el.scrollHeight - 2,
    };
    const sides = ['first', 'middle', 'last', 'isEnd'] as const;
    setSeen((now) => (sides.every((side) => now[side] === parts[side]) ? now : parts));
    keepPlace(resourceId, reading, held.current);
    const { part, at, picture } = held.current;
    report.current.onMove({ part, at, picture, page: reading });
    window.clearTimeout(timer.current);
    if (meant.current === null) {
      timer.current = window.setTimeout(() => send(reading, { replace: true }), REPORT_DELAY_MS);
    }
  }, [pageOf, placeAt, resourceId, send]);

  /** Of a table wider than the view, scrolls to the columns that are asked for. */
  const lookAside = useCallback(() => {
    const el = viewport.current;
    if (!el || !aside.current) return;
    let left = el.scrollLeft;
    if ('part' in aside.current) {
      left = sheetAt(text, aside.current.part)?.isRtl ? el.scrollWidth : 0;
    } else {
      const { place } = aside.current;
      const open = openParts.current.get(place.part);
      const box = open?.index.rangeOf(place)?.getClientRects()[0];
      if (!open || !box) return;
      const [from, to] = [box.left * open.scale, box.right * open.scale];
      if (from < left + BESIDE_TARGET) left = from - BESIDE_TARGET;
      else if (to > left + el.clientWidth - BESIDE_TARGET) {
        left = Math.min(from - BESIDE_TARGET, to - el.clientWidth + BESIDE_TARGET);
      }
    }
    if (Math.abs(left - el.scrollLeft) >= 1) el.scrollLeft = left;
    expectedLeft.current = el.scrollLeft;
  }, [text]);

  /** Puts the view where the held place is again. */
  const settle = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const top = heightOf(held.current) - held.current.offset;
    if (Math.abs(el.scrollTop - top) >= 1) el.scrollTop = top;
    expected.current = el.scrollTop;
    lookAside();
    lookAround();
  }, [heightOf, lookAround, lookAside]);

  /** A move that is under way, and how far it has to go. */
  const glide = useRef<{ frame: number; left: number } | null>(null);
  const stopGlide = useCallback(() => {
    if (glide.current) cancelAnimationFrame(glide.current.frame);
    glide.current = null;
  }, []);
  useEffect(() => stopGlide, [stopGlide]);

  const byHand = useRef(false);
  const onUserScroll = useCallback(() => {
    byHand.current = true;
    meant.current = null;
    expected.current = null;
    stopGlide();
  }, [stopGlide]);

  const onScroll = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    if (Math.abs(el.scrollLeft - expectedLeft.current) >= 2) aside.current = null;
    if (expected.current !== null && Math.abs(el.scrollTop - expected.current) < 2) return;
    // Nothing else is heard of the wheel over the text: it is in a frame.
    byHand.current = true;
    aside.current = null;
    meant.current = null;
    expected.current = null;
    const place = placeAt(el.scrollTop);
    held.current = { ...place, offset: heightOf(place) - el.scrollTop };
    lookAround();
  }, [heightOf, lookAround, placeAt]);

  // Not the browser's own way to move by a screen: that has a height as its goal, and stops short
  // when text above the view turns out taller than it seemed.
  const turn = useCallback(
    (direction: 1 | -1) => {
      const el = viewport.current;
      if (!el) return;
      const left = (glide.current?.left ?? 0) + direction * Math.round(el.clientHeight * SCREENFUL);
      onUserScroll();
      const ms = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : GLIDE_MS;
      const from = performance.now();
      let done = 0;
      const step = () => {
        const share = ms === 0 ? 1 : Math.min(1, (performance.now() - from) / ms);
        const next = Math.round(left * (1 - (1 - share) ** 3));
        el.scrollTop += next - done;
        done = next;
        onScroll();
        glide.current =
          share < 1 ? { frame: requestAnimationFrame(step), left: left - next } : null;
      };
      step();
    },
    [onScroll, onUserScroll],
  );

  useLayoutEffect(() => {
    // The parts have just measured themselves, at another size of the text say: with the heights
    // from before, the part being read would seem to be off the screen, and go.
    if (version !== newest.current) return;
    latest.current = column;
    settle();
  }, [column, version, view.height, settle]);

  const measure = useCallback((part: number, height: number) => {
    const next = Math.ceil(height);
    if (measured.current.get(part) === next) return;
    measured.current.set(part, next);
    newest.current += 1;
    setVersion(newest.current);
  }, []);
  // One that is there again has the height it had, and measures nothing new: what was held in it
  // was a guess until now.
  useLayoutEffect(() => {
    if (version === newest.current && latest.current === column) settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the parts change
  }, [shownParts]);
  // How far one can scroll to the side goes by the tables in sight, and those have just changed.
  useLayoutEffect(() => lookAside(), [seen.first, seen.last, view.width, lookAside]);
  const attach = useCallback((part: number, open: OpenPart | null) => {
    const next = new Map(openParts.current);
    if (open) next.set(part, open);
    else next.delete(part);
    openParts.current = next;
    setShownParts(next);
  }, []);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measureView = () => setView({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(measureView);
    observer.observe(el);
    measureView();
    return () => observer.disconnect();
  }, []);

  const put = useCallback(
    (place: HeldPlace, history?: { replace?: boolean }, asPage?: number, passage?: TextPlace) => {
      byHand.current = false;
      stopGlide();
      // On to another table, it is seen from its first column.
      const isOther = sheetAt(text, place.part) !== sheetAt(text, held.current.part);
      if (passage) aside.current = { place: passage };
      else if (isOther) aside.current = { part: place.part };
      held.current = place;
      const target = asPage ?? pageOf(place);
      meant.current = target;
      if (history) send(target, history);
      settle();
    },
    [pageOf, send, settle, stopGlide, text],
  );

  const goTo = useCallback<TextColumnView['goTo']>(
    ({ part, at, picture }, { offset, ...history } = {}) =>
      put({ part, at, picture, offset: offset ?? roomAbove({ part, at }) }, history),
    [put, roomAbove],
  );
  const goToPage = useCallback<TextColumnView['goToPage']>(
    (next, history = {}) => {
      const target = Math.max(1, Math.min(text.pageStarts.length, next));
      put(startOfPage(target), history, target);
    },
    [put, startOfPage, text],
  );
  const turnToPage = useCallback(
    (next: number) => {
      goToPage(next, { replace: true });
      byHand.current = true;
    },
    [goToPage],
  );
  const goToEdge = useCallback(
    (edge: 'start' | 'end') => {
      const last = lengths.length - 1;
      const length = lengths[last] ?? 0;
      const lastPage = text.pageStarts.at(-1);
      // The last letter, or the last picture where there is none after it.
      const hasLetters = length > (lastPage?.at ?? 0);
      const end = lastPage && !hasLetters ? lastPage : { part: last, at: Math.max(0, length - 1) };
      const isStart = edge === 'start';
      // At the end the view stops by itself, as far down as it goes.
      put(
        { ...(isStart ? { part: 0, at: 0 } : end), offset: 0 },
        { replace: true },
        isStart ? 1 : text.pageStarts.length,
      );
    },
    [lengths, put, text],
  );
  const goToSpot = useCallback((spot: HeldPlace) => put(spot, {}), [put]);
  const reveal = useCallback<TextColumnView['reveal']>(
    (passage, history) => {
      const el = viewport.current;
      if (!el) return;
      const { part, start: from, end, picture } = passage;
      const place = { part, at: from, picture };
      const top = heightOf(place);
      const open = openParts.current.get(part);
      const shown = open?.index.pictureAt({ picture });
      const height = shown && shown.element.getBoundingClientRect().height * open!.scale;
      const bottom =
        height === undefined ? heightOf({ part, at: Math.max(from, end - 1) }) : top + height;
      const { scrollTop, clientHeight } = el;
      const above = ABOVE_TARGET + covered.current(place);
      const [first, last] = [scrollTop + above, scrollTop + clientHeight - BELOW_TARGET];
      // A picture taller than the view is there when it fills it.
      const fits = top >= first && bottom <= last;
      const fills = height !== undefined && top <= first && bottom >= last;
      if (open && (fits || fills)) {
        aside.current = { place: passage };
        lookAside();
        if (history) send(pageOf(place), history);
        return;
      }
      const middle = (clientHeight - (height ?? 0)) / 2;
      const offset = Math.max(above, Math.min(middle, clientHeight * 0.3));
      put({ ...place, offset: Math.round(offset) }, history, undefined, passage);
    },
    [heightOf, lookAside, pageOf, put, send],
  );
  const isPast = useCallback<TextColumnView['isPast']>(
    (place) => {
      const el = viewport.current;
      return el ? heightOf(place) <= el.scrollTop + 1 : null;
    },
    [heightOf],
  );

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
    put(spotOnPage(pageNum) ?? startOfPage(pageNum), undefined, pageNum);
  }, [pageNum, put, spotOnPage, startOfPage]);

  return {
    viewport,
    column,
    near,
    view,
    onScroll,
    onUserScroll,
    isByHand: () => byHand.current,
    turnToPage,
    attach,
    measure,
    openParts: shownParts,
    page,
    reading,
    seen,
    pageOf,
    visible,
    spot: () => ({ ...held.current, page: meant.current ?? page }),
    goToSpot,
    goTo,
    goToPage,
    turn,
    goToEdge,
    reveal,
    isPast,
  };
}
