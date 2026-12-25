import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { itemLeases } from './item-lease.ts';

/**
 * Lets a tab edit an item while no note does. It gets the item back by itself when a note is done
 * with it, and then opens it anew: `opening` changes.
 */
export function useItemLease(itemId: string, title: string) {
  const id = useId();
  const [times, setTimes] = useState(0);
  /** The name of the note it is edited in, empty when that has none. Null while it is edited here. */
  const [elsewhere, setElsewhere] = useState<string | null>(null);
  const titleRef = useRef(title);
  titleRef.current = title;
  const release = useRef<(() => void) | null>(null);

  const take = useCallback(() => {
    release.current?.();
    release.current = itemLeases.acquire(itemId, {
      id,
      label: titleRef.current,
      release: () => setElsewhere(itemLeases.holderOf(itemId)?.label ?? ''),
    });
    setElsewhere((before) => {
      if (before !== null) setTimes((n) => n + 1);
      return null;
    });
  }, [itemId, id]);

  useEffect(() => {
    take();
    const unsubscribe = itemLeases.subscribe((changed, holder) => {
      if (changed !== itemId || holder?.id === id) return;
      if (holder) setElsewhere(holder.label);
      else take();
    });
    return () => {
      unsubscribe();
      release.current?.();
      release.current = null;
    };
  }, [itemId, id, take]);

  return { elsewhere, opening: `${id}:${times}`, take };
}
