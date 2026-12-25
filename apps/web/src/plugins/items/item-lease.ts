/**
 * One item is edited in one place at a time: a tab, or a note it is in. Whoever asks last wins. The
 * one before is told once the new one is recorded, and then stops editing (in a note) or only shows
 * the item (in a tab).
 */

export interface ItemLeaseHolder {
  /** One per place on screen. */
  id: string;
  /** Shown where it was edited before, such as the title of the note; empty when it has none. */
  label: string;
  /** Called when it is edited somewhere else. */
  release: () => void;
}

export interface ItemLeaseSnapshot {
  id: string;
  label: string;
}

export interface ItemLeaseRegistry {
  acquire: (itemId: string, holder: ItemLeaseHolder) => () => void;
  holderOf: (itemId: string) => ItemLeaseSnapshot | null;
  subscribe: (listener: (itemId: string, holder: ItemLeaseSnapshot | null) => void) => () => void;
}

export function createItemLeaseRegistry(): ItemLeaseRegistry {
  const holders = new Map<string, ItemLeaseHolder>();
  const listeners = new Set<(itemId: string, holder: ItemLeaseSnapshot | null) => void>();

  const toSnapshot = (holder: ItemLeaseHolder | undefined): ItemLeaseSnapshot | null =>
    holder ? { id: holder.id, label: holder.label } : null;

  const notify = (itemId: string, holder: ItemLeaseHolder | undefined) => {
    const snap = toSnapshot(holder);
    for (const listener of listeners) listener(itemId, snap);
  };

  return {
    acquire(itemId, holder) {
      const previous = holders.get(itemId);
      holders.set(itemId, holder);
      if (previous && previous.id !== holder.id) {
        previous.release();
      }
      // Unless `release()` already passed it on.
      if (holders.get(itemId) === holder) {
        notify(itemId, holder);
      }

      let released = false;
      return () => {
        if (released) return;
        released = true;
        if (holders.get(itemId) === holder) {
          holders.delete(itemId);
          notify(itemId, undefined);
        }
      };
    },
    holderOf(itemId) {
      return toSnapshot(holders.get(itemId));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const itemLeases = createItemLeaseRegistry();
