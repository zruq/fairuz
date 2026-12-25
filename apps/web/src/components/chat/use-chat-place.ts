import { type RefObject, useCallback, useLayoutEffect, useRef } from 'react';
import { CHAT_LINES, firstOnPage, lineAt, type Place, placeOf, topIn } from './chat-lines.ts';

/** What is being gone to, and how far below the top of the page it will stand. */
interface Goal {
  target: Element | Range | 'end';
  offset: number;
}

/** Where the learner was in each chat, for as long as the window is open. */
const places = new Map<string, Place | 'end'>();

/** Room over a message that was gone to. */
const ROOM_ABOVE = 24;
/** How far down the page a line that is looked for stands. */
const SHOWN_AT = 0.2;
/** How close to the end still counts as there. */
const NEAR_END = 4;

export const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const toEnd = (scroller: Element) =>
  scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;

/** Where to scroll to for it. */
const topOf = (scroller: Element, { target, offset }: Goal) =>
  target === 'end' ? scroller.scrollHeight : scroller.scrollTop + topIn(scroller, target) - offset;

/**
 * Keeps the learner's place in a chat: when it gets wider or narrower, when it moves beside
 * the book and back, and until it is opened again. At the end it follows what comes in, until
 * something is sent: then that goes to the top, and its reply fills the page below it without
 * pulling the page along.
 *
 * `scroller` holds the text in its first child.
 */
