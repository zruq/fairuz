import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  isItemOf,
  PLUGIN_ITEM_TITLE_MAX_CHARS,
  type PluginItem,
  type PluginItemSign,
} from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { ItemCover } from '../../components/artifacts/item/item-cover.tsx';
import { useCopyToNote } from '../../components/notes/use-copy-to-note.ts';
import { Button } from '../../components/ui/button.tsx';
import {
  CopyIcon,
  FileIcon,
  MoreIcon,
  NoteIcon,
  PlusIcon,
  RenameIcon,
  TrashIcon,
} from '../../components/ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuTrigger } from '../../components/ui/menu.tsx';
import { NameInput } from '../../components/ui/name-input.tsx';
import { citationsAsWords } from '../../lib/citations-as-words.ts';
import { itemDisplayTitle } from '../../lib/default-titles.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { pluginPage } from '../../lib/workbench-search.ts';
import { updatePluginItem, usePluginItemsData } from '../../state/plugin-items.ts';
import { useNotePagesData, useResourcesData } from '../../state/use-workbench-data.ts';
import { toChat } from '../../state/to-chat.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { ToChatButton } from '../../components/chat/to-chat.tsx';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { tabKey } from '../../state/workbench-tabs.ts';
import { itemSaveKey, useIsUnsaved } from '../../state/autosave.ts';
import { openFileAt } from '../api/going.ts';
import type { ItemKind } from '../plugin.ts';
import { useItemKinds, usePagesWithButton, usePluginOffText } from '../use-plugins.ts';
import { DeleteItemDialog } from './delete-item-dialog.tsx';
import { ItemEditor, type ItemEditorHandle } from './item-editor.tsx';
import type { SaveStatus } from './item-saver.ts';
import { wordsOfItem } from './item-words.ts';
import { firstOf } from './place-on-page.ts';
import { TutorChangeButton } from './tutor-change.tsx';
import { useCopyToSidebar, useNewItem } from './use-item-actions.ts';
import { useItemLease } from './use-item-lease.ts';
import { useKeptScroll } from './use-kept-scroll.ts';
import { useHoldsPage } from '../../components/held-page.tsx';
import { Opening } from '../../components/ui/opening.tsx';

/** For so long nothing is shown of one that is being opened. After that it says so. */
const OPENING_UNSEEN_MS = 150;

/** The tab of an item of any plugin. */
export function ItemStage({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { t } = useLingui();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { items, isReady } = usePluginItemsData(projectId);
  const item = items.find(({ id }) => id === itemId);
  const kinds = useItemKinds();
  const kind = item && kinds.find((k) => isItemOf(k, item))?.is;
  const offText = usePluginOffText();

  if (item && kind) return <ItemTab key={item.id} item={item} kind={kind} onDeleted={onClose} />;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-xs text-stone-600">
        {(item && offText(item)) ?? (isReady ? t`This was deleted.` : <Opening />)}
      </p>
      {isReady ? (
        <Button variant="secondary" onClick={onClose}>
          <Trans>Close tab</Trans>
        </Button>
      ) : null}
    </div>
  );
}

/** The pages that show what has days, such as the calendar. */
function PagesWithDays() {
  const { t } = useLingui();
  const navigate = useNavigate();
  return usePagesWithButton('days').map(({ id, name, page: { icon: Icon } }) => (
    <MenuItem key={id} onClick={() => void navigate({ ...pluginPage(id), search: (prev) => prev })}>
      <Icon size={14} />
      {t(name)}
    </MenuItem>
  ));
}

