import type { PluginItem, PluginItemContent, PluginItemDetail } from '@fairuz/contracts';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { inTurn } from '../../lib/in-turn.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { getReadyRpcClient, useRpcReady } from '../../state/use-workbench-data.ts';
import type { ItemChange, ItemData, Plugin } from '../plugin.ts';
import { ownFormat } from '../plugins.ts';
import { contentOf, savedData } from './item-content.ts';

/** The one thing a plugin keeps for itself. It is saved like an item, and is in no list. */

/** One change after the other, each made of what the last one saved. */
export const ownDataTurn = (pluginId: string) => `own-data:${pluginId}`;

function dataOf(plugin: Plugin, own: PluginItemDetail | null): ItemData | null {
  const format = ownFormat(plugin);
  const version = own?.item.dataVersion ?? null;
  if ((version ?? 0) > format.version) {
    throw new Error(`A newer version of ${plugin.id} saved its data, so this one can't use it.`);
  }
  return savedData(format, own?.data ?? null, version);
}

/** The item it is saved as, to undo what the tutor changed in it. */
export function useOwnDataItem(pluginId: string) {
  const ready = useRpcReady();
  return useQuery({
    queryKey: queryKeys.ownData(pluginId),
    queryFn: () => getReadyRpcClient().getOwnData(pluginId),
    enabled: ready,
  }).data;
}

/** Undefined until it is loaded. Throws in what draws it when this version can't read it. */
export function useOwnData(plugin: Plugin): ItemData | null | undefined {
  const own = useOwnDataItem(plugin.id);
  return useMemo(() => (own === undefined ? undefined : dataOf(plugin, own)), [own, plugin]);
}

export const getOwnData = async (plugin: Plugin): Promise<ItemData | null> =>
  dataOf(plugin, await getReadyRpcClient().getOwnData(plugin.id));

/** Changes it, and `save` decides whose work that is. */
export function changeOwnData(
  queryClient: QueryClient,
  plugin: Plugin,
  change: ItemChange,
  save: (content: PluginItemContent) => Promise<PluginItem>,
): Promise<void> {
  return inTurn(ownDataTurn(plugin.id), async () => {
    const own = await getReadyRpcClient().getOwnData(plugin.id);
    const content = contentOf(ownFormat(plugin), change(dataOf(plugin, own)));
    // There is nothing to save, nor to undo.
    if (content.data === own?.data) return;
    cacheOwnData(queryClient, { item: await save(content), data: content.data });
  });
}

export const changeOwnDataOfLearner = (
  queryClient: QueryClient,
  plugin: Plugin,
  change: ItemChange,
): Promise<void> =>
  changeOwnData(queryClient, plugin, change, (content) =>
    getReadyRpcClient().saveOwnData({ pluginId: plugin.id, content }),
  );

export function cacheOwnData(queryClient: QueryClient, own: PluginItemDetail): void {
  queryClient.setQueryData<PluginItemDetail | null>(queryKeys.ownData(own.item.pluginId), own);
}
