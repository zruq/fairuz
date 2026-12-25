import {
  isItemOf,
  type PluginItem,
  type PluginItemContent,
  type PluginToolTarget,
} from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { itemDisplayTitle } from '../../lib/default-titles.ts';
import { inTurn } from '../../lib/in-turn.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { itemSaveKey, saveUnsaved } from '../../state/autosave.ts';
import { cacheOpenings, cachePluginItem, updatePluginItem } from '../../state/plugin-items.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import type { ItemChange, ItemKind, ItemTarget, Plugin } from '../plugin.ts';
import { isAdded, titleInNote } from '../plugins.ts';
import { contentOf, copyOf, parseItemData, savedData } from './item-content.ts';
import {
  type ChangedItem,
  changeClosed,
  type ItemSaver,
  leftItem,
  openItem,
} from './item-saver.ts';
import { showPicture } from './show-picture.ts';

const OTHER_KIND = 'That item is not something this tool works on.';

/** Whose work it is, which decides how it is saved and what of it can be undone. */
export interface ChangedBy {
  who: 'tutor' | 'learner';
  /** Where an item is looked for or made. Null when it is given by its id, whatever its project. */
  projectId: string | null;
  save: (
    to: Exclude<PluginToolTarget, { to: 'own_data' }>,
    content: PluginItemContent,
  ) => Promise<PluginItem>;
}

/** Changes an item of a plugin without its view, or makes one: in the open view, or what is saved. */
export function changeItem(
  queryClient: QueryClient,
  plugin: Plugin,
  target: ItemTarget,
  change: ItemChange,
  by: ChangedBy,
): Promise<ChangedItem> {
  const kind = plugin.items?.[target.kind];
  if (!kind) throw new Error(`${plugin.id} has no items of the kind ${target.kind}.`);
  return new Changer(queryClient, plugin, { name: target.kind, is: kind }, by).change(
    target,
    change,
  );
}

/** For something the learner just did elsewhere. Resolves once it is saved. */
export const changeItemOfLearner = async (
  ...how: Parameters<typeof changedByLearner>
): Promise<PluginItem> => (await changedByLearner(...how)).item;

/** The same, with what was in it before and what is in it now. */
export async function changedByLearner(
  queryClient: QueryClient,
  plugin: Plugin,
  { projectId, ...target }: ItemTarget & { projectId?: string },
  change: ItemChange,
): Promise<ChangedItem> {
  const save: ChangedBy['save'] = async (to, content) => {
    if (to.to === 'item') return updatePluginItem(queryClient, { itemId: to.itemId, ...content });
    if (to.to === 'note' || projectId === undefined) {
      throw new Error('A new item needs a `projectId`, and can’t be made in a note from here.');
    }
    const { kind, title, numbered } = to;
    const type = { pluginId: plugin.id, kind, projectId };
    const item = await getReadyRpcClient().createPluginItem({ ...type, title, numbered, content });
    cachePluginItem(queryClient, item);
    return item;
  };
  const by: ChangedBy = { who: 'learner', projectId: projectId ?? null, save };
  const made = await changeItem(queryClient, plugin, target, change, by);
  void showPicture(queryClient, made.item, plugin.items![target.kind]!, made.after);
  return made;
}

class Changer {
  readonly #queryClient: QueryClient;
  readonly #plugin: Plugin;
  readonly #kind: { name: string; is: ItemKind };
  readonly #by: ChangedBy;

  constructor(
    queryClient: QueryClient,
    plugin: Plugin,
    kind: { name: string; is: ItemKind },
    by: ChangedBy,
  ) {
    this.#queryClient = queryClient;
    this.#plugin = plugin;
    this.#kind = kind;
    this.#by = by;
  }

