import { msg } from '@lingui/core/macro';
import type { PluginItem, PluginItemContent, UpdatePluginItemInput } from '@fairuz/contracts';
import { i18n } from '../../i18n/i18n.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { Autosave, itemSaveKey, leaveOnceSaved, registerEditor } from '../../state/autosave.ts';
import { gotLost } from '../../state/work-under-way.ts';
import { writeDown } from '../added/errors.ts';
import type { DataFormat, ItemChange, ItemData, ItemKind } from '../plugin.ts';
import { pluginOf } from '../plugins.ts';
import { contentOf, copyOf, isEmptyItem, isItemData, parseItemData } from './item-content.ts';
import { createPictureSchedule } from './picture-schedule.ts';

const SAVE_DELAY_MS = 800;
/** After the item was saved. Making a picture takes long, so it waits for a pause. */
const PICTURE_DELAY_MS = 1500;

/** What saving an item needs from the app. */
export interface ItemServer {
  update: (input: UpdatePluginItemInput) => Promise<PluginItem>;
  /** Null where a picture can't be kept: it needs a project. */
  savePicture: ((picture: Blob) => Promise<string>) | null;
}

export interface SaveStatus {
  isSaving: boolean;
  error: string | null;
}

/** Where an open item is on screen. */
export interface ItemScreen {
  /** Has the view put in what the tutor changed. Null when it can't. */
  show: (after: ItemData, before: ItemData | null) => ItemData | null;
  /** Has the view start again, when that does not disturb the learner; see `ItemSaver.restarted`. */
  restart: () => void;
}

/** Saves what was made of an item, after what the learner did in it that was not saved yet. */
export type SaveMade = (
  content: PluginItemContent,
  learner?: PluginItemContent,
) => Promise<PluginItem>;

/** An item that was changed without its view. */
export interface ChangedItem {
  item: PluginItem;
  before: ItemData | null;
  after: ItemData;
}
/** When the change left it as it was, nothing was saved. */
type MaybeChanged = ChangedItem | (Omit<ChangedItem, 'item'> & { item: null });

/** Another version of an item that the server has in place now. */
interface Traded {
  item: PluginItem;
  data: ItemData | null;
}

/** Resolves when this is over, whatever came of it. */
const over = (work: Promise<unknown>): Promise<void> =>
  work.then(
    () => undefined,
    () => undefined,
  );

/** What a view has to save, as JSON. Null when it fails to say, and then that can't be saved. */
export function said(read: () => ItemData, kind: DataFormat): string | null {
  try {
    const data: unknown = read();
    if (!isItemData(data)) throw new TypeError(`This is no data of an item: ${typeof data}`);
    return JSON.stringify(data);
  } catch (err) {
    console.error('[fairuz] what a view has to save could not be read:', err);
    writeDown(err, { pluginId: pluginOf(kind) });
    return null;
  }
}

/** The view fails to say what it has. */
class Unreadable extends Error {}

/** The items that can be changed right now, each in one place. */
const openItems = new Map<string, ItemSaver>();

export const openItem = (itemId: string): ItemSaver | null => openItems.get(itemId) ?? null;

/** The items that closed with something the server did not take yet, and who still has it. */
const unsavedItems = new Map<string, ItemSaver>();

/** What is only here of an item that closed: opened again, it starts with that. */
export const unsavedOf = (itemId: string): ItemData | null =>
  unsavedItems.get(itemId)?.unsaved ?? null;

/** The item that closed, while it still has something to save. */
export function leftItem(itemId: string): ItemSaver | null {
  const left = unsavedItems.get(itemId);
  return left && left.unsaved !== null ? left : null;
}

/** How often each item was opened, or changed while it was closed. */
const turns = new Map<string, number>();

const nextTurn = (itemId: string) => turns.set(itemId, (turns.get(itemId) ?? 0) + 1);

/** The changes of closed items that are on their way to the server. */
const closedChanges = new Map<string, Promise<void>>();

/**
 * Changes an item that is closed. What the view that had it still says late is made of what was there
 * before that, and must not go over it. The item can open while `change` runs, with what was there
 * before: `change` tells the open one, and what the learner does in it is saved after that. The same
 * goes for one that has closed again by then (`leftItem`).
 */
export function changeClosed<T>(itemId: string, change: () => Promise<T>): Promise<T> {
  nextTurn(itemId);
  const running = change();
  const isOver = over(running).then(() => {
    if (closedChanges.get(itemId) === isOver) closedChanges.delete(itemId);
  });
  closedChanges.set(itemId, isOver);
  return running;
}

