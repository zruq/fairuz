import { useLayoutEffect, useRef } from 'react';

/** Where on the screen the plugins in Settings were, from the top, when the window started again. */
const PLACE = 'fairuz.pluginsAt';
/** By then, all of the page is there. */
const STAYS_MS = 3000;

/** Keeps the place of the list over a restart of the window, once all of it is there. */
export function usePlaceInSettings(isThere: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const kept = sessionStorage.getItem(PLACE);
    const list = ref.current;
    if (!isThere || !list || kept === null) return;
    sessionStorage.removeItem(PLACE);
    stay(list, Number(kept));
  }, [isThere]);
  return {
    ref,
    /** The window did not start again after all. */
    forget: () => sessionStorage.removeItem(PLACE),
    keep: () => {
      if (!ref.current) return;
      try {
        sessionStorage.setItem(PLACE, String(ref.current.getBoundingClientRect().top));
      } catch (err) {
        // The storage may be full, which is no reason not to start again.
        console.warn('[fairuz] Settings will not know where the plugins were:', err);
      }
    },
  };
}

/**
 * Scrolls the list to where it belongs. The rest of the page can still be coming in, which moves it,
 * or leaves the page too short to scroll that far, so this goes on until the learner does something.
 */
function stay(list: HTMLElement, top: number): void {
  const page = list.closest('[data-scrolls]');
  if (!page) return;
  const put = () => page.scrollBy(0, list.getBoundingClientRect().top - top);
  put();
  const sizes = new ResizeObserver(put);
  for (const part of page.children) sizes.observe(part);
  const over = new AbortController();
  const stop = () => {
    sizes.disconnect();
    clearTimeout(timer);
    over.abort();
  };
  const timer = setTimeout(stop, STAYS_MS);
  for (const does of ['wheel', 'pointerdown', 'keydown']) {
    window.addEventListener(does, stop, { capture: true, passive: true, signal: over.signal });
  }
}
