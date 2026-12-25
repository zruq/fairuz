import type { PluginItem } from '@fairuz/contracts';
import { useQuery } from '@tanstack/react-query';
import { itemSaveKey, saveUnsaved } from '../../state/autosave.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { getReadyRpcClient, useRpcReady } from '../../state/use-workbench-data.ts';
import { itemKind } from '../plugins.ts';
import { savedData } from './item-content.ts';

/**
 * What an item says, with what the learner did in it last. Only for a kind whose Markdown is for
 * people as well as for the tutor (`readable`). Empty when nothing is in it.
 */
export async function wordsOfItem({ id }: Pick<PluginItem, 'id'>): Promise<string> {
  await saveUnsaved(itemSaveKey(id));
  const { item, data } = await getReadyRpcClient().getPluginItem(id);
  const kind = itemKind(item);
  if (!kind?.readable) return '';
  const saved = savedData(kind, data, item.dataVersion);
  return (saved && kind.toMarkdown?.(saved)) ?? '';
}

/** The same for what shows it beside something else, such as a mention in a chat. */
export function useItemWords(item: PluginItem): string {
  const ready = useRpcReady();
  const { data = '' } = useQuery({
    queryKey: queryKeys.itemWords(item.id, item.updatedAt),
    queryFn: () => wordsOfItem(item),
    enabled: ready && itemKind(item)?.readable === true,
    meta: { suppressGlobalError: true },
  });
  return data;
}
