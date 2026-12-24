import { foldQuery, type NormalizedBBox } from '@fairuz/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  boxesOfMatch,
  findIn,
  indexPage,
  type Match,
  type PageIndex,
} from '../../lib/page-search.ts';
import type { FoundText } from './find-bar.tsx';
import type { PdfTextBox } from '../../lib/pdfium-browser.ts';
import type { OpenPdf } from './use-pdf-document.ts';

/** Typing settles for this long before the search starts. */
const TYPING_MS = 120;
/** Reading a long PDF for the first time takes seconds: hand the window back this often. */
const SLICE_MS = 12;
/** How often the count is brought up to date meanwhile. The first match shows at once. */
const REPORT_MS = 200;

/** Matches on a page, and the text they were found in: it can get another one. */
interface FoundOnPage {
  matches: readonly Match[];
  words: readonly PdfTextBox[];
  index: PageIndex;
}

/** Boxes of a page's matches, worked out once for each search. */
const placedMatches = new WeakMap<FoundOnPage, NormalizedBBox[][]>();

interface SearchablePage {
  words: readonly PdfTextBox[];
  index: PageIndex;
}

/** Each PDF's pages as they are searched, kept while it is open or until their text changes. */
const searchable = new WeakMap<OpenPdf, Map<string, SearchablePage>>();

function pageOf(pdf: OpenPdf, page: number): SearchablePage {
  let pages = searchable.get(pdf);
  if (!pages) searchable.set(pdf, (pages = new Map()));
  const key = `${page}${pdf.isSeen(page) ? ' seen' : ''}`;
  let known = pages.get(key);
  if (!known) {
    const { words } = pdf.read(page);
    pages.set(key, (known = { words, index: indexPage(words) }));
  }
  return known;
}

function findOn(pdf: OpenPdf, page: number, needle: string): FoundOnPage | null {
  const { words, index } = pageOf(pdf, page);
  const matches = findIn(index, needle);
  return matches.length > 0 ? { matches, words, index } : null;
}

/** The first page with a match from where the learner is, or from the other end. */
export function nearestPage(
  /** In order, and at least one. */
  pages: readonly number[],
  from: number,
  direction: 1 | -1,
): number {
  const next =
    direction === 1 ? pages.find((page) => page >= from) : pages.findLast((page) => page <= from);
  return next ?? pages.at(direction === 1 ? 0 : -1) ?? from;
}

/** What was found, with the pages looked at again that got another text since. */
export function foundAgain(
  before: ReadonlyMap<number, FoundOnPage>,
  changed: readonly number[],
  find: (page: number) => FoundOnPage | null,
): Map<number, FoundOnPage> {
  const pages = new Map(before);
  for (const page of changed) {
    const found = find(page);
    if (found) pages.set(page, found);
    else pages.delete(page);
  }
  return pages;
}

interface Found {
  needle: string;
  /** Matches of each page that has any. */
  pages: ReadonlyMap<number, FoundOnPage>;
  /** Every page has been searched. */
  done: boolean;
  /** Some page so far has text; a scan has none. */
  hasText: boolean;
}

const NOTHING: Found = { needle: '', pages: new Map(), done: true, hasText: true };
const NO_MATCHES: PageMatches = { boxes: [], current: -1 };

/** One entry per match on a page, each with one box per line. */
export interface PageMatches {
  boxes: readonly (readonly NormalizedBBox[])[];
  /** Which of them is the one being shown, or -1. */
  current: number;
}

export interface PdfSearch extends FoundText {
  on: (page: number) => PageMatches;
}

/**
 * Finds text in the whole PDF, from the page being read onwards and then from the start, so that
 * the nearest match shows first and at once.
 */
