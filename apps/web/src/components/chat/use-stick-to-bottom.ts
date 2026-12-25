import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';

/** How close to the bottom (px) still counts as "at the latest message". */
const NEAR_BOTTOM_PX = 48;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Keeps a scrolling chat pinned to its newest content while the reader is at the bottom, and
 * lets them scroll up freely (it stops following until they come back). `resetKey` (the open
 * chat) jumps to the bottom whenever it changes.
 *
 * The scroller and its content may mount after the component (while a chat is loading), so the
 * listeners are (re)attached whenever either element appears or changes.
 */
export function useStickToBottom(
  scrollRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  resetKey: unknown,
) {
  const [atBottom, setAtBottom] = useState(true);
  const stick = useRef(true);
  const bound = useRef<{
    scroller: HTMLElement | null;
    content: HTMLElement | null;
    detach: (() => void) | null;
  }>({ scroller: null, content: null, detach: null });

  const scrollToBottom = useCallback(
    (smooth = false) => {
      const el = scrollRef.current;
      stick.current = true;
      setAtBottom(true);
      if (!el) return;
      el.scrollTo({
        top: el.scrollHeight,
        behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto',
      });
    },
    [scrollRef],
  );

  /** Stops following, to show a place further up. */
  const release = useCallback(() => {
    stick.current = false;
  }, []);

  // Runs after every render: cheap when nothing changed, re-binds when the elements did.
  useEffect(() => {
    const scroller = scrollRef.current;
    const content = contentRef.current;
    const b = bound.current;
    if (scroller === b.scroller && content === b.content) return;
    b.detach?.();
    b.scroller = scroller;
    b.content = content;
    b.detach = null;
    if (!scroller || !content) return;

    const follow = () => {
      if (stick.current) scroller.scrollTop = scroller.scrollHeight;
    };
    // Follow new content (streaming text, a sent message, images loading) while stuck, and the
    // scroller getting its size (it can be laid out at zero height while the pane settles).
    const observer = new ResizeObserver(follow);
    observer.observe(content);
    observer.observe(scroller);
    let lastTop = scroller.scrollTop;
    const onScroll = () => {
      const top = scroller.scrollTop;
      const near = scroller.scrollHeight - top - scroller.clientHeight < NEAR_BOTTOM_PX;
      // Far from the bottom without having moved up: something came in, and `follow` is next.
      if (near) stick.current = true;
      else if (top < lastTop) stick.current = false;
      lastTop = top;
      setAtBottom(stick.current);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    follow();
    b.detach = () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
    };
  });

  useEffect(
    () => () => {
      bound.current.detach?.();
      bound.current = { scroller: null, content: null, detach: null };
    },
    [],
  );

  useEffect(() => {
    scrollToBottom();
  }, [resetKey, scrollToBottom]);

  return { atBottom, scrollToBottom, release };
}
