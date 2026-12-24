import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Editors that may hold something the server does not have yet; see `saveBeforeClose`. */
const editors = new Map<() => Promise<void>, string | undefined>();

/**
 * Saves what every open editor still holds, and says whether that worked for all of them. Those of
 * the plugin `without` send what they have, and nobody waits for them: it is being turned off.
 */
export async function saveAllEditors(without?: string): Promise<boolean> {
  const saving = [...editors].flatMap(([flush, pluginId]) => {
    const saved = flush();
    if (pluginId === undefined || pluginId !== without) return [saved];
    void saved.catch(() => undefined);
    return [];
  });
  const saved = await Promise.allSettled(saving);
  return saved.every(({ status }) => status === 'fulfilled');
}

/**
 * `flush` resolves once the server has everything. Returns a function that takes it out again. What
 * a view of a plugin holds is registered with its id.
 */
export function registerEditor(flush: () => Promise<void>, pluginId?: string): () => void {
  // Its own function each time, so that one registration never ends another.
  const entry = () => flush();
  editors.set(entry, pluginId);
  return () => {
    editors.delete(entry);
  };
}

/**
 * Saves once after a delay, or before the window closes if that comes first. Returns a function
 * that drops it: for what only counts when it lasts, such as the page someone stopped at.
 */
export function saveLater(save: () => Promise<unknown>, delayMs: number): () => void {
  const run = async () => {
    drop();
    await save();
  };
  const timer = setTimeout(() => void run().catch(() => undefined), delayMs);
  const unregister = registerEditor(run);
  const drop = () => {
    clearTimeout(timer);
    unregister();
  };
  return drop;
}

/** The last `Autosave` that changed each thing; see `Autosave.key`. */
const owners = new Map<string, Autosave>();

/** Places that say whether something is saved. */
const onlookers = new Set<() => void>();

const tellOnlookers = () => {
  for (const look of onlookers) look();
};

function onSaving(look: () => void): () => void {
  onlookers.add(look);
  return () => {
    onlookers.delete(look);
  };
}

/** Whether an editor of one of these, open or closed, has something the server may not have yet. */
export function useIsUnsaved(...keys: readonly string[]): boolean {
  return useSyncExternalStore(onSaving, () =>
    keys.some((key) => owners.get(key)?.isUnsaved ?? false),
  );
}

/** The key of a plugin's item. Core's own editors have theirs: `note:…`, `quiz:…`. */
export const itemSaveKey = (itemId: string) => `item:${itemId}`;

/** Sends what an editor of `key`, open or closed, could not save. For code that saves it directly. */
export async function saveUnsaved(key: string): Promise<void> {
  await owners.get(key)?.flush();
}

/**
 * What the last editor of `key` has that is not saved, for the next one to start with. Ask once
 * `saveUnsaved` failed. Null when there is nothing, or it does not say what it has.
 */
export function leftUnsaved(key: string): unknown {
  const owner = owners.get(key);
  return owner?.isUnsaved ? (owner.content?.() ?? null) : null;
}

/**
 * The same for all editors whose key begins so. One that can't save is left, and what was saved last
 * counts.
 */
export async function saveAllUnsaved(...beginnings: readonly string[]): Promise<void> {
  const theirs = [...owners].filter(([key]) => beginnings.some((one) => key.startsWith(one)));
  await Promise.allSettled(theirs.map(([, autosave]) => autosave.flush()));
}

/** Of all items of plugins. */
export const saveUnsavedItems = (): Promise<void> => saveAllUnsaved(itemSaveKey(''));

/**
 * For deleting what these name: nothing of it is saved any more, or it would come back. When that
 * fails, what was not saved still has to be.
 */
export async function withoutSaving<T>(
  keys: readonly string[],
  remove: () => Promise<T>,
): Promise<T> {
  const held = keys.flatMap((key) => owners.get(key) ?? []).filter((one) => one.isUnsaved);
  for (const one of held) one.cancel();
  try {
    return await remove();
  } catch (err) {
    // Not over what another editor of the same thing has by now.
    for (const one of held) if (one.isLatest) one.touch();
    throw err;
  }
}

/**
 * For what is on its way and can't arrive any more: it is sent again, and `save` knows where to by
 * now. An editor that is still open is about to close, and sends it then.
 */
export function sendAgain(key: string): void {
  const owner = owners.get(key);
  if (!owner?.isUnsaved) return;
  owner.touch();
  if (owner.isClosed) void owner.flush().catch(() => undefined);
}

/** Changes that never pause, such as those of an animation, are still saved this often. */
const LONGEST_WAIT_MS = 5_000;
/**
 * But saving takes up no more than this share of the time meanwhile: the window stands still while
 * something large, such as a full whiteboard, is turned into text.
 */
const SAVING_SHARE = 0.05;
/** However long that takes. */
const MOST_WAIT_MS = 60_000;

/**
 * Saves a moment after the last change, or now and then while they go on. Something is saved only
 * once the server has said so: after a failure it stays unsaved, and the next `flush` sends it again.
 * `save` must send what is latest when it is called. Saves can overlap, as the server handles them in
 * the order they were sent.
 */
