import {
  type ClaimPluginItemInput,
  type CopyPluginItemInput,
  type CreatePluginItemInNoteInput,
  type CreatePluginItemInput,
  isItemOf,
  type PluginItem,
  type PluginItemDetail,
  type UpdatePluginItemInput,
} from '@fairuz/contracts';
import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { itemDisplayTitle } from '../lib/default-titles.ts';
import { pictureFile } from '../lib/pictures.ts';
import type { ItemServer } from '../plugins/items/item-saver.ts';
import { useItemKinds } from '../plugins/use-plugins.ts';
import { itemSaveKey, withoutSaving } from './autosave.ts';
import { queryKeys } from './query-keys.ts';
import { pluginItemOpeningQueryOptions, pluginItemsQueryOptions } from './query-options.ts';
import { getReadyRpcClient, useRpcReady, useWithDisplayTitles } from './use-workbench-data.ts';
import { askForWorkPlaces } from './work-places.ts';

/** The items of all plugins in a project, also of those that are off, and those in its notes. */
export function usePluginItemsData(projectId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(pluginItemsQueryOptions(projectId, ready));
  const items = useWithDisplayTitles(query.data, sidebarTitle);
  return { items, isReady: Boolean(projectId && query.isSuccess), query };
}

/** Those that can be opened and pointed at: a plugin that is off keeps its items out of sight. */
export function useOpenItemsData(projectId: string | undefined) {
  const { items, isReady } = usePluginItemsData(projectId);
  const kinds = useItemKinds();
  const open = useMemo(
    () => items.filter((item) => kinds.some((kind) => isItemOf(item, kind))),
    [items, kinds],
  );
  return { items: open, isReady };
}

/** One in a note keeps its stored name, which is the caption in the note. */
const sidebarTitle = (item: PluginItem) => (item.inNote ? item.title : itemDisplayTitle(item));

/** An item with its data, asked for anew each time it is opened: `opening` is that time's own name. */
export function usePluginItemOpening(itemId: string, opening: string) {
  const ready = useRpcReady();
  const query = useQuery(pluginItemOpeningQueryOptions(itemId, opening, ready));
  return { detail: query.data ?? null, isError: query.isError };
}

/** Puts an item the server returned in the list of its project, unless a newer one is there. */
export function cachePluginItem(queryClient: QueryClient, item: PluginItem): void {
  itemsOfPluginChanged(queryClient, item.pluginId);
  queryClient.setQueryData<PluginItem[]>(queryKeys.pluginItems(item.projectId), (prev) =>
    prev?.some(({ id }) => id === item.id)
      ? prev.map((old) => (old.id === item.id && old.updatedAt <= item.updatedAt ? item : old))
      : // A list that is not loaded yet will have it.
        prev && [...prev, item],
  );
}

/** What a plugin shows of all its items, such as on Projects Home, is asked for again. */
export function itemsOfPluginChanged(queryClient: QueryClient, pluginId: string): void {
  void queryClient.invalidateQueries({ queryKey: [...queryKeys.itemsOfPlugins, pluginId] });
}

const itemsOfPluginQueryOptions = (pluginId: string, withData: boolean, ready: boolean) =>
  queryOptions({
    queryKey: queryKeys.itemsOfPlugin(pluginId, withData),
    queryFn: () => getReadyRpcClient().listItemsOfPlugin({ pluginId, withData }),
    enabled: ready,
  });

/** The items of one plugin over all projects, for the plugin itself. */
export function useItemsOfPlugin(pluginId: string, withData: boolean) {
  return useQuery(itemsOfPluginQueryOptions(pluginId, withData, useRpcReady()));
}

/** Those of several plugins, with what is in them. */
export function useItemsOfPlugins(pluginIds: readonly string[]) {
  const ready = useRpcReady();
  // Without `combine`: it copies what changed for each component that asks, and what is known of an
  // item is kept by the item (`item-source.tsx`).
  const queries = useQueries({
    queries: pluginIds.map((id) => itemsOfPluginQueryOptions(id, true, ready)),
  });
  return {
    items: queries.flatMap(({ data }) => data ?? []),
    /** They came, or could not be read. */
    isSettled: queries.every(({ isPending }) => !isPending),
  };
}

