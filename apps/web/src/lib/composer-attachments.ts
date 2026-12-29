import {
  type AttachmentRef,
  attachmentLink,
  extractAttachmentRefs,
  extractMentionRefs,
  isAttachmentKind,
  type MentionRef,
  replaceAttachments,
  standsFor,
  withoutAttachments,
  withoutItems,
} from '@fairuz/contracts';
import { tabKey } from '../state/workbench-tabs.ts';

/** Something waiting to go out with a chat's next message, and what it is called there. */
export interface WaitingAttachment {
  ref: AttachmentRef;
  label: string;
}

/** Something named in the text of a message, attached to it or not. */
export interface TextItem {
  ref: AttachmentRef | MentionRef;
  label: string;
}

/** Two questions of one quiz are two attachments. */
export const attachmentKey = ({ kind, id, itemId, text }: AttachmentRef) => {
  const part = [itemId, text].filter(Boolean).join(' ');
  return part ? `${kind}/${id}#${part}` : `${kind}/${id}`;
};

export const attachmentKeysIn = (text: string): Set<string> =>
  new Set(extractAttachmentRefs(text).map(attachmentKey));

/**
 * Which of a chat's passages go out with a message: those in its text. The others are named too,
 * since the server sends all that wait in the chat.
 */
export function capturesToSend(text: string, captures: readonly { id: string }[]) {
  const placed = attachmentKeysIn(text);
  const ids = [...new Set(captures.map(({ id }) => id))];
  const isPlaced = (id: string) => placed.has(attachmentKey({ kind: 'capture', id }));
  return {
    captureIds: ids.filter(isPlaced),
    heldCaptureIds: ids.filter((id) => !isPlaced(id)),
  };
}

/** What waits for this message and has no place in its text yet. */
export function attachmentsToPlace(
  waiting: readonly WaitingAttachment[],
  text: string,
  /** Taken out by the learner, or in a message on its way. */
  skipped: ReadonlySet<string>,
): WaitingAttachment[] {
  const placed = attachmentKeysIn(text);
  return waiting.filter(({ ref }) => {
    const key = attachmentKey(ref);
    return !placed.has(key) && !skipped.has(key);
  });
}

/** Keeps track of what the learner takes out of the text, and of what undo or a paste brings back. */
export function removedAfterEdit(
  removed: readonly string[],
  before: string,
  after: string,
): readonly string[] {
  const now = attachmentKeysIn(after);
  const taken = [...attachmentKeysIn(before)].filter(
    (key) => !now.has(key) && !removed.includes(key),
  );
  if (taken.length === 0 && !removed.some((key) => now.has(key))) return removed;
  return [...removed.filter((key) => !now.has(key)), ...taken];
}

/** Whether something is attached to a text or named in it. */
export const hasItems = (text: string): boolean =>
  extractAttachmentRefs(text).length > 0 || extractMentionRefs(text, 1).length > 0;

/** Whether a text has this item already. */
export const isNamedIn = (text: string, ref: TextItem['ref']): boolean =>
  isAttachmentKind(ref.kind)
    ? attachmentKeysIn(text).has(attachmentKey({ ...ref, kind: ref.kind }))
    : extractMentionRefs(text, Infinity).some(({ kind, id }) => kind === ref.kind && id === ref.id);

/**
 * The one thing of the project that a text without any words is about, by the key of its tab: a
 * mention, or the result of a whole quiz. Null for a part of something, such as a passage.
 */
export function itemAlone(text: string): string | null {
  if (withoutItems(text)) return null;
  const mentions = extractMentionRefs(text, 2);
  const attached = extractAttachmentRefs(text);
  if (mentions.length + attached.length !== 1) return null;
  const [mention] = mentions;
  if (mention) return tabKey(mention);
  const [{ kind, id, itemId } = { kind: null, id: '', itemId: '' }] = attached;
  return kind === 'quiz' && !itemId ? tabKey({ kind: 'artifact', id }) : null;
}

/** Whether a text without any words is about one passage of a file, or one area. */
export function isOnePassage(text: string): boolean {
  if (withoutItems(text) || extractMentionRefs(text, 1).length > 0) return false;
  const attached = extractAttachmentRefs(text);
  return attached.length === 1 && attached[0]!.kind === 'capture';
}

const wordsOf = (text: string) => withoutAttachments(text).replace(/\s+/g, ' ');

/** The quotes in a text, which are nowhere else. */
function quotesIn(text: string): string[] {
  const links: string[] = [];
  replaceAttachments(text, (ref, _label, link) => {
    if (ref.kind === 'quote') links.push(link);
    return link;
  });
  return links;
}

/**
 * The text of the box once a message is suggested. It fills a box without words, or with the
 * `last` suggestion as it was, and what is attached stays in front of it. What the learner wrote
 * is never replaced: a suggestion goes under it.
 */
export function withSuggestion(
  draft: string,
  text: string,
  waiting: readonly WaitingAttachment[],
  last: string,
): string {
  const words = wordsOf(text);
  if (words && words !== wordsOf(last)) {
    return draft ? `${text.trimEnd()}\n\n${draft}` : text;
  }
  const placed = attachmentKeysIn(text);
  const kept = waiting.filter(({ ref }) => placed.has(attachmentKey(ref)));
  return [...quotesIn(text), ...kept.map(({ ref, label }) => attachmentLink(ref, label)), draft]
    .filter(Boolean)
    .join(' ');
}

/**
 * The text of a sent message with all of its attachments in it: those of an older message, which
 * did not record where they go, stand in front.
 */
export function withAllAttachments(
  content: string,
  attached: readonly WaitingAttachment[],
): string {
  const placed = extractAttachmentRefs(content);
  const missing = attached.filter(({ ref }) => !placed.some((link) => standsFor(link, ref)));
  if (missing.length === 0) return content;
  const links = missing.map(({ ref, label }) => attachmentLink(ref, label)).join(' ');
  return content.trim() ? `${links}\n\n${content}` : links;
}
