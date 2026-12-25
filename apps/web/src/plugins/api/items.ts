import type { PluginItemDetail } from '@fairuz/contracts';
import type { ItemFilter, ItemWithData } from 'fairuz';
import { useMemo } from 'react';
import { RpcError } from '../../lib/server-messages.ts';
import { itemSaveKey, saveUnsaved, saveUnsavedItems } from '../../state/autosave.ts';
import { useItemsOfPlugin } from '../../state/plugin-items.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { writeDown } from '../added/errors.ts';
import { itemForPlugin, savedData } from '../items/item-content.ts';
import type { Item, Plugin } from '../plugin.ts';

/** A plugin's own items over all projects, as it gets them. */

const matches = ({ item }: PluginItemDetail, { kind, projectId }: ItemFilter) =>
  (kind === undefined || item.kind === kind) &&
  (projectId === undefined || item.projectId === projectId);

const withoutData = (details: readonly PluginItemDetail[], filter: ItemFilter): Item[] =>
  details.filter((one) => matches(one, filter)).map(({ item }) => itemForPlugin(item));

export function useItems(plugin: Plugin, { kind, projectId }: ItemFilter = {}): readonly Item[] {
  const { data } = useItemsOfPlugin(plugin.id, false);
  return useMemo(() => withoutData(data ?? [], { kind, projectId }), [data, kind, projectId]);
}

/** Left out are those that only a newer version of the plugin can read, and any that are broken. */
function withData(plugin: Plugin, details: readonly PluginItemDetail[], filter: ItemFilter) {
  return details
    .filter((one) => matches(one, filter))
    .flatMap(({ item, data }): ItemWithData[] => {
      const kind = plugin.items?.[item.kind];
      if (!kind || (item.dataVersion ?? 0) > kind.version) return [];
      try {
        return [{ ...itemForPlugin(item), data: savedData(kind, data, item.dataVersion) }];
      } catch (err) {
        console.error('[fairuz] an item could not be read:', err);
        writeDown(err, { pluginId: plugin.id });
        return [];
      }
    });
}

export function useItemsWithData(
  plugin: Plugin,
  { kind, projectId }: ItemFilter = {},
): readonly ItemWithData[] {
  const { data } = useItemsOfPlugin(plugin.id, true);
  return useMemo(
    () => withData(plugin, data ?? [], { kind, projectId }),
    [plugin, data, kind, projectId],
  );
}

/** With what the learner did in it last, which may not be saved yet. */
export async function getItemWithData(
  plugin: Plugin,
  itemId: string,
): Promise<ItemWithData | null> {
  await saveUnsaved(itemSaveKey(itemId)).catch(() => undefined);
  const saved = await getReadyRpcClient()
    .getPluginItem(itemId)
    .catch((err: unknown) => {
      if (err instanceof RpcError && err.notice.code === 'plugin_item_not_found') return null;
      throw err;
    });
  if (saved?.item.pluginId !== plugin.id) return null;
  return withData(plugin, [saved], {})[0] ?? null;
}

export async function getItems(plugin: Plugin, filter: ItemFilter = {}): Promise<readonly Item[]> {
  const input = { pluginId: plugin.id, withData: false };
  return withoutData(await getReadyRpcClient().listItemsOfPlugin(input), filter);
}

/** With what the learner did in them last, as for one. */
export async function getItemsWithData(
  plugin: Plugin,
  filter: ItemFilter = {},
): Promise<readonly ItemWithData[]> {
  await saveUnsavedItems();
  const input = { pluginId: plugin.id, withData: true };
  return withData(plugin, await getReadyRpcClient().listItemsOfPlugin(input), filter);
}