export class Autosave {
  /**
   * What is being edited. A change made in one editor makes what another one of the same thing
   * could not save outdated: that must never overwrite it. Null when it has no name yet.
   */
  #key: string | null;
  /** What there is to save, as it is now; see `leftUnsaved`. */
  readonly content: (() => unknown) | undefined;
  /** Its editor is gone. */
  isClosed = false;
  #save: () => Promise<unknown>;
  #delayMs: number;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #dirty = false;
  /** When the first change was made that is not sent yet. */
  #since: number | null = null;
  /** For how long the window stood still for the last save. */
  #stillMs = 0;
  #sending = 0;
  #newest = 0;
  #last: Promise<void> = Promise.resolve();

  constructor(
    key: string | null,
    save: () => Promise<unknown>,
    delayMs: number,
    content?: () => unknown,
  ) {
    this.#key = key;
    this.content = content;
    this.#save = save;
    this.#delayMs = delayMs;
  }

  get key(): string | null {
    return this.#key;
  }

  /** The same thing has another name from now on. What is not saved of it goes along. */
  set key(key: string | null) {
    if (key === this.#key) return;
    const isOwner = this.#key !== null && owners.get(this.#key) === this;
    this.release();
    this.#key = key;
    if (isOwner && key !== null) owners.set(key, this);
  }

  /** Something is waiting to be saved, or could not be. */
  get dirty(): boolean {
    return this.#dirty;
  }

  /** The same, or it is on its way. */
  get isUnsaved(): boolean {
    return this.#dirty || this.#sending > 0;
  }

  /** Something changed. */
  touch(): void {
    this.#own();
    clearTimeout(this.#timer);
    this.#dirty = true;
    tellOnlookers();
    const now = performance.now();
    this.#since ??= now;
    // While one is on its way only a pause counts, or a slow server would get more and more of them.
    const left = this.#sending > 0 ? Infinity : this.#since + this.#longestWaitMs() - now;
    // `save` tells the learner about a failure itself.
    const save = () => void this.flush().catch(() => undefined);
    this.#timer = setTimeout(save, Math.max(0, Math.min(this.#delayMs, left)));
  }

  /** Saves what changed until now; resolves once the server has it. */
  flush = (): Promise<void> => {
    clearTimeout(this.#timer);
    if (this.#dirty) {
      this.#dirty = false;
      this.#since = null;
      this.#last = this.#send(++this.#newest);
    }
    return this.#last;
  };

  /** Forgets the last changes: they were saved another way, or taken back. */
  cancel(): void {
    this.#own();
    this.#forget();
  }

  /** For an editor that closed with everything saved. */
  release(): void {
    if (this.key !== null && owners.get(this.key) === this) owners.delete(this.key);
  }

  /** For a `save` that waited for something before it did its work: how long that work took. */
  stoodStill(ms: number): void {
    this.#stillMs += ms;
  }

  #longestWaitMs(): number {
    return Math.min(MOST_WAIT_MS, Math.max(LONGEST_WAIT_MS, this.#stillMs / SAVING_SHARE));
  }

  async #send(number: number): Promise<void> {
    this.#sending++;
    this.#stillMs = 0;
    try {
      const start = performance.now();
      const saving = this.#save();
      // Not the time that the server takes: the window goes on meanwhile.
      this.stoodStill(performance.now() - start);
      await saving;
    } catch (err) {
      // Otherwise something newer was sent, or this no longer counts.
      if (number === this.#newest) this.#dirty = true;
      throw err;
    } finally {
      this.#sending--;
      tellOnlookers();
    }
  }

  /** No other editor of the same thing has changed it since. */
  get isLatest(): boolean {
    const owner = this.key === null ? undefined : owners.get(this.key);
    return !owner || owner === this;
  }

  #own(): void {
    if (this.key === null) return;
    const other = owners.get(this.key);
    if (other && other !== this) other.#forget();
    owners.set(this.key, this);
  }

  #forget(): void {
    clearTimeout(this.#timer);
    this.#dirty = false;
    this.#since = null;
    this.#newest++;
    this.#last = Promise.resolve();
    tellOnlookers();
  }
}

/**
 * The window can be closed right after an editor, so the editor leaves only once it has saved. What
 * failed is sent again before the page goes, unless nothing could tell that it is outdated.
 */
export async function leaveOnceSaved(autosave: Autosave, unregister: () => void): Promise<void> {
  autosave.isClosed = true;
  try {
    await autosave.flush();
  } catch {
    if (autosave.key === null) unregister();
    return;
  }
  unregister();
  autosave.release();
}

/**
 * An `Autosave` that also saves when its editor closes and before the window does. `content` is asked
 * after that too, so it reads from a ref.
 */
export function useAutosave(
  key: string | null,
  save: () => Promise<unknown>,
  delayMs: number,
  content?: () => unknown,
): Autosave {
  const saveRef = useRef(save);
  saveRef.current = save;
  const [autosave] = useState(() => new Autosave(key, () => saveRef.current(), delayMs, content));
  autosave.key = key;
  useEffect(() => {
    // React runs this twice in development.
    autosave.isClosed = false;
    const unregister = registerEditor(autosave.flush);
    return () => void leaveOnceSaved(autosave, unregister);
  }, [autosave]);
  return autosave;
}