export function usePdfSearch({
  pdf,
  newText,
  query,
  startPage,
  onShow,
}: {
  pdf: OpenPdf | null;
  /** The pages that just got a text of their own from their picture; new each time. */
  newText: readonly number[];
  /** Empty when the learner is not searching. */
  query: string;
  /** Where to look first: the page the learner was reading, not the one a match led to. */
  startPage: () => number;
  /** `stepped`: the learner asked for this match, rather than typed something that finds it. */
  onShow: (page: number, boxes: NormalizedBBox[], stepped: boolean) => void;
}): PdfSearch {
  const needle = useMemo(() => foldQuery(query), [query]);
  const [found, setFound] = useState<Found>(NOTHING);
  const [at, setAt] = useState<{ page: number; index: number; stepped: boolean } | null>(null);
  const latest = useRef({ startPage, onShow });
  latest.current = { startPage, onShow };

  useEffect(() => {
    setAt(null);
    if (!pdf || !needle) {
      setFound(NOTHING);
      return;
    }
    setFound({ ...NOTHING, needle, done: false });
    let cancelled = false;
    const search = async () => {
      const count = pdf.sizes.length;
      const start = Math.min(latest.current.startPage(), count) - 1;
      const pages = new Map<number, FoundOnPage>();
      let hasText = false;
      let shown = false;
      let started = performance.now();
      let reported = 0;
      for (let i = 0; i < count; i++) {
        const number = ((start + i) % count) + 1;
        hasText ||= pageOf(pdf, number).index.text.length > 0;
        const onPage = findOn(pdf, number, needle);
        if (onPage) {
          if (pages.size === 0) setAt({ page: number, index: 0, stepped: false });
          pages.set(number, onPage);
        }
        if (performance.now() - started < SLICE_MS) continue;
        if (started - reported > REPORT_MS || (pages.size > 0 && !shown)) {
          reported = performance.now();
          shown = pages.size > 0;
          setFound({ needle, pages: new Map(pages), done: false, hasText: true });
        }
        await new Promise((resolve) => window.setTimeout(resolve));
        if (cancelled) return;
        started = performance.now();
      }
      setFound({ needle, pages, done: true, hasText });
    };
    const timer = window.setTimeout(() => void search(), TYPING_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pdf, needle]);

  // Pages get their text while the learner searches. The match they are at stays where it is.
  const waiting = useRef<Set<number>>(new Set());
  const taken = useRef(newText);
  useEffect(() => {
    if (taken.current !== newText) for (const page of newText) waiting.current.add(page);
    taken.current = newText;
    if (!pdf || !needle || found.needle !== needle) {
      waiting.current.clear();
      return;
    }
    if (!found.done || waiting.current.size === 0) return;
    const changed = [...waiting.current];
    waiting.current.clear();
    const pages = foundAgain(found.pages, changed, (page) => findOn(pdf, page, needle));
    setFound({ ...found, pages, hasText: true });
    // The learner may have read on since: only they go to what was found later.
    if (at && at.index >= (pages.get(at.page)?.matches.length ?? 0)) setAt(null);
  }, [pdf, needle, newText, found, at]);

  const matchesOn = (number: number) => found.pages.get(number)?.matches ?? [];
  const boxesOn = (number: number): NormalizedBBox[][] => {
    const onPage = found.pages.get(number);
    if (!onPage) return [];
    let boxes = placedMatches.get(onPage);
    if (!boxes) {
      const { matches, words, index } = onPage;
      boxes = matches.map((match) => boxesOfMatch(words, index, match));
      placedMatches.set(onPage, boxes);
    }
    return boxes;
  };

  // Bring the current match into view.
  useEffect(() => {
    const boxes = at && boxesOn(at.page)[at.index];
    if (boxes) latest.current.onShow(at.page, boxes, at.stepped);
    // Once per match: the list also changes as more pages are searched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, found.pages.has(at?.page ?? 0)]);

  const numbers = useMemo(() => [...found.pages.keys()].sort((a, b) => a - b), [found.pages]);
  const total = numbers.reduce((sum, number) => sum + matchesOn(number).length, 0);
  const position =
    at && found.pages.has(at.page)
      ? numbers
          .filter((number) => number < at.page)
          .reduce((sum, number) => sum + matchesOn(number).length, at.index + 1)
      : 0;

  return {
    active: needle !== '',
    total,
    position,
    done: found.done && found.needle === needle,
    hasText: found.hasText,
    step(direction) {
      if (total === 0) return;
      if (!at) {
        const page = nearestPage(numbers, latest.current.startPage(), direction);
        const last = matchesOn(page).length - 1;
        setAt({ page, index: direction === 1 ? 0 : last, stepped: true });
        return;
      }
      const index = at.index + direction;
      if (index >= 0 && index < matchesOn(at.page).length) {
        setAt({ page: at.page, index, stepped: true });
        return;
      }
      const place = numbers.indexOf(at.page) + direction;
      const next = numbers[(place + numbers.length) % numbers.length] ?? at.page;
      const last = matchesOn(next).length - 1;
      setAt({ page: next, index: direction === 1 ? 0 : last, stepped: true });
    },
    on(number) {
      const boxes = boxesOn(number);
      if (boxes.length === 0) return NO_MATCHES;
      return { boxes, current: at?.page === number ? at.index : -1 };
    },
  };
}
