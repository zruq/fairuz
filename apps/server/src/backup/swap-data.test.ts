import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createTestDir, removeTestDir } from '../test-support.ts';
import {
  deleteSetAside,
  finishSwap,
  isSwapError,
  listSetAside,
  stagedDir,
  type Swap,
  useSetAside,
  useStaged,
} from './swap-data.ts';

/**
 * Changes to the disk are counted. Before the one with the number `fails` there is an error, once, as
 * when another program holds a file. From the one with the number `killed` on, nothing works any more.
 */
const trouble = vi.hoisted(() => ({ step: 0, fails: Infinity, killed: Infinity }));
const expectTrouble = (what: { fails?: number; killed?: number } = {}) =>
  Object.assign(trouble, { step: 0, fails: Infinity, killed: Infinity }, what);

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>();
  const count = () => {
    // Each takes a moment, by which what is set aside is told apart.
    vi.advanceTimersByTime(1);
    const step = trouble.step++;
    if (step >= trouble.killed) throw new Error('KILLED');
    if (step === trouble.fails) throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
  };
  /** One after the other, as the system does it. */
  const remove = (path: string) => {
    const entry = original.lstatSync(path, { throwIfNoEntry: false });
    if (!entry) return;
    if (entry.isDirectory()) {
      for (const name of original.readdirSync(path).sort()) remove(`${path}/${name}`);
    }
    count();
    original.rmSync(path, { recursive: true });
  };
  return {
    ...original,
    renameSync: (from: string, to: string) => {
      count();
      original.renameSync(from, to);
    },
    rmSync: remove,
    // Waiting for the disk only makes this slow.
    fsyncSync: () => {},
  };
});

let dir: string;
beforeEach(() => {
  dir = createTestDir('swap-');
  expectTrouble();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  expectTrouble();
  removeTestDir(dir);
  vi.useRealTimers();
});

function put(folder: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  }
}
/** All files in the folder that the learner has, with what is in them. */
function got(folder: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('about.json'))
      .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
      .map((name) => name.replaceAll(sep, '/'))
      .filter((name) => !/^(?:restore|before-restore)\//.test(name))
      .sort()
      .map((name) => [name, readFileSync(join(folder, name), 'utf8')]),
  );
}
const OLD = {
  'fairuz.sqlite': 'old',
  'fairuz.sqlite-wal': 'old changes',
  'library/pdfs/old.pdf': 'old book',
  'profile.md': 'about me',
};
const USED = { projects: 3, isUnused: false };
const NEW = {
  'fairuz.sqlite': 'new',
  'library/pdfs/new.pdf': 'new book',
  'plugins/timer/index.js': 'code',
};
function ready(): void {
  put(dir, OLD);
  put(stagedDir(dir), NEW);
  useStaged(dir, 1, USED);
}
/** As in `startAfterRestore`: false when it goes on with what was there before. */
function nextStart(work: (swap: Swap) => void): boolean {
  let swap: Swap | null = null;
  try {
    swap = finishSwap(dir);
  } catch (err) {
    if (!isSwapError(err)) throw err;
    return false;
  }
  if (swap) work(swap);
  return swap !== null;
}
const aside = (index = 0) => join(dir, 'before-restore', listSetAside(dir)[index]!.id);

it('does nothing when nothing waits, and clears what never got ready', () => {
  put(dir, OLD);
  put(stagedDir(dir), NEW);
  expect(finishSwap(dir)).toBeNull();
  expect(got(dir)).toEqual(OLD);
  expect(existsSync(join(dir, 'restore'))).toBe(false);
});

it('puts the new in place and sets the old aside, whole', () => {
  ready();
  finishSwap(dir)!.keep();
  expect(got(dir)).toEqual(NEW);
  expect(got(aside())).toEqual(OLD);
  expect(listSetAside(dir)).toMatchObject([{ projects: 3, bytes: expect.any(Number) }]);
  expect(existsSync(join(dir, 'restore'))).toBe(false);
  expect(finishSwap(dir)).toBeNull();
  expect(got(dir)).toEqual(NEW);
});

it('does not set aside a Fairuz that nobody used yet', () => {
  put(dir, { 'fairuz.sqlite': 'empty' });
  put(stagedDir(dir), NEW);
  useStaged(dir, 1, { projects: 0, isUnused: true });
  finishSwap(dir)!.keep();
  expect(got(dir)).toEqual(NEW);
  expect(listSetAside(dir)).toEqual([]);
});

it('is as before when the app does not start with it', () => {
  ready();
  finishSwap(dir)!.undo();
  expect(got(dir)).toEqual(OLD);
  expect(listSetAside(dir)).toEqual([]);
  expect(finishSwap(dir)).toBeNull();
});

