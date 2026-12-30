const NAME = 'desk-question';

/**
 * The question goes from its card to where it stays while they write or draw, and back, so that nobody has to
 * look for it. `row` is the question on the card; on the desk it has the name in `answer-desk.css`.
 * `change` has all drawn when it returns.
 */
export function movingQuestion(
  row: HTMLElement | null,
  to: 'desk' | 'card',
  change: () => void,
): void {
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (isStill || !document.startViewTransition || !row) return change();
  if (to === 'desk') row.style.viewTransitionName = NAME;
  const transition = document.startViewTransition(() => {
    row.style.viewTransitionName = '';
    change();
    if (to === 'card') row.style.viewTransitionName = NAME;
  });
  const clear = () => {
    row.style.viewTransitionName = '';
  };
  transition.finished.then(clear, clear);
  // Skipped, for a hidden window for example. The desk opens all the same.
  transition.ready.catch(() => undefined);
}
