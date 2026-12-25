import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

/** Where each was left, for as long as the window is open: a tab that is not in front is taken down. */
const places = new Map<string, number>();

/** For so long what is in it can take to be as tall as it was. After that they stay where they are. */
const PATIENCE_MS = 3_000;

/** What somebody does before they are somewhere else, or see something else there. */
const ACTS = ['wheel', 'pointerdown', 'keydown'] as const;

interface KeptScroll {
  /** For the element that scrolls. Its first child is what gets taller and shorter. */
  ref: RefObject<HTMLDivElement | null>;
  /** What is in it goes for a moment, as when a view starts again. */
  gone: () => void;
  /** It is there again, or for the first time. */
  shown: () => void;
}

/**
 * The learner comes back to where they were in an item: when its tab is opened again, and when what
 * is in it was gone. That is told, not guessed: the browser then puts them at the top, and reports it
 * like scrolling of theirs, sometimes only once all of it is back.
 */
export function useKeptScroll(itemId: string): KeptScroll {
  const ref = useRef<HTMLDivElement>(null);
  const inside = useRef<Pick<KeptScroll, 'gone' | 'shown'> | null>(null);
  useLayoutEffect(() => {
    const { current: element } = ref;
    const page = element?.firstElementChild;
    if (!element || !page) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Until they are back where they were: where they stand meanwhile. Null when they are. */
    let waitsAt: number | 'gone' | null = null;
    const stayHere = () => {
      clearTimeout(timer);
      waitsAt = null;
      places.set(itemId, element.scrollTop);
    };
    const goBack = () => {
      const place = places.get(itemId) ?? 0;
      element.scrollTop = place;
      if (element.scrollTop >= place - 1) stayHere();
      else waitsAt = element.scrollTop;
    };
    const gone = () => {
      clearTimeout(timer);
      timer = setTimeout(stayHere, PATIENCE_MS);
      waitsAt = 'gone';
    };
    const shown = () => {
      if (waitsAt === 'gone') goBack();
    };
    const resized = () => {
      if (typeof waitsAt === 'number') goBack();
    };
    const scrolled = () => {
      if (waitsAt === 'gone') return;
      if (waitsAt === null || Math.abs(element.scrollTop - waitsAt) > 1) stayHere();
    };
    const act = () => {
      if (waitsAt !== 'gone') stayHere();
    };
    inside.current = { gone, shown };
    gone();
    goBack();
    const observer = new ResizeObserver(resized);
    observer.observe(page);
    element.addEventListener('scroll', scrolled, { passive: true });
    for (const one of ACTS) element.addEventListener(one, act, { passive: true });
    return () => {
      inside.current = null;
      clearTimeout(timer);
      observer.disconnect();
      element.removeEventListener('scroll', scrolled);
      for (const one of ACTS) element.removeEventListener(one, act);
    };
  }, [itemId]);
  const [kept] = useState<KeptScroll>(() => ({
    ref,
    gone: () => inside.current?.gone(),
    shown: () => inside.current?.shown(),
  }));
  return kept;
}