/** What a server does as soon as it starts, also when it does not get to the end of that. */
const startOn = () =>
  put(dir, {
    'fairuz.sqlite-wal': 'changes of the new',
    'library/crops/made.png': 'picture',
    'profile.md': 'about somebody',
    'plugins/other/index.js': 'more code',
  });

it('leaves nothing of the new beside the old, such as changes to its database', () => {
  put(dir, { 'fairuz.sqlite': 'old' });
  put(stagedDir(dir), { 'fairuz.sqlite': 'new' });
  useStaged(dir, 1, USED);
  const swap = finishSwap(dir)!;
  startOn();
  swap.undo();
  expect(got(dir)).toEqual({ 'fairuz.sqlite': 'old' });
  expect(listSetAside(dir)).toEqual([]);
  expect(existsSync(join(dir, 'restore'))).toBe(false);
});

it('never drops data that Fairuz has once started with', () => {
  ready();
  const swap = finishSwap(dir)!;
  startOn();
  expectTrouble({ killed: 0 });
  // It could not be written down that all is well.
  expect(() => swap.keep()).toThrow('KILLED');
  expectTrouble();
  put(dir, { 'library/pdfs/since.pdf': 'added since' });
  // Another day something else is wrong, such as a full disk.
  finishSwap(dir)!.undo();
  expect(got(dir)).toEqual(OLD);
  expect(got(aside())).toMatchObject({ ...NEW, 'library/pdfs/since.pdf': 'added since' });
});

it('keeps work done since the first start, wherever the way back is cut off', () => {
  for (let at = 0; ; at++) {
    removeTestDir(dir);
    mkdirSync(dir);
    ready();
    finishSwap(dir);
    // That it works could not be written down. Another day it does not start.
    const since = { 'fairuz.sqlite-wal': 'work since', 'library/pdfs/since.pdf': 'added since' };
    put(dir, since);
    expectTrouble({ killed: at });
    let isDone = true;
    try {
      nextStart((swap) => swap.undo());
    } catch {
      isDone = false;
    }
    if (trouble.step > at) isDone = false;
    expectTrouble();
    if (!isDone) nextStart((swap) => swap.undo());
    expect(got(dir), `cut off at ${at}`).toEqual(OLD);
    expect(got(aside()), `cut off at ${at}`).toEqual({ ...NEW, ...since });
    if (isDone) break;
  }
});

it('never goes on with a backup that is half cleared up', () => {
  for (let fails = 0; fails < 10; fails++) {
    for (let killed = fails + 1; killed < fails + 25; killed++) {
      removeTestDir(dir);
      mkdirSync(dir);
      ready();
      expectTrouble({ fails, killed });
      try {
        nextStart((swap) => swap.keep());
      } catch {
        // Killed on the way back.
      }
      expectTrouble();
      nextStart((swap) => swap.keep());
      const isNew = got(dir)['fairuz.sqlite'] === 'new';
      expect(got(dir), `${fails}, ${killed}`).toEqual(isNew ? NEW : OLD);
      if (isNew) expect(got(aside())).toEqual(OLD);
    }
  }
});

it('is not stopped by files that are none of ours', () => {
  ready();
  finishSwap(dir)!.keep();
  put(join(dir, 'before-restore'), {
    '.DS_Store': 'x',
    'odd/fairuz.sqlite': 'x',
    'odd/about.json': '',
  });
  expect(finishSwap(dir)).toBeNull();
  expect(listSetAside(dir)).toHaveLength(1);
  put(dir, { 'restore/state.json': '{"step":' });
  expect(finishSwap(dir)).toBeNull();
  expect(got(dir)).toEqual(NEW);
});

it('goes back by itself when it never gets to the end of a start', () => {
  ready();
  finishSwap(dir);
  startOn();
  finishSwap(dir);
  expect(() => finishSwap(dir)).toThrow('did not start');
  expect(got(dir)).toEqual(OLD);
  expect(got(aside())).toMatchObject({ 'fairuz.sqlite': 'new' });
  expect(finishSwap(dir)).toBeNull();
});

it.skipIf(process.platform === 'win32')('follows a library that is somewhere else', () => {
  put(dir, { 'fairuz.sqlite': 'old', 'elsewhere/pdfs/old.pdf': 'old book' });
  symlinkSync('elsewhere', join(dir, 'library'));
  put(stagedDir(dir), NEW);
  useStaged(dir, 1, USED);
  finishSwap(dir)!.keep();
  const { id } = listSetAside(dir)[0]!;
  const read = (folder: string) => readFileSync(join(folder, 'library/pdfs/old.pdf'), 'utf8');
  expect(read(join(dir, 'before-restore', id))).toBe('old book');
  useSetAside(dir, id, USED);
  finishSwap(dir)!.keep();
  expect(read(dir)).toBe('old book');
});