function ItemTab({
  item,
  kind,
  onDeleted,
}: {
  item: PluginItem;
  kind: ItemKind;
  onDeleted: () => void;
}) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const { keep, open } = useTabActions();
  const { notePages } = useNotePagesData(item.projectId ?? undefined);
  const { create, isCreating } = useNewItem(item.projectId ?? undefined);
  const copyToSidebar = useCopyToSidebar();
  const { elsewhere, opening, take } = useItemLease(item.id, item.title);

  const editorRef = useRef<ItemEditorHandle | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const [subtitle, setSubtitle] = useState<HTMLElement | null>(null);
  const keptScroll = useKeptScroll(item.id);
  // Its name alone would come first, then the buttons, the rest, and the place they were at.
  const [isWhole, setIsWhole] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsWhole(true), OPENING_UNSEEN_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const [status, setStatus] = useState<SaveStatus>({ isSaving: false, error: null });
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isUnsaved = useIsUnsaved(itemSaveKey(item.id));

  const title = itemDisplayTitle(item);
  const note = item.inNote ? notePages.find(({ id }) => id === item.notePageId) : undefined;
  const optionsLabel = t`Options for ${ph({ title })}`;

  function finishRename(name: string | null) {
    setRenaming(false);
    if (!name) return;
    updatePluginItem(queryClient, { itemId: item.id, title: name }).catch((err: unknown) =>
      setStatus({ isSaving: false, error: err instanceof Error ? err.message : String(err) }),
    );
  }

  /** The view's own buttons are on a line below the name, which stays at the top. */
  const hasToolLine = kind.hasCover === true && kind.scrolls === true;
  useHoldsPage(hasToolLine && !isWhole);
  /** On a cover the name is larger, and goes before the words of the buttons. */
  const [tight, words] = hasToolLine
    ? ['@max-[44rem]:gap-0 @max-[44rem]:px-2', '@max-[44rem]:hidden']
    : kind.hasCover
      ? ['@max-[52rem]:gap-0 @max-[52rem]:px-2', '@max-[52rem]:hidden']
      : ['@max-[38rem]:gap-0 @max-[38rem]:px-2', '@max-[38rem]:hidden'];

  const naming = renaming ? (
    <NameInput
      name={title}
      label={t`Name`}
      maxLength={PLUGIN_ITEM_TITLE_MAX_CHARS}
      inputRef={nameRef}
      onDone={finishRename}
      className="fairuz-field h-7 min-h-0 w-full min-w-0 flex-1 px-1.5 py-0 font-semibold"
    />
  ) : null;

  const tools = (
    <>
      <TutorChangeButton item={item} className={tight} wordsClassName={words} />
      {note ? (
        <Button
          variant="ghost"
          icon={<NoteIcon size={13} />}
          onClick={() => open({ kind: 'note', id: note.id }, { keep: true })}
          aria-label={t`Back to note`}
          title={note.title}
          className={tight}
        >
          <span className={words}>
            <Trans>Back to note</Trans>
          </span>
        </Button>
      ) : null}
      {item.inNote ? (
        <Button
          icon={<CopyIcon size={13} />}
          busy={copyToSidebar.isPending}
          disabled={copyToSidebar.isPending}
          onClick={() => copyToSidebar.copy(item, editorRef.current?.saver).catch(() => undefined)}
          aria-label={t`Copy to the sidebar`}
          title={t`Copy to the sidebar`}
          className={tight}
        >
          <span className={words}>
            <Trans>Copy to the sidebar</Trans>
          </span>
        </Button>
      ) : null}
    </>
  );
  const itsTools = <div ref={setHeader} className="contents" />;

  const itsMenu = (
    <MenuRoot>
      <MenuTrigger
        aria-label={optionsLabel}
        title={optionsLabel}
        render={<Button variant="ghost" icon={<MoreIcon size={16} />} />}
      />
      <MenuPopup finalFocus={() => nameRef.current ?? true}>
        <MenuItem disabled={isCreating} onClick={() => void create(item)}>
          <PlusIcon size={14} />
          {t(kind.create)}
        </MenuItem>
        <MenuItem onClick={() => setRenaming(true)}>
          <RenameIcon size={14} />
          <Trans>Rename</Trans>
        </MenuItem>
        {kind.next?.days ? <PagesWithDays /> : null}
        {kind.readable ? (
          <CopyWords item={item} title={title} isEmpty={editorRef.current?.saver.isEmpty} />
        ) : null}
        <MenuItem onClick={() => setConfirmDelete(true)} danger>
          <TrashIcon size={14} />
          <Trans>Delete…</Trans>
        </MenuItem>
      </MenuPopup>
    </MenuRoot>
  );
  const menu = item.inNote ? null : (
    <>
      {kind.next?.hasOwnToChat ? null : (
        <ToChatButton
          onClick={() =>
            toChat({ kind: 'item', ref: { kind: 'plugin_item', id: item.id }, label: title })
          }
        />
      )}
      {itsMenu}
    </>
  );

  const editor = (
    <ItemEditor
      ref={editorRef}
      item={item}
      kind={kind}
      opening={opening}
      place="tab"
      readOnly={elsewhere !== null}
      onStatus={setStatus}
      onUsed={() => keep(tabKey({ kind: 'plugin_item', id: item.id }))}
      onShown={() => {
        keptScroll.shown();
        setIsWhole(true);
      }}
      onGone={keptScroll.gone}
      header={header}
      subtitle={subtitle}
    />
  );

  const cover = (
    <ItemCover
      title={title}
      naming={naming}
      about={
        <>
          {item.signs.length === 1 ? <PlaceLink sign={item.signs[0]!} /> : null}
          <div ref={setSubtitle} className="contents" />
          {status.error ? <p>{status.error}</p> : null}
        </>
      }
      end={
        hasToolLine ? (
          <div className="flex shrink-0 items-center gap-1">{tools}</div>
        ) : (
          <div className="item-cover-end">
            {tools}
            {itsTools}
          </div>
        )
      }
      menu={menu}
      tools={hasToolLine ? itsTools : null}
    />
  );

  return (
    <div data-tab-of-view="" className="flex min-h-0 flex-1 flex-col">
      {kind.hasCover ? null : (
        <div className="@container flex items-center gap-2 border-b border-stone-200 px-3 py-1.5">
          {naming ??
            (item.inNote ? (
              <span
                className="min-w-0 truncate px-1.5 text-sm font-semibold text-stone-900"
                dir="auto"
              >
                {title}
              </span>
            ) : (
              <button
                type="button"
                onDoubleClick={() => setRenaming(true)}
                title={t`Double-click to rename`}
                className="min-w-0 truncate rounded-control px-1.5 py-1 text-start text-sm font-semibold text-stone-900 hover:bg-tint"
                dir="auto"
              >
                {title}
              </button>
            ))}
          <span className="min-w-0 flex-1 truncate text-2xs text-stone-500">
            {status.error ??
              (status.isSaving || isUnsaved
                ? t`Saving…`
                : t({ message: 'Saved', context: 'save status' }))}
          </span>
          {tools}
          {itsTools}
          {menu}
        </div>
      )}

      {elsewhere !== null ? (
        <div className="fairuz-on-amber flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 py-1 ps-3 pe-1 text-xs text-amber-900">
          <span className="min-w-0 truncate">
            {elsewhere
              ? t({
                  message: `Being edited in “${ph({ noteTitle: elsewhere })}”`,
                  comment: 'This drawing, or another item, is being edited inside the named note',
                })
              : t`Being edited in its note`}
          </span>
          <Button onClick={take}>
            <Trans>Take over</Trans>
          </Button>
        </div>
      ) : null}

      {hasToolLine ? (
        <div ref={keptScroll.ref} className="item-stage min-h-0 flex-1 overflow-y-auto">
          <div className="item-page">
            {cover}
            <div data-words="" className="item-sheet">
              {editor}
            </div>
          </div>
        </div>
      ) : kind.hasCover ? (
        <div className="item-page item-fills">
          {cover}
          <div data-words="" className="item-paper">
            {editor}
          </div>
        </div>
      ) : (
        <div data-words="" className="relative min-h-0 flex-1">
          {editor}
        </div>
      )}

      {confirmDelete ? (
        <DeleteItemDialog
          item={item}
          onClose={() => setConfirmDelete(false)}
          onDeleted={() => {
            editorRef.current?.saver.abandon();
            onDeleted();
          }}
        />
      ) : null}
    </div>
  );
}

