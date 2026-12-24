import { flushSync } from 'react-dom';

/** The name the browser moves it by. Only one message is ever on its way. */
const NAME = 'fairuz-said';

/**
 * What was picked or typed becomes the learner's message: one thing that moves to its place, not
 * two. `commit` puts the message on screen, as the last `.chat-said`.
 */
export function saying(from: HTMLElement | null, commit: () => void): void {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!from || still || !document.startViewTransition) {
    commit();
    return;
  }
  let said: HTMLElement | undefined;
  from.style.viewTransitionName = NAME;
  const transition = document.startViewTransition(() => {
    from.style.viewTransitionName = '';
    flushSync(commit);
    said = [...document.querySelectorAll<HTMLElement>('.chat-said')].at(-1);
    if (said) said.style.viewTransitionName = NAME;
  });
  const clear = () => {
    if (said) said.style.viewTransitionName = '';
  };
  transition.finished.then(clear, clear);
  // Skipped, for a hidden window for example. The message is there all the same.
  transition.ready.catch(() => undefined);
}