describe('cut off anywhere', () => {
  /** Runs it again and again, each time killed one step later, and then to its end. */
  function killedAtEveryStep(run: () => void, check: () => void, begin = ready): number {
    for (let at = 0; ; at++) {
      expectTrouble({ killed: at });
      try {
        run();
      } catch (err) {
        if ((err as Error).message !== 'KILLED') throw err;
      }
      const isDone = trouble.step <= at;
      expectTrouble();
      check();
      if (isDone) return at;
      removeTestDir(dir);
      mkdirSync(dir);
      begin();
    }
  }

  it('has either all of the old or all of the new after the next start', () => {
    ready();
    const steps = killedAtEveryStep(
      () => finishSwap(dir)!.keep(),
      () => {
        finishSwap(dir)?.keep();
        const now = got(dir);
        const isNew = now['fairuz.sqlite'] === 'new';
        expect(now).toEqual(isNew ? NEW : OLD);
        if (isNew) expect(got(aside())).toEqual(OLD);
        else expect(listSetAside(dir)).toEqual([]);
      },
    );
    expect(steps).toBeGreaterThan(10);
  });

  it('has both of the two whole when it was cut off on the way to what was set aside', () => {
    const begin = () => {
      put(dir, OLD);
      put(stagedDir(dir), NEW);
      useStaged(dir, 1, USED);
      finishSwap(dir)!.keep();
      useSetAside(dir, listSetAside(dir)[0]!.id, USED);
    };
    begin();
    killedAtEveryStep(
      () => finishSwap(dir)!.keep(),
      () => {
        finishSwap(dir)?.keep();
        expect(got(dir)).toEqual(OLD);
        expect(listSetAside(dir)).toHaveLength(1);
        expect(got(aside())).toEqual(NEW);
      },
      begin,
    );
  });

  it('goes back to all of the old when it was cut off on the way back', () => {
    ready();
    killedAtEveryStep(
      () => {
        const swap = finishSwap(dir)!;
        startOn();
        swap.undo();
      },
      () => {
        // The app does not start with the new this time either.
        nextStart((swap) => swap.undo());
        expect(got(dir)).toEqual(OLD);
        // At most the new, and never a part of the old.
        for (const { id } of listSetAside(dir)) {
          expect(got(join(dir, 'before-restore', id))['fairuz.sqlite']).toBe('new');
        }
      },
    );
  });
});

it('puts everything back when one thing cannot be moved', () => {
  let failed = 0;
  for (let fails = 0; fails < 12; fails++) {
    removeTestDir(dir);
    mkdirSync(dir);
    ready();
    expectTrouble({ fails });
    let swap: ReturnType<typeof finishSwap> = null;
    try {
      swap = finishSwap(dir);
    } catch {
      // Said by whoever started it.
    }
    expectTrouble();
    expect(got(dir)).toEqual(swap ? NEW : OLD);
    if (!swap) expect(listSetAside(dir)).toEqual([]);
    failed += swap ? 0 : 1;
  }
  expect(failed).toBeGreaterThan(6);
});

it('goes back, and forth, and never drops what a first restore set aside', () => {
  ready();
  finishSwap(dir)!.keep();
  const first = listSetAside(dir)[0]!.id;
  // That was the wrong one.
  put(stagedDir(dir), { 'fairuz.sqlite': 'right' });
  useStaged(dir, 1, USED);
  finishSwap(dir)!.keep();
  expect(got(dir)).toEqual({ 'fairuz.sqlite': 'right' });
  expect(listSetAside(dir)).toHaveLength(2);
  expect(got(join(dir, 'before-restore', first))).toEqual(OLD);

  useSetAside(dir, first, { projects: 1, isUnused: false });
  finishSwap(dir)!.keep();
  expect(got(dir)).toEqual(OLD);
  expect(listSetAside(dir).map(({ projects }) => projects)).toEqual([1, 3]);
  expect(got(aside())).toEqual({ 'fairuz.sqlite': 'right' });

  deleteSetAside(dir, listSetAside(dir)[0]!.id);
  expect(got(aside())).toEqual(NEW);
  expect(() => useSetAside(dir, '../library', USED)).toThrow();
  expect(() => deleteSetAside(dir, '..')).toThrow();
  expect(got(dir)).toEqual(OLD);
});
