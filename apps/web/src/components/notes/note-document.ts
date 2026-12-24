import type { JSONContent } from '@tiptap/react';
import { markdownToProseMirrorDoc } from './note-markdown.ts';

/**
 * A stored note as a document. One that was never edited has only Markdown. Null when what is
 * stored is no document: making one from the Markdown would lose whatever else was in the note.
 */
export function storedNoteDoc(content: string | null, markdown: string): JSONContent | null {
  if (content === null) return markdownToProseMirrorDoc(markdown);
  try {
    const parsed: unknown = JSON.parse(content);
    const isDoc = typeof parsed === 'object' && parsed !== null && 'type' in parsed;
    return isDoc && parsed.type === 'doc' ? (parsed as JSONContent) : null;
  } catch {
    return null;
  }
}
