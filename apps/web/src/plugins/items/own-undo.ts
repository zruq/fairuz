import { useLayoutEffect } from 'react';
import { create } from 'zustand';

/**
 * Whether Fairuz shows its Undo of what the tutor changed in an item. It has one for every item,
 * and leaves it out only while a view on screen says that it takes care of that itself. So one that stopped,
 * can't be opened or never heard of this has the way back of Fairuz.
 */
const useViews = create<Record<string, number>>(() => ({}));

const count = (itemId: string, by: 1 | -1) =>
  useViews.setState((views) => ({ [itemId]: (views[itemId] ?? 0) + by }));

/** The kinds whose view said so before: while one opens again, no button comes and goes. */
export const handleTheirChanges = new WeakSet<object>();

export function useLeaveOutUndo(itemId: string, isLeftOut: boolean): void {
  useLayoutEffect(() => {
    if (!isLeftOut) return;
    count(itemId, 1);
    return () => count(itemId, -1);
  }, [itemId, isLeftOut]);
}

export const useIsUndoLeftOut = (itemId: string): boolean =>
  useViews((views) => (views[itemId] ?? 0) > 0);
