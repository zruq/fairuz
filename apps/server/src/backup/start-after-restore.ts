import { join } from 'node:path';
import {
  createFairuzServer,
  type FairuzServerOptions,
  type RunningFairuzServer,
} from '../server.ts';
import { finishSwap, isSwapError, type Swap } from './swap-data.ts';

/**
 * Starts the server, first with a backup in place that was made ready to be put back. When
 * that does not work, it starts with what was there before, and the learner is told.
 */
export async function startAfterRestore(
  options: FairuzServerOptions,
): Promise<RunningFairuzServer> {
  const { dataDir, dbPath } = options;
  // A database that somebody keeps in another place is not one that this could change.
  if (!dataDir || dbPath !== join(dataDir, 'fairuz.sqlite')) return createFairuzServer(options);
  let swap: Swap | null = null;
  let running: RunningFairuzServer;
  try {
    swap = finishSwap(dataDir);
    running = await createFairuzServer(options);
  } catch (restoreError) {
    // Without a restore, it is one of the usual reasons for a server that cannot start.
    if (!swap && !isSwapError(restoreError)) throw restoreError;
    console.error('[fairuz] the backup could not be put in place:', restoreError);
    swap?.undo();
    return createFairuzServer({ ...options, restoreError });
  }
  if (swap) {
    try {
      swap.keep();
    } catch (err) {
      console.warn('[fairuz] what a restore needed could not be removed yet:', err);
    }
    running.backups.lookAgain();
  }
  return running;
}
