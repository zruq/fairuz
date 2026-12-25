import { type RefObject, useCallback, useRef, useState } from 'react';
import { topIn } from './chat-lines.ts';

/** How far down the page the learner reads. */
const READING_AT = 0.4;

/** Which exchange of a chat is being read, and whether there is text below the page. */
export function useReadingLine(scroller: RefObject<HTMLElement | null>, footRoom: number) {
  const [line, setLine] = useState<{ current: string | null; hasMore: boolean }>({
    current: null,
    hasMore: false,
  });
  /**
   * One that was gone to is the one being read, also near the end, where it can't reach the top,
   * until the learner scrolls on. `top` is where the page stood on arrival.
   */
  const goneTo = useRef<{ id: string; top: number | null } | null>(null);

  const update = useCallback(
    (isGoing = false) => {
      const el = scroller.current;
      if (!el) return;
      const gone = goneTo.current;
      if (gone && !isGoing) {
        gone.top ??= el.scrollTop;
        if (Math.abs(el.scrollTop - gone.top) > 2) goneTo.current = null;
      }
      const exchanges = [...el.querySelectorAll<HTMLElement>('[data-exchange]')];
      const isAtEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 4;
      const read =
        exchanges.find((each) => each.dataset.exchange === goneTo.current?.id) ??
        (isAtEnd
          ? exchanges.at(-1)
          : (exchanges.findLast((each) => topIn(el, each) <= el.clientHeight * READING_AT) ??
            exchanges[0]));
      const end = el.querySelector('[data-text-end]');
      const next = {
        current: read?.dataset.exchange ?? null,
        hasMore: end !== null && topIn(el, end) > el.clientHeight - footRoom + 16,
      };
      setLine((was) => (was.current === next.current && was.hasMore === next.hasMore ? was : next));
    },
    [scroller, footRoom],
  );

  const setGoneTo = useCallback(
    (exchangeId: string, isGoing: boolean) => {
      goneTo.current = { id: exchangeId, top: null };
      update(isGoing);
    },
    [update],
  );
  return { ...line, update, setGoneTo };
}
