import { type InkChange, type InkStroke, MAX_STROKES_PER_CHANGE } from '@fairuz/contracts';
import {
  type QueryClient,
  queryOptions,
  skipToken,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { create } from 'zustand';
import { RpcError } from '../lib/server-messages.ts';
import { registerEditor } from './autosave.ts';
import {
  changeInk,
  INK_WINDOW,
  inkMoment,
  inkMoved,
  inkOf,
  type InkOfFile,
  NO_INK,
  updateInk,
} from './ink-cache.ts';
import { queryKeys } from './query-keys.ts';
import { getReadyRpcClient, useRpcReady } from './use-workbench-data.ts';

/** How long after a failure what was not saved is sent again. */
const AGAIN_MS = 3_000;
/** So many refusals in a row, and it is not about one stroke. */
const MOST_REFUSED = 5;
const NOTHING: InkChange = { add: [], remove: [] };
const NONE: readonly InkStroke[] = [];

/** Files with ink that the server could not take yet, for the learner to know. */
const useUnsaved = create<{ files: ReadonlySet<string> }>()(() => ({ files: new Set() }));
function sayUnsaved(resourceId: string, isUnsaved: boolean): void {
  const { files } = useUnsaved.getState();
  if (files.has(resourceId) === isUnsaved) return;
  const next = new Set(files);
  if (isUnsaved) next.add(resourceId);
  else next.delete(resourceId);
  useUnsaved.setState({ files: next });
}

/**
 * Saves the ink of one file, one change after the other, as it is drawn. It goes on when the reader
 * is closed, and before the window closes everything is waited for. What fails is kept and sent
 * again, before what came after it.
 */
class InkSaver {
  readonly #resourceId: string;
  #add = new Map<string, InkStroke>();
  #remove = new Set<string>();
  /** On its way to the server. */
  #sending = NOTHING;
  /** Strokes that the server has, or may have. Others need not be erased there. */
  readonly #known = new Set<string>();
  /** The server refused something. From then on each goes by itself, and holds up no other. */
  #isOneByOne = false;
  #work: Promise<void> | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #unregister: (() => void) | null = null;

  constructor(resourceId: string) {
    this.#resourceId = resourceId;
  }

  change({ add, remove }: InkChange): void {
    for (const id of remove) {
      if (this.#add.delete(id) && !this.#known.has(id)) continue;
      this.#remove.add(id);
    }
    for (const stroke of add) {
      this.#remove.delete(stroke.id);
      this.#add.delete(stroke.id);
      this.#add.set(stroke.id, stroke);
    }
    this.#unregister ??= registerEditor(this.flush);
    void this.flush().catch(() => undefined);
  }

  /** Resolves once the server has everything. */
  flush = (): Promise<void> => {
    clearTimeout(this.#timer);
    this.#work ??= this.#sendAll().then(
      () => {
        this.#work = null;
        // Drawn in the very moment that the last one was done.
        return this.#hasWaiting() ? this.flush() : undefined;
      },
      (err: unknown) => {
        this.#work = null;
        throw err;
      },
    );
    return this.#work;
  };

  /** What the server said it has, with what it has not heard of yet. */
  withUnsaved(ink: InkOfFile): InkOfFile {
    for (const strokes of ink.values()) for (const { id } of strokes) this.#known.add(id);
    return changeInk(changeInk(ink, this.#sending), this.#waiting());
  }

  #waiting(): InkChange {
    return { add: [...this.#add.values()], remove: [...this.#remove] };
  }

  #hasWaiting(): boolean {
    return this.#add.size > 0 || this.#remove.size > 0;
  }

  #take(): InkChange {
    if (this.#isOneByOne) {
      const [stroke] = this.#add.values();
      const [id] = this.#remove;
      if (stroke) this.#add.delete(stroke.id);
      else if (id !== undefined) this.#remove.delete(id);
      return stroke ? { add: [stroke], remove: [] } : { add: [], remove: id ? [id] : [] };
    }
    const add = [...this.#add.values()].slice(0, MAX_STROKES_PER_CHANGE);
    const remove = [...this.#remove].slice(0, MAX_STROKES_PER_CHANGE);
    for (const { id } of add) this.#add.delete(id);
    for (const id of remove) this.#remove.delete(id);
    return { add, remove };
  }

  async #sendAll(): Promise<void> {
    /** In a row. */
    let refused = 0;
    while (this.#hasWaiting()) {
      this.#sending = this.#take();
      for (const { id } of this.#sending.add) this.#known.add(id);
      try {
        await getReadyRpcClient().changeInk(this.#resourceId, INK_WINDOW, this.#sending);
      } catch (err) {
        if (isFileGone(err)) return this.#forget();
        const wasAlone = this.#isOneByOne;
        // Not when nothing answers: then nothing is wrong with what was sent.
        this.#isOneByOne ||= err instanceof RpcError;
        this.#takeBack();
        sayUnsaved(this.#resourceId, true);
        if (this.#isOneByOne) {
          refused += wasAlone ? 1 : 0;
          if (refused < Math.min(MOST_REFUSED, this.#add.size + this.#remove.size)) continue;
        }
        this.#timer = setTimeout(() => void this.flush().catch(() => undefined), AGAIN_MS);
        throw err;
      }
      this.#sending = NOTHING;
      refused = 0;
      inkMoved(this.#resourceId);
    }
    this.#forget();
  }

  /** What failed goes in front of what came after it, which counts where both are about a stroke. */
  #takeBack(): void {
    const { add, remove } = this.#sending;
    this.#sending = NOTHING;
    if (this.#isOneByOne) {
      // Behind the others, which may be fine.
      for (const stroke of add) {
        if (!this.#add.has(stroke.id) && !this.#remove.has(stroke.id)) {
          this.#add.set(stroke.id, stroke);
        }
      }
      for (const id of remove) if (!this.#add.has(id)) this.#remove.add(id);
      return;
    }
    const later = this.#waiting();
    this.#add = new Map(add.map((stroke) => [stroke.id, stroke]));
    this.#remove = new Set(remove);
    for (const id of later.remove) {
      this.#add.delete(id);
      this.#remove.add(id);
    }
    for (const stroke of later.add) {
      this.#remove.delete(stroke.id);
      this.#add.set(stroke.id, stroke);
    }
  }

  #forget(): void {
    this.#isOneByOne = false;
    this.#sending = NOTHING;
    this.#add.clear();
    this.#remove.clear();
    this.#unregister?.();
    this.#unregister = null;
    sayUnsaved(this.#resourceId, false);
  }
}

/** It was deleted, with its ink. */
const isFileGone = (err: unknown): boolean =>
  err instanceof RpcError && err.notice.code === 'resource_not_found';

const savers = new Map<string, InkSaver>();
function saverOf(resourceId: string): InkSaver {
  const saver = savers.get(resourceId) ?? new InkSaver(resourceId);
  savers.set(resourceId, saver);
  return saver;
}

async function loadInk(resourceId: string): Promise<InkOfFile> {
  for (;;) {
    const asked = inkMoment(resourceId);
    const { strokes } = await getReadyRpcClient().listInk(resourceId);
    // More was saved or drawn elsewhere meanwhile, and the answer may be from before that.
    if (inkMoment(resourceId) === asked) {
      return saverOf(resourceId).withUnsaved(inkOf(strokes));
    }
  }
}

export const inkQueryOptions = (resourceId: string, ready: boolean) =>
  queryOptions({
    queryKey: queryKeys.ink(resourceId),
    queryFn: ready ? () => loadInk(resourceId) : skipToken,
    // Every change comes by itself.
    staleTime: Infinity,
    structuralSharing: false,
  });

/** Shows a change at once, and saves it. */
export function drawInk(
  queryClient: QueryClient,
  resourceId: string,
  { add = [], remove = [] }: { add?: readonly InkStroke[]; remove?: readonly string[] },
): void {
  const change: InkChange = { add: [...add], remove: [...remove] };
  updateInk(queryClient, resourceId, (ink) => changeInk(ink, change));
  saverOf(resourceId).change(change);
}

export interface FileInk {
  isLoaded: boolean;
  /** Loaded, or not to be had: what waits for it can go on. */
  isSettled: boolean;
  /** The strokes of a page, the first one first: the same list until something on it changes. */
  onPage: (pageNum: number) => readonly InkStroke[];
  drawnPages: readonly number[];
  change: (change: { add?: readonly InkStroke[]; remove?: readonly string[] }) => void;
  /** Something could not be saved yet, and is tried again. */
  unsaved: boolean;
}

export function useInk(resourceId: string): FileInk {
  const queryClient = useQueryClient();
  const ready = useRpcReady();
  const { data, isError } = useQuery(inkQueryOptions(resourceId, ready));
  const unsaved = useUnsaved(({ files }) => files.has(resourceId));
  const pages = data ?? NO_INK;
  const change = useCallback<FileInk['change']>(
    (what) => drawInk(queryClient, resourceId, what),
    [queryClient, resourceId],
  );
  return useMemo(
    () => ({
      isLoaded: data !== undefined,
      isSettled: data !== undefined || isError,
      onPage: (pageNum) => pages.get(pageNum) ?? NONE,
      drawnPages: [...pages.keys()].sort((a, b) => a - b),
      change,
      unsaved,
    }),
    [data, isError, pages, change, unsaved],
  );
}
