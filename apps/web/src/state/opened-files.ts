import type { OpenedFile, OpenedFilesShell, Project, Resource } from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import type { NotTaken } from '../components/add-files/left-out.tsx';
import { openItem } from '../lib/covers.ts';
import {
  addItems,
  fileKind,
  type IntakeItem,
  needsOffice,
  sortIncoming,
} from '../lib/file-intake.ts';
import { filesChosen, type Incoming } from '../lib/incoming-files.ts';
import { photosTitle } from '../lib/photos-title.ts';
import { addItem, whyNotAdded } from './add-item.ts';
import { reportNotAdded } from './following-files.ts';
import { openedIdOf, rememberHash, standInFor, wholeFile } from './give-file.ts';
import { resourcesQueryOptions } from './query-options.ts';
import { getReadyRpcClient } from './use-workbench-data.ts';

/**
 * Files that the system asked Fairuz to open and nothing was done with yet. The shell has the
 * list, so that a page that is loaded again still has them.
 */
export const useWaitingFiles = create<{
  waiting: readonly OpenedFile[];
  /**
   * Fairuz was started with files, and where they go is not known yet. Projects Home would only flash
   * by before a book opens.
   */
  isStarting: boolean;
}>()(() => ({ waiting: [], isStarting: false }));

/** It is known, or takes so long that the page has to show something. */
export const endStart = (): void => useWaitingFiles.setState({ isStarting: false });
const START_WITHIN_MS = 2_000;

/** Done with, which the shell may not know yet. */
const settled = new Set<string>();

export function followOpenedFiles(shell: Pick<OpenedFilesShell, 'list' | 'onMore'>): void {
  let latest = 0;
  const ask = () => {
    const mine = ++latest;
    shell.list().then(
      (files) => {
        if (mine !== latest) return;
        const waiting = files.filter(({ id }) => !settled.has(id));
        const isStarting = mine === 1 && waiting.length > 0;
        useWaitingFiles.setState({ waiting, ...(isStarting ? { isStarting } : {}) });
        if (isStarting) setTimeout(endStart, START_WITHIN_MS);
      },
      // Fairuz is on its way out.
      () => undefined,
    );
  };
  shell.onMore(ask);
  ask();
}

/** They were opened or added, or the learner knows why not. */
export function settleFiles(files: readonly OpenedFile[]): void {
  // Nothing changes then, and a list that is new all the same would be gone through again.
  if (files.length === 0) return;
  const ids = files.map(({ id }) => id);
  for (const id of ids) settled.add(id);
  useWaitingFiles.setState(({ waiting }) => ({
    waiting: waiting.filter(({ id }) => !settled.has(id)),
  }));
  void window.fairuz?.openedFiles?.settle(ids).catch(() => undefined);
}

/** Why some cannot be opened. */
export interface NotOpened extends NotTaken {
  folders: string[];
}

export const NOTHING_LEFT_OUT: NotOpened = {
  folders: [],
  wrongType: [],
  unreadable: [],
  isProtected: [],
};

export const isAnyLeftOut = (leftOut: NotOpened): boolean =>
  Object.values(leftOut).some((names: string[]) => names.length > 0);

/** A file where it is already, in every project that has it, or why it cannot be opened. */
export type Found = { file: OpenedFile } & (
  | {
      places: Resource[];
      /** Null for a kind that is not known again. */
      sha256: string | null;
    }
  | { problem: Exclude<keyof NotOpened, 'isProtected'> }
);
export type FoundPlaces = Extract<Found, { places: Resource[] }>;

export const isFound = (found: Found): found is FoundPlaces => 'places' in found;

/** What the shell calls one that begins like a PDF. */
const PDF = 'application/pdf';

export async function findFile(file: OpenedFile): Promise<Found> {
  if (file.problem) return { file, problem: file.problem === 'folder' ? 'folders' : 'unreadable' };
  const kind = fileKind(file);
  if (kind === 'other') return { file, problem: 'wrongType' };
  // Photos are made into a PDF, and a zip is only what is in it: neither is known again.
  if (kind === 'picture' || kind === 'zip') return { file, places: [], sha256: null };
  if (kind === 'pdf' && file.type !== PDF) return { file, problem: 'unreadable' };
  try {
    const fileId = await window.fairuz?.openedFiles?.give(file.id);
    if (!fileId) throw new Error('The shell gave no id for a file it had opened');
    const { resources, sha256 } = await getReadyRpcClient().resourcesSameAs(fileId);
    rememberHash(file.id, sha256);
    return { file, places: resources, sha256 };
  } catch (err) {
    console.error('[fairuz] could not look up a file that was opened:', err);
    return { file, problem: 'unreadable' };
  }
}

export function leftOutOf(found: readonly Found[]): NotOpened {
  const of = (problem: keyof NotOpened) =>
    found.flatMap((one) => ('problem' in one && one.problem === problem ? [one.file.name] : []));
  return {
    ...NOTHING_LEFT_OUT,
    folders: of('folders'),
    wrongType: of('wrongType'),
    unreadable: of('unreadable'),
  };
}

/** Each once: a book can have been opened with a copy of it that has another name. */
export const distinct = (found: readonly FoundPlaces[]): FoundPlaces[] =>
  found.filter(
    ({ sha256 }, i) => sha256 === null || found.findIndex((one) => one.sha256 === sha256) === i,
  );

/**
 * The project that has all of them, where they open without a question. `projects` come in the order
 * they are offered in, so of several it is the one that is open, or was last.
 */
export function homeOf(
  found: readonly FoundPlaces[],
  projects: readonly Project[],
): Project | null {
  if (found.length === 0) return null;
  const has = ({ id }: Project) =>
    found.every(({ places }) => places.some(({ projectId }) => projectId === id));
  return projects.find(has) ?? null;
}

