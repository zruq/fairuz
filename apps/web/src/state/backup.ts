import type { BackupState, FoundBackup, ServerMessage } from '@fairuz/contracts';
import { serverMessage } from '@fairuz/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { RpcError } from '../lib/server-messages.ts';
import { saveAllEditors } from './autosave.ts';
import { giveFile } from './give-file.ts';
import { queryKeys } from './query-keys.ts';
import { backupQueryOptions } from './query-options.ts';
import { getReadyRpcClient, useRpcReady } from './use-workbench-data.ts';

/** Backing up and restoring, and how far it is. */
export function useBackupState(): BackupState | null {
  return useQuery(backupQueryOptions(useRpcReady())).data ?? null;
}

/** A backup that they may put in the place of everything, or why a file is none. */
type Offered = { found: FoundBackup } | { error: ServerMessage };

/** What the window about restoring shows. It can open from anywhere files are dropped. */
export const useRestoring = create<{ offered: Offered | null }>()(() => ({ offered: null }));

const SEEN_KEY = 'fairuz.seen-backup-problem';

/**
 * A problem is said once. The server goes on naming the last one, and a page can load again without
 * the app having started anew.
 */
export const isSeen = (problem: { at: string }): boolean =>
  window.sessionStorage.getItem(SEEN_KEY) === problem.at;
export const markSeen = (problem: { at: string }): void =>
  window.sessionStorage.setItem(SEEN_KEY, problem.at);

/** Opens that window when the file is a backup. False for any other, which is for the project. */
export async function offerBackup(file: File): Promise<boolean> {
  const fileId = await giveFile(file);
  if (!fileId) return false;
  try {
    const found = await getReadyRpcClient().lookAtBackup(fileId);
    if (!found) return false;
    useRestoring.setState({ offered: { found } });
  } catch (err) {
    // From a newer Fairuz. Anything else is said when it is opened as an ordinary zip.
    if (!(err instanceof RpcError) || err.notice.code !== 'backup_too_new') return false;
    useRestoring.setState({ offered: { error: err.notice } });
  }
  return true;
}

/** The same for a file that they say is one. */
export async function chooseBackup(file: File): Promise<void> {
  if (await offerBackup(file)) return;
  const error = serverMessage('backup_not_one', {}, 'Not a backup');
  useRestoring.setState({ offered: { error } });
}

/** Everything that changes something here gives the state after it. */
export function useBackupMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (
      action:
        | { kind: 'save' | 'stop' }
        | { kind: 'restore'; fileId: string }
        | { kind: 'goBack' | 'delete'; id: string },
    ): Promise<void> => {
      const client = getReadyRpcClient();
      const run = async (): Promise<BackupState | null> => {
        switch (action.kind) {
          case 'save': {
            const place = await window.fairuz?.chooseBackupPlace?.();
            if (!place) return null;
            await saveAllEditors();
            return client.saveBackup(place);
          }
          case 'stop':
            return client.stopBackup();
          case 'delete':
            return client.deleteSetAside(action.id);
          case 'restore':
          case 'goBack':
            // What is only here yet would be saved to what comes, or lost.
            if (!(await saveAllEditors())) {
              throw new RpcError(serverMessage('backup_not_saved', {}, 'Something is not saved'));
            }
            return action.kind === 'restore'
              ? client.restoreBackup(action.fileId)
              : client.goBackToSetAside(action.id);
        }
      };
      const state = await run();
      if (state) queryClient.setQueryData<BackupState>(queryKeys.backup, state);
    },
  });
}
