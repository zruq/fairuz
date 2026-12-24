import { t as tNow } from '@lingui/core/macro';
import type { NotePageDetailResult } from '@fairuz/contracts';
import type { JSONContent } from '@tiptap/react';
import { appendNodesToStoredNote } from './highlight-to-note.ts';
import { storedNoteDoc } from './note-document.ts';
import { canEdit } from './note-extensions.ts';

/**
 * Adds to a note that is not open, unless that can't be edited: what can't be read is left alone. Load
 * this file when it is needed, and before the note is read: it brings the editor of notes with it.
 */
export function appendNodesToSavedNote(
  { content, markdown }: Pick<NotePageDetailResult, 'content' | 'markdown'>,
  nodes: JSONContent[],
): { content: string; markdown: string } {
  const doc = storedNoteDoc(content, markdown);
  if (!doc || !canEdit(doc)) {
    throw new Error(tNow`This note can’t be read, so nothing was added to it.`);
  }
  return appendNodesToStoredNote(content, markdown, nodes);
}
