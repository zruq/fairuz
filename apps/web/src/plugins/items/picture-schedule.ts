import { pictureInTime } from './item-content.ts';

/**
 * Makes the picture of an item a while after it was saved. One that is no longer wanted, because a
 * newer one was asked for or `cancel()` was called, is told so and never saved over it.
 */
export interface PictureSchedule {
  schedule: (run: (isCancelled: () => boolean) => Promise<void>, delayMs: number) => void;
  cancel: () => void;
  /**
   * Runs what is waiting at once; resolves once the picture is there, or could not be made. One that
   * takes long is not waited for, and still kept when it comes.
   */
  flush: () => Promise<void>;
}

export interface PictureTimers {
  setTimeout: (cb: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
}

export function createPictureSchedule(
  timers: PictureTimers = {
    setTimeout: (cb, ms) => window.setTimeout(cb, ms),
    clearTimeout: (id) => window.clearTimeout(id),
  },
): PictureSchedule {
  let timerId: number | null = null;
  let generation = 0;
  let start: (() => void) | null = null;
  let running: Promise<unknown> = Promise.resolve();

  const cancel = () => {
    generation += 1;
    start = null;
    if (timerId !== null) {
      timers.clearTimeout(timerId);
      timerId = null;
    }
  };

  const schedule = (run: (isCancelled: () => boolean) => Promise<void>, delayMs: number) => {
    cancel();
    const myGen = generation;
    const isCancelled = () => myGen !== generation;
    const begin = () => {
      timerId = null;
      start = null;
      if (isCancelled()) return;
      running = pictureInTime(
        run(isCancelled).catch(() => {
          // The item itself is saved already, and says that its picture is out of date.
        }),
      );
    };
    start = begin;
    timerId = timers.setTimeout(begin, delayMs);
  };

  const flush = async () => {
    // One that comes in meanwhile takes its place.
    do {
      if (timerId !== null) timers.clearTimeout(timerId);
      start?.();
      await running;
    } while (start !== null);
  };

  return { schedule, cancel, flush };
}
