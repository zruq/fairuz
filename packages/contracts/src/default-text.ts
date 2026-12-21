/**
 * Names and replies Fairuz itself stores as data. They are stored in English, which keeps lookups
 * by name, exports and the history sent to models independent of the interface language; the
 * renderer recognises them with the parsers below and shows a translation.
 */

export const NEW_CHAT_TITLE = 'New chat';
/** A side chat's title until it is named after its first reply. */
export const SIDE_CHAT_TITLE = 'Side chat';
/** The chat in which the tutor sets a new project up. */
export const SETUP_CHAT_TITLE = 'Getting started';
export const DEFAULT_NOTE_TITLE = 'Notes';
/** The note page the tutor starts when a project has none. */
export const TUTOR_NOTE_TITLE = 'Study Notes';

/** `base`, or `base 2`, `base 3`… when earlier ones are taken. */
export function nextDefaultTitle(base: string, taken: ReadonlySet<string>): string {
  let title = base;
  for (let n = 2; taken.has(title); n++) title = `${base} ${n}`;
  return title;
}

/** The number in a title made by `nextDefaultTitle` (1 for the bare base), or null for any other. */
export function defaultTitleNumber(title: string, base: string): number | null {
  if (title === base) return 1;
  if (!title.startsWith(`${base} `)) return null;
  const suffix = title.slice(base.length + 1);
  return /^[1-9]\d{0,5}$/.test(suffix) && Number(suffix) >= 2 ? Number(suffix) : null;
}

/** Whether a title is the stand-in `<document>, p. <page>` for a passage without text. */
export function pageTitleSource(title: string, pageNum: number | null): string | null {
  const suffix = `, p. ${pageNum}`;
  return pageNum !== null && title.length > suffix.length && title.endsWith(suffix)
    ? title.slice(0, -suffix.length)
    : null;
}

/** The reply saved when the tutor only saved items and wrote nothing. */
export function savedItemsReply(count: number): string {
  return `Saved ${count} study artifact${count === 1 ? '' : 's'}.`;
}

/** How many items the reply above says were saved; anything the tutor wrote itself is null. */
export function savedItemsIn(message: {
  content: string;
  artifactIds: readonly string[];
}): number | null {
  const count = message.artifactIds.length;
  return count > 0 && message.content === savedItemsReply(count) ? count : null;
}
