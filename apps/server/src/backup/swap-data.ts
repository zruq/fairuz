import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { type SetAside, SetAsideSchema } from '@fairuz/contracts';
import { z } from 'zod';
import { moveIntoPlace, writeFileAtomic } from '../managed-files.ts';

/**
 * Puts other data in the place of what is there. It only happens at a start, before anything
 * has the database open. All of the old goes out before any of the new comes in, and which of the two
 * is going on is written down first. So every step can be done again, a start that is cut off
 * anywhere is finished by the next, and whatever is in the data folder is always of one of the two.
 */

/** All that is the learner's in the data folder. SQLite finds its changes by the name: they go along. */
const ITEMS = [
  'fairuz.sqlite-wal',
  'fairuz.sqlite-shm',
  'fairuz.sqlite-journal',
  'fairuz.sqlite',
  'library',
  'profile.md',
  'plugins',
];
const DATABASE = 'fairuz.sqlite';

const WORK = 'restore';
const STAGED = join(WORK, 'new');
const BEFORE = 'before-restore';
const STATE = join(WORK, 'state.json');
/** In a folder with what was set aside. */
const ABOUT = 'about.json';
/** Starts that never got to an end: after so many, the new data is what is wrong. */
const MOST_TRIES = 2;

/** Where a backup is unpacked to. */
export const stagedDir = (dataDir: string): string => join(dataDir, STAGED);

const StateSchema = z.object({
  step: z.enum([
    /** What comes is whole. Nothing has moved. */
    'ready',
    /** The old goes out. All that is in the data folder is old. */
    'out',
    /** The new comes in. All that is there is new. */
    'in',
    /** All of the new is there, and Fairuz has not started with it yet. */
    'trial',
    /** It has. From here on there is no way back but the one the learner chooses. */
    'kept',
    /** The new goes out again, to `from`. All that is there is new. */
    'back_out',
    /** The old comes in again. All that is there is old. */
    'back_in',
  ]),
  /** Starts with the new data so far. */
  tries: z.number().int().nonnegative(),
  /** The folder with what comes, in the data folder. */
  from: z.string().min(1),
  /** The folder in `BEFORE` for what goes. */
  id: SetAsideSchema.shape.id,
  at: SetAsideSchema.shape.at,
  /** How many projects there were, to tell by later, and how many come. */
  projects: SetAsideSchema.shape.projects,
  coming: SetAsideSchema.shape.projects,
  /** Nothing in it is worth going back to, as on a new computer. */
  isUnused: z.boolean(),
});
type State = z.infer<typeof StateSchema>;

/** Also a link that leads nowhere. */
const isThere = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

const readState = (dataDir: string): State | null => readJson(join(dataDir, STATE), StateSchema);

/** Null when it is not there, or is not what was written. */
function readJson<T>(path: string, schema: z.ZodType<T>): T | null {
  try {
    return schema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`[fairuz] ${path}:`, err);
    return null;
  }
}

function enter(dataDir: string, state: State): State {
  writeFileAtomic(join(dataDir, STATE), JSON.stringify(state));
  return state;
}

/** Moves what is there from one folder to the other. What was moved already is not there any more. */
function moveItems(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const name of ITEMS) {
    const [source, target] = [join(from, name), join(to, name)];
    if (!isThere(source)) continue;
    const link = lstatSync(source).isSymbolicLink() ? readlinkSync(source) : null;
    if (link === null || isAbsolute(link)) {
      moveIntoPlace(source, target);
      continue;
    }
    // From another folder it would lead somewhere else.
    if (!isThere(target)) symlinkSync(resolve(dirname(source), link), target);
    rmSync(source);
  }
}

/** What there is now, for whoever goes back to it. */
export interface Leaving {
  projects: number;
  isUnused: boolean;
}

/** From here on, the next start puts what is in `from` in the place of what is there. */
function makeReady(dataDir: string, from: string, coming: number, leaving: Leaving): void {
  mkdirSync(join(dataDir, WORK), { recursive: true });
  enter(dataDir, { step: 'ready', tries: 0, from, ...now(), coming, ...leaving });
}

/** A name for a folder in `BEFORE`, and when that is. */
function now(): Pick<State, 'id' | 'at'> {
  const at = new Date().toISOString();
  // Never the name of another one: the two would be mixed.
  return { id: `${at.replaceAll(/[:.]/g, '-')}-${randomBytes(4).toString('hex')}`, at };
}

/** Makes the folder for what is set aside. It says what it is before anything is in it. */
function makeSetAside(dataDir: string, about: Pick<State, 'id' | 'at' | 'projects'>): string {
  const { id, at, projects } = about;
  const folder = join(BEFORE, id);
  mkdirSync(join(dataDir, folder), { recursive: true });
  writeFileAtomic(join(dataDir, folder, ABOUT), JSON.stringify({ id, at, projects }));
  return folder;
}

export const useStaged = (dataDir: string, coming: number, leaving: Leaving): void =>
  makeReady(dataDir, STAGED, coming, leaving);

/** What is there now is set aside in turn, so that nothing made since is lost. */
export function useSetAside(dataDir: string, id: string, leaving: Leaving): void {
  const about = listSetAside(dataDir).find((one) => one.id === id);
  if (!about) throw new Error(`Nothing was set aside as ${id}`);
  makeReady(dataDir, join(BEFORE, id), about.projects, leaving);
}

