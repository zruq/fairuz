import type { WorkRef } from '@fairuz/contracts';

/**
 * What the learner picked opens: its sheet on top moves to where the work is done, if it is on screen
 * (see `[data-sheet]` in work-sheets.css). `open` puts the work there.
 */
export async function movingSheet(
  { source, partId }: WorkRef,
  open: () => Promise<void>,
): Promise<void> {
  const root = document.documentElement;
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A page of a plugin can have the sheets of many, and only one of them can move.
  const sheet = [...document.querySelectorAll<HTMLElement>('.work-front')].find(
    ({ dataset }) => dataset.source === source.id && dataset.part === partId,
  );
  if (isStill || !document.startViewTransition || !sheet) return open();
  root.dataset.sheet = 'leaves';
  sheet.dataset.moves = '';
  const transition = document.startViewTransition(async () => {
    await open();
    root.dataset.sheet = 'arrives';
  });
  const clear = () => {
    delete root.dataset.sheet;
    delete sheet.dataset.moves;
  };
  transition.finished.then(clear, clear);
  // Skipped, for a hidden window for example. The work opens all the same.
  transition.ready.catch(() => undefined);
  await transition.updateCallbackDone;
}
