import { msg } from '@lingui/core/macro';
import type { Now, WorkRef } from '@fairuz/contracts';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Work } from 'fairuz/next';
import { i18n } from '../../i18n/i18n.ts';
import { getDayNow, ownNow } from '../../state/use-day-now.ts';
import { cacheWorkPlace } from '../../state/work-places.ts';
import { untilSaved } from '../../state/work-under-way.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { writeDown } from '../added/errors.ts';
import type { ItemData, ItemKind } from '../plugin.ts';
import { allPlugins, isRunning } from '../plugins.ts';
import { changedByLearner } from './change-item.ts';
import { copyOf, isItemData } from './item-content.ts';
import { renewParts } from './renew-parts.ts';
import { workPartsOf } from './work-parts.ts';

/** What the data is once a part of it is done. Throws, in words for whoever writes the plugin. */
function finished(kind: ItemKind, work: Work, data: ItemData, partId: string, now: Now): ItemData {
  const after: unknown = work.finish(data, partId, ownNow(now));
  if (!isItemData(after)) throw new TypeError('work.finish gave no data of an item.');
  const part = workPartsOf(kind, copyOf(after)).parts.find(({ id }) => id === partId);
  if (part?.isDone) return after;
  throw new Error(`work.finish: \`isDone\` of the part “${partId}” is not true of what it gave.`);
}

/**
 * The learner is done with a part of an item of a plugin: its plugin makes that of the data, and
 * it is saved as their work. Then they are not at it once more either, which only the server knows.
 */
export async function finishPart(queryClient: QueryClient, ref: WorkRef): Promise<void> {
  const { item } = await getReadyRpcClient().getPluginItem(ref.source.id);
  const plugin = allPlugins().find(({ id }) => id === item.pluginId);
  const kind = plugin?.items?.[item.kind];
  const work = kind?.next?.work;
  const notPossible = () => new Error(i18n._(msg`This could not be ticked off.`));
  if (!plugin || !kind || !work || !isRunning(plugin.id)) throw notPossible();
  const now = await getDayNow(queryClient);
  await untilSaved(
    changedByLearner(queryClient, plugin, { kind: item.kind, itemId: item.id }, (data) => {
      if (!data) throw notPossible();
      try {
        return finished(kind, work, data, ref.partId, now);
      } catch (err) {
        console.error('[fairuz] a plugin could not tick off what was worked on:', err);
        writeDown(err, { pluginId: plugin.id });
        throw notPossible();
      }
    }),
    plugin.id,
  );
  // One from before its plugin had parts was ticked, and nothing was saved for that.
  await renewParts(queryClient, ref.source.id);
  const place = await getReadyRpcClient().finishWork(ref);
  if (place) cacheWorkPlace(queryClient, place);
}

export function useFinishWorkMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ref: WorkRef) => finishPart(queryClient, ref),
  });
}
