import { z } from 'zod';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** Many more than the sidebar shows, so that some are left when others were deleted. */
const MAX_KEPT = 40;

/**
 * When the tabs of a project were last opened in this window, by their keys: for “Recently opened” in
 * the sidebar. Like the open tabs, it is no study data and stays in localStorage.
 */
interface RecentlyOpenedState {
  /** ISO times, by project and then by key. */
  byProject: Record<string, Record<string, string>>;
  opened: (projectId: string, key: string, at?: string) => void;
  /** For a project that was deleted. */
  forget: (projectId: string) => void;
}

const PersistedSchema = z.object({
  byProject: z.record(z.string(), z.record(z.string(), z.string())).catch({}),
});

export const useRecentlyOpened = create<RecentlyOpenedState>()(
  persist(
    (set) => ({
      byProject: {},
      opened: (projectId, key, at = new Date().toISOString()) =>
        set(({ byProject }) => {
          const kept = Object.entries({ ...byProject[projectId], [key]: at })
            .toSorted(([, a], [, b]) => b.localeCompare(a))
            .slice(0, MAX_KEPT);
          return { byProject: { ...byProject, [projectId]: Object.fromEntries(kept) } };
        }),
      forget: (projectId) =>
        set((s) => {
          const { [projectId]: _gone, ...byProject } = s.byProject;
          return { byProject };
        }),
    }),
    {
      name: 'fairuz.recently-opened',
      version: 1,
      storage: createJSONStorage(() => window.localStorage),
      partialize: ({ byProject }) => ({ byProject }),
      merge: (persisted, current) => {
        const parsed = PersistedSchema.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

/**
 * A list where what is in sight stays in its place, so that a click never moves the row that was
 * clicked. What was not there before comes first.
 */
export function keepOrder(before: readonly string[], now: readonly string[]): string[] {
  const isNew = (key: string) => !before.includes(key);
  return [...now.filter(isNew), ...before.filter((key) => now.includes(key))];
}
