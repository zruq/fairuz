import { hasAdded } from '../plugins/plugins.ts';
import { saveAllEditors } from './autosave.ts';
import { followWork, LONGEST_MS, until } from './work-under-way.ts';
import { workbenchStore } from './workbench-store.ts';

const nextTask = () => new Promise((resolve) => setTimeout(resolve));

/** All that is waited for before the window goes has this long together, whatever hangs. */
const WAITING_MS = LONGEST_MS;
/**
 * What the learner typed meanwhile goes last, and has until then. The shell ends a window that is
 * still there after 10 s (`apps/desktop/src/main.ts`), and the next start would ask why.
 */
const LAST_SAVED_MS = 8_000;
const CLOSED_MS = 9_000;

/**
 * Saves what the editors still hold and waits until the server has it. Runs before the window
 * closes and before a reload: a page that is torn down loses messages it has only just sent, so
 * saving on `beforeunload` alone is not enough. False when an editor still has something that could
 * not be saved, or, once, when something else got lost on the way.
 */
export async function saveBeforeClose(
  client: { ping: () => Promise<unknown> } | null = workbenchStore.getState().rpcClient,
  {
    without,
    work = followWork(without),
    since = performance.now(),
  }: {
    /** A plugin that is being turned off. Nobody waits for it, and what it could not save is lost. */
    without?: string;
    /** For whoever does something else first: what gets lost during that counts as well. */
    work?: ReturnType<typeof followWork>;
    /** When the window began to go. */
    since?: number;
  } = {},
): Promise<boolean> {
  const sendAll = async () => {
    // Titles, captions and formulas are saved when their field loses focus.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await nextTask();
    return { saved: saveAllEditors(without) };
  };
  if (!client) {
    await sendAll();
    return false;
  }
  const save = async (time: number): Promise<boolean> => {
    const { saved } = await sendAll();
    const isSaved = await until(time, saved, false);
    await nextTask();
    // The server handles requests in order, so its answer to a ping sent after the saves means it
    // has them.
    return (
      (await until(
        time,
        client.ping().then(() => true),
        false,
      )) && isSaved
    );
  };
  await save(since + WAITING_MS);
  await work.isOver(since + WAITING_MS);
  // They can go on typing meanwhile. This also covers a save that waits for another answer first,
  // such as the first words of a new note, and one that was lost with the server it was sent to.
  const isSaved = await save(since + LAST_SAVED_MS);
  return !work.keepsWindow() && isSaved;
}

let closing = false;

/** The window is about to close: a reload would only get in the way. */
export function isWindowClosing(): boolean {
  return closing;
}

/** The last thing the page does; the shell closes the window after it. */
export async function saveAndClose(): Promise<void> {
  closing = true;
  const since = performance.now();
  try {
    await saveBeforeClose(undefined, { since });
  } catch {
    // The server stopped by itself on the way. This waits for the one that replaces it.
    await saveBeforeClose(undefined, { since });
  }
  // Otherwise the next start asks whether one of them is why Fairuz ended.
  const closed = hasAdded() && workbenchStore.getState().rpcClient?.pluginsClosed();
  if (closed) await until(since + CLOSED_MS, closed, null);
}
