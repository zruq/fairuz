import type { Query, QueryClient } from '@tanstack/react-query';

/** Longer than a switch takes to get to the other side. */
const MOVING_MS = 250;
/** Nobody waits longer for a picture: without one, the window is empty for a moment. */
const KEEPING_MS = 300;
/** With nothing new for so long, all of the page is there. */
const QUIET_MS = 80;
/** A page that goes on loading, or in which something always moves, is shown as it is then. */
const LONGEST_MS = 1000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A picture that is older than this can be of something that they have changed or left since. */
const FRESH_MS = 500;
let keptAt = -Infinity;

/** Keeps a picture of the window. `passLook` has the page that is loaded next show it. */
export async function keepLook(): Promise<void> {
  const look = window.fairuz?.look;
  if (!look) return;
  await Promise.race([untilStill(), wait(MOVING_MS)]);
  keptAt = performance.now();
  const kept = look.keep().catch((err: unknown) => {
    console.warn('[fairuz] the window could not have its picture taken:', err);
  });
  await Promise.race([kept, wait(KEEPING_MS)]);
}

/** What was just clicked may still be on its way, and a picture of that would stop it there. */
async function untilStill(): Promise<void> {
  const moving = document.getAnimations().filter((one) => one instanceof CSSTransition);
  await Promise.allSettled(moving.map(({ finished }) => finished));
  // The picture is of the last frame that was shown.
  for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
}

/** Has the next page show the picture until it is there itself. The last thing before a reload. */
export function passLook(): void {
  if (performance.now() - keptAt >= FRESH_MS) return;
  try {
    window.fairuz?.look?.pass();
  } catch (err) {
    // The storage may be full, which is no reason to keep the window.
    console.warn('[fairuz] the next page will not have the picture of this one:', err);
  }
}

/** Clicks do nothing while the picture is there, so it does not wait for what can take seconds. */
const isQuick = ({ meta }: Query) => !meta?.startsProgram;

/** Takes the picture of the last page off, if there is one, as soon as this page is all there. */
export async function uncoverWhenQuiet(queryClient: QueryClient): Promise<void> {
  const uncover = window.fairuz?.look?.uncover;
  if (!uncover) return;
  const end = performance.now() + LONGEST_MS;
  let changedAt = performance.now();
  const changes = new MutationObserver(() => {
    changedAt = performance.now();
  });
  changes.observe(document.body, { childList: true, characterData: true, subtree: true });
  while (performance.now() < end) {
    if (queryClient.isFetching({ predicate: isQuick }) > 0) changedAt = performance.now();
    if (performance.now() - changedAt >= QUIET_MS) break;
    await wait(10);
  }
  changes.disconnect();
  uncover();
}
