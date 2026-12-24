import { create } from 'zustand';
import { PROJECT_NAME_MAX_CHARS } from '@fairuz/contracts';
import { type Cover, COVERS_MAX, type LeftOut, openItem } from '../lib/covers.ts';
import { addItems, type IntakeItem, nameFrom, sortIncoming, webItem } from '../lib/file-intake.ts';
import type { Incoming } from '../lib/incoming-files.ts';
import { photosTitle } from '../lib/photos-title.ts';
import { hashOf } from './give-file.ts';

/** A document of the new project, as the mark shows it. */
export interface NewFile {
  item: IntakeItem;
  /** Of its first page, or of each of its last photos. Empty when it has nothing to show. */
  covers: Cover[];
}

/** `tutor` only comes on the first run, and for whom has none. */
export type NewProjectStep = 'files' | 'tutor' | 'setup';

/** Files that were left out, by the reason, and why the project could not be made. */
export interface NewProjectProblem extends LeftOut {
  wrongType: string[];
  notMade: string | null;
}

/** Where the files go once there is a project. */
export interface FilesTaker {
  add: (item: IntakeItem) => void;
  /** Said once the project is open: files can still be opened by then. */
  leaveOut: (problem: NewProjectProblem) => void;
}

interface NewProjectState {
  /** On screen although there are projects. */
  open: boolean;
  /** The project it was started from, which giving up goes back to. */
  startedFrom: string | null;
  step: NewProjectStep;
  files: NewFile[];
  /** Files are being opened for their covers. */
  reading: boolean;
  /** The project is being made or opened. */
  opening: boolean;
  problem: NewProjectProblem | null;
  /** Null until the files step ends. From then on it is a project like any other. */
  projectId: string | null;
  /** The tutor was asked to set it up. */
  started: boolean;
  /** The chat it does that in. */
  threadId: string | null;
  start: (startedFrom: string | null) => void;
  goTo: (step: NewProjectStep) => void;
  add: (incoming: Promise<Incoming>) => Promise<void>;
  leaveOut: (unwanted: (item: IntakeItem) => boolean) => void;
  setOpening: (opening: boolean) => void;
  setNotMade: (reason: string) => void;
  /** There is a project now, which these files and later ones go to. */
  setMade: (projectId: string, taker: FilesTaker) => void;
  setStarted: () => void;
  /** The tutor is asked again, in another chat. */
  startAgain: () => void;
  /** Null once that chat is deleted: nothing here may ask for it anymore. */
  setThread: (threadId: string | null) => void;
  /** The project is open: files that are still being opened go on to it. */
  leave: () => void;
  /** Files that are still being opened are forgotten too. */
  reset: () => void;
}

const EMPTY = {
  open: false,
  startedFrom: null,
  step: 'files',
  files: [],
  reading: false,
  opening: false,
  problem: null,
  projectId: null,
  started: false,
  threadId: null,
} as const;

const NO_PROBLEM: NewProjectProblem = {
  wrongType: [],
  unreadable: [],
  isProtected: [],
  notMade: null,
};

const filesOf = (item: IntakeItem): File[] => {
  if (item.kind === 'web') return [];
  return item.kind === 'images' ? item.pictures.map(({ file }) => file) : [item.file];
};

/** One is the same for a file that is chosen again, or for a copy of one opened from outside. */
const keysOf = (file: File): string[] => {
  const hash = hashOf(file);
  return [`${file.name}/${file.size}/${file.lastModified}`, ...(hash ? [hash] : [])];
};

/** Whether files are in the steps already, by their SHA-256. Known of those opened from outside. */
export const areInSteps = (hashes: readonly (string | null)[]): boolean => {
  const { files } = useNewProject.getState();
  const inSteps = new Set(files.flatMap(({ item }) => filesOf(item).map(hashOf)));
  return hashes.length > 0 && hashes.every((hash) => hash !== null && inSteps.has(hash));
};

/** Without what is in `files` already; null when that is all of it. */
function newIn(item: IntakeItem, files: readonly NewFile[]): IntakeItem | null {
  if (item.kind === 'web') {
    const { address } = item;
    return files.some(({ item: one }) => one.kind === 'web' && one.address === address)
      ? null
      : item;
  }
  const known = new Set(files.flatMap((file) => filesOf(file.item).flatMap(keysOf)));
  const isNew = (file: File) => !keysOf(file).some((key) => known.has(key));
  if (item.kind !== 'images') return isNew(item.file) ? item : null;
  const pictures = item.pictures.filter(({ file }) => isNew(file));
  return pictures.length > 0 ? { ...item, pictures } : null;
}

