import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Thread } from '@fairuz/contracts';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { type ReactNode, type RefObject, useMemo, useRef, useState } from 'react';
import { threadDisplayTitle } from '../../lib/default-titles.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { CHAT_TAB_SHORTCUT } from '../../lib/shortcuts.ts';
import { chatDisplayTitle, isListedThread, shownChatIds } from '../../lib/side-chat.ts';
import {
  useProjectsData,
  useRenameThreadMutation,
  useThreadsData,
  useTogglePinThreadMutation,
} from '../../state/use-workbench-data.ts';
import { useChatPlacement, useTabActions } from '../../state/use-workbench-tabs.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { DRAFT_CHAT_ID, useProjectTabs } from '../../state/workbench-tabs.ts';
import { ShowWorkGuide } from '../guide/work-guide.tsx';
import { Button } from '../ui/button.tsx';
import {
  ComposeIcon,
  ExpandIcon,
  MoreIcon,
  PinIcon,
  RenameIcon,
  SidePanelIcon,
  TrashIcon,
} from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';
import { NameInput } from '../ui/name-input.tsx';
import { ChatSwitcher } from './chat-switcher.tsx';
import { DeleteChatDialog } from './delete-chat-dialog.tsx';

const useRpcReady = () =>
  useWorkbenchStore((s) => s.rpcClient !== null && s.connection.status === 'connected');

/** The name of a chat, open to change where it stands. */
export function ChatNameField({
  thread,
  inputRef,
  onDone,
  className,
}: {
  thread: Thread;
  inputRef: RefObject<HTMLInputElement | null>;
  onDone: () => void;
  className: string;
}) {
  const { t } = useLingui();
  const rename = useRenameThreadMutation();
  return (
    <NameInput
      name={threadDisplayTitle(thread)}
      label={t`Chat name`}
      maxLength={160}
      inputRef={inputRef}
      onDone={(title) => {
        onDone();
        if (title) rename.mutate({ thread, title });
      }}
      className={`fairuz-field min-h-0 min-w-0 flex-1 py-0 ${className}`}
    />
  );
}

