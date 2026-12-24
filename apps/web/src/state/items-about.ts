import type { PluginItem, PluginItemSign, Resource, Spot } from '@fairuz/contracts';
import { useQueries } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { PageRange } from '../lib/page-layout.ts';
import { itemKind } from '../plugins/plugins.ts';
import { useOpenItemsData } from './plugin-items.ts';
import { firstOf } from '../plugins/items/place-on-page.ts';
import { passageSpotsQueryOptions } from './query-options.ts';
import { useRpcReady } from './use-workbench-data.ts';
import { tabKey, useProjectTabs, visibleTabKeys } from './workbench-tabs.ts';

/** An item of a plugin that is about something on a page, and where on it. */
export interface ItemOnPage {
  /** Another one for each place that the item is about. */
  id: string;
  item: PluginItem;
  page: number;
  /** Null when it is about the page as a whole, or its place is not found there. */
  spot: Spot | null;
  /** Its tab is on screen. */
  isShown: boolean;
}

/** What a reader gets of them. */
export interface ItemsInReader {
  itemsOnPages: readonly ItemOnPage[];
  onOpenItem: (item: PluginItem) => void;
}

/**
 * Where the items of plugins are about something on the pages on screen (a note without words),
 * for their signs in the margin. One that is looked for has no sign until it is found, so that none
 * moves.
 */
export function useItemsOnPages(
  projectId: string | undefined,
  resource: Resource | null,
  visible: PageRange | null,
): readonly ItemOnPage[] {
  const ready = useRpcReady();
  const { items } = useOpenItemsData(projectId);
  const tabs = useProjectTabs(projectId);
  const { first = 0, last = -1 } = visible ?? {};
  const near = useMemo(
    () =>
      items.flatMap((item) => {
        const { signs, inNote, dataVersion } = item;
        // After Undo of what made it there is nothing in it.
        if (inNote || dataVersion === null) return [];
        return signs.flatMap(({ id, resourceId, pageNum, at }) =>
          resourceId === resource?.id && pageNum >= first - 1 && pageNum <= last + 1
            ? [{ id: `${item.id} ${id}`, item, page: pageNum, at }]
            : [],
        );
      }),
    [items, resource?.id, first, last],
  );
  const shown = useMemo(() => (tabs ? visibleTabKeys(tabs) : []), [tabs]);
  /** Each passage once, however many items are about it. */
  const asked = useMemo(
    () => [
      ...new Map(
        near.flatMap((about) => (about.at ? [[placeOf(about), about] as const] : [])),
      ).values(),
    ],
    [near],
  );
  return useQueries({
    queries: asked.map(({ page, at }) =>
      passageSpotsQueryOptions(
        resource,
        at && { page, text: firstOf(at) },
        ready && !knownSpot(at),
      ),
    ),
    combine: useCallback(
      (found: { data: Spot[] | undefined; isPending: boolean }[]) =>
        near.flatMap((about): ItemOnPage[] => {
          const { id, item, page, at } = about;
          const isShown = shown.includes(tabKey({ kind: 'plugin_item', id: item.id }));
          const known = knownSpot(at);
          if (known) return [{ id, item, page, spot: known, isShown }];
          const place = placeOf(about);
          const { data, isPending } = found[asked.findIndex((one) => placeOf(one) === place)] ?? {};
          if (at && isPending && !data) return [];
          return [{ id, item, page, spot: data?.[0] ?? null, isShown }];
        }),
      [near, asked, shown],
    ),
  });
}

/** Of a place that says itself where it is. */
function knownSpot(at: PluginItemSign['at']): Spot | null {
  if (at && 'bbox' in at) return { in: 'page', bbox: at.bbox, boxes: [] };
  return at && 'spot' in at ? at.spot : null;
}

const placeOf = ({ page, at }: { page: number; at: PluginItemSign['at'] }) =>
  JSON.stringify([page, at]);

/** The icon of its kind. */
export const iconOfItem = (item: PluginItem) => itemKind(item)?.icon ?? null;
