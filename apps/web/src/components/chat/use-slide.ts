import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import { prefersStill } from './use-chat-place.ts';

/** Less than this is not worth a movement. */
const LEAST = 24;

/**
 * Slides something from where it was to where a change of the layout put it, unless the learner is
 * dragging an edge. With a `cause`, only when that changes too.
 */
export function useSlide(ref: RefObject<HTMLElement | null>, along: 'x' | 'y', cause?: unknown) {
  const last = useRef<{ at: number; cause: unknown } | null>(null);
  const running = useRef<Animation | null>(null);
  /** How far a slide that is under way still has to go. */
  const leftToGo = () => {
    if (!ref.current || running.current?.playState !== 'running') return 0;
    const { m41, m42 } = new DOMMatrixReadOnly(getComputedStyle(ref.current).transform);
    return along === 'x' ? m41 : m42;
  };
  /** Where the layout puts it, whatever is under way. */
  const measure = () => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return null;
    return (along === 'x' ? box.left + box.width / 2 : box.top) - leftToGo();
  };

  const slide = () => {
    const at = measure();
    const before = last.current;
    last.current = at === null ? null : { at, cause };
    if (at === null || !before || (cause !== undefined && cause === before.cause)) return;
    if (Math.abs(before.at - at) < LEAST) return;
    if (prefersStill() || document.documentElement.dataset.resizing) return;
    const by = before.at + leftToGo() - at;
    running.current?.cancel();
    running.current = ref.current!.animate(
      [{ transform: along === 'x' ? `translateX(${by}px)` : `translateY(${by}px)` }, {}],
      { duration: 280, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)' },
    );
  };
  // Whatever is rendered can have moved it, and so can what is beside it, with nothing rendered here.
  useLayoutEffect(slide);
  const slideAgain = useEffectEvent(slide);
  useEffect(() => {
    // Not its own size, which can stay the same.
    const around = ref.current?.parentElement;
    if (!around) return;
    const observer = new ResizeObserver(() => slideAgain());
    observer.observe(around);
    return () => observer.disconnect();
  }, [ref]);
  useEffect(() => {
    const onResize = () => {
      const at = measure();
      last.current = at === null ? null : { at, cause: last.current?.cause };
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });
}
