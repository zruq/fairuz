import { useLayoutEffect, useRef } from 'react';

/** Whether what had the focus is gone, so that nobody loses their place when it is given on. */
export const isFocusLost = () =>
  !document.activeElement || document.activeElement === document.body;

/** Gives a lost focus to something that is not a control, and scrolls to it. */
export function focusOnce(element: HTMLElement | null) {
  if (!element || !isFocusLost()) return;
  element.tabIndex = -1;
  element.addEventListener('blur', () => element.removeAttribute('tabindex'), { once: true });
  element.focus();
}

/**
 * Keeps the keyboard on a question whose button goes away once it is pressed, such as Check answer:
 * what the press led to takes the focus. `followResult` is called with the press; what is put in
 * `resultRef` can come later, when the tutor has the answer. Someone who went on meanwhile stays
 * where they are.
 */
export function useFocusResult() {
  const resultRef = useRef<HTMLDivElement>(null);
  const isAwaited = useRef(false);
  // After every render: the button can go in a later one than the press.
  useLayoutEffect(() => {
    const result = resultRef.current;
    if (!isAwaited.current || !result) return;
    if (isFocusLost()) {
      result.focus({ preventScroll: true });
      isAwaited.current = false;
    } else if (!result.closest('li')?.contains(document.activeElement)) {
      isAwaited.current = false;
    }
  });
  return {
    resultRef,
    followResult: () => {
      isAwaited.current = true;
    },
  };
}