/** An item of a list with what is in it, as it is saved now. Null when it is gone. */
export function useItemWithData({ id, pluginId }: Pick<PluginItem, 'id' | 'pluginId'>) {
  const { data, isPending } = useQuery({
    ...itemsOfPluginQueryOptions(pluginId, true, useRpcReady()),
    select: useCallback((all: PluginItemDetail[]) => all.find(({ item }) => item.id === id), [id]),
  });
  return { detail: data ?? null, isPending };
}

/** One of those that are loaded, whatever plugin it is from. */
export const itemOfPlugins = (queryClient: QueryClient, itemId: string) =>
  queryClient
    .getQueriesData<PluginItemDetail[]>({ queryKey: queryKeys.itemsOfPlugins })
    .flatMap(([[, , of], details]) =>
      (of as { withData: boolean } | undefined)?.withData ? (details ?? []) : [],
    )
    .find(({ item }) => item.id === itemId);

/** Updates an item, and the lists that show it. Its caller says what went wrong. */
export async function updatePluginItem(queryClient: QueryClient, input: UpdatePluginItemInput) {
  const item = await getReadyRpcClient().updatePluginItem(input);
  const key = queryKeys.pluginItems(item.projectId);
  // One that is in no note any more is in no list, and still gets what was changed in it last.
  const isListed = queryClient.getQueryData<PluginItem[]>(key)?.some(({ id }) => id === item.id);
  if (isListed) cachePluginItem(queryClient, item);
  else itemsOfPluginChanged(queryClient, item.pluginId);
  return item;
}

/**
 * What the tutor made of an item, for places that are opening it: they may have asked for it before
 * it was saved.
 */
export function cacheOpenings(
  queryClient: QueryClient,
  item: PluginItem,
  data: string | null,
): void {
  queryClient.setQueriesData<PluginItemDetail>(
    { queryKey: queryKeys.pluginItemOpenings(item.id) },
    (prev) => prev && { ...prev, item, data },
  );
}

/** What an open item saves itself with. */
export const itemServer = (queryClient: QueryClient, projectId: string | null): ItemServer => ({
  update: (input) => updatePluginItem(queryClient, input),
  savePicture:
    projectId === null
      ? null
      : async (picture) => {
          const file = await pictureFile(picture);
          const client = getReadyRpcClient();
          return (await client.saveDrawing({ projectId, kind: 'ink', ...file })).id;
        },
});

export function useItemServer(projectId: string | null): ItemServer {
  const queryClient = useQueryClient();
  return useMemo(() => itemServer(queryClient, projectId), [projectId, queryClient]);
}

export function useCreatePluginItemMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreatePluginItemInput) => {
      const item = await getReadyRpcClient().createPluginItem(input);
      cachePluginItem(queryClient, item);
      return item;
    },
  });
}

/** Copies an item into the sidebar. */
export function useCopyPluginItemMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CopyPluginItemInput) => {
      const item = await getReadyRpcClient().copyPluginItem(input);
      cachePluginItem(queryClient, item);
      return item;
    },
  });
}

export function useDeletePluginItemMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (item: PluginItem) => {
      // It can be open, and would save itself once more.
      await withoutSaving([itemSaveKey(item.id)], () =>
        getReadyRpcClient().deletePluginItem(item.id),
      );
      queryClient.setQueryData<PluginItem[]>(queryKeys.pluginItems(item.projectId), (prev) =>
        prev?.filter(({ id }) => id !== item.id),
      );
      itemsOfPluginChanged(queryClient, item.pluginId);
      askForWorkPlaces(queryClient);
      return item.id;
    },
  });
}

/** For the block in a note: makes its item, or makes an item that is there already the note's own. */
export function useItemsInNotes() {
  const queryClient = useQueryClient();
  return useMemo(
    () => ({
      create: async (input: CreatePluginItemInNoteInput) => {
        const item = await getReadyRpcClient().createPluginItemInNote(input);
        cachePluginItem(queryClient, item);
        return item;
      },
      claim: async (input: ClaimPluginItemInput) => {
        const result = await getReadyRpcClient().claimPluginItemInNote(input);
        cachePluginItem(queryClient, result.item);
        return result;
      },
      update: (input: UpdatePluginItemInput) => updatePluginItem(queryClient, input),
    }),
    [queryClient],
  );
}
