import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Crop, NotePage, Resource } from '@fairuz/contracts';
import {
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePageNames } from '../../lib/page-names.ts';
import { buildCropImageUrl } from '../../lib/rpc-client.ts';
import { MOD } from '../../lib/shortcuts.ts';
import {
  useDeleteNotePageMutation,
  useDetachNotePageMutation,
  useDrawingImageUrlBuilder,
  useEnsureCropNoteMutation,
  useKeepUnsavedWords,
  useNotePagesData,
  useResourcesData,
  useSaveDrawingMutation,
  useTutorHighlightNoteMutation,
} from '../../state/use-workbench-data.ts';
import { useIsUnsaved } from '../../state/autosave.ts';
import {
  draftSaveKey,
  isNoteDeleted,
  isNoteDropped,
  noteSaveKey,
} from '../../state/note-saving.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { NoteBeforeDialog, NoteBeforeItem } from '../notes/note-before.tsx';
import { NoteChangeLine } from '../notes/note-change-line.tsx';
import { useNotePageSession } from '../notes/use-note-page-session.ts';
import { lazyPart } from '../../lib/lazy-part.tsx';
import { RichMarkdown } from '../rich-markdown.tsx';
import { CloseIcon, MoreIcon, NoteIcon, NuqtaIcon, PlusIcon, TrashIcon } from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';
import { Button } from '../ui/button.tsx';

// Lazy-load the full NoteEditor so the PDF chunk never pulls Tiptap in statically.
const LazyNoteEditor = lazyPart(() => import('../notes/note-editor.tsx').then((m) => m.NoteEditor));

/** What the learner just asked for on a highlight, for its note to act on once. */
export type NoteIntent = 'write' | 'tutor';

interface HighlightNoteProps {
  crop: Crop;
  attachedNote: NotePage | null;
  resource: Resource;
  intent: NoteIntent | null;
  /** The note took the request on; it must not run again if the panel is closed and reopened. */
  onIntentTaken: () => void;
  /** Done writing. */
  onClose: () => void;
  onJumpToPage: (pageNum: number, resourceId?: string | null, cropId?: string | null) => void;
}

/**
 * The note of the open highlight, written in the reader's side panel beside the passage: an
 * always-live compact `NoteEditor` over the highlight's attached `note_pages` entry. Shows nothing
 * until there is a note or the learner asks for one.
 *
 * Once its note was deleted or moved, here or in a tab, it starts again as if it had never had one.
 */
export function HighlightNote(props: HighlightNoteProps) {
  const noteId = props.attachedNote?.id ?? null;
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState<{ noteId: string | null; last: LastNote | null }>({
    noteId,
    last: null,
  });
  if (now.noteId !== noteId) {
    // Its first words make the page of a new one, which is still the same note then.
    const { last } = now;
    const hadFocus = boxRef.current?.contains(document.activeElement) ?? false;
    setNow({ noteId, last: now.noteId === null ? last : { id: now.noteId, hadFocus } });
  }
  return <NoteOnHighlight key={now.last?.id} {...props} boxRef={boxRef} last={now.last} />;
}

/** The note that the highlight had before. */
interface LastNote {
  id: string;
  /** They were writing in it when it went. */
  hadFocus: boolean;
}

