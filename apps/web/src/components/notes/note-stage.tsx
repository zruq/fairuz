import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { NotePage } from '@fairuz/contracts';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useRef, useState } from 'react';
import { usePageNames } from '../../lib/page-names.ts';
import { buildCropImageUrl } from '../../lib/rpc-client.ts';
import { MOD } from '../../lib/shortcuts.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { useIsUnsaved } from '../../state/autosave.ts';
import { draftSaveKey, titleSaveKey } from '../../state/note-saving.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import { useShowMatch } from '../../state/shown-match.ts';
import {
  useCreateNotePageMutation,
  useDetachNotePageMutation,
  useDrawingImageUrlBuilder,
  useNotePagesData,
  useResourceCropsData,
  useResourcesData,
  useSaveDrawingMutation,
} from '../../state/use-workbench-data.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { FindBar } from '../pdf/find-bar.tsx';
import { useFindOnScreen } from '../pdf/use-find-on-screen.ts';
import { useWorkInNote } from '../guide/use-work.ts';
import { Button } from '../ui/button.tsx';
import {
  CloseIcon,
  CopyIcon,
  MoreIcon,
  NoteIcon,
  PlusIcon,
  RenameIcon,
  SearchIcon,
  TrashIcon,
} from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuTrigger } from '../ui/menu.tsx';
import { DeleteNoteDialog } from './delete-note-dialog.tsx';
import { NoteBeforeDialog, NoteBeforeItem } from './note-before.tsx';
import { NoteChangeLine } from './note-change-line.tsx';
import { NoteEditor } from './note-editor.tsx';
import { NoteTitle } from './note-title.tsx';
import { ToolButton } from './note-toolbar.tsx';
import { useNotePageSession } from './use-note-page-session.ts';
import { toChat } from '../../state/to-chat.ts';
import { ToChatButton } from '../chat/to-chat.tsx';
import { clampQuote, quoteName } from '../../lib/side-chat.ts';
import { Opening } from '../ui/opening.tsx';

