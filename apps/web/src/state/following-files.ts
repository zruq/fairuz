import type { QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { type IntakeItem, needsOffice } from '../lib/file-intake.ts';
import { addItem, whyNotAdded } from './add-item.ts';
import { useNewProject } from './new-project.ts';
import { queryKeys } from './query-keys.ts';
import type { NotAdded } from './use-add-files.ts';
import { getReadyRpcClient } from './use-workbench-data.ts';

/** A document on its way into a project. */
export type FollowingFile = IntakeItem;

/** Both by project. */
interface FollowingFilesState {
  /** Documents still on their way into a project that is there already. */
  following: Record<string, IntakeItem[]>;
  /** What did not make it: the Add files window takes it from here. */
  notAdded: Record<string, NotAdded>;
}

/** The files of a new project, which come in while the learner goes on. */
export const useFollowingFiles = create<FollowingFilesState>()(() => ({
  following: {},
  notAdded: {},
}));

const NOTHING: readonly IntakeItem[] = [];

export const followingInto =
  (projectId: string | undefined | null) =>
  ({ following }: FollowingFilesState): readonly IntakeItem[] =>
    (projectId && following[projectId]) || NOTHING;

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _, ...rest } = record;
  return rest;
}

/** With no files left, the project has no entry. */
function setFollowing(projectId: string, change: (items: readonly IntakeItem[]) => IntakeItem[]) {
  useFollowingFiles.setState((state) => {
    const items = change(followingInto(projectId)(state));
    const others = without(state.following, projectId);
    return { following: items.length > 0 ? { ...others, [projectId]: items } : others };
  });
}

/** Says of files that they did not make it, once the project is open and the others are in. */
export function reportNotAdded(projectId: string, left: Partial<NotAdded>): void {
  useFollowingFiles.setState(({ notAdded }) => {
    const before = notAdded[projectId];
    return {
      notAdded: {
        ...notAdded,
        [projectId]: {
          items: [...(before?.items ?? []), ...(left.items ?? [])],
          skipped: [...(before?.skipped ?? []), ...(left.skipped ?? [])],
          unopened: [...(before?.unopened ?? []), ...(left.unopened ?? [])],
        },
      },
    };
  });
}

/** Hands them over to the Add files window. */
export function takeNotAdded(projectId: string): void {
  useFollowingFiles.setState(({ notAdded }) => ({ notAdded: without(notAdded, projectId) }));
}

/** They are no longer wanted. One that is being added this moment still gets in. */
export function leaveOutFiles(projectId: string, unwanted: (item: IntakeItem) => boolean): void {
  setFollowing(projectId, (items) => items.filter((item) => !unwanted(item)));
}

/** For a project that is given up. */
export function forgetFiles(projectId: string): void {
  leaveOutFiles(projectId, () => true);
  takeNotAdded(projectId);
}

/** Waits for LibreOffice if it is being set up. False when it is not there. */
async function officeIsThere(): Promise<boolean> {
  const client = getReadyRpcClient();
  const state = await client.officeState().catch(() => null);
  if (state?.phase === 'missing') return false;
  // Without an answer, adding the file says what is wrong.
  if (!state || state.phase === 'ready') return true;
  return client.setUpOffice().then(
    () => true,
    // It was stopped or did not work, which its own question says.
    () => false,
  );
}

const running = new Set<string>();

/** One after the other, but those that wait for LibreOffice hold up no others. */
async function bring(queryClient: QueryClient, projectId: string, office: boolean): Promise<void> {
  const lane = `${projectId} ${office}`;
  if (running.has(lane)) return;
  running.add(lane);
  const next = () =>
    followingInto(projectId)(useFollowingFiles.getState()).find(
      (item) => needsOffice(item) === office,
    );
  try {
    for (let item = next(); item; item = next()) {
      const { id } = item;
      const isThere = !office || (await officeIsThere());
      // Whether to download it is asked on screen, and the answer calls this again.
      if (!isThere && useNewProject.getState().projectId === projectId) return;
      const failed = await addItem(queryClient, projectId, item).then(
        () => null,
        (err: unknown) => {
          console.error('[fairuz] could not add a file to the new project:', err);
          return { ...item, error: whyNotAdded(err) };
        },
      );
      const isWanted = followingInto(projectId)(useFollowingFiles.getState()).some(
        (each) => each.id === id,
      );
      if (failed && isWanted) reportNotAdded(projectId, { items: [failed] });
      leaveOutFiles(projectId, (each) => each.id === id);
    }
  } finally {
    running.delete(lane);
  }
  void queryClient.invalidateQueries({ queryKey: queryKeys.resources(projectId) });
}

/** Adds files to a project while the learner goes on. Without any, goes on with those that wait. */
export function bringFiles(
  queryClient: QueryClient,
  projectId: string,
  items: readonly IntakeItem[] = [],
): void {
  if (items.length > 0) setFollowing(projectId, (before) => [...before, ...items]);
  void bring(queryClient, projectId, false);
  void bring(queryClient, projectId, true);
}
