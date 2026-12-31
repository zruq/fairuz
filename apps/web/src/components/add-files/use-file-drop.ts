import { type RefObject, useEffect, useEffectEvent, useState } from 'react';
import { canBeAdded, filesDropped, type Incoming } from '../../lib/incoming-files.ts';

/** Something of the app's own is being dragged: a link in an answer, a photo to move. */
let isDragFromHere = false;
if (typeof window !== 'undefined') {
  window.addEventListener('dragstart', () => (isDragFromHere = true), { capture: true });
  // What was dragged can be gone by the end of it, and then nothing says that it ended.
  for (const type of ['dragend', 'pointerdown']) {
    window.addEventListener(type, () => (isDragFromHere = false), { capture: true });
  }
}

/** Whether files or links from outside the app are being dragged. */
export const bringsFiles = (data: DataTransfer | null): data is DataTransfer =>
  !isDragFromHere && data !== null && canBeAdded(data);

/**
 * Takes files and links dropped on an element, or anywhere in the window. True while some are held
 * over it.
 */
export function useFileDrop(
  target: RefObject<HTMLElement | null> | 'window',
  onFiles: (incoming: Promise<Incoming>) => void,
  enabled = true,
): boolean {
  const [over, setOver] = useState(false);
  const takeFiles = useEffectEvent(onFiles);

  useEffect(() => {
    const element = target === 'window' ? window : target.current;
    if (!element || !enabled) return;
    // Entering a child comes before leaving its parent, so this is zero only outside.
    let depth = 0;
    const listeners = new AbortController();
    const listen = (
      type: string,
      handle: (event: DragEvent, data: DataTransfer) => void,
      capture = false,
    ) => {
      element.addEventListener(
        type,
        (event) => {
          const { dataTransfer } = event as DragEvent;
          if (!bringsFiles(dataTransfer)) return;
          handle(event as DragEvent, dataTransfer);
        },
        { signal: listeners.signal, capture },
      );
    };
    // On their way down: photos that can be moved let nothing of a drag over them back up.
    const enter = () => {
      depth += 1;
      setOver(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    listen('dragenter', enter, true);
    listen('dragleave', leave, true);
    listen('dragover', (event, data) => {
      event.preventDefault();
      data.dropEffect = 'copy';
    });
    listen('drop', (event, data) => {
      depth = 0;
      setOver(false);
      if (event.defaultPrevented) return;
      event.preventDefault();
      takeFiles(filesDropped(data));
    });
    return () => {
      listeners.abort();
      setOver(false);
    };
  }, [target, enabled]);

  return over;
}
