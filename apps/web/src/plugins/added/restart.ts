import { msg } from '@lingui/core/macro';
import { i18n } from '../../i18n/i18n.ts';
import { useFollowingFiles } from '../../state/following-files.ts';
import { isWindowClosing, saveBeforeClose } from '../../state/save-before-close.ts';
import { followWork } from '../../state/work-under-way.ts';
import { keepLook, passLook } from './last-look.ts';

/** How the window starts next, once. */
const HOW = 'fairuz.addedPlugins';
/** The page goes on for a moment after it was told to load again. */
const GOING_MS = 5_000;

export function takeHowToStart(): boolean | undefined {
  const how = sessionStorage.getItem(HOW);
  sessionStorage.removeItem(HOW);
  return how === null ? undefined : how === 'with';
}

/**
 * Saves everything that is open and starts the window again: what plugins there are is decided
 * then, since code that ran can't be taken out of a page. Rejects, in words for the learner, when
 * something of theirs would be lost, and then nothing happens.
 */
export async function restartWindow({
  withAdded,
  without,
}: {
  /** Whether the plugins from outside run until Fairuz starts again. Left out, that stays as it is. */
  withAdded?: boolean;
  /** The one that was turned off or removed just now, which nothing it does can prevent. */
  without?: string;
} = {}): Promise<void> {
  const work = followWork(without);
  // Before the rest, so that what is typed or added while it is taken is not missed.
  await keepLook();
  // They are only in this window until they are in the project.
  if (Object.keys(useFollowingFiles.getState().following).length > 0) {
    throw new Error(i18n._(msg`Files are still being added. Try again when they are in.`));
  }
  const isSaved = await saveBeforeClose(undefined, { without, work }).catch((err: unknown) => {
    console.error('[fairuz] saving before the window starts again failed:', err);
    return false;
  });
  if (!isSaved) {
    throw new Error(
      i18n._(msg`Something you changed could not be saved yet. Try again in a moment.`),
    );
  }
  await startAgain(withAdded);
}

/** For a window that broke: what can be saved is, and nothing keeps it from starting again. */
export async function restartBrokenWindow(withAdded: boolean): Promise<void> {
  await keepLook();
  await saveBeforeClose().catch((err: unknown) =>
    console.error('[fairuz] saving before the window starts again failed:', err),
  );
  await startAgain(withAdded);
}

async function startAgain(withAdded: boolean | undefined): Promise<void> {
  // It was closed while this waited, and would come back.
  if (isWindowClosing()) return;
  if (withAdded !== undefined) sessionStorage.setItem(HOW, withAdded ? 'with' : 'without');
  passLook();
  window.location.reload();
  // Until then, whatever was clicked stays as it is.
  await new Promise((resolve) => setTimeout(resolve, GOING_MS));
}