/** The one that is open comes first. The others stay in their order: last opened first. */
export function projectsToOffer(
  projects: readonly Project[],
  openId: string | null | undefined,
): Project[] {
  const open = projects.filter(({ id }) => id === openId);
  return [...open, ...projects.filter(({ id }) => id !== openId)];
}

/** What a file makes in a project, and what of it cannot be opened after all. */
export interface Taken {
  items: IntakeItem[];
  leftOut: NotOpened;
}

/** Those that have to be read to ask about them: a book has a title of its own, a zip several files. */
const READ_FIRST: ReadonlySet<string> = new Set(['epub', 'picture', 'zip']);

/** Takes one as if it had been dropped. A backup opens its own window, and leaves nothing here. */
export async function takeFile(opened: OpenedFile): Promise<Taken> {
  const standIn = standInFor(opened);
  const file = READ_FIRST.has(fileKind(opened)) ? await wholeFile(standIn) : standIn;
  if (!file) {
    return { items: [], leftOut: { ...NOTHING_LEFT_OUT, unreadable: [opened.name] } };
  }
  const { files, unopened } = await filesChosen([file]);
  const { items, skipped } = sortIncoming(files, photosTitle);
  const taken: Taken = {
    items: [],
    leftOut: { ...NOTHING_LEFT_OUT, wrongType: skipped, unreadable: unopened },
  };
  for (const item of items) {
    if ('file' in item && item.file === standIn) {
      taken.items.push(item);
      continue;
    }
    const { item: read, unreadable, isProtected } = await openItem(item);
    // What is in a book is not needed any more. Photos are sent from here, as is what a zip had in it.
    const isBook = read !== null && 'file' in read && read.file === file;
    if (read) taken.items.push(isBook ? { ...read, file: standIn } : read);
    taken.leftOut = joinLeftOut(taken.leftOut, { ...NOTHING_LEFT_OUT, unreadable, isProtected });
  }
  // A backup. Restoring it loads the page again, which must not find it waiting.
  if (isNothing(taken)) settleFiles([opened]);
  return taken;
}

export const isNothing = ({ items, leftOut }: Taken): boolean =>
  items.length === 0 && !isAnyLeftOut(leftOut);

/** Of all together: photos become one document. */
export const joinTaken = (taken: readonly Taken[]): Taken => ({
  items: taken.reduce<IntakeItem[]>((items, each) => addItems(items, each.items, photosTitle), []),
  leftOut: taken.map(({ leftOut }) => leftOut).reduce(joinLeftOut, NOTHING_LEFT_OUT),
});

export const joinLeftOut = (one: NotOpened, other: NotOpened): NotOpened => ({
  folders: [...one.folders, ...other.folders],
  wrongType: [...one.wrongType, ...other.wrongType],
  unreadable: [...one.unreadable, ...other.unreadable],
  isProtected: [...one.isProtected, ...other.isProtected],
});

/** For the steps of a new project, which show the first page of each. */
export async function incomingOf(items: readonly IntakeItem[]): Promise<Incoming> {
  const incoming: Incoming = { files: [], unopened: [] };
  for (const item of items) {
    if (item.kind === 'web') continue;
    const files = item.kind === 'images' ? item.pictures.map(({ file }) => file) : [item.file];
    for (const file of files) {
      const whole = await wholeFile(file);
      if (whole) incoming.files.push({ file: whole, folders: item.folders });
      else incoming.unopened.push(file.name);
    }
  }
  return incoming;
}

/** Whether slides and Word files can be added right away. Otherwise the project asks about that. */
async function hasOffice(): Promise<boolean> {
  const state = await getReadyRpcClient()
    .officeState()
    .catch(() => null);
  return state?.phase === 'ready';
}

/**
 * Adds to a project what it does not have yet, one after the other, and gives all of them in their
 * order. What does not make it is in the project's Add files window, saying why.
 */
export async function addToProject(
  queryClient: QueryClient,
  projectId: string,
  items: readonly IntakeItem[],
  {
    found,
    signal,
    onProgress,
  }: {
    found: readonly FoundPlaces[];
    signal: AbortSignal;
    onProgress: (progress: { current: number; total: number }) => void;
  },
): Promise<Resource[]> {
  const placeOf = (item: IntakeItem): Resource | undefined => {
    if (!('file' in item)) return undefined;
    const id = openedIdOf(item.file);
    return found
      .find(({ file }) => file.id === id)
      ?.places.find((place) => place.projectId === projectId);
  };
  // A list with only the new files in it would pass for all that the project has.
  await queryClient.query({ ...resourcesQueryOptions(projectId, true), staleTime: 'static' });
  const places = new Map(items.map((item) => [item.id, placeOf(item)]));
  const missing = items.filter(({ id }) => !places.get(id));
  const office = missing.some(needsOffice) && (await hasOffice());
  const left: IntakeItem[] = [];
  let current = 0;
  // The last one first: a project lists its newest file at the top.
  for (const item of missing.toReversed()) {
    if (signal.aborted || (needsOffice(item) && !office)) {
      left.unshift(item);
      continue;
    }
    current += 1;
    onProgress({ current, total: missing.length });
    try {
      places.set(item.id, await addItem(queryClient, projectId, item, { signal }));
    } catch (err) {
      left.unshift(signal.aborted ? item : { ...item, error: whyNotAdded(err) });
    }
  }
  if (left.length > 0) reportNotAdded(projectId, { items: left });
  return items.flatMap(({ id }) => places.get(id) ?? []);
}
