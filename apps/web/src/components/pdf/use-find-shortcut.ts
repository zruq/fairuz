import { type RefObject, useEffect, useRef } from 'react';
import { isFindShortcut } from '../../lib/shortcuts.ts';

/**
 * What this opens the search of: the readers, a note, and views of plugins that say how. The small
 * editor of a note beside a highlight is part of its reader. Other views listen for the keys themselves.
 */
const SEARCHABLE = ':is([data-pdf-reader], [data-has-find])';

/** Ctrl+F opens the search of what is in use: where the keyboard is, else the side of the last click. */
export function useFindShortcut(root: RefObject<HTMLElement | null>, onFind: () => void): void {
  const latest = useRef(onFind);
  latest.current = onFind;
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || !isFindShortcut(e)) return;
      // From anywhere, unless something else beside this one is in use: they have their own.
      const target = e.target instanceof Element ? e.target : null;
      const other =
        target?.closest(`${SEARCHABLE}, [data-own-find]`) ??
        // The buttons of a view can stand outside it, on its cover.
        target?.closest('[data-tab-of-view]')?.querySelector(`${SEARCHABLE}, [data-own-find]`) ??
        null;
      const first =
        document.querySelector(`[data-side-in-use] ${SEARCHABLE}`) ??
        document.querySelector(SEARCHABLE);
      const meant = other ?? first;
      // One that listens for the keys itself gets them as they are.
      if (meant !== root.current || !meant?.matches(SEARCHABLE)) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [root]);
}