export function useChatPlace({
  chatKey,
  scroller,
  isSent,
  footRoom,
  onMoved,
}: {
  chatKey: string;
  scroller: RefObject<HTMLElement | null>;
  /** Something was sent here, and the page is there for its reply. */
  isSent: boolean;
  /** What lies over the end of the text. */
  footRoom: number;
  /** `isGoing`: on the way to a place that was asked for. */
  onMoved: (isGoing: boolean) => void;
}) {
  /** Before anything here says so. */
  const known = useRef({ chatKey, wasKnown: places.has(chatKey) });
  if (known.current.chatKey !== chatKey) {
    known.current = { chatKey, wasKnown: places.has(chatKey) };
  }
  const moved = useRef(onMoved);
  const hasSent = useRef(isSent);
  useLayoutEffect(() => {
    moved.current = onMoved;
    hasSent.current = isSent;
  });
  /** On its way there: the lines it passes are no place. */
  const goal = useRef<Goal | null>(null);
  /** Until the learner does something, what loads above the place does not push it away. */
  const isSettling = useRef(true);
  /** Where `restore` left the page. While it is there, the place is still the one it went by. */
  const restoredTo = useRef<number | null>(null);
  /** Someone else is about to scroll, to a place that is not known yet. */
  const isReleased = useRef(false);

  /** Glides or goes there. Nothing ends a glide that does not move, so there is none then. */
  const scrollTo = useCallback((el: Element, to: Goal, glides: boolean) => {
    const top = Math.max(0, Math.min(topOf(el, to), el.scrollHeight - el.clientHeight));
    const isGoing = glides && !prefersStill() && Math.abs(top - el.scrollTop) > 1;
    goal.current = isGoing ? to : null;
    el.scrollTo({ top, behavior: isGoing ? 'smooth' : 'instant' });
    return isGoing;
  }, []);

  const restore = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const place = places.get(chatKey) ?? 'end';
    if (place === 'end') {
      el.scrollTop = el.scrollHeight;
      return;
    }
    const line = lineAt(el, place);
    if (!line) {
      // Its message is gone, unless nothing is loaded yet.
      if (!el.querySelector('[data-message-id]')) return;
      places.set(chatKey, 'end');
      el.scrollTop = el.scrollHeight;
      return;
    }
    const by = topIn(el, line) - place.offset;
    if (Math.abs(by) < 1) return;
    el.scrollTop += by;
    restoredTo.current = el.scrollTop;
  }, [chatKey, scroller]);

  const holdAt = useCallback(
    (line: Element) => {
      const el = scroller.current;
      if (el) places.set(chatKey, placeOf(el, line, topIn(el, line)));
    },
    [chatKey, scroller],
  );

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    goal.current = null;
    restoredTo.current = null;
    isSettling.current = true;
    isReleased.current = false;
    restore();
    // Of the text: a scrollbar that comes and goes changes only what is around it.
    const widthOf = () => (el.firstElementChild ?? el).clientWidth;
    let width = widthOf();
    let height = el.scrollHeight;
    const listeners = new AbortController();
    const { signal } = listeners;
    const onScroll = () => {
      isReleased.current = false;
      // Text that got shorter can move the page before the observer below has put it right.
      const isMovedByLayout = widthOf() !== width || el.scrollHeight < height;
      if (el.scrollTop !== restoredTo.current) restoredTo.current = null;
      if (!goal.current && !isMovedByLayout && restoredTo.current === null) {
        const isAtEnd = !hasSent.current && toEnd(el) < NEAR_END;
        const first = isAtEnd ? null : firstOnPage(el);
        if (isAtEnd) places.set(chatKey, 'end');
        else if (first) holdAt(first);
      }
      moved.current(goal.current !== null);
    };
    el.addEventListener('scroll', onScroll, { passive: true, signal });
    el.addEventListener(
      'scrollend',
      () => {
        goal.current = null;
        onScroll();
      },
      { signal },
    );
    const settle = () => (isSettling.current = false);
    for (const type of ['pointerdown', 'wheel', 'keydown', 'touchstart']) {
      el.addEventListener(type, settle, { passive: true, signal });
    }
    // Before the next picture is drawn, so nothing is seen to jump.
    const observer = new ResizeObserver(() => {
      const isAnew = widthOf() !== width;
      width = widthOf();
      height = el.scrollHeight;
      const isAtEnd = (places.get(chatKey) ?? 'end') === 'end';
      const isKept = !isAtEnd || !hasSent.current || isSettling.current;
      if (goal.current) {
        // What it glides to is somewhere else now.
        if (isAnew) scrollTo(el, goal.current, false);
      } else if (isAnew || (isKept && !isReleased.current)) restore();
      moved.current(goal.current !== null);
    });
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild, { box: 'border-box' });
    return () => {
      observer.disconnect();
      listeners.abort();
    };
  }, [chatKey, scroller, restore, holdAt, scrollTo]);

  // At once: a scroll event in between would take this for a place above the end.
  useLayoutEffect(() => {
    const isAtEnd = (places.get(chatKey) ?? 'end') === 'end';
    if (isAtEnd && !hasSent.current && !isReleased.current && !goal.current) restore();
  }, [footRoom, chatKey, restore]);

  /** Ends a glide where it is. */
  const stop = useCallback(() => {
    const el = scroller.current;
    goal.current = null;
    isSettling.current = false;
    el?.scrollTo({ top: el.scrollTop, behavior: 'instant' });
  }, [scroller]);

  return {
    /** Whether the learner was in this chat before it was opened now. */
    wasKnown: known.current.wasKnown,
    /** Brings something to the top of the page. Whether it is still on its way. */
    goTo: useCallback(
      (target: Element, glides = true): boolean => {
        const el = scroller.current;
        if (!el) return false;
        const line = target.matches(CHAT_LINES) ? target : target.querySelector(CHAT_LINES);
        if (line) {
          const offset = topIn(el, line) - topIn(el, target) + ROOM_ABOVE;
          places.set(chatKey, placeOf(el, line, offset));
        }
        return scrollTo(el, { target, offset: ROOM_ABOVE }, glides);
      },
      [chatKey, scroller, scrollTo],
    ),
    goToEnd: useCallback(() => {
      const el = scroller.current;
      if (!el) return;
      if (!hasSent.current) places.set(chatKey, 'end');
      scrollTo(el, { target: 'end', offset: 0 }, true);
    }, [chatKey, scroller, scrollTo]),
    /** Brings a line into the upper part of the page, to look at. */
    showAt: useCallback(
      (line: Element | Range) => {
        const el = scroller.current;
        if (!el) return;
        stop();
        scrollTo(el, { target: line, offset: el.clientHeight * SHOWN_AT }, true);
      },
      [scroller, stop, scrollTo],
    ),
    /** Keeps what was clicked under the pointer, whatever that changes beside the chat. */
    holdClicked: useCallback(
      (line: Element) => {
        stop();
        holdAt(line);
      },
      [stop, holdAt],
    ),
    /** Leaves the next movement to someone else, such as to a word that was searched for. */
    release: useCallback(() => {
      stop();
      isReleased.current = true;
    }, [stop]),
    /**
     * Where someone else brought them is their place from now on. The chat may still be finding its
     * size, and would go back to where it was before.
     */
    holdHere: useCallback(() => {
      const el = scroller.current;
      const first = el && firstOnPage(el);
      if (first) holdAt(first);
    }, [scroller, holdAt]),
  };
}
