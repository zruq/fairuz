import { PROFILE_MAX_CHARS } from '@fairuz/contracts';
import { msg } from '@lingui/core/macro';
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { i18n } from '../i18n/i18n.ts';
import { registerEditor } from './autosave.ts';
import { LearnerNote, type LearnerNoteState } from './learner-note.ts';
import { getReadyRpcClient, useRpcReady } from './use-workbench-data.ts';
import { workbenchStore } from './workbench-store.ts';

export const learnerNote = new LearnerNote(
  {
    read: async () => getReadyRpcClient().getProfile(),
    save: async (content, baseVersion) => getReadyRpcClient().updateProfile(content, baseVersion),
  },
  () =>
    workbenchStore
      .getState()
      .setGlobalError(
        i18n._(msg`The last changes to your note aren’t saved. They are still there in Settings.`),
      ),
  { maxChars: PROFILE_MAX_CHARS },
);

// Also when it is no longer on screen: what could not be saved is still here.
registerEditor(() => learnerNote.flush());

/** The learner's note about themselves while it is on screen; see `useNote`. */
export const useLearnerNote = (): LearnerNoteState => useNote(learnerNote);

/**
 * A note while it is on screen: kept up to date with what the server has, and saved on the way out.
 * `changed` is anything that is different once somebody else may have written there.
 */
export function useNote(note: LearnerNote, changed?: string): LearnerNoteState {
  const ready = useRpcReady();

  useEffect(() => note.show(), [note]);

  useEffect(() => {
    if (!ready) return;
    const refresh = () => {
      note.refresh().catch((err: unknown) => {
        // A save that failed says so beside the note.
        if (note.store.getState().text === null) {
          workbenchStore
            .getState()
            .setGlobalError(err instanceof Error ? err.message : i18n._(msg`Failed to load data`));
        }
      });
    };
    refresh();
    // The learner may have been editing the file in another app.
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [ready, note, changed]);

  return useStore(note.store);
}
