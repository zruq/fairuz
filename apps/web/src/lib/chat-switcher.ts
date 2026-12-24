import type { Thread } from '@fairuz/contracts';
import { foldForSearch } from '../components/rich-field/use-field-slash-menu.ts';
import { chatDisplayTitle } from './side-chat.ts';

/** Chats matching a search (accents and vowel marks ignored), pinned ones first. */
export function filterChats(threads: readonly Thread[], query: string): Thread[] {
  const q = foldForSearch(query.trim());
  const matching = q
    ? threads.filter((t) => foldForSearch(`${chatDisplayTitle(t)} ${t.title}`).includes(q))
    : [...threads];
  return [...matching.filter((t) => t.pinned), ...matching.filter((t) => !t.pinned)];
}

/**
 * The highlighted row after a key in the switcher's search field, or null when the key is not
 * the list's. ↑/↓ wrap around; Home/End jump (only with the field empty, where they would
 * otherwise move the caret); PageUp/PageDown step by a few rows.
 */
export function moveSwitcherIndex(
  key: string,
  index: number,
  count: number,
  queryEmpty: boolean,
): number | null {
  if (count === 0) return null;
  switch (key) {
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'PageDown':
      return Math.min(index + 5, count - 1);
    case 'PageUp':
      return Math.max(index - 5, 0);
    case 'Home':
      return queryEmpty ? 0 : null;
    case 'End':
      return queryEmpty ? count - 1 : null;
    default:
      return null;
  }
}