/** One rich note page tab or an attached highlight note opened as a page. */
export function NoteStage({ notePageId, onClose }: { notePageId: string; onClose: () => void }) {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { notePages, isReady } = useNotePagesData(projectId);
  const notePage = notePages.find((n) => n.id === notePageId) ?? null;
  const { open } = useTabActions();
  const createNotePage = useCreateNotePageMutation();
  const { t } = useLingui();

  async function newNote() {
    if (!projectId) return;
    const created = await createNotePage.mutateAsync({ projectId });
    open({ kind: 'note', id: created.id }, { keep: true });
  }

  if (!projectId) return null;
  if (!notePage) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-stone-600">
          {isReady ? t`This note was deleted.` : <Opening />}
        </p>
        {isReady ? (
          <Button variant="secondary" onClick={onClose}>
            <Trans>Close tab</Trans>
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <NotePageView
      key={notePage.id}
      notePage={notePage}
      projectId={projectId}
      onNewNote={() => void newNote()}
      onDeleted={onClose}
    />
  );
}

function NotePageView({
  notePage,
  projectId,
  onNewNote,
  onDeleted,
}: {
  notePage: NotePage;
  projectId: string;
  onNewNote: () => void;
  onDeleted: () => void;
}) {
  const { t } = useLingui();
  const optionsLabel = notePage.anchor ? t`Comment options` : t`Note options`;
  const pages = usePageNames();
  const navigate = useNavigate();
  const { keep, openMention } = useTabActions();
  const work = useWorkInNote(notePage.id);
  const openCrop = useReaderFocus((s) => s.openCrop);
  const { resources } = useResourcesData(projectId);
  const { crops: anchorResourceCrops } = useResourceCropsData(
    notePage.anchor ? projectId : undefined,
    notePage.anchor?.resourceId,
  );
  const anchorResource = notePage.anchor
    ? (resources.find((r) => r.id === notePage.anchor?.resourceId) ?? null)
    : null;
  const anchorCrop = notePage.anchor
    ? (anchorResourceCrops.find((c) => c.id === notePage.anchor?.cropId) ?? null)
    : null;

  const detachNotePage = useDetachNotePageMutation();
  const saveDrawing = useSaveDrawingMutation();
  const buildDrawingUrl = useDrawingImageUrlBuilder();
  const bootstrap = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.connection.bootstrap : null,
  );

  const session = useNotePageSession({
    notePageId: notePage.id,
    draftKey: notePage.anchor ? draftSaveKey(notePage.anchor.cropId) : undefined,
    onWillSave: (id) => keep(`note:${id}`),
  });

  const paneRef = useRef<HTMLDivElement | null>(null);
  const isNameUnsaved = useIsUnsaved(titleSaveKey(notePage.id));
  const isSaving = session.saving || isNameUnsaved;

  const textRef = useRef<HTMLDivElement | null>(null);
  const find = useFindOnScreen({
    pane: paneRef,
    textIn: () => textRef.current?.querySelector('[data-words]') ?? null,
    onClosed: (shown) => session.editorRef.current?.focusAfter(shown),
  });
  useShowMatch({ kind: 'note', id: notePage.id }, textRef, find.leave);

  const [copied, setCopied] = useState(false);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // A bare `[p. N]` cites the PDF open in the reader (multi-PDF projects), else the first one.
  const readerResourceId = useSearch({ from: '__root__', select: (s) => s.resourceId });
  const defaultResourceId =
    notePage.anchor?.resourceId ??
    (readerResourceId && resources.some((r) => r.id === readerResourceId)
      ? readerResourceId
      : undefined) ??
    resources[0]?.id;

  const resolveDrawingUrl = useCallback(
    (drawingId: string) => buildDrawingUrl(drawingId),
    [buildDrawingUrl],
  );
  const resolveCropUrl = useCallback(
    (cropId: string) =>
      bootstrap ? buildCropImageUrl(bootstrap, { id: cropId, imagePath: null }) : null,
    [bootstrap],
  );

  const handleJumpToPage = useCallback(
    (pageNum: number, resourceId?: string | null, cropId?: string | null) => {
      if (cropId) openCrop(cropId);
      void navigate({
        to: '/',
        search: (prev) => ({
          ...prev,
          resourceId: resourceId ?? prev.resourceId ?? defaultResourceId,
          page: pageNum,
        }),
      });
    },
    [navigate, openCrop, defaultResourceId],
  );

  function focusTitle() {
    window.setTimeout(() => {
      titleRef.current?.focus();
      titleRef.current?.select();
    }, 0);
  }

  async function copyMarkdown() {
    const md = session.editorRef.current?.getSnapshot()?.markdown ?? session.detail?.markdown ?? '';
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  const anchorPassage = anchorCrop?.extractedText.trim() ?? '';

  // Beside a book there is room for the search field and nothing else, but for what went wrong.
  const besideFind = find.bar ? 'hidden @xl:inline-flex' : '';
  const isErrorBelow = find.bar !== null && session.saveError !== null;

  return (
    <div
      ref={paneRef}
      data-has-find={session.blockedByOtherEditor ? undefined : ''}
      onKeyDown={find.onKeyDown}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div
        className={`@container flex items-center gap-2 border-b border-stone-200 px-3 py-1.5 ${isErrorBelow ? 'flex-wrap' : ''}`}
      >
        {find.bar ? (
          <div className="flex min-w-0 grow-99 basis-0 @xl:max-w-md">
            <FindBar label={t`Find in this note`} {...find.bar} />
          </div>
        ) : (
          <button
            type="button"
            onClick={focusTitle}
            title={t`Rename`}
            className="min-w-0 truncate rounded-control px-1.5 py-1 text-start text-sm font-semibold text-stone-900 hover:bg-tint"
            dir="auto"
          >
            {notePage.title || t({ message: 'Untitled', context: 'note' })}
          </button>
        )}
        <span
          className={`min-w-0 flex-1 truncate text-2xs text-stone-500 ${isErrorBelow ? 'basis-full @xl:basis-16' : find.bar ? `basis-16 ${besideFind}` : ''}`}
        >
          {/* Where another editor has the note, that one says so. */}
          {session.blockedByOtherEditor
            ? null
            : (session.saveError ??
              (isSaving ? t`Saving…` : t({ message: 'Saved', context: 'save status' })))}
        </span>

        {find.bar || session.blockedByOtherEditor ? null : (
          <ToolButton label={t`Find in this note`} shortcut={`${MOD}F`} onClick={find.open}>
            <SearchIcon size={16} />
          </ToolButton>
        )}
        <ToChatButton
          className={besideFind}
          onClick={() =>
            toChat({
              kind: 'item',
              ref: { kind: 'note', id: notePage.id },
              label: notePage.title,
            })
          }
        />

        <MenuRoot>
          <MenuTrigger
            aria-label={optionsLabel}
            title={optionsLabel}
            render={<Button variant="ghost" icon={<MoreIcon size={16} />} className={besideFind} />}
          />
          <MenuPopup>
            <MenuItem onClick={onNewNote}>
              <PlusIcon size={14} />
              <Trans>New note</Trans>
            </MenuItem>
            <MenuItem onClick={focusTitle}>
              <RenameIcon size={14} />
              <Trans>Rename</Trans>
            </MenuItem>
            {notePage.anchor ? (
              <MenuItem onClick={() => detachNotePage.mutate(notePage)}>
                <NoteIcon size={14} />
                <Trans comment="What was written on a passage becomes a note, a page of its own">
                  Turn into a note
                </Trans>
              </MenuItem>
            ) : null}
            <MenuItem closeOnClick={false} onClick={() => void copyMarkdown()}>
              <CopyIcon size={14} />
              {copied ? t({ message: 'Copied', context: 'clipboard' }) : t`Copy`}
            </MenuItem>
            <NoteBeforeItem before={session.before} />
            <MenuItem onClick={() => setConfirmDelete(true)} danger>
              <TrashIcon size={14} />
              <Trans>Delete…</Trans>
            </MenuItem>
          </MenuPopup>
        </MenuRoot>
      </div>

      {session.change ? (
        <NoteChangeLine
          caption={session.change.caption}
          onUndo={session.change.undo}
          onKeep={session.change.keep}
          className="border-b border-stone-200 bg-chosen-place px-3 py-1 text-xs text-chosen-words"
        />
      ) : null}
      {session.notice ? (
        <div className="flex items-center justify-between gap-2 border-b border-stone-200 bg-chosen-place px-3 py-1 text-xs text-chosen-words">
          <span>{session.notice}</span>
          <Button
            variant="ghost"
            icon={<CloseIcon size={12} />}
            aria-label={t`Dismiss notice`}
            onClick={() => session.setNotice(null)}
          />
        </div>
      ) : null}

      {/* What they write from memory is for the tutor to check, not for the dictionary. */}
      <div
        ref={textRef}
        spellCheck={work ? false : undefined}
        className="flex min-h-0 flex-1 flex-col"
      >
        {session.blockedByOtherEditor ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-stone-600">
            <p>
              <Trans>Close this comment in the reader to edit it here.</Trans>
            </p>
          </div>
        ) : session.detail ? (
          <NoteEditor
            ref={session.editorRef}
            projectId={projectId}
            notePageId={notePage.id}
            noteTitle={notePage.title}
            initialContent={session.detail.content}
            initialMarkdown={session.detail.markdown}
            defaultResourceId={defaultResourceId}
            resources={resources.map((r) => ({ id: r.id, title: r.title }))}
            marks={work?.marks}
            changes={session.changes}
            onStandings={session.setStandings}
            onWordsToChat={(markdown) => {
              const text = clampQuote(markdown);
              const label = quoteName(text) ?? notePage.title;
              toChat({ kind: 'item', ref: { kind: 'quote', id: notePage.id, text }, label });
            }}
            // At its step, they go straight to writing.
            autoFocus={
              work?.isHere ? (session.detail.content === null ? 'first-line' : 'end') : undefined
            }
            header={
              <>
                {notePage.anchor ? (
                  <button
                    type="button"
                    dir={anchorPassage ? directionOfText(anchorPassage) : undefined}
                    onClick={() =>
                      handleJumpToPage(
                        notePage.anchor!.pageNum,
                        notePage.anchor!.resourceId,
                        notePage.anchor!.cropId,
                      )
                    }
                    className="mb-4 flex w-full cursor-pointer flex-col gap-1 rounded-xl bg-amber-50 px-3 py-2 text-start font-sans transition-colors hover:bg-amber-100"
                  >
                    <bdi className="text-2xs font-medium text-amber-900">
                      {anchorResource
                        ? t({
                            message: `Highlight · ${ph({ pdfTitle: anchorResource.title })}, p. ${ph({ page: pages.name(notePage.anchor.resourceId, notePage.anchor.pageNum) })}`,
                            comment: 'Header of a note attached to a PDF highlight',
                          })
                        : t({
                            message: `Highlight · p. ${ph({ page: pages.name(notePage.anchor.resourceId, notePage.anchor.pageNum) })}`,
                            comment:
                              'Header of a note attached to a PDF highlight whose PDF is missing',
                          })}
                    </bdi>
                    {anchorPassage ? (
                      <span className="line-clamp-2 border-s-2 border-amber-400 ps-2 text-2xs text-stone-700">
                        {anchorPassage}
                      </span>
                    ) : null}
                  </button>
                ) : null}
                <NoteTitle
                  ref={titleRef}
                  notePageId={notePage.id}
                  title={notePage.title}
                  onRename={session.rename}
                  onKeepName={session.keepName}
                  onEnter={() => session.editorRef.current?.focus('start')}
                />
              </>
            }
            onSave={session.handleSave}
            onReady={() => session.setEditorReady(true)}
            onJumpToPage={handleJumpToPage}
            onOpenMention={openMention}
            onUploadImage={async (input) => {
              const saved = await saveDrawing.mutateAsync({
                projectId,
                kind: 'attachment',
                ...input,
              });
              return { id: saved.id };
            }}
            resolveDrawingUrl={resolveDrawingUrl}
            resolveCropUrl={resolveCropUrl}
          />
        ) : (
          <p className="p-4 text-xs text-stone-500">
            {session.detailQuery.isError ? t`Could not open this.` : <Opening />}
          </p>
        )}
      </div>

      <NoteBeforeDialog notePage={notePage} before={session.before} />
      {confirmDelete ? (
        <DeleteNoteDialog
          note={notePage}
          isOpenElsewhere={session.blockedByOtherEditor}
          onClose={() => setConfirmDelete(false)}
          onDeleted={onDeleted}
        />
      ) : null}
    </div>
  );
}
