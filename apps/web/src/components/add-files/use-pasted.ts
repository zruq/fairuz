import { useEffect, useEffectEvent } from 'react';
import { addressesIn } from '../../lib/file-intake.ts';
import { filesDropped, type Incoming } from '../../lib/incoming-files.ts';

/** Takes links and copied files pasted anywhere but in a field, where they would be text. */
export function usePasted(onPasted: (incoming: Promise<Incoming>) => void, enabled = true): void {
  const take = useEffectEvent(onPasted);
  useEffect(() => {
    if (!enabled) return;
    const paste = ({ target, clipboardData }: ClipboardEvent) => {
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable]')) {
        return;
      }
      if (!clipboardData) return;
      const links = addressesIn(clipboardData.getData('text'));
      if (links.length > 0) take(Promise.resolve({ files: [], unopened: [], links }));
      else if (clipboardData.files.length > 0) take(filesDropped(clipboardData));
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [enabled]);
}
