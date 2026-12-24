import { type RefObject, useCallback, useEffect, useRef } from 'react';

/** This long after the first change of size, nothing is still finding its own because of a press. */
const SETTLES_MS = 1500;

function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let at = element.parentElement; at; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

/**
 * A press that opens something beside the list makes that narrower, and longer. What was pressed
 * stays where it was on the screen, until they do anything else.
 */
export function useKeptInPlace(
  root: RefObject<HTMLElement | null>,
): (pressed: HTMLElement) => void {
  const kept = useRef<{ element: HTMLElement; top: number; until: number | null } | null>(null);
  useEffect(() => {
    const list = root.current;
    const scroller = list && scrollerOf(list);
    if (!list || !scroller) return;
    const letGo = () => {
      kept.current = null;
    };
    // The list gets narrower first, and the drawings in it find their size after that.
    const observer = new ResizeObserver(() => {
      const { current } = kept;
      if (!current) return;
      // From the first change on: a slow machine takes a while to get there.
      current.until ??= performance.now() + SETTLES_MS;
      if (performance.now() > current.until) letGo();
      else scroller.scrollTop += current.element.getBoundingClientRect().top - current.top;
    });
    observer.observe(scroller);
    observer.observe(list);
    const theirs = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
    for (const name of theirs) {
      scroller.addEventListener(name, letGo, { capture: true, passive: true });
    }
    return () => {
      observer.disconnect();
      for (const name of theirs) scroller.removeEventListener(name, letGo, { capture: true });
    };
  }, [root]);
  return useCallback((element) => {
    kept.current = { element, top: element.getBoundingClientRect().top, until: null };
  }, []);
}