/** Photos join the ones that are there, and their covers do too. */
function withFile(files: readonly NewFile[], added: NewFile): NewFile[] {
  const items = addItems(
    files.map(({ item }) => item),
    [added.item],
    photosTitle,
  );
  return items.map((item, i) => {
    const before = files[i];
    if (!before) return added;
    if (before.item === item) return before;
    return { item, covers: [...before.covers, ...added.covers].slice(-COVERS_MAX) };
  });
}

/** One new project, from its first file to when it is open. */
interface Round {
  files: NewFile[];
  taker: FilesTaker | null;
  isGivenUp: boolean;
  /** How many times files were added that are not all opened yet. */
  pending: number;
  /** Adding again waits its turn, so that files keep the order they came in. */
  queue: Promise<void>;
}

const newRound = (): Round => ({
  files: [],
  taker: null,
  isGivenUp: false,
  pending: 0,
  queue: Promise.resolve(),
});

/**
 * A new project while it is put together. It lives outside the screen, so that a look at
 * Settings loses nothing. Closing Fairuz halfway leaves an ordinary project.
 */
export const useNewProject = create<NewProjectState>()((set) => {
  let round = newRound();

  const setFiles = (mine: Round, files: NewFile[]) => {
    mine.files = files;
    if (mine === round) set({ files });
  };

  async function read(incoming: Promise<Incoming>, mine: Round) {
    const { files, unopened, links = [] } = await incoming;
    if (mine.isGivenUp) return;
    const { items, skipped } = sortIncoming(files, photosTitle);
    const problem = { ...NO_PROBLEM, wrongType: skipped, unreadable: [...unopened] };
    for (const item of [...items, ...links.map(webItem)]) {
      const fresh = newIn(item, mine.files);
      if (!fresh) continue;
      const opened = await openItem(fresh);
      if (mine.isGivenUp) return;
      problem.unreadable.push(...opened.unreadable);
      problem.isProtected = [...problem.isProtected, ...opened.isProtected];
      if (!opened.item) continue;
      const added = { item: opened.item, covers: opened.covers };
      // Photos that are on their way into the project already take no more in.
      setFiles(mine, mine.taker ? [...mine.files, added] : withFile(mine.files, added));
      mine.taker?.add(added.item);
    }
    mine.pending -= 1;
    if (mine === round) set({ reading: mine.pending > 0 });
    if (problem.wrongType.length + problem.unreadable.length + problem.isProtected.length === 0) {
      return;
    }
    if (mine !== round) {
      mine.taker?.leaveOut(problem);
      return;
    }
    set(({ problem: before }) => ({
      problem: {
        wrongType: [...(before?.wrongType ?? []), ...problem.wrongType],
        unreadable: [...(before?.unreadable ?? []), ...problem.unreadable],
        isProtected: [...(before?.isProtected ?? []), ...problem.isProtected],
        notMade: null,
      },
    }));
  }

  return {
    ...EMPTY,
    files: [],
    // Another look at one that is under way keeps it.
    start: (startedFrom) => set((s) => (s.projectId ? {} : { open: true, startedFrom })),
    // What was left out is still worth reading once the others have moved the learner on.
    goTo: (step) => set((s) => ({ step, problem: s.step === 'files' ? s.problem : null })),
    add: (incoming) => {
      const mine = round;
      if (mine.pending === 0) set({ problem: null });
      mine.pending += 1;
      set({ reading: true });
      mine.queue = mine.queue.then(() => read(incoming, mine));
      return mine.queue;
    },
    leaveOut: (unwanted) =>
      setFiles(
        round,
        round.files.filter(({ item }) => !unwanted(item)),
      ),
    setOpening: (opening) => set({ opening }),
    setNotMade: (reason) =>
      set(({ problem }) => ({
        opening: false,
        problem: { ...NO_PROBLEM, ...problem, notMade: reason },
      })),
    setMade: (projectId, taker) => {
      round.taker = taker;
      set({ projectId, open: true, opening: false });
      for (const { item } of round.files) taker.add(item);
    },
    setStarted: () => set({ started: true }),
    startAgain: () => set({ started: false, threadId: null }),
    setThread: (threadId) => set({ threadId }),
    leave: () => {
      round = newRound();
      set({ ...EMPTY, files: [] });
    },
    reset: () => {
      round.isGivenUp = true;
      round = newRound();
      set({ ...EMPTY, files: [] });
    },
  };
});

/** What a project is called until the tutor or the learner says better. Can be empty. */
export const provisionalName = (files: readonly NewFile[]): string =>
  nameFrom(files.map(({ item }) => item))
    .slice(0, PROJECT_NAME_MAX_CHARS)
    .trim();
