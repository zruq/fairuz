import type { WorkRef } from '@fairuz/contracts';
import { useEffect, useEffectEvent } from 'react';
import { registerEditor } from './autosave.ts';
import type { RpcClientLike } from './workbench-store.ts';

/** A page can be read without touching anything, but not for longer than this. */
const LONGEST_STILL_MS = 5 * 60_000;
const SAVE_EVERY_S = 30;
/** Shorter than this, the page was only passed on the way to another. */
const SHORTEST_VISIT_S = 3;

/** Not `scroll`: a chat scrolls by itself while a reply is written. */
const SIGNS_OF_USE = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
/** Also what something on the way handles and stops. */
const EVERYWHERE = { capture: true, passive: true };

/** By a clock that nobody sets. */
let lastUse = 0;
/** The learner did something. Frames keep their events to themselves, so they call this. */
export const noteUse = (): void => {
  lastUse = performance.now();
};

/**
 * Counts how long the learner is there, in seconds, and hands that over every half minute. Returns what
 * ends it, with the rest.
 */
function countTime(record: (seconds: number) => Promise<unknown>, shortest = 1): () => void {
  let visit = 0;
  let unsaved = 0;
  const save = async () => {
    if (visit < shortest || unsaved === 0) return;
    const seconds = unsaved;
    unsaved = 0;
    await record(seconds);
  };
  // A failure loses half a minute, which is no reason to say anything.
  const saveQuietly = () => void save().catch(() => undefined);

  noteUse();
  for (const type of SIGNS_OF_USE) window.addEventListener(type, noteUse, EVERYWHERE);
  const timer = setInterval(() => {
    // Saved while it is still the day it was read on.
    if (document.visibilityState !== 'visible') return saveQuietly();
    if (performance.now() - lastUse > LONGEST_STILL_MS) return;
    visit++;
    unsaved++;
    if (unsaved >= SAVE_EVERY_S) saveQuietly();
  }, 1000);
  const unregister = registerEditor(save);
  return () => {
    clearInterval(timer);
    unregister();
    for (const type of SIGNS_OF_USE) window.removeEventListener(type, noteUse, EVERYWHERE);
    saveQuietly();
  };
}

/**
 * Counts how long a page of a file is open while the learner is there, and has the server keep it
 * by day. `client` is null while there is no server, or while another file is being read.
 */
export function useReadingTime(
  client: Pick<RpcClientLike, 'recordReading'> | null,
  resourceId: string,
  pageNum: number,
  /** The page counts from now on, or for longer than before. */
  onCounted?: (resourceId: string) => unknown,
): void {
  const counted = useEffectEvent((id: string) => onCounted?.(id));
  useEffect(() => {
    if (!client) return;
    return countTime(async (seconds) => {
      await client.recordReading({ resourceId, pageNum, seconds });
      counted(resourceId);
    }, SHORTEST_VISIT_S);
  }, [client, resourceId, pageNum]);
}

/**
 * The same for what they work on with the tutor, in the try that `round` says. Null while they are
 * at nothing, or at something else.
 */
export function useWorkTime(
  client: Pick<RpcClientLike, 'recordWorkTime'> | null,
  at: (WorkRef & { round: number }) | null,
): void {
  const itemId = at?.source.id;
  const partId = at?.partId;
  const round = at?.round;
  useEffect(() => {
    if (!client || itemId === undefined || partId === undefined || round === undefined) return;
    const source = { kind: 'plugin_item', id: itemId } as const;
    return countTime((seconds) => client.recordWorkTime({ source, partId, round, seconds }));
  }, [client, itemId, partId, round]);
}
