import type { Resource } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { readBook } from '../lib/book.ts';
import {
  addItems,
  type IntakeItem,
  sortIncoming,
  splitSeparate,
  webItem,
} from '../lib/file-intake.ts';
import type { Incoming } from '../lib/incoming-files.ts';
import { photosTitle } from '../lib/photos-title.ts';
import { addItem, whyNotAdded } from './add-item.ts';
import { getReadyRpcClient } from './use-workbench-data.ts';

export interface NotAdded {
  items: IntakeItem[];
  /** Names of files of a kind that cannot be added. */
  skipped: string[];
  /** Names of files that did not open. */
  unopened: string[];
}

export interface AddProgress {
  /** The document being added, from 1. */
  current: number;
  total: number;
  /** Of all the work, 0 to 1. */
  fraction: number;
}

/** Files on their way into a project: what was chosen or dropped, and adding it. */
export function useAddFiles(projectId: string | undefined) {
  const queryClient = useQueryClient();
  const [items, setItems] = useState<IntakeItem[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [unopened, setUnopened] = useState<string[]>([]);
  const [reading, setReading] = useState(0);
  const [progress, setProgress] = useState<AddProgress | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const run = useRef<AbortController | null>(null);
  /** New each time the list is cleared: a big zip can open after its window closed. */
  const round = useRef(0);

  const change = useCallback(function change<Item extends IntakeItem>(
    item: Item,
    changes: Partial<Item> | ((now: Item) => Partial<Item>),
  ): void {
    setItems((prev) =>
      prev.map((now) => {
        if (now.id !== item.id) return now;
        const made = typeof changes === 'function' ? changes(now as Item) : changes;
        return { ...now, ...made } as Item;
      }),
    );
  }, []);

  /** A link that is there already is not added twice. */
  const takeLinks = useCallback((addresses: readonly string[]): void => {
    setItems((prev) => [
      ...prev,
      ...addresses
        .filter((address) => !prev.some((item) => item.kind === 'web' && item.address === address))
        .map(webItem),
    ]);
  }, []);

  const take = useCallback(
    async (incoming: Promise<Incoming>): Promise<void> => {
      const mine = round.current;
      setReading((n) => n + 1);
      try {
        const { files, unopened: closed, links = [] } = await incoming;
        if (round.current !== mine) return;
        const sorted = sortIncoming(files, photosTitle);
        setItems((prev) => addItems(prev, sorted.items, photosTitle));
        takeLinks(links);
        setSkipped((prev) => [...new Set([...prev, ...sorted.skipped])]);
        setUnopened((prev) => [...new Set([...prev, ...closed])]);
        for (const item of sorted.items) {
          if (item.kind !== 'epub') continue;
          readBook(item.file).then(
            ({ title }) => {
              // Unless the learner has named it meanwhile.
              if (title) change(item, (now) => (now.title === item.title ? { title } : {}));
            },
            // Adding it says what is wrong.
            () => {},
          );
        }
      } finally {
        if (round.current === mine) setReading((n) => n - 1);
      }
    },
    [change, takeLinks],
  );

  /** Files that could not be added elsewhere, saying why, to try again here. */
  const takeBack = useCallback((left: NotAdded): void => {
    setItems((prev) => [...prev, ...left.items]);
    setSkipped((prev) => [...new Set([...prev, ...left.skipped])]);
    setUnopened((prev) => [...new Set([...prev, ...left.unopened])]);
  }, []);

  function clear(): void {
    run.current?.abort();
    run.current = null;
    round.current += 1;
    setProgress(null);
    setSettingUp(false);
    setSetupError(null);
    setItems([]);
    setSkipped([]);
    setUnopened([]);
    setReading(0);
  }

  /** Sets LibreOffice up, which stopping stops too. False when it is not there afterwards. */
  async function setUpOffice(signal: AbortSignal): Promise<boolean> {
    const mine = round.current;
    const client = getReadyRpcClient();
    const stop = () => void client.stopOfficeSetup().catch(() => {});
    signal.addEventListener('abort', stop);
    setSettingUp(true);
    try {
      await client.setUpOffice();
      return !signal.aborted;
    } catch (err) {
      if (!signal.aborted) setSetupError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      signal.removeEventListener('abort', stop);
      if (round.current === mine) setSettingUp(false);
    }
  }

  function remove(item: IntakeItem): void {
    setItems((prev) => prev.filter((other) => other.id !== item.id));
  }

  /**
   * Adds them one after the other, the last first: the project lists its newest file at the top, so
   * they end up there in the order shown here. What was added leaves the list; what was not stays,
   * saying why. Returns the one at the top, and whether all were added; null when the list was
   * cleared meanwhile, since what is on screen by then is something else.
   */
  async function add(options: {
    /** Some need LibreOffice, and it is not there yet. */
    setUpOffice: boolean;
    /** A web address that is still in its field. */
    typedLink: string | null;
  }): Promise<{ top: Resource | null; complete: boolean } | null> {
    if (!projectId || run.current) return null;
    const mine = round.current;
    const controller = new AbortController();
    const { signal } = controller;
    run.current = controller;
    const all = options.typedLink ? [...items, webItem(options.typedLink)] : items;
    const jobs = splitSeparate(all).map((item) => ({ ...item, error: null }));
    setItems(jobs);
    setSetupError(null);

    let top: Resource | null = null;
    let left = jobs.length;
    const stepsOf = (item: IntakeItem) => (item.kind === 'images' ? item.pictures.length + 1 : 1);
    const allSteps = jobs.reduce((sum, item) => sum + stepsOf(item), 0);
    let before = 0;
    try {
      if (options.setUpOffice && !(await setUpOffice(signal))) return null;
      for (const [index, item] of jobs.toReversed().entries()) {
        if (signal.aborted) break;
        const total = jobs.length;
        let steps = 0;
        const report = () => {
          if (round.current !== mine) return;
          setProgress({ current: index + 1, total, fraction: (before + steps) / allSteps });
        };
        report();
        try {
          top = await addItem(queryClient, projectId, item, {
            signal,
            onPicture: () => {
              steps += 1;
              report();
            },
          });
          left -= 1;
          setItems((prev) => prev.filter((other) => other.id !== item.id));
        } catch (err) {
          if (signal.aborted) break;
          const error = whyNotAdded(err);
          setItems((prev) =>
            prev.map((other) => (other.id === item.id ? { ...other, error } : other)),
          );
        }
        before += stepsOf(item);
      }
      return round.current === mine ? { top, complete: left === 0 } : null;
    } finally {
      if (round.current === mine) {
        run.current = null;
        setProgress(null);
      }
    }
  }

  return {
    items,
    /** Names of files of a kind that cannot be added. */
    skipped,
    /** Names of zips, folders and files that did not open. */
    unopened,
    /** Folders and zips are being read. */
    reading: reading > 0,
    /** LibreOffice is being set up, before anything is added. */
    settingUp,
    /** Why it was not. */
    setupError,
    /** Null when nothing is being added. */
    progress,
    take,
    takeLinks,
    takeBack,
    change,
    remove,
    clear,
    add,
    /** At once while LibreOffice is set up, else after the file being added now. */
    stop: () => run.current?.abort(),
  };
}

export type AddFiles = ReturnType<typeof useAddFiles>;