/** Takes along what is in an item, where that reads well for people too. */
function CopyWords({
  item,
  title,
  isEmpty = false,
}: {
  item: PluginItem;
  title: string;
  isEmpty?: boolean;
}) {
  const { t } = useLingui();
  const pages = usePageNames();
  const { isPending, toNote } = useCopyToNote(item.projectId ?? undefined);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const setGlobalError = useWorkbenchStore((s) => s.setGlobalError);
  const take = (use: (words: string) => unknown) =>
    void wordsOfItem(item)
      .then(use)
      .catch((err: unknown) => {
        console.error('[fairuz] an item could not be copied:', err);
        setGlobalError(t`Could not copy this.`);
      });
  return (
    <>
      <MenuItem
        disabled={isPending || isEmpty}
        onClick={() => take((words) => toNote(title, words))}
      >
        <NoteIcon size={14} />
        <Trans>Copy to a note</Trans>
      </MenuItem>
      <MenuItem
        disabled={isEmpty}
        closeOnClick={false}
        onClick={() =>
          take(async (words) => {
            // Outside Fairuz a link to a page leads nowhere.
            await navigator.clipboard.writeText(citationsAsWords(words, pages.name));
            setCopied(true);
          })
        }
      >
        <CopyIcon size={14} />
        {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
      </MenuItem>
    </>
  );
}

/** The file that an item is about, with the page. Nothing once it is gone. */
function PlaceLink({ sign: { resourceId, pageNum, at } }: { sign: PluginItemSign }) {
  const pages = usePageNames();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const file = useResourcesData(projectId).resources.find(({ id }) => id === resourceId);
  if (!file) return null;
  return (
    <button type="button" onClick={() => openFileAt(resourceId, pageNum, at && firstOf(at))}>
      <FileIcon size={13} />
      <span>
        <Trans comment="The file and the page that a saved item is about, such as “Contract law, p. 63”">
          <bdi>{file.title}</bdi>, p. {pages.name(resourceId, pageNum)}
        </Trans>
      </span>
    </button>
  );
}