/**
 * Saves one item while it is open for editing, whatever plugin it is from: its data a moment after
 * each change, with what the tutor reads of it, and its picture a while later. What the tutor
 * changes while it is open goes through here as well, so that neither saves over the other.
 *
 * Three places have the item: the view, this, and the server. Which of them is ahead is all there is
 * to follow.
 *
 * - **All the same.** `#read` is null, and `#data` is what the server has (`#known`).
 * - **The view is ahead:** the learner did something (`changed`). `#read` says what it has now, and is
 *   asked only when that is needed, by `#latest`. It is saved after a pause, on closing, or with
 *   whatever the tutor does next.
 * - **That is on its way** (`#saving`, `#sent`, `#sending`). `#read` stays until it arrived, so that a
 *   save that fails is tried again, and a view that only repeats itself is not saved twice.
 * - **The tutor changes something, or a change of its goes or comes back** (`#tutor` until that is
 *   over). What the learner did so far goes along. What they do meanwhile waits for it in `#read`, so
 *   that it is made of what the server has then.
 * - **The view is behind:** the server has that change. A view with `show` puts it in itself, and all
 *   is the same again. Any other starts again, once that is no bother. Until then `#unseen` has the
 *   change, and `#latest` puts it on top of whatever the view says. A view on its way out may say
 *   once more what it had (`#gone`), which is no change.
 *
 * Two things break this off. A view that fails to say what it has (`#isUnreadable`) keeps the item
 * from being saved over, and what it had is given up only when it stops or is discarded. And an item
 * that was opened again, or changed while it was closed, has another turn (`turns`): what the old
 * view still says is not heard.
 */
export class ItemSaver {
  readonly kind: ItemKind;
  #autosave: Autosave;
  #itemId: string;
  #server: ItemServer;
  #onStatus: (status: SaveStatus) => void;
  #pictures = createPictureSchedule();
  /** Makes the picture of what was saved last, until that is done. */
  #picture: (() => void) | null = null;
  /** What to save next, as the view has it; null when the server has it. */
  #read: (() => ItemData) | null = null;
  #data: ItemData | null;
  /** What the server has, and what of the learner's a view started with that it does not have yet. */
  #known: { data: ItemData | null; read: (() => ItemData) | null };
  /** What the tutor changed that the view does not have yet. */
  #unseen: ItemChange[] = [];
  /** What a view has that is about to start again. When it says that once more, nothing changed. */
  #gone: string | null = null;
  /** Resolves once the change of the tutor's that is on its way is in here, or failed. */
  #tutor: Promise<void> = Promise.resolve();
  /** What the server got last, to tell a view that repeats it from a change. */
  #sent: string | null = null;
  /** Where that is from. A view that starts again meanwhile has it from somewhere else. */
  #sentRead: (() => ItemData) | null = null;
  #sending: Promise<unknown> = Promise.resolve();
  #saving = 0;
  /**
   * The server may have something else than `#sent`: a change that was not made here failed, and it
   * can be saved all the same when only the answer got lost.
   */
  #isUnsure = false;
  #screen: ItemScreen | null = null;
  /** What `turns` said when it was opened last. */
  #turn: number | undefined;
  #wasChanged = false;
  #wasChangedByTutor = false;
  #tutorChange: PluginItem['tutorChange'];

  constructor(options: {
    itemId: string;
    kind: ItemKind;
    data: ItemData | null;
    tutorChange?: PluginItem['tutorChange'];
    server: ItemServer;
    onStatus?: (status: SaveStatus) => void;
  }) {
    this.#itemId = options.itemId;
    this.kind = options.kind;
    this.#data = options.data;
    this.#known = { data: options.data, read: null };
    this.#tutorChange = options.tutorChange ?? null;
    this.#server = options.server;
    this.#onStatus = options.onStatus ?? (() => undefined);
    this.#autosave = new Autosave(itemSaveKey(options.itemId), () => this.#save(), SAVE_DELAY_MS);
  }

