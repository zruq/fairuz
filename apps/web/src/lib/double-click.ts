import { useCallback, useRef } from 'react';

/** The longest that systems let one take. */
const DOUBLE_CLICK_MS = 900;

/** Says whether a click is the second one of a double click, which means the same thing. */
export function useIsSecondClick(): () => boolean {
  const last = useRef(Number.NEGATIVE_INFINITY);
  return useCallback(() => {
    const isSecond = performance.now() - last.current < DOUBLE_CLICK_MS;
    last.current = performance.now();
    return isSecond;
  }, []);
}