/** What can be done with a chat. `children` come first. */
function ChatMenu({
  thread,
  nameInput,
  onRename,
  children,
}: {
  /** Null for a new chat. */
  thread: Thread | null;
  /** Has the focus after Rename, instead of ⋯. */
  nameInput: RefObject<HTMLInputElement | null>;
  onRename: () => void;
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const rpcReady = useRpcReady();
  const togglePin = useTogglePinThreadMutation();
  const [isDeleting, setIsDeleting] = useState(false);
  const isOff = !thread || !rpcReady;
  return (
    <>
      <MenuRoot>
        <MenuTrigger
          aria-label={t`Chat options`}
          title={t`Chat options`}
          render={<Button variant="ghost" icon={<MoreIcon size={16} />} />}
        />
        <MenuPopup finalFocus={() => nameInput.current ?? true}>
          {children}
          <MenuItem
            disabled={isOff || togglePin.isPending}
            onClick={() => thread && togglePin.mutate(thread)}
          >
            <PinIcon size={14} />
            {thread?.pinned ? <Trans>Unpin from sidebar</Trans> : <Trans>Pin to sidebar</Trans>}
          </MenuItem>
          <MenuItem disabled={isOff} onClick={onRename}>
            <RenameIcon size={14} />
            <Trans>Rename</Trans>
          </MenuItem>
          <MenuSeparator />
          <MenuItem disabled={isOff} onClick={() => setIsDeleting(true)} danger>
            <TrashIcon size={14} />
            <Trans>Delete…</Trans>
          </MenuItem>
        </MenuPopup>
      </MenuRoot>
      <DeleteChatDialog thread={isDeleting ? thread : null} onOpenChange={setIsDeleting} />
    </>
  );
}

/** The page a chat is about, to go to. */
function ChatPage({ thread }: { thread: Thread | null }) {
  const { t } = useLingui();
  const pages = usePageNames();
  const navigate = useNavigate();
  if (thread?.scope !== 'anchor' || !thread.pageNum) return null;
  const { resourceId, pageNum } = thread;
  return (
    <button
      type="button"
      onClick={() =>
        void navigate({
          to: '/',
          search: (prev) => ({
            ...prev,
            resourceId: resourceId ?? prev.resourceId,
            page: pageNum,
          }),
        })
      }
      className="fairuz-citation-btn shrink-0"
      title={t`Go to this page`}
    >
      {t({
        message: `p. ${ph({ page: pages.name(resourceId, pageNum) })}`,
        comment: 'Short page reference: the PDF page a chat is about',
      })}
    </button>
  );
}

/** What a chat with a side of its own has at the end of the tabs, which already name it. */
export function ChatTabTools({
  threadId,
  nameInput,
  onRename,
}: {
  threadId: string | undefined;
  nameInput: RefObject<HTMLInputElement | null>;
  onRename: () => void;
}) {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { threads } = useThreadsData(projectId);
  const { canDock } = useChatPlacement();
  const { dockChat } = useTabActions();
  const thread = threads.find((each) => each.id === threadId) ?? null;
  return (
    <>
      <ChatPage thread={thread} />
      <ShowWorkGuide threadId={threadId} />
      <ChatMenu thread={thread} nameInput={nameInput} onRename={onRename}>
        <MenuItem
          disabled={!canDock}
          onClick={() => dockChat({ kind: 'chat', id: threadId ?? DRAFT_CHAT_ID })}
        >
          <SidePanelIcon size={14} />
          <Trans comment="Moves a chat out of its tab, to stand beside the page or note that is open">
            Put beside the page
          </Trans>
        </MenuItem>
        <MenuSeparator />
      </ChatMenu>
    </>
  );
}

/** The row over a chat beside what is read. */
export function ChatHeader({
  threadId,
  onSelect,
}: {
  threadId: string | undefined;
  /** Another chat to show here; undefined for a new one. */
  onSelect: (thread: Thread | undefined) => void;
}) {
  const { t } = useLingui();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { projects } = useProjectsData();
  const { threads } = useThreadsData(projectId);
  const tabs = useProjectTabs(projectId);
  const tabActions = useTabActions();
  const { inPanel, inUse } = useChatPlacement();
  const thread = threads.find((each) => each.id === threadId) ?? null;
  // Another chat ends the change of a name.
  const [renamed, setRenamed] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const listed = useMemo(() => {
    const shown = shownChatIds(tabs, threadId);
    return threads.filter((each) => isListedThread(each, shown));
  }, [threads, threadId, tabs]);
  const isOpen = projects.some((project) => project.id === projectId);

  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-stone-200 ps-2 pe-1.5">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {thread && renamed === thread.id ? (
          <ChatNameField
            thread={thread}
            inputRef={nameInput}
            onDone={() => setRenamed(null)}
            className="h-7 px-1.5 font-semibold"
          />
        ) : (
          <div className="min-w-0">
            <ChatSwitcher
              chats={listed}
              currentId={threadId}
              label={
                thread
                  ? chatDisplayTitle(thread)
                  : isOpen
                    ? t`New chat`
                    : t({ message: 'Fairuz', context: 'chat pane title' })
              }
              pinned={Boolean(thread?.pinned)}
              isQuiet={inUse.id !== inPanel.id}
              disabled={!projectId}
              onSelect={onSelect}
              onNewChat={() => onSelect(undefined)}
              onRename={thread ? () => setRenamed(thread.id) : undefined}
            />
          </div>
        )}
        <ChatPage thread={thread} />
      </div>
      <ShowWorkGuide threadId={threadId} />
      <Button
        variant="ghost"
        icon={<ExpandIcon size={16} />}
        disabled={!projectId}
        onClick={() => tabActions.open(inPanel, { keep: true })}
        aria-label={t`Open chat in a tab`}
        title={t({
          message: `Open in a tab (${ph({ shortcut: CHAT_TAB_SHORTCUT })})`,
          comment: '{shortcut} is a keyboard shortcut, e.g. Ctrl+Alt+T',
        })}
      />
      <Button
        variant="ghost"
        icon={<ComposeIcon size={16} />}
        disabled={!projectId}
        onClick={() => onSelect(undefined)}
        aria-label={t`New chat`}
        title={t`New chat`}
      />
      <ChatMenu
        thread={thread}
        nameInput={nameInput}
        onRename={() => thread && setRenamed(thread.id)}
      />
    </div>
  );
}