/** The folders could not change places, and are as they were. */
class SwapError extends Error {}
export const isSwapError = (err: unknown): boolean => err instanceof SwapError;

export interface Swap {
  /** The app has started with it: what was only needed until then goes. */
  keep: () => void;
  /** It has not: everything is where it was. Nothing may have the database open. */
  undo: () => void;
}

/**
 * Call it before the database is opened. Null when nothing waits. Throws when the two could not change
 * places, now or at an earlier start that did not get to say so: what was there is there again.
 */
export function finishSwap(dataDir: string): Swap | null {
  let state = readState(dataDir);
  if (state === null || state.step === 'kept') {
    clearUp(dataDir, state);
    return null;
  }
  if (state.step === 'back_out' || state.step === 'back_in') {
    undo(dataDir, state);
    throw new SwapError('An earlier start could not finish the restore');
  }
  if (state.step === 'trial' && state.tries >= MOST_TRIES) {
    undo(dataDir, state);
    throw new SwapError('Fairuz did not start with the data of the backup');
  }
  const wasThere = state.step === 'trial';
  try {
    if (state.step === 'ready') {
      makeSetAside(dataDir, state);
      state = enter(dataDir, { ...state, step: 'out' });
    }
    if (state.step === 'out') {
      moveItems(dataDir, join(dataDir, BEFORE, state.id));
      state = enter(dataDir, { ...state, step: 'in' });
    }
    if (state.step === 'in') moveItems(join(dataDir, state.from), dataDir);
    // Counted here in any case: something may have been done with it since the first start.
    state = { ...state, step: 'trial', tries: state.tries + 1 };
    enter(dataDir, state);
  } catch (err) {
    if (!wasThere) {
      undo(dataDir, state);
      throw new SwapError((err as Error).message, { cause: err });
    }
    // All of it was in place already. Only that this is another start could not be written down.
    console.warn('[fairuz] a restore could not be finished:', err);
  }
  const tried = state;
  return {
    keep: () => clearUp(dataDir, enter(dataDir, { ...tried, step: 'kept' })),
    undo: () => undo(dataDir, tried),
  };
}

/** Puts back what was there, from wherever the swap got to. */
function undo(dataDir: string, from: State): void {
  let state = from;
  if (state.step === 'in' || state.step === 'trial') {
    // More than one start had it: something may have been done with it in between, so it is kept.
    const isUsed = state.tries > 1 && state.from === STAGED;
    const to = isUsed ? makeSetAside(dataDir, { ...now(), projects: state.coming }) : state.from;
    state = enter(dataDir, { ...state, step: 'back_out', from: to });
  }
  if (state.step === 'back_out') {
    // All that is there, also what the start that failed has made.
    moveItems(dataDir, join(dataDir, state.from));
  }
  if (state.step !== 'ready') {
    // From here on, a start must not go on with the swap: what comes may be half cleared up.
    if (state.step !== 'back_in') state = enter(dataDir, { ...state, step: 'back_in' });
    moveItems(join(dataDir, BEFORE, state.id), dataDir);
  }
  clearUp(dataDir, null);
}

/** Removes what was only needed on the way, and what has nothing in it. */
function clearUp(dataDir: string, kept: State | null): void {
  try {
    if (kept?.isUnused) removeSetAside(join(dataDir, BEFORE, kept.id));
    // First: with it, a start would go on with what is left of the rest.
    rmSync(join(dataDir, STATE), { force: true, maxRetries: 10, retryDelay: 50 });
    rmSync(join(dataDir, WORK), { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    for (const folder of foldersOf(dataDir)) {
      // Emptied by going back to it, or cut off in the middle of a deletion.
      if (!isThere(join(folder, DATABASE))) rmSync(folder, { recursive: true, force: true });
    }
  } catch (err) {
    // The data is where it belongs. The next start tries again.
    console.warn('[fairuz] what is left of a restore could not be removed:', err);
  }
}

/** The newest first. */
export function listSetAside(dataDir: string): SetAside[] {
  return foldersOf(dataDir)
    .flatMap((folder) => {
      const about = readJson(join(folder, ABOUT), SetAsideSchema.omit({ bytes: true }));
      return about && isThere(join(folder, DATABASE)) ? [{ ...about, bytes: sizeOf(folder) }] : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

export function deleteSetAside(dataDir: string, id: string): void {
  removeSetAside(join(dataDir, BEFORE, SetAsideSchema.shape.id.parse(id)));
}

/** The database first: without it, the rest is cleared up by the next start. */
function removeSetAside(folder: string): void {
  rmSync(join(folder, DATABASE), { force: true });
  rmSync(folder, { recursive: true, force: true });
}

function foldersOf(dataDir: string): string[] {
  const all = join(dataDir, BEFORE);
  if (!existsSync(all)) return [];
  // Systems put files of their own into any folder.
  const entries = readdirSync(all, { withFileTypes: true });
  return entries.filter((one) => one.isDirectory()).map(({ name }) => join(all, name));
}

function sizeOf(folder: string): number {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);
}
