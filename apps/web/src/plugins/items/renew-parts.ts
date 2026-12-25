import type { PluginItemDetail } from '@fairuz/contracts';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { useWorkPlaces } from '../../state/work-places.ts';
import { writeDown } from '../added/errors.ts';
import { itemKind, isRunning } from '../plugins.ts';
import { copyOf, savedData } from './item-content.ts';
import { workPartsOf } from './work-parts.ts';

/** What was looked at in a window: each item as it was then, by when it was changed. */
const renewedIn = new WeakMap<QueryClient, Map<string, string>>();
const renewed = (queryClient: QueryClient): Map<string, string> => {
  const known = renewedIn.get(queryClient) ?? new Map<string, string>();
  renewedIn.set(queryClient, known);
  return known;
};

/**
 * Has the server know what can be worked on in an item by its plugin as it is now. That is saved
 * with every change of the item, and an item can be from before its plugin had any of it, or had
 * mistakes in it. Whoever goes on finds out what is wrong from what they do next, so this never fails.
 */
export async function renewParts(queryClient: QueryClient, itemId: string): Promise<void> {
  try {
    const client = getReadyRpcClient();
    const detail = await client.getPluginItem(itemId);
    const { updatedAt } = detail.item;
    if (renewed(queryClient).get(itemId) === updatedAt) return;
    const parts = partsNow(detail);
    if (parts) await client.renewParts({ itemId, parts, basedOnUpdatedAt: updatedAt });
    renewed(queryClient).set(itemId, updatedAt);
  } catch (err) {
    console.error('[fairuz] what can be worked on in an item could not be saved:', err);
  }
}

/**
 * The same for all that they are in the middle of in a project, so that nobody waits for a click: once,
 * and again when a part is gone. Undo can bring back what was in an item before its plugin had any.
 */
export function useRenewedParts(projectId: string | undefined): void {
  const queryClient = useQueryClient();
  const { places } = useWorkPlaces();
  const here = places.flatMap(({ source, partId, part, ...place }) =>
    source.kind === 'plugin_item' && place.projectId === projectId
      ? [{ itemId: source.id, partId, isGone: part === null }]
      : [],
  );
  // By each part, in an order of its own, since the one that changed last goes to the end of the list. So
  // one that stays gone is looked for once, and not with every change of another.
  const all = JSON.stringify(
    here.toSorted((a, b) => a.itemId.localeCompare(b.itemId) || a.partId.localeCompare(b.partId)),
  );
  useEffect(() => {
    const known = renewed(queryClient);
    const stale = (JSON.parse(all) as typeof here).filter(
      ({ itemId, isGone }) => isGone || !known.has(itemId),
    );
    const ids = new Set(stale.map(({ itemId }) => itemId));
    for (const id of ids) void renewParts(queryClient, id);
  }, [queryClient, all]);
}

/** Null where there is nothing to say: also of a plugin that failed, whose old ones are better. */
function partsNow({ item, data }: PluginItemDetail) {
  const kind = itemKind(item);
  if (!kind?.next?.work || !isRunning(item.pluginId)) return null;
  // Only a newer version of its plugin can read it.
  if ((item.dataVersion ?? 0) > kind.version) return null;
  const saved = savedData(kind, data, item.dataVersion);
  if (!saved) return null;
  const { parts, problem, hasFailed } = workPartsOf(kind, copyOf(saved));
  if (problem !== undefined) writeDown(problem, { pluginId: item.pluginId });
  return hasFailed ? null : parts;
}
