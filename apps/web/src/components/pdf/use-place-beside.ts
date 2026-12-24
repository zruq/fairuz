import type { NormalizedBBox } from '@fairuz/contracts';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { fitBar } from '../ui/fit-bar.ts';

const GAP = 8;

/**
 * Puts a small bar under a passage of its page, or above when that would leave the screen. The
 * element with `ref` must lie in the page. When it goes with the focus in it, or nothing has the
 * focus, the pages get it back.
 */
export function usePlaceBeside(
  /** Around the passage. */
  { y: top, height, ...around }: NormalizedBBox,
  /** What the bar lines up with, if not all of it. */
  line: NormalizedBBox | undefined,
  viewport: RefObject<HTMLElement | null>,
) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const bottom = top + height;
  const left = line?.x ?? around.x;
  const right = left + (line?.width ?? around.width);

  useLayoutEffect(() => {
    const bar = ref.current;
    const pageEl = bar?.offsetParent;
    const viewEl = viewport.current;
    if (!bar || !pageEl || !viewEl) return;
    const put = () => {
      const page = pageEl.getBoundingClientRect();
      const view = viewEl.getBoundingClientRect();
      fitBar(bar, view.width - GAP * 3);
      const below = bottom * page.height + GAP;
      const above = top * page.height - bar.offsetHeight - GAP;
      const fits = page.top + below + bar.offsetHeight + GAP <= view.bottom;
      const least = view.left - page.left + GAP;
      const most = view.right - page.left - bar.offsetWidth - GAP * 2;
      const rtl = getComputedStyle(bar).direction === 'rtl';
      const start = rtl ? right * page.width - bar.offsetWidth : left * page.width;
      setPlace({
        left: Math.max(least, Math.min(most, start)),
        top: fits || page.top + above < view.top ? below : above,
      });
    };
    put();
    // A frame later: the reader first scrolls the resized page back to where it was.
    let frame = 0;
    const sizes = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(put);
    });
    for (const el of [bar, pageEl, viewEl]) sizes.observe(el);
    return () => {
      sizes.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [top, bottom, left, right, viewport]);

  useLayoutEffect(() => {
    const bar = ref.current;
    const view = viewport.current;
    return () => {
      const focused = document.activeElement;
      if (focused === document.body || bar?.contains(focused)) view?.focus({ preventScroll: true });
    };
  }, [viewport]);

  return {
    ref,
    style: {
      left: place?.left ?? 0,
      top: place?.top ?? 0,
      visibility: place ? ('visible' as const) : ('hidden' as const),
    },
  };
}
