import type { PluginItem } from '@fairuz/contracts';

/**
 * What the block of an item does when it appears in a note: the item has to be there, and to belong
 * to this note. Nothing, nearly always.
 */
export type ItemSync =
  | { do: 'nothing' }
  /** It has no id yet. */
  | { do: 'name' }
  | { do: 'create'; id: string; copyOf?: string }
  | { do: 'claim'; id: string };

export function decideItemSync(block: {
  itemId: string | null;
  /** Set when it was pasted or dragged as a copy of an item in the same note. */
  copyOf: string | null;
  /** Null while the note itself is not saved yet. */
  notePageId: string | null;
  /** The item, when it is in the list of the project. */
  item: PluginItem | null;
  isListReady: boolean;
}): ItemSync {
  const { itemId, copyOf, notePageId, item } = block;
  if (!itemId) return { do: 'name' };
  if (copyOf) return { do: 'create', id: itemId, copyOf };
  if (!block.isListReady) return { do: 'nothing' };
  // Just inserted, deleted long ago, or pasted from another project.
  if (!item) return { do: 'create', id: itemId };
  // From another note, or from the sidebar.
  const isElsewhere = notePageId !== null && item.notePageId !== notePageId;
  return isElsewhere ? { do: 'claim', id: itemId } : { do: 'nothing' };
}
