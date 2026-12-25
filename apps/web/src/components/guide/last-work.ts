import { useEffect } from 'react';
import { create } from 'zustand';

/**
 * The chat of what the learner was last at with the tutor, by project, until the app closes: an item
 * of a study plan or something read together.
 */
const useLastWork = create<Record<string, string | null>>()(() => ({}));

export const useLastWorkChat = (projectId: string | undefined): string | null =>
  useLastWork((s) => (projectId ? (s[projectId] ?? null) : null));

/** Lets go of it. Its chat brings it back. */
export const putWorkAside = (projectId: string) => useLastWork.setState({ [projectId]: null });

/** Keeps hold of it, for when its chat is no longer on screen. */
export function useKeepWork(projectId: string | undefined, threadId: string | null) {
  useEffect(() => {
    if (projectId && threadId) useLastWork.setState({ [projectId]: threadId });
  }, [projectId, threadId]);
}