  /** The item can be changed from now on, until the function this returns is called. */
  open(screen: ItemScreen): () => void {
    this.#screen = screen;
    openItems.set(this.#itemId, this);
    // Whoever opened it has that by now.
    unsavedItems.delete(this.#itemId);
    nextTurn(this.#itemId);
    this.#turn = turns.get(this.#itemId);
    this.#tutor = closedChanges.get(this.#itemId) ?? this.#tutor;
    // The tutor looks at the picture, so what waits for the item to be saved waits for that as well.
    const pluginId = pluginOf(this.kind);
    const unregister = registerEditor(async () => {
      try {
        await this.saveAll();
      } catch (err) {
        if (!(err instanceof Unreadable)) throw err;
        // There is nothing to send, now or later.
        gotLost(pluginId);
      }
    }, pluginId);
    return () => {
      this.#screen = null;
      if (openItems.get(this.#itemId) === this) openItems.delete(this.#itemId);
      unsavedItems.set(this.#itemId, this);
      void leaveOnceSaved(this.#autosave, unregister).then(() => {
        const isStillLast = unsavedItems.get(this.#itemId) === this;
        if (isStillLast && this.unsaved === null) unsavedItems.delete(this.#itemId);
      });
    };
  }

  /** Makes the picture, where a saved item does not have one of what is in it. */
  complete(item: PluginItem): void {
    const data = this.#data;
    if (data && !this.#wasChanged && item.imageStale) this.#schedulePicture(data, item.updatedAt);
  }

  changed(read: () => ItemData): void {
    if (this.#turn !== undefined && this.#turn !== turns.get(this.#itemId)) return;
    // One of its own for each change, so that one made during a save is known from what that sent. A
    // view may always give the same function.
    this.#read = () => read();
    this.#wasChanged = true;
    // Making one now would be in the way.
    this.#pictures.cancel();
    this.#autosave.touch();
  }

  /** Since it was opened. */
  get wasChanged(): boolean {
    return this.#wasChanged;
  }

  /** Since it was opened. Taking a change back does not count. */
  get wasChangedByTutor(): boolean {
    return this.#wasChangedByTutor;
  }

  /** Where that change is, as the server said last: a list on screen may not have it yet. */
  get tutorChange(): PluginItem['tutorChange'] {
    return this.#tutorChange;
  }

  /** What the server does not have, as far as the view can say it. */
  get unsaved(): ItemData | null {
    return this.#read && !this.#isUnreadable ? copyOf(this.#latest()) : null;
  }

  get isEmpty(): boolean {
    return !this.#isUnreadable && isEmptyItem(this.kind, this.#latest());
  }

  /** The view changed something and now fails to say what it has. */
  get #isUnreadable(): boolean {
    return this.#read !== null && said(this.#read, this.kind) === null;
  }

  /** Resolves once what the tutor is changing right now is in here. */
  settled(): Promise<void> {
    return this.#tutor;
  }

  /**
   * Saves this in place of everything in it. When that fails, the view still shows what was there, so
   * that is what is in it again.
   */
  async replace(data: ItemData): Promise<void> {
    const had = { read: this.#read, unseen: this.#unseen, gone: this.#gone };
    const was = this.#latest();
    this.#unseen = [];
    this.#gone = null;
    this.changed(() => data);
    const read = this.#read;
    try {
      await this.save();
    } catch (err) {
      // They went on meanwhile: then that counts.
      if (this.#read === read) {
        if (had.read) {
          this.#unseen = had.unseen;
          this.#gone = had.gone;
        }
        this.changed(had.read ?? (() => was ?? data));
      }
      throw err;
    }
  }

  /** The view threw. What the learner did in it before is saved, where it can still be read. */
  async viewStopped(): Promise<void> {
    this.forgetUnreadable();
    await this.saveAll();
  }

  /** For Discard: what the view can't say goes as well, and is no reason to stay open. */
  forgetUnreadable(): void {
    if (this.#isUnreadable) this.#forgetView();
  }

  /** Forgets what the view said. */
  #forgetView(): void {
    const { data, read } = this.#known;
    this.#read = read;
    this.#data = data;
    if (!read) this.#autosave.cancel();
  }

  /**
   * Saves what the tutor makes of the item, or its plugin for the learner, together with what they
   * did in it so far, and shows it once it is saved. When this rejects, nothing of that is in the
   * item. One at a time.
   */
  changeFromOutside(
    who: 'tutor' | 'learner',
    change: ItemChange,
    save: SaveMade,
  ): Promise<MaybeChanged> {
    const run = async (): Promise<MaybeChanged> => {
      // Its change would be made in what was saved before, and go over what is on screen.
      if (this.#isUnreadable) {
        throw new Error('What the learner did in this item can’t be read, so nothing was changed.');
      }
      const read = this.#read;
      const before = this.#latest();
      const learner = read && before ? contentOf(this.kind, before) : undefined;
      const content = contentOf(this.kind, change(copyOf(before)));
      const after = parseItemData(content.data)!;
      // There is nothing to save, nor to undo.
      if (before && content.data === JSON.stringify(before)) return { item: null, before, after };
      // A save that is still on its way can fail, and then only this has what the learner did.
      const isSaved = this.#saving === 0 && !this.#isUnsure && learner?.data === this.#sent;
      const item = await this.#orUnsure(save(content, isSaved ? undefined : learner));
      const made = { item, before, after };
      this.changedOutside(who, change, made, read);
      return made;
    };
    const running = run();
    this.#tutor = over(running);
    return running;
  }

  /**
   * Has the server put another version of the item in place, after what the learner did last is
   * saved, and shows it. Rejects when that could not be saved, or the server has no other version.
   * Returns false when `trade` returned null: then nothing was changed.
   */
  trade(trade: () => Promise<Traded | null>): Promise<boolean> {
    const run = async (saved: Promise<void>) => {
      await saved;
      let traded: Traded | null;
      try {
        traded = await this.#orUnsure(trade());
      } catch (err) {
        // Nobody knows which one the server has by now, unless it said so. What is on screen is what
        // they go by, so that is saved.
        const shown = this.#data;
        if (shown && !this.#read && !(err instanceof RpcError)) this.changed(() => shown);
        throw err;
      }
      if (traded) this.traded(traded);
      return traded !== null;
    };
    // What they do from now on waits, so that the server has it in neither version, and stays.
    const running = run(this.save());
    this.#tutor = over(running);
    return running;
  }

  /** The server has another version of the item in place. */
  traded({ item, data }: Traded): void {
    this.#tutorChange = item.tutorChange;
    // Not what the view has: the learner may have gone on since that was saved.
    const before = this.#known.data;
    // It was opened with that version already.
    if (JSON.stringify(before) === JSON.stringify(data)) return;
    const { carryOver } = this.kind;
    const change: ItemChange | null = carryOver
      ? (now) => {
          const carried: unknown = carryOver(now ?? {}, copyOf(before), copyOf(data));
          return isItemData(carried) ? carried : (now ?? {});
        }
      : null;
    this.#put(change, { before, after: data });
    if (!this.#read) this.#schedulePicture(data, item.updatedAt);
  }

  /** What was changed is saved. `read` is what of the learner's in the view went with it. */
  changedOutside(
    who: 'tutor' | 'learner',
    change: ItemChange,
    made: ChangedItem,
    read: (() => ItemData) | null = null,
  ): void {
    if (who === 'tutor') this.#wasChangedByTutor = true;
    this.#tutorChange = made.item.tutorChange;
    this.#put(change, made, read);
  }

  /**
   * Shows what the server has now. `change` makes it of `before`, and of what the learner did since
   * in a view that does not show it yet. Null where only the whole of it is known.
   */
  #put(
    change: ItemChange | null,
    { before, after }: { before: ItemData | null; after: ItemData | null },
    read: (() => ItemData) | null = null,
  ): void {
    const had = JSON.stringify(before);
    const has = this.#read && this.#read !== read ? said(this.#read, this.kind) : null;
    const isBehind = has !== null && has !== had;
    this.#wasChanged = true;
    this.#pictures.cancel();
    this.#picture = null;
    // What the learner did before is saved with this, also when a save of theirs failed.
    this.#serverHas(null);
    this.#show(null);
    this.#data = after;
    this.#known = { data: after, read: null };
    if (!isBehind) {
      this.#read = null;
      this.#autosave.cancel();
    }
    let shown: ItemData | null = null;
    try {
      const has: unknown = after && this.#screen?.show(copyOf(after), copyOf(before));
      if (isItemData(has)) shown = copyOf(has);
    } catch (err) {
      console.error('[fairuz] a view could not show what the tutor changed:', err);
      writeDown(err, { pluginId: pluginOf(this.kind) });
    }
    if (!shown) {
      if (change) this.#unseen.push(change);
      else this.#unseen = [];
      this.#gone ??= had;
      this.#screen?.restart();
      return;
    }
    const data = shown;
    this.#unseen = [];
    this.#gone = null;
    if (isBehind) this.changed(() => data);
    else {
      this.#data = data;
      this.#serverHas(JSON.stringify(data));
    }
  }

  async #orUnsure<T>(change: Promise<T>): Promise<T> {
    try {
      return await change;
    } catch (err) {
      this.#isUnsure = true;
      throw err;
    }
  }

  /** Not from `#save`, so nothing that was sent there matters any more. */
  #serverHas(sent: string | null): void {
    this.#isUnsure = false;
    this.#sent = sent;
    this.#sending = Promise.resolve();
  }

  /** The view is gone, and the next one starts with what this returns. */
  restarted(): ItemData | null {
    this.forgetUnreadable();
    const data = this.#latest();
    this.#unseen = [];
    this.#gone = null;
    if (data && this.#read) {
      this.#read = () => data;
      this.#known = { ...this.#known, read: this.#read };
      if (this.#saving > 0 && JSON.stringify(data) === this.#sent) this.#sentRead = this.#read;
    } else this.#serverHas(JSON.stringify(data));
    return copyOf(data);
  }

  /** Saves what changed; resolves once the server has it. */
  save(): Promise<void> {
    return this.#autosave.flush();
  }

  /** The same, and makes the picture without waiting for a pause. */
  async saveAll(): Promise<void> {
    await this.save();
    await this.#pictures.flush();
  }

  /** Forgets what is not saved: the item is going to be deleted. */
  abandon(): void {
    this.#read = null;
    this.#autosave.cancel();
    this.#pictures.cancel();
  }

  #latest(): ItemData | null {
    if (!this.#read) return this.#data;
    const json = said(this.#read, this.kind);
    // Whoever needs what can't be read has asked for that first.
    if (json === null) return this.#data;
    if (json === this.#gone) {
      this.#read = null;
      return this.#data;
    }
    this.#gone = null;
    this.#data = this.#unseen.reduce<ItemData>(
      (data, change) => {
        try {
          const changed: unknown = change(copyOf(data));
          return isItemData(changed) ? changed : data;
        } catch {
          // What the learner did since leaves no place for it.
          return data;
        }
      },
      JSON.parse(json) as ItemData,
    );
    return this.#data;
  }

  async #save(): Promise<void> {
    // What is on its way to the server from the tutor has to be in what is saved next.
    await this.#tutor;
    const start = performance.now();
    if (!this.#read) return;
    if (this.#isUnreadable) {
      const error = i18n._(msg`Could not save this.`);
      this.#show(error);
      throw new Unreadable(error);
    }
    const data = this.#latest();
    const read = this.#read;
    if (!read || !data) {
      // Nothing changed, but it stopped the picture.
      this.#picture?.();
      return;
    }
    const itemId = this.#itemId;
    const hasPicture = Boolean(this.kind.toImage && this.#server.savePicture);
    const content = contentOf(this.kind, data);
    /** This save, or the one that has the same in it already. Another can have the same later. */
    let sending: Promise<unknown> | null = this.#sending;
    const isSaved = () => {
      const isLast = this.#sending === sending;
      if (this.#read === read || (isLast && this.#read === this.#sentRead)) this.#read = null;
      // Unless the tutor changed it meanwhile.
      if (isLast) this.#known = { data, read: null };
    };
    if (content.data === this.#sent && !this.#isUnsure) {
      // It may still be on its way, and fail.
      await sending;
      isSaved();
      this.#picture?.();
      return;
    }
    this.#isUnsure = false;
    this.#sent = content.data;
    this.#sentRead = read;
    this.#saving++;
    this.#show(null);
    let error: string | null = null;
    sending = null;
    try {
      const saving = this.#server.update({
        itemId,
        ...content,
        ...(hasPicture ? {} : { imageDrawingId: null }),
      });
      sending = saving;
      this.#sending = saving;
      this.#autosave.stoodStill(performance.now() - start);
      const item = await saving;
      this.#tutorChange = item.tutorChange;
      isSaved();
      if (hasPicture) this.#schedulePicture(data, item.updatedAt);
    } catch (err) {
      if (sending === null || this.#sending === sending) this.#sent = null;
      error = err instanceof Error ? err.message : i18n._(msg`Could not save this.`);
      throw err;
    } finally {
      this.#saving--;
      this.#show(error);
    }
  }

  #show(error: string | null): void {
    this.#onStatus({ isSaving: this.#saving > 0, error });
  }

  #schedulePicture(data: ItemData | null, basedOnUpdatedAt: string): void {
    const { savePicture, update } = this.#server;
    if (!this.kind.toImage || !savePicture) return;
    const schedule = () =>
      this.#pictures.schedule(
        async (isCancelled) => {
          const picture = data && (await this.kind.toImage?.(copyOf(data)));
          if (isCancelled()) return;
          const imageDrawingId = picture ? await savePicture(picture) : null;
          if (isCancelled()) return;
          await update({ itemId: this.#itemId, imageDrawingId, basedOnUpdatedAt });
          if (this.#picture === schedule) this.#picture = null;
        },
        this.#screen ? PICTURE_DELAY_MS : 0,
      );
    this.#picture = schedule;
    schedule();
  }
}
