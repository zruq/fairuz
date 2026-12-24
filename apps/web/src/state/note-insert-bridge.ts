import type { JSONContent } from '@tiptap/react';

type LiveNoteInserter = (nodes: JSONContent[], notice?: string) => boolean;

/**
 * Lightweight in-window registry of mounted note editors keyed by `notePageId`.
 *
 * - `claimNoteEditor`: single-editor lock per page in this window so the PDF reader and a note
 *   tab never mount two autosaving editors over the same page at once.
 * - `registerLiveNoteEditor`: lets highlights and tutor replies insert directly as an undoable
 *   ProseMirror transaction instead of overwriting the server copy behind the live editor's back.
 */
const liveEditors = new Map<string, LiveNoteInserter>();
const claimedEditors = new Map<string, symbol>();
const claimListeners = new Set<(notePageId: string) => void>();
/** Whoever waits for an editor to be there. */
const waiting = new Set<() => void>();

export function claimNoteEditor(notePageId: string): (() => void) | null {
  if (claimedEditors.has(notePageId)) return null;
  const token = Symbol(notePageId);
  claimedEditors.set(notePageId, token);
  return () => {
    if (claimedEditors.get(notePageId) === token) {
      claimedEditors.delete(notePageId);
      for (const listener of claimListeners) listener(notePageId);
      for (const look of waiting) look();
    }
  };
}

/** Calls `listener` with the page id whenever an editor releases its claim, so a blocked one can take over. */
export function onNoteEditorReleased(listener: (notePageId: string) => void): () => void {
  claimListeners.add(listener);
  return () => {
    claimListeners.delete(listener);
  };
}

export function isNoteEditorClaimed(notePageId: string): boolean {
  return claimedEditors.has(notePageId);
}

export function registerLiveNoteEditor(notePageId: string, insert: LiveNoteInserter): () => void {
  liveEditors.set(notePageId, insert);
  for (const look of waiting) look();
  return () => {
    if (liveEditors.get(notePageId) === insert) {
      liveEditors.delete(notePageId);
    }
  };
}

/** Resolves once the editor that has the claim now can take more, or let go of it. */
export function untilNoteEditorIsThere(notePageId: string): Promise<void> {
  const claim = claimedEditors.get(notePageId);
  return new Promise((resolve) => {
    const look = () => {
      const isStarting = claim !== undefined && claimedEditors.get(notePageId) === claim;
      if (isStarting && !liveEditors.has(notePageId)) return;
      waiting.delete(look);
      resolve();
    };
    waiting.add(look);
    look();
  });
}

export function tryInsertIntoLiveNoteEditor(
  notePageId: string,
  nodes: JSONContent[],
  notice?: string,
): boolean {
  const insert = liveEditors.get(notePageId);
  if (!insert) return false;
  return insert(nodes, notice);
}
