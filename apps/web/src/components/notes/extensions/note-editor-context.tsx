import type { MentionRef } from '@fairuz/contracts';
import { createContext, useContext } from 'react';

export interface NoteEditorCallbacks {
  projectId?: string;
  notePageId?: string | null;
  noteTitle?: string;
  /** Compact editors (highlight notes) always open what a plugin put in them full screen. */
  alwaysExpandItems?: boolean;
  /** Left out where pages cannot be opened, as in the message box. */
  onJumpToPage?: (pageNum: number, resourceId?: string | null, cropId?: string | null) => void;
  resolveDrawingUrl: (drawingId: string) => string | null;
  resolveCropUrl: (cropId: string) => string | null;
  /** Lazily ensures a note page row exists (used by blank highlight notes before an item is made). */
  ensureNotePageId?: () => Promise<string | null>;
  /** Opens an item the note names with an `@`. */
  onOpenMention?: (ref: MentionRef) => void;
  defaultResourceId?: string;
}

const DEFAULT_CALLBACKS: NoteEditorCallbacks = {
  resolveDrawingUrl: () => null,
  resolveCropUrl: () => null,
};

const NoteEditorCallbacksContext = createContext<NoteEditorCallbacks>(DEFAULT_CALLBACKS);

export function NoteEditorCallbacksProvider({
  value,
  children,
}: {
  value: NoteEditorCallbacks;
  children: React.ReactNode;
}) {
  return (
    <NoteEditorCallbacksContext.Provider value={value}>
      {children}
    </NoteEditorCallbacksContext.Provider>
  );
}

export function useNoteEditorCallbacks(): NoteEditorCallbacks {
  return useContext(NoteEditorCallbacksContext);
}