function NoteOnHighlight({
  crop,
  attachedNote,
  resource,
  intent,
  onIntentTaken,
  onClose,
  onJumpToPage,
  boxRef,
  last,
}: HighlightNoteProps & { boxRef: RefObject<HTMLDivElement | null>; last: LastNote | null }) {
  const { t } = useLingui();
  const errorText = (err: unknown): string =>
    err instanceof Error ? err.message : t`Something went wrong. Try again.`;
  const [editorOpened, setEditorOpened] = useState(attachedNote !== null || intent === 'write');
  const [focusOnOpen, setFocusOnOpen] = useState(intent === 'write');
  const [error, setError] = useState<string | null>(null);

  const ensureCropNote = useEnsureCropNoteMutation({ suppressGlobalError: true });
  const detachNotePage = useDetachNotePageMutation({ suppressGlobalError: true });
  const deleteNotePage = useDeleteNotePageMutation();
  const keepUnsavedWords = useKeepUnsavedWords(crop.id);
  const tutorNote = useTutorHighlightNoteMutation({ suppressGlobalError: true });
  const { resources } = useResourcesData(crop.projectId);
  const tabActions = useTabActions();

  // A note can also appear while this is open: the tutor's, or one written in another tab.
  const hasNote = attachedNote !== null;
  useEffect(() => {
    if (hasNote) setEditorOpened(true);
  }, [hasNote]);

  // Until then it may have a note all the same, and an empty one would be saved over that.
  const areNotesKnown = useNotePagesData(crop.projectId).query.data !== undefined;
  const generating = tutorNote.isPending;
  // It has words that were not saved. This one starts with them, once they are found. One that was
  // moved goes on by itself.
  const isLastLeaving = useIsUnsaved(last && isNoteDeleted(last.id) ? noteSaveKey(last.id) : '');
  const session = useNotePageSession({
    notePageId: attachedNote?.id ?? null,
    draftKey: draftSaveKey(crop.id),
    isOpen: editorOpened && !generating && areNotesKnown && !isLastLeaving,
    onEnsurePage: async (snapshot) => {
      return ensureCropNote.mutateAsync({
        cropId: crop.id,
        content: snapshot.content,
        markdown: snapshot.markdown,
        isBegun: true,
      });
    },
    onLeftOver: keepUnsavedWords,
  });

  // Words that are left of a note that was deleted elsewhere, and wait to be saved.
  const hasWordsWaiting = !hasNote && session.saving && !(last && isNoteDropped(last.id));
  const hadFocus = last?.hadFocus ?? false;
  useEffect(() => {
    if (!hasWordsWaiting || editorOpened) return;
    setEditorOpened(true);
    setFocusOnOpen(hadFocus);
  }, [hasWordsWaiting, editorOpened, hadFocus]);

  async function runTutorNote() {
    setError(null);
    try {
      await tutorNote.mutateAsync({ cropId: crop.id, defaultResourceId: resource.id });
      setEditorOpened(true);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const taken = useRef<NoteIntent | null>(null);
  useEffect(() => {
    if (!intent) {
      taken.current = null;
      return;
    }
    if (taken.current === intent) return;
    taken.current = intent;
    onIntentTaken();
    if (intent === 'write') {
      setEditorOpened(true);
      // An editor still to come focuses itself; one already open is focused here.
      setFocusOnOpen(true);
      session.editorRef.current?.focus('end');
    } else {
      void runTutorNote();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [intent]);

  function openAsPage() {
    if (attachedNote) tabActions.open({ kind: 'note', id: attachedNote.id }, { keep: true });
  }

  async function moveToNotes() {
    if (!attachedNote) return;
    setError(null);
    try {
      const detached = await detachNotePage.mutateAsync(attachedNote);
      tabActions.open({ kind: 'note', id: detached.id }, { keep: true });
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function removeNote() {
    if (!attachedNote) return;
    setError(null);
    try {
      await deleteNotePage.mutateAsync(attachedNote);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const problem = error ?? session.saveError;
  if (!editorOpened && !generating && !problem) return null;

  return (
    <div ref={boxRef} className="mt-2 text-sm text-stone-800">
      <AttachedNoteSection
        crop={crop}
        attachedNote={attachedNote}
        isNew={!attachedNote && areNotesKnown && !session.saving && !isLastLeaving}
        resource={resource}
        resources={resources}
        session={session}
        editorOpened={editorOpened}
        generating={generating}
        autoFocus={focusOnOpen}
        onGoToTab={openAsPage}
        onEscape={onClose}
        onSubmit={onClose}
        onJumpToPage={onJumpToPage}
        menu={
          attachedNote ? (
            <MenuRoot>
              <MenuTrigger
                aria-label={t`Note actions`}
                title={t`Note actions`}
                render={<Button variant="ghost" icon={<MoreIcon size={14} />} className="size-6" />}
              />
              <MenuPopup side="bottom" align="end">
                <MenuItem onClick={openAsPage}>
                  <NoteIcon size={14} />
                  <Trans>Open as page</Trans>
                </MenuItem>
                <MenuItem onClick={() => void moveToNotes()}>
                  <PlusIcon size={14} />
                  <Trans>Move to Notes</Trans>
                </MenuItem>
                <MenuItem disabled={generating} onClick={() => void runTutorNote()}>
                  <NuqtaIcon size={14} className="text-nuqta!" />
                  <Trans>Ask for a note</Trans>
                </MenuItem>
                <NoteBeforeItem before={session.before} />
                <MenuSeparator />
                <MenuItem onClick={() => void removeNote()} danger>
                  <TrashIcon size={14} />
                  <Trans>Delete note</Trans>
                </MenuItem>
              </MenuPopup>
            </MenuRoot>
          ) : null
        }
      />

      {attachedNote ? <NoteBeforeDialog notePage={attachedNote} before={session.before} /> : null}
      {session.change ? (
        <NoteChangeLine
          caption={session.change.caption}
          onUndo={session.change.undo}
          onKeep={session.change.keep}
          className="mt-2 rounded-lg bg-indigo-50 px-2 py-1 text-2xs text-indigo-900"
        />
      ) : null}
      {session.notice ? (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-2 py-1 text-2xs text-indigo-900">
          <span>{session.notice}</span>
          <Button
            variant="ghost"
            icon={<CloseIcon size={11} />}
            aria-label={t`Dismiss notice`}
            onClick={() => session.setNotice(null)}
            className="size-5"
          />
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

interface AttachedNoteSectionProps {
  crop: Crop;
  attachedNote: NotePage | null;
  /** It has no note yet, and nothing of one is waiting to be saved. */
  isNew: boolean;
  resource: Resource;
  resources: Resource[];
  session: ReturnType<typeof useNotePageSession>;
  editorOpened: boolean;
  generating: boolean;
  autoFocus: boolean;
  onGoToTab: () => void;
  onEscape: () => void;
  onSubmit: () => void;
  onJumpToPage: (pageNum: number, resourceId?: string | null, cropId?: string | null) => void;
  menu: ReactNode;
}

function AttachedNoteSection({
  crop,
  attachedNote,
  isNew,
  resource,
  resources,
  session,
  editorOpened,
  generating,
  autoFocus,
  onGoToTab,
  onEscape,
  onSubmit,
  onJumpToPage,
  menu,
}: AttachedNoteSectionProps) {
  const { openMention } = useTabActions();
  const { t } = useLingui();
  const pages = usePageNames();
  const saveDrawing = useSaveDrawingMutation();
  const ensureCropNote = useEnsureCropNoteMutation();
  const buildDrawingUrl = useDrawingImageUrlBuilder();
  const bootstrap = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.connection.bootstrap : null,
  );
  const resolveDrawingUrl = useCallback(
    (drawingId: string) => buildDrawingUrl(drawingId),
    [buildDrawingUrl],
  );
  const resolveCropUrl = useCallback(
    (cropId: string) =>
      bootstrap ? buildCropImageUrl(bootstrap, { id: cropId, imagePath: null }) : null,
    [bootstrap],
  );
  const handleEnsureNotePageId = useCallback(async (): Promise<string | null> => {
    if (attachedNote) return attachedNote.id;
    const ensured = await ensureCropNote.mutateAsync({ cropId: crop.id });
    return ensured.notePage.id;
  }, [attachedNote, ensureCropNote, crop.id]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const editorMountedRef = useRef(false);
  /** One that starts again takes the keyboard only when the last one had it, not from the chat. */
  const takesFocusRef = useRef(true);
  if (generating || !editorOpened) {
    editorMountedRef.current = false;
    takesFocusRef.current = true;
  }
  const noteId = session.notePageId;
  const noteIdRef = useRef(noteId);
  if (noteIdRef.current !== noteId) {
    // Made elsewhere, as by the tutor, while there was nothing in this one: it starts again with that.
    if (noteIdRef.current === null && !session.hasMadePage() && editorMountedRef.current) {
      editorMountedRef.current = false;
      // One that was not even there yet has not had it.
      if (session.editorRef.current) {
        takesFocusRef.current = boxRef.current?.contains(document.activeElement) ?? false;
      }
    }
    noteIdRef.current = noteId;
  }
  const isElsewhere = session.blockedByOtherEditor && attachedNote !== null;
  const hasEditor =
    !generating &&
    editorOpened &&
    !isElsewhere &&
    (editorMountedRef.current || session.detail !== null);
  // What is put in from elsewhere waits for the next one then.
  const { setEditorReady } = session;
  useEffect(() => {
    if (!hasEditor) setEditorReady(false);
  }, [hasEditor, setEditorReady]);

  if (generating) {
    return (
      <p className="text-stone-500">
        <Trans>Writing note…</Trans>
      </p>
    );
  }

  if (!editorOpened) return null;

  if (isElsewhere) {
    return (
      <div className="space-y-2">
        <div className="max-h-40 overflow-y-auto rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs text-stone-700">
          {attachedNote.excerpt.trim() ? (
            <RichMarkdown
              content={attachedNote.excerpt}
              citedResourceId={resource.id}
              onJumpToPage={(p, pdf) => onJumpToPage(p, pdf ?? resource.id)}
            />
          ) : (
            <p className="text-stone-500">
              <Trans>Empty note</Trans>
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onGoToTab}
          className="cursor-pointer text-xs font-medium text-indigo-700 hover:text-indigo-900 hover:underline"
        >
          <Trans>Editing in another tab · Open</Trans>
        </button>
      </div>
    );
  }

  // Wait for what the editor starts with, unless it is already mounted (e.g. a blank note that
  // created its note page for a sketch meanwhile).
  if (!session.detail && !editorMountedRef.current) {
    // A new one is there in no time.
    if (isNew) return null;
    return (
      <p className="text-xs text-stone-500">
        {session.detailQuery.isError ? (
          <Trans>Could not open this note.</Trans>
        ) : (
          <Trans>Opening note…</Trans>
        )}
      </p>
    );
  }
  editorMountedRef.current = true;

  return (
    <div ref={boxRef} className="space-y-1.5">
      <Suspense
        fallback={
          <p className="py-3 text-xs text-stone-500">
            <Trans>Loading editor…</Trans>
          </p>
        }
      >
        <LazyNoteEditor
          ref={session.editorRef}
          key={crop.id}
          projectId={crop.projectId}
          notePageId={noteId}
          draftKey={draftSaveKey(crop.id)}
          noteTitle={
            attachedNote?.title ??
            t({
              message: `${ph({ title: resource.title })}, p. ${ph({ page: pages.name(crop.resourceId, crop.pageNum) })}`,
              comment: 'Names a highlight by its PDF title and page',
            })
          }
          alwaysExpandItems
          variant="compact"
          changes={session.changes}
          onStandings={session.setStandings}
          autoFocus={autoFocus && takesFocusRef.current ? 'end' : undefined}
          initialContent={session.detail?.content ?? null}
          initialMarkdown={session.detail?.markdown ?? ''}
          defaultResourceId={resource.id}
          resources={resources.map((r) => ({ id: r.id, title: r.title }))}
          onSave={session.handleSave}
          onReady={() => session.setEditorReady(true)}
          onEscape={onEscape}
          onSubmit={onSubmit}
          onJumpToPage={onJumpToPage}
          onOpenMention={openMention}
          onEnsureNotePageId={handleEnsureNotePageId}
          onUploadImage={async (input) => {
            const saved = await saveDrawing.mutateAsync({
              projectId: crop.projectId,
              kind: 'attachment',
              ...input,
            });
            return { id: saved.id };
          }}
          resolveDrawingUrl={resolveDrawingUrl}
          resolveCropUrl={resolveCropUrl}
        />
      </Suspense>
      <div className="flex items-center justify-between text-2xs text-stone-500">
        <span>
          {/* An error is said below, and nothing is tried again until the next change. */}
          {session.saveError ? null : session.saving ? (
            <Trans>Saving…</Trans>
          ) : attachedNote ? (
            <Trans>Saved</Trans>
          ) : null}
        </span>
        <span className="flex items-center gap-1">
          <Trans comment="The shortcut is a key combination such as Ctrl+Enter">
            {ph({ shortcut: `${MOD}Enter` })} to close
          </Trans>
          {menu}
        </span>
      </div>
    </div>
  );
}
