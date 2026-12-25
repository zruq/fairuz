import { useEffect, useRef } from 'react';
import { letterOf } from '../../lib/shortcuts.ts';
import { isTextInputTarget } from '../composer/composer-keys.ts';

/** Ctrl+Z, or Cmd+Z, for as long as there is something to undo: not in text, a menu or a dialog. */
export function useUndoKey(undo: () => void) {
  const latest = useRef(undo);
  latest.current = undo;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      const { target: on } = e;
      if (e.defaultPrevented || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey)) return;
      const typing =
        isTextInputTarget(on) && !(on instanceof HTMLInputElement && on.type === 'checkbox');
      // A popup that stands beside the page is not one of these: it can be about the work itself.
      const isElsewhere = on instanceof Element && on.closest('[role=menu], .is-dialog') !== null;
      if (typing || isElsewhere || letterOf(e) !== 'z') return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
}
