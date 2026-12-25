import type { PluginItem } from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { cachePluginItem, itemServer } from '../../state/plugin-items.ts';
import type { ItemData, DataFormat } from '../plugin.ts';
import { copyOf, pictureInTime } from './item-content.ts';

/** A picture for the tutor: its id once it is saved, or why there is none where one should be. */
export interface SavedPicture {
  id: string | null;
  problem?: string;
}

/**
 * Makes the picture of an item that was changed without its view, and shows both where the item is.
 * One that takes too long is still saved.
 */
export async function showPicture(
  queryClient: QueryClient,
  item: PluginItem,
  kind: DataFormat,
  data: ItemData | null,
): Promise<SavedPicture> {
  const server = itemServer(queryClient, item.projectId);
  const make = async () => {
    const picture = data && server.savePicture ? await kind.toImage?.(copyOf(data)) : null;
    const imageDrawingId = picture ? await server.savePicture!(picture) : null;
    await server.update({ itemId: item.id, imageDrawingId, basedOnUpdatedAt: item.updatedAt });
    return imageDrawingId;
  };
  // Not yet where it has a picture: a note would say for a moment that this is out of date.
  if (!item.imageDrawingId) cachePluginItem(queryClient, item);
  const made = await pictureInTime(
    make().then(
      (id): SavedPicture => ({ id }),
      (err: unknown): SavedPicture => ({
        id: null,
        problem: err instanceof Error ? err.message : String(err),
      }),
    ),
  );
  // It could not be made, or not yet: what was changed is saved all the same.
  if (!made || made.problem) cachePluginItem(queryClient, item);
  return made ?? { id: null, problem: 'It takes too long to make.' };
}
