import { saveAllEditors } from './autosave.ts';

/**
 * What is on its way to the server and nobody sends again when that fails, such as what a plugin
 * changes outside a view. An editor keeps what it could not save; of this, only that it failed
 * is left to know. Each has the plugin it is from, if it is from one.
 */
const underWay = new Map<Promise<unknown>, string | undefined>();
const failures = new Map<string | undefined, number>();

/** A plugin with a mistake in it can go on saving for ever, or fail for ever. */
export const LONGEST_MS = 5_000;
/** For so long, whoever asks again has heard what the window was kept for. */
const KEPT_FOR_MS = 60_000;
let keptAt = -Infinity;

export function untilSaved<T>(work: Promise<T>, pluginId?: string): Promise<T> {
  underWay.set(work, pluginId);
  void work.then(
    () => underWay.delete(work),
    () => {
      underWay.delete(work);
      gotLost(pluginId);
    },
  );
  return work;
}

/** Something could not be saved, and sending it again would not help. */
export function gotLost(pluginId?: string): void {
  failures.set(pluginId, (failures.get(pluginId) ?? 0) + 1);
}

/** What comes of it, or `late` once it is that time, by the clock of `performance.now()`. */
export async function until<T, L>(time: number, work: Promise<T>, late: L): Promise<T | L> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<L>((resolve) => {
    timer = setTimeout(() => resolve(late), Math.max(0, time - performance.now()));
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** For whoever needs what the learner did just now, such as the tutor who looks at it. */
export async function saveAll(): Promise<void> {
  const work = Promise.allSettled(underWay.keys());
  await Promise.all([saveAllEditors(), until(performance.now() + LONGEST_MS, work, null)]);
}

/**
 * For before the window goes. Call it before anything else is saved. What the plugin `without` still
 * wants to save does not count: it is being turned off.
 */
export function followWork(without?: string) {
  const counts = (pluginId: string | undefined) => pluginId === undefined || pluginId !== without;
  const countOf = () =>
    [...failures].reduce((sum, [from, count]) => sum + (counts(from) ? count : 0), 0);
  const before = countOf();
  return {
    /** Once nothing is under way any more, also of what follows on it, or at `time`. */
    isOver: async (time: number): Promise<void> => {
      for (;;) {
        const work = [...underWay].flatMap(([one, from]) => (counts(from) ? [one] : []));
        if (work.length === 0 || performance.now() >= time) return;
        // It never fails: `keepsWindow` says what did.
        await until(time, Promise.allSettled(work), null);
        // Whoever waited for one of them begins the next.
        await new Promise((resolve) => setTimeout(resolve));
      }
    },
    /** Whether some of it got lost since, and the window should stay for that. It does so once. */
    keepsWindow: (): boolean => {
      if (countOf() === before || performance.now() - keptAt < KEPT_FOR_MS) return false;
      keptAt = performance.now();
      return true;
    },
  };
}
