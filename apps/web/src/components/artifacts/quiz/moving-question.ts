import { flushSync } from 'react-dom';

const NAME = 'sketch-question';

/**
 * The question goes from its card to where it stays while they draw, and back, so that nobody has to
 * look for it. `row` is the question on the card; over the desk it has the name in `sketch.css`.
 */
export function movingQuestion(
  row: HTMLElement | null,
  to: 'desk' | 'card',
  change: () => void,
): void {
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (isStill || !document.startViewTransition || !row) return flushSync(change);
  if (to === 'desk') row.style.viewTransitionName = NAME;
  const transition = document.startViewTransition(() => {
    row.style.viewTransitionName = '';
    flushSync(change);
    if (to === 'card') row.style.viewTransitionName = NAME;
  });
  const clear = () => {
    row.style.viewTransitionName = '';
  };
  transition.finished.then(clear, clear);
  // Skipped, for a hidden window for example. The desk opens all the same.
  transition.ready.catch(() => undefined);
}
