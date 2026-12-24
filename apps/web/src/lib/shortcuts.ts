import { letterOf } from '@fairuz/contracts';

export { letterOf };

/** On a Mac, the keys of shortcuts are others. */
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Primary modifier key prefix for shortcut hints (matches `note-toolbar.tsx`). */
export const MOD = isMac ? '⌘' : 'Ctrl+';

/** Goes to the search, as it is written in its field. */
export const SEARCH_KEYS = isMac ? '⌘K' : 'Ctrl K';

/** Moves the current chat into a Center Stage tab and back beside the reader. */
export const CHAT_TAB_SHORTCUT = isMac ? '⇧⌘F' : 'Ctrl+Shift+F';

/** Opens Settings, and goes back from it. */
export const SETTINGS_SHORTCUT = `${MOD},`;

/** Ctrl+F or ⌘F, which searches what is in use, also from a field in it that keeps all other keys. */
export const isFindShortcut = (e: KeyboardEvent): boolean =>
  (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && letterOf(e) === 'f';