  change(target: ItemTarget, change: ItemChange): Promise<ChangedItem> {
    const { name: kind, is } = this.#kind;
    if ('itemId' in target) return this.#changeItem(target.itemId, change);
    if ('inNote' in target) {
      const caption = target.caption ?? '';
      const title = titleInNote({ pluginId: this.#plugin.id, kind }, caption);
      return this.#make({ to: 'note', kind, note: target.inNote, title, caption }, change);
    }
    const { projectId } = this.#by;
    if (projectId === null) throw new Error('It takes a `projectId` to find or make an item.');
    // One after the other, so that two that name a new item don't make it twice.
    return inTurn(`items:${projectId}`, async () => {
      const items = await this.#sidebarItems(projectId);
      if ('title' in target) {
        const { title } = target;
        const found = items.find((item) => isCalled(item, title));
        if (found) return this.#changeItem(found.id, change);
        return this.#make({ to: 'new_item', kind, title, numbered: false }, change);
      }
      const latest = items.reduce<PluginItem | null>(
        (last, item) => (last && last.updatedAt >= item.updatedAt ? last : item),
        null,
      );
      if (latest) return this.#changeItem(latest.id, change);
      return this.#make({ to: 'new_item', kind, title: is.defaultTitle, numbered: true }, change);
    });
  }

  async #sidebarItems(projectId: string): Promise<PluginItem[]> {
    const items = await getReadyRpcClient().listPluginItems(projectId);
    const type = { pluginId: this.#plugin.id, kind: this.#kind.name };
    return items.filter((item) => !item.inNote && isItemOf(item, type));
  }

  async #make(target: Parameters<ChangedBy['save']>[0], change: ItemChange): Promise<ChangedItem> {
    const after = change(null);
    const item = await this.#by.save(target, contentOf(this.#kind.is, after));
    return { item, before: null, after };
  }

  #changeItem(itemId: string, change: ItemChange): Promise<ChangedItem> {
    const { name: kind, is } = this.#kind;
    const { who, save } = this.#by;
    return inTurn(itemSaveKey(itemId), async () => {
      const changeOpen = async (open: ItemSaver): Promise<ChangedItem> => {
        if (open.kind !== is) throw new Error(OTHER_KIND);
        const made = await open.changeFromOutside(who, change, (content, learner) =>
          save({ to: 'item', itemId, kind, ...(learner ? { learner } : {}) }, content),
        );
        const item = made.item ?? (await this.#load(itemId)).item;
        return { ...made, item };
      };
      const open = openItem(itemId);
      if (open) return changeOpen(open);

      // Only just closed, maybe, with a last change that could not be saved.
      await saveUnsaved(itemSaveKey(itemId)).catch(() => {
        throw new Error(
          'What the learner did last in this item is not saved yet, so nothing was changed. Try again in a moment.',
        );
      });
      const reopened = openItem(itemId);
      if (reopened) return changeOpen(reopened);

      return changeClosed(itemId, async () => {
        const saved = await this.#load(itemId);
        // Opened while this was waiting for the server.
        const now = openItem(itemId);
        if (now) return changeOpen(now);

        const before = savedData(is, saved.data, saved.item.dataVersion);
        const content = contentOf(is, change(copyOf(before)));
        const after = parseItemData(content.data)!;
        // There is nothing to save, nor to undo.
        if (content.data === saved.data) return { item: saved.item, before, after };
        const item = await save({ to: 'item', itemId, kind }, content);
        cacheOpenings(this.#queryClient, item, content.data);
        const made = { item, before, after };
        (openItem(itemId) ?? leftItem(itemId))?.changedOutside(who, change, made);
        return made;
      });
    });
  }

  async #load(itemId: string) {
    const saved = await getReadyRpcClient()
      .getPluginItem(itemId)
      .catch((err: unknown) => {
        throw err instanceof RpcError ? new Error(`There is no item ${itemId}.`) : err;
      });
    const { item } = saved;
    const { projectId } = this.#by;
    if (projectId !== null && item.projectId !== projectId) {
      throw new Error(`There is no item ${itemId}.`);
    }
    if (!isItemOf(item, { pluginId: this.#plugin.id, kind: this.#kind.name })) {
      throw new Error(OTHER_KIND);
    }
    if ((item.dataVersion ?? 0) > this.#kind.is.version) {
      const { id } = this.#plugin;
      const what = isAdded(id) ? `the plugin ${id}` : 'Fairuz';
      throw new Error(`That item was made with a newer version of ${what}. It can only be read.`);
    }
    return saved;
  }
}

const named = (title: string) => title.trim().toLocaleLowerCase();

/** By the name it is saved with, or the one the learner sees for it. */
const isCalled = (item: PluginItem, title: string) =>
  [item.title, itemDisplayTitle(item)].some((name) => named(name) === named(title));
