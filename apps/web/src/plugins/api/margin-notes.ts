import type { Item } from 'fairuz';
import { useMemo } from 'react';
import { useMarginNotesData } from '../../state/margin-notes.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { marginNotesOf } from '../items/item-content.ts';
import { firstOf } from '../items/place-on-page.ts';
import type { Plugin } from '../plugin.ts';
import { fileOrSayGone, openBeside } from './going.ts';
import { getItemWithData } from './items.ts';

/** The notes of an item in the margins of files, for its plugin. */

export function useNotesOnPages({
  id,
  projectId,
}: Pick<Item, 'id' | 'projectId'>): ReadonlySet<string> | undefined {
  const { notes } = useMarginNotesData(projectId);
  return useMemo(
    () => notes && new Set(notes.flatMap(({ itemId, noteId }) => (itemId === id ? [noteId] : []))),
    [notes, id],
  );
}

export function openNote(plugin: Plugin, itemId: string, given: string): void {
  // As it is saved.
  const noteId = given.toWellFormed();
  void (async () => {
    const item = await getItemWithData(plugin, itemId);
    const kind = item && plugin.items?.[item.kind];
    const note = kind && item.data && marginNotesOf(kind, item.data).notes.get(noteId)?.saved;
    // It can have gone from the item just now.
    if (!item || !note) return;
    const file = await fileOrSayGone(note.resourceId);
    if (!file) return;
    const onPages = await getReadyRpcClient().listMarginNotes(item.projectId);
    const { cropId } = onPages.find((one) => one.itemId === itemId && one.noteId === noteId) ?? {};
    const { showSource, openCrop } = useReaderFocus.getState();
    // Its passage is shown as well: that is all there is where they took the note off.
    showSource(file.id, note.pageNum, note.at && firstOf(note.at));
    if (cropId) openCrop(cropId);
    await openBeside(
      item.projectId,
      { kind: 'pdf', id: file.id, page: note.pageNum },
      { kind: 'plugin_item', id: itemId },
    );
  })().catch((err: unknown) => console.error('[fairuz] a plugin could not open a note:', err));
}
