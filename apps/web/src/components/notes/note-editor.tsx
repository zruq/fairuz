import { t as tNow } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Placeholder } from '@tiptap/extensions/placeholder';
import { closeHistory } from '@tiptap/pm/history';
import type { Transaction } from '@tiptap/pm/state';
import { type Editor, EditorContent, type JSONContent, useEditor } from '@tiptap/react';
import { type WorkMark, serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import {
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { extractImageFileFromDataTransfer, readImageFile } from '../composer/image-utils.ts';
import { RichMarkdown } from '../rich-markdown.tsx';
import { useItemKinds } from '../../plugins/use-plugins.ts';
import { useAutosave } from '../../state/autosave.ts';
import { noteSaveKey } from '../../state/note-saving.ts';
import { FORMULA_WRITING } from './extensions/math-nodes.tsx';
import {
  type NoteEditorCallbacks,
  NoteEditorCallbacksProvider,
} from './extensions/note-editor-context.tsx';
import {
  type ShownChange,
  shownChanges,
  showTutorChanges,
  type Standings,
  standingsIn,
  takenBackIn,
  takingBack,
  TutorChanges,
  writing,
} from './extensions/tutor-changes.ts';
import { setWorkMarks, WorkMarks } from './extensions/work-marks.ts';
import { type BlockActionContext, type BlockCommand, filterBlockCommands } from './note-blocks.ts';
import { NoteBubbleMenu } from './note-bubble-menu.tsx';
import {
  type NoteWriting,
  takeBackChanges,
  type TakingBack,
  writeInNote,
  type Written,
} from './note-changes.ts';
import { noteReader } from './note-merge.ts';
import { CitationPopover } from './note-citation-popover.tsx';
import './note-editor-compact.css';
import './tutor-changes.css';
import './work-marks.css';
import { focusAfter } from './focus-after.ts';
import { storedNoteDoc } from './note-document.ts';
import { canEdit, NOTE_CONTENT_EXTENSIONS } from './note-extensions.ts';
import { caretRectAt, SlashMenu, useTrackedCaret } from './note-slash-menu.tsx';
import { NoteToolbar } from './note-toolbar.tsx';
import { Button } from '../ui/button.tsx';

export interface NoteSnapshot {
  content: string;
  markdown: string;
  /** Whether the learner changed something since it was saved last, and not only Fairuz. */
  byLearner: boolean;
}

export interface NoteEditorHandle {
  /** Puts in what the tutor writes, all of it as one step that Ctrl+Z undoes. */
  write: (writings: readonly NoteWriting[]) => Written[];
  /**
   * Puts back what stood there before these of the changes that it shows. `note` is all of it from
   * before the first of them, for when nobody wrote in it since.
   */
  takeBack: (ids: ReadonlySet<string>, note: unknown[] | null) => TakingBack | null;
  /** Appends structured ProseMirror blocks as a real undoable transaction (e.g., a PDF highlight). */
  appendNodes: (nodes: JSONContent[]) => NoteSnapshot | null;
  /** Saves the note as it is now, without waiting for a pause, also when nothing changed in it. */
  save: () => Promise<void>;
  /** `content` is saved: what the learner does from now on is new. */
  markCommitted: (content: string) => void;
  getSnapshot: () => NoteSnapshot | null;
  /** Moves the caret into the page, e.g. after Enter in the title. */
  focus: (where: 'start' | 'end') => void;
  /** Puts the caret after something in the note, also in a caption; with null, back where it was. */
  focusAfter: (place: Range | null) => void;
}

/** Text before the caret that opens the / menu: a slash at a block start or after a space. */
const SLASH_TRIGGER = /(?:^|\s)\/([\p{L}\p{N} ]{0,24})$/u;

const SAVE_DEBOUNCE_MS = 800;
const NO_MARKS: readonly WorkMark[] = [];
const NO_CHANGES: readonly ShownChange[] = [];

/** On a change that is the tutor's, though the learner can undo it. */
const BY_TUTOR = 'fairuzByTutor';

/** What undo passes over is the app's own doing, such as the new picture of a sketch. */
const isByLearner = (change: Transaction) =>
  change.getMeta(FORMULA_WRITING) ||
  (change.getMeta('addToHistory') !== false && !change.getMeta(BY_TUTOR));

export interface NoteEditorProps {
  projectId?: string;
  notePageId?: string | null;
  /** Names the note while it has no id: see `draftSaveKey`. */
  draftKey?: string;
  noteTitle?: string;
  /** Compact editors (highlight notes) always open what a plugin put in them full screen. */
  alwaysExpandItems?: boolean;
  initialContent: string | null;
  initialMarkdown: string;
  defaultResourceId?: string;
  resources: { id: string; title: string }[];
  /** `page` for `/note` tabs, `compact` for a highlight's note in the PDF reader. */
  variant?: 'page' | 'compact';
  /** Where the caret goes when it opens: after the last line, or the first one. */
  autoFocus?: 'end' | 'first-line';
  /** The tutor's marks beside its lines, when it is the work of a study plan item. */
  marks?: readonly WorkMark[];
  /** What the tutor changed in it, marked with a line beside it while that can be undone. */
  changes?: readonly ShownChange[];
  /** Tells which of the changes are in the note and which were taken back, when that is new. */
  onStandings?: (standings: Standings) => void;
  /** Rendered at the top of the page column, above the first block (the note's title). */
  header?: ReactNode;
  /** Rejects when it could not be saved; the editor then keeps it to send again. */
  onSave: (snapshot: NoteSnapshot) => Promise<void>;
  onReady?: () => void;
  onEscape?: () => void;
  /** Called on Ctrl/Cmd+Enter in `compact` mode after flushing any pending save. */
  onSubmit?: () => void;
  onJumpToPage: (pageNum: number, resourceId?: string | null, cropId?: string | null) => void;
  onUploadImage: (input: {
    fileBase64: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    width: number | null;
    height: number | null;
  }) => Promise<{ id: string }>;
  onEnsureNotePageId?: NoteEditorCallbacks['ensureNotePageId'];
  onOpenMention?: NoteEditorCallbacks['onOpenMention'];
  /** Puts the selected words, as Markdown, in the message box of a chat. */
  onWordsToChat?: (markdown: string) => void;
  resolveDrawingUrl: (drawingId: string) => string | null;
  resolveCropUrl: (cropId: string) => string | null;
}

interface SlashState {
  query: string;
  from: number;
  to: number;
}

/** One mounted editor is for one note: what is stored is read when it opens. */
export const NoteEditor = forwardRef<NoteEditorHandle, NoteEditorProps>(
  function NoteEditor(props, ref) {
    const [doc] = useState(() => {
      const stored = storedNoteDoc(props.initialContent, props.initialMarkdown);
      return stored && canEdit(stored) ? stored : null;
    });
    // Without an editor there is nothing that could save over it.
    return doc ? (
      <DocEditor ref={ref} {...props} initialDoc={doc} />
    ) : (
      <UnreadableNote {...props} />
    );
  },
);

function UnreadableNote({ variant = 'page', header, initialMarkdown }: NoteEditorProps) {
  return (
    <div
      className={
        variant === 'compact'
          ? 'space-y-2'
          : 'mx-auto min-h-0 w-full max-w-[44rem] flex-1 space-y-4 overflow-y-auto px-6 py-10 sm:px-12'
      }
    >
      {header}
      <p
        role="alert"
        className="rounded-control bg-amber-50 px-3 py-2 font-sans text-xs text-amber-900"
      >
        <Trans>Part of this can’t be read, so it can’t be edited.</Trans>
      </p>
      <RichMarkdown content={initialMarkdown} />
    </div>
  );
}

interface DocEditorProps extends NoteEditorProps {
  initialDoc: JSONContent;
}

const DocEditor = forwardRef<NoteEditorHandle, DocEditorProps>(function DocEditor(
  {
    projectId,
    notePageId,
    draftKey,
    noteTitle,
    alwaysExpandItems,
    initialDoc,
    defaultResourceId,
    resources,
    variant = 'page',
    autoFocus,
    marks = NO_MARKS,
    changes = NO_CHANGES,
    onStandings,
    header,
    onSave,
    onReady,
    onEscape,
    onSubmit,
    onJumpToPage,
    onUploadImage,
    onEnsureNotePageId,
    onOpenMention,
    onWordsToChat,
    resolveDrawingUrl,
    resolveCropUrl,
  },
  ref,
) {
  const isCompact = variant === 'compact';
  const readyRef = useRef(false);
  /** The text as it is since the last change; null before the first one. */
  const latestRef = useRef<NoteSnapshot | null>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const citationOpenRef = useRef(false);
  const onUploadImageRef = useRef(onUploadImage);
  onUploadImageRef.current = onUploadImage;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [citationOpen, setCitationOpen] = useState(false);
  citationOpenRef.current = citationOpen;
  const [linkEditing, setLinkEditing] = useState(false);

  // "/" menu: the typed query and the range it occupies (deleted when a block is picked).
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const slashRef = useRef(slash);
  slashRef.current = slash;

  const autosave = useAutosave(
    notePageId ? noteSaveKey(notePageId) : (draftKey ?? null),
    async () => {
      if (latestRef.current) await onSaveRef.current(latestRef.current);
    },
    SAVE_DEBOUNCE_MS,
    () => latestRef.current,
  );
  // The page shows it when a save fails.
  const byLearnerRef = useRef(false);
  const snapshotOf = useCallback((instance: Editor): NoteSnapshot => {
    const json = instance.getJSON();
    return {
      content: JSON.stringify(json),
      markdown: serializeProseMirrorToMarkdown(json),
      byLearner: byLearnerRef.current,
    };
  }, []);
  const saveNow = useCallback(() => void autosave.flush().catch(() => undefined), [autosave]);

  const uploadAndInsertImage = useCallback(async (editorInstance: Editor, file: File) => {
    setImageError(null);
    setUploading(true);
    try {
      const read = await readImageFile(file);
      const saved = await onUploadImageRef.current({
        fileBase64: read.fileBase64,
        mimeType: read.mimeType,
        width: read.width,
        height: read.height,
      });
      if (!editorInstance.isDestroyed) {
        editorInstance
          .chain()
          .focus()
          .insertContent({
            type: 'noteImage',
            attrs: {
              drawingId: saved.id,
              cropId: null,
              alt: read.fileName,
              caption: '',
              resourceId: null,
              pageNum: null,
            },
          })
          .run();
      }
    } catch (err) {
      setImageError(err instanceof Error ? err.message : tNow`Could not insert the image.`);
    } finally {
      setUploading(false);
    }
  }, []);

  /** Opens or closes the "/" menu from the text before the caret. */
  const syncSlash = useCallback((instance: Editor) => {
    const { $from, empty } = instance.state.selection;
    const parent = $from.parent;
    if (!empty || !parent.isTextblock || parent.type.name === 'codeBlock') {
      if (slashRef.current) setSlash(null);
      return;
    }
    const textBefore = parent.textBetween(0, $from.parentOffset, '\n', '\uFFFC');
    const match = SLASH_TRIGGER.exec(textBefore);
    if (!match) {
      if (slashRef.current) setSlash(null);
      return;
    }
    const slashOffset = match.index + (match[0].startsWith('/') ? 0 : 1);
    const next = {
      query: (match[1] ?? '').toLowerCase(),
      from: $from.start() + slashOffset,
      to: $from.pos,
    };
    const prev = slashRef.current;
    if (prev?.query !== next.query || prev.from !== next.from) setSlashIndex(0);
    setSlash(next);
  }, []);

  const editor = useEditor({
    extensions: [
      ...NOTE_CONTENT_EXTENSIONS,
      Placeholder.configure({
        placeholder: ({ editor: e, node }) => {
          // Runs on each redraw, so `tNow` reads the active UI language.
          if (node.type.name === 'heading') {
            const level = String(node.attrs.level ?? '');
            return tNow({
              message: `Heading ${level}`,
              comment: 'Placeholder in an empty heading; level is 1, 2 or 3',
            });
          }
          if (node.type.name !== 'paragraph') return '';
          if (e.isEmpty) {
            return isCompact
              ? tNow`Write a comment… (/ for blocks)`
              : tNow`Start writing, or type / for blocks…`;
          }
          return tNow`Type / for blocks`;
        },
      }),
      WorkMarks,
      TutorChanges,
    ],
    content: initialDoc,
    editorProps: {
      // A function so the label is read in the active UI language on each update.
      attributes: () => ({
        class: 'fairuz-note-editor focus:outline-none',
        'data-words': '',
        'aria-label': isCompact
          ? tNow({ message: 'Comment', context: 'editor of a comment on a passage' })
          : tNow({ message: 'Note', context: 'note editor' }),
      }),
      handlePaste(view, event) {
        // Office apps put a PNG preview of copied text on the clipboard; prefer the text. (A
        // browser "Copy image" carries only an <img> as text/html, so check plain text.)
        if (event.clipboardData?.getData('text/plain').trim()) return false;
        const file = extractImageFileFromDataTransfer(event.clipboardData?.items);
        if (!file) return false;
        event.preventDefault();
        const instance = (view as unknown as { editor?: Editor }).editor;
        if (instance) void uploadAndInsertImage(instance, file);
        return true;
      },
      handleDrop(view, event) {
        const file = extractImageFileFromDataTransfer(
          event.dataTransfer?.items,
          event.dataTransfer?.files,
        );
        if (!file) return false;
        event.preventDefault();
        const instance = (view as unknown as { editor?: Editor }).editor;
        if (instance) void uploadAndInsertImage(instance, file);
        return true;
      },
    },
    onCreate({ editor: created }) {
      readyRef.current = true;
      if (autoFocus && !created.isDestroyed) {
        const { firstChild } = created.state.doc;
        const isText = autoFocus === 'first-line' && firstChild?.isTextblock;
        created.commands.focus(isText ? firstChild.nodeSize - 1 : 'end');
      }
      onReadyRef.current?.();
    },
    onSelectionUpdate({ editor: updated }) {
      syncSlash(updated);
    },
    onBlur() {
      setSlash(null);
    },
    onUpdate({ editor: updated, transaction }) {
      syncSlash(updated);

      if (!readyRef.current) return;
      if (isByLearner(transaction)) byLearnerRef.current = true;
      latestRef.current = snapshotOf(updated);
      autosave.touch();
    },
  });

  // Attach editor reference to ProseMirror view so paste/drop handlers can call commands.
  useEffect(() => {
    if (!editor) return;
    (editor.view as unknown as { editor?: Editor }).editor = editor;
  }, [editor]);

  const hasMarks = useRef(false);
  useEffect(() => {
    if (!editor) return;
    // Those that were there when it opened are not written again.
    setWorkMarks(editor, marks, hasMarks.current);
    hasMarks.current = true;
  }, [editor, marks]);

  const onStandingsRef = useRef(onStandings);
  onStandingsRef.current = onStandings;
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    showTutorChanges(editor, changes);
    let was: string | null = null;
    const look = () => {
      const now = standingsIn(editor.state);
      const said = JSON.stringify(now);
      if (said !== was) onStandingsRef.current?.(now);
      was = said;
    };
    look();
    if (changes.length === 0) return;
    editor.on('update', look);
    return () => void editor.off('update', look);
  }, [editor, changes]);

  const blockCtx = useMemo<BlockActionContext>(
    () => ({
      openCitation: () => setCitationOpen(true),
      pickImage: () => fileInputRef.current?.click(),
    }),
    [],
  );

  const kinds = useItemKinds();
  const matchingSlash = useMemo(
    () => (slash ? filterBlockCommands(slash.query, kinds) : []),
    [slash, kinds],
  );
  const slashOpen = Boolean(editor && slash && matchingSlash.length > 0);

  const slashFrom = slash?.from ?? null;
  const getSlashCaret = useMemo(
    () => (editor && slashFrom !== null && slashOpen ? () => caretRectAt(editor, slashFrom) : null),
    [editor, slashFrom, slashOpen],
  );
  const slashCaret = useTrackedCaret(getSlashCaret);

  const getCitationCaret = useMemo(
    () => (editor && citationOpen ? () => caretRectAt(editor, editor.state.selection.from) : null),
    [editor, citationOpen],
  );
  const citationCaret = useTrackedCaret(getCitationCaret);

  const runSlashCommand = useCallback(
    (item: BlockCommand) => {
      const range = slashRef.current;
      if (!editor || !range) return;
      editor.chain().focus().deleteRange({ from: range.from, to: range.to }).run();
      setSlash(null);
      item.run(editor, blockCtx);
    },
    [editor, blockCtx],
  );

  function handleContainerKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    // A formula that is being written has an Escape and a Ctrl+Enter of its own.
    if (e.target instanceof Element && e.target.closest('[data-formula-editing]')) return;
    if (slashOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setSlashIndex((i) => (i + 1) % matchingSlash.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setSlashIndex((i) => (i - 1 + matchingSlash.length) % matchingSlash.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        const picked = matchingSlash[Math.min(slashIndex, matchingSlash.length - 1)];
        if (picked) {
          e.preventDefault();
          e.stopPropagation();
          runSlashCommand(picked);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSlash(null);
      }
      return;
    }

    if (e.key === 'Escape' && !citationOpenRef.current && onEscapeRef.current) {
      e.preventDefault();
      e.stopPropagation();
      onEscapeRef.current();
      return;
    }

    if (isCompact && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      saveNow();
      onSubmitRef.current?.();
    }
  }

  /** A click in the empty space under the last block puts the caret at the end of the note. */
  function handleCanvasMouseDown(e: ReactMouseEvent<HTMLDivElement>) {
    if (!editor || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target !== e.currentTarget && !target.hasAttribute('data-note-canvas')) return;
    const pmRect = editor.view.dom.getBoundingClientRect();
    if (e.clientY < pmRect.bottom) return;
    e.preventDefault();
    const last = editor.state.doc.lastChild;
    const endsInText = last?.type.name === 'paragraph';
    if (endsInText) {
      editor.commands.focus('end');
    } else {
      editor
        .chain()
        .insertContentAt(editor.state.doc.content.size, { type: 'paragraph' })
        .focus('end')
        .run();
    }
  }

  function insertCitation(resourceId: string | null, pageNum: number) {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent([
        {
          type: 'pdfCitation',
          attrs: {
            resourceId: resourceId ?? defaultResourceId ?? null,
            pageNum,
            cropId: null,
            label: null,
          },
        },
        { type: 'text', text: ' ' },
      ])
      .run();
    setCitationOpen(false);
  }

  const closeCitation = useCallback(() => {
    setCitationOpen(false);
    editor?.commands.focus();
  }, [editor]);

  function onFilePicked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file && editor) void uploadAndInsertImage(editor, file);
  }

  useImperativeHandle(ref, () => {
    /** Not left to `onUpdate`: this can come a moment before the editor says that it is ready. */
    const hasChanged = (instance: Editor): NoteSnapshot => {
      latestRef.current = snapshotOf(instance);
      autosave.touch();
      return latestRef.current;
    };

    return {
      write(writings) {
        if (!editor || editor.isDestroyed) return [];
        // A step of its own for Ctrl+Z, not one with what they were just typing. A web address in it
        // is a link already, or is meant not to be.
        const tr = closeHistory(editor.state.tr)
          .setMeta(BY_TUTOR, true)
          .setMeta('preventAutolink', true);
        const reader = noteReader(editor.schema, { defaultResourceId });
        const written = writeInNote(tr, writings, reader);
        if (tr.docChanged) {
          // The caret stays where it is: they may be in the middle of a word.
          const changes = written.flatMap((one) =>
            'swap' in one && one.swap ? [{ id: one.id, swap: one.swap }] : [],
          );
          editor.view.dispatch(writing(tr, changes));
          // What they type next is no part of that step either.
          editor.view.dispatch(closeHistory(editor.state.tr));
          hasChanged(editor);
        }
        return written;
      },
      takeBack(ids, note) {
        if (!editor || editor.isDestroyed) return null;
        const tr = closeHistory(editor.state.tr).setMeta('preventAutolink', true);
        const shown = shownChanges(editor.state);
        const which = shown.flatMap(({ id }, i) => (ids.has(id) ? [i] : []));
        const swaps = shown.map(({ swap }, i) => (i === which[0] ? { ...swap, note } : swap));
        const taken = takeBackChanges(tr, swaps, which, takenBackIn(editor.state));
        if (!taken.isLeft) {
          editor.view.dispatch(takingBack(tr, ids));
          editor.view.dispatch(closeHistory(editor.state.tr));
        }
        return taken;
      },
      appendNodes(nodes: JSONContent[]): NoteSnapshot | null {
        if (!editor || editor.isDestroyed || nodes.length === 0) return null;
        const endPos = editor.state.doc.content.size;
        // Real ProseMirror transaction so Ctrl+Z cleanly undoes the insertion.
        editor.chain().insertContentAt(endPos, nodes, { updateSelection: false }).run();
        return hasChanged(editor);
      },
      async save(): Promise<void> {
        if (!editor || editor.isDestroyed) return;
        latestRef.current ??= snapshotOf(editor);
        autosave.touch();
        await autosave.flush();
      },
      markCommitted(content: string) {
        if (latestRef.current?.content === content) byLearnerRef.current = false;
      },
      getSnapshot(): NoteSnapshot | null {
        return !editor || editor.isDestroyed ? null : snapshotOf(editor);
      },
      focus(where: 'start' | 'end') {
        if (!editor || editor.isDestroyed) return;
        editor.commands.focus(where);
      },
      focusAfter(place: Range | null) {
        if (!editor || editor.isDestroyed) return;
        focusAfter(editor.view, place);
        // It may stand after something like “/code” now, which nobody has just typed.
        setSlash(null);
      },
    };
  }, [editor, defaultResourceId, autosave, snapshotOf]);

  const callbacks = useMemo<NoteEditorCallbacks>(
    () => ({
      projectId,
      notePageId,
      noteTitle,
      alwaysExpandItems,
      onJumpToPage,
      resolveDrawingUrl,
      resolveCropUrl,
      ensureNotePageId: onEnsureNotePageId,
      onOpenMention,
      defaultResourceId,
    }),
    [
      projectId,
      notePageId,
      noteTitle,
      alwaysExpandItems,
      onJumpToPage,
      resolveDrawingUrl,
      resolveCropUrl,
      onEnsureNotePageId,
      onOpenMention,
      defaultResourceId,
    ],
  );

  return (
    <NoteEditorCallbacksProvider value={callbacks}>
      <div
        data-variant={variant}
        className={isCompact ? 'flex min-h-0 flex-col' : 'flex min-h-0 flex-1 flex-col'}
        onKeyDownCapture={handleContainerKeyDown}
      >
        {!isCompact ? (
          <NoteToolbar
            editor={editor}
            ctx={blockCtx}
            citationOpen={citationOpen}
            uploading={uploading}
            onEditLink={() => setLinkEditing(true)}
          />
        ) : null}

        {imageError ? (
          <div
            role="alert"
            className="fairuz-on-red flex items-center justify-between gap-2 border-b border-red-200 bg-red-50 py-1 ps-3 pe-1 text-xs text-red-800"
          >
            <span>{imageError}</span>
            <Button variant="ghost" onClick={() => setImageError(null)}>
              <Trans>Dismiss</Trans>
            </Button>
          </div>
        ) : null}

        <div
          className={`relative min-h-0 cursor-text overflow-y-auto bg-white ${
            isCompact ? 'rounded-lg border border-stone-200 focus-within:border-nuqta' : 'flex-1'
          }`}
          onMouseDown={handleCanvasMouseDown}
        >
          <div
            data-note-canvas
            className={
              isCompact
                ? 'w-full px-3 py-2'
                : 'mx-auto w-full max-w-[44rem] px-6 pt-10 pb-[30vh] sm:px-12'
            }
          >
            {header}
            <EditorContent editor={editor} />
            {uploading ? (
              <p className="mt-2 font-sans text-2xs text-stone-500" aria-live="polite">
                <Trans>Adding image…</Trans>
              </p>
            ) : null}
          </div>
        </div>

        {editor ? (
          <NoteBubbleMenu
            editor={editor}
            linkEditing={linkEditing}
            onLinkEditingChange={setLinkEditing}
            onToChat={
              onWordsToChat &&
              (() => {
                const { content } = editor.state.selection.content();
                const words = serializeProseMirrorToMarkdown({
                  type: 'doc',
                  content: content.toJSON(),
                }).trim();
                if (words) onWordsToChat(words);
              })
            }
          />
        ) : null}

        {slashOpen && slash && slashCaret ? (
          <SlashMenu
            caret={slashCaret}
            items={matchingSlash}
            activeIndex={Math.min(slashIndex, matchingSlash.length - 1)}
            query={slash.query}
            onHover={setSlashIndex}
            onPick={runSlashCommand}
          />
        ) : null}

        {citationOpen && citationCaret ? (
          <CitationPopover
            caret={citationCaret}
            resources={resources}
            defaultResourceId={defaultResourceId}
            onInsert={insertCitation}
            onClose={closeCitation}
          />
        ) : null}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={onFilePicked}
        />
      </div>
    </NoteEditorCallbacksProvider>
  );
});
