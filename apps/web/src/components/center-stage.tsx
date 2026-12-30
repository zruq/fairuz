import { ContextMenu } from '@base-ui/react/context-menu';
import { Trans, useLingui } from '@lingui/react/macro';
import { ItemStage } from '../plugins/items/item-stage.tsx';
import { itemKind } from '../plugins/plugins.ts';
import { itemDisplayTitle } from '../lib/default-titles.ts';
import { letterOf } from '../lib/shortcuts.ts';
import { chatDisplayTitle } from '../lib/side-chat.ts';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  memo,
  Suspense,
  useEffect,
  useRef,
  useState,
  useMemo,
} from 'react';
import { lazyPart } from '../lib/lazy-part.tsx';
import { useShownPath } from '../lib/shown-location.ts';
import { TAB_PATHS } from '../lib/workbench-search.ts';
import {
  useArtifactsData,
  useResourcesData,
  useThreadsData,
  useNotePagesData,
} from '../state/use-workbench-data.ts';
import { usePluginItemsData } from '../state/plugin-items.ts';
import { useTabActions, useTabsOnScreen } from '../state/use-workbench-tabs.ts';
import {
  activeTab,
  chatInUse,
  defaultSplit,
  DRAFT_CHAT_ID,
  hasPanel,
  hasSeveralChats,
  isOnlyOverview,
  otherGroup,
  type ProjectTabs,
  type TabGroup,
  type TabKind,
  tabKey,
  useWorkbenchTabs,
  type WorkbenchTab,
} from '../state/workbench-tabs.ts';
import { ChatNameField, ChatTabTools } from './chat/chat-header.tsx';
import { CreateMenu } from './create-menu.tsx';
import { resourceIcon } from './resource-icon.tsx';
import { DropToAdd } from './add-files/drop-to-add.tsx';
import { OnlyFile } from './overview/only-file.tsx';
import { OnlyType } from './overview/only-type.tsx';
import { ProjectPage } from './overview/project-page.tsx';
import { PROJECT_PAGES, projectPage } from './overview/project-pages.ts';
import './frame/frame.css';
import { BrokenPage } from './broken-screen.tsx';
import { Contained, StartsAgain } from './contained.tsx';
import { TutorPane } from './tutor-pane.tsx';
import { Button } from './ui/button.tsx';
import {
  ChatIcon,
  CloseIcon,
  CloseOthersIcon,
  FileIcon,
  NoteIcon,
  PinIcon,
  PlusIcon,
  SideChatIcon,
  SplitIcon,
} from './ui/icons.tsx';
import { WorkGuide } from './guide/work-guide.tsx';
import { ContextMenuPopup, MenuItem, MenuSeparator, MenuTrigger } from './ui/menu.tsx';
import { artifactIcon, noteIcon } from './primitive-icons.ts';
import { HeldPage } from './held-page.tsx';
import { Opening } from './ui/opening.tsx';

// Each kind of tab loads its code on first use (the PDF engine is large).
const PdfStage = lazyPart(() => import('./pdf-stage.tsx').then((m) => m.PdfStage));
const ArtifactStage = lazyPart(() => import('./artifact-stage.tsx').then((m) => m.ArtifactStage));
const NoteStage = lazyPart(() => import('./notes/note-stage.tsx').then((m) => m.NoteStage));

const KIND_ICONS: Record<Exclude<TabKind, 'plugin_item' | 'page'>, typeof FileIcon> = {
  pdf: FileIcon,
  artifact: NoteIcon,
  note: NoteIcon,
  chat: ChatIcon,
};

const TAB_DRAG_TYPE = 'application/x-fairuz-tab';

/** Titles for tabs, from the project's lists. */
function useTabTitle(projectId: string | undefined) {
  const { t } = useLingui();
  const { resources } = useResourcesData(projectId);
  const { artifacts } = useArtifactsData(projectId);
  const { items } = usePluginItemsData(projectId);
  const { notePages } = useNotePagesData(projectId);
  const { threads } = useThreadsData(projectId);
  return (tab: WorkbenchTab): string => {
    switch (tab.kind) {
      case 'pdf':
        return (
          resources.find((r) => r.id === tab.id)?.title ?? t({ message: 'File', context: 'tab' })
        );
      case 'artifact':
        return artifacts.find((a) => a.id === tab.id)?.title ?? t`Saved item`;
      case 'plugin_item': {
        const item = items.find((i) => i.id === tab.id);
        if (!item) return t({ message: 'Item', context: 'mention with no name' });
        const title = itemDisplayTitle(item);
        const note = item.inNote && notePages.find((n) => n.id === item.notePageId);
        return note ? `${title} · ${note.title}` : title;
      }
      case 'note':
        return (
          notePages.find((n) => n.id === tab.id)?.title ?? t({ message: 'Notes', context: 'tab' })
        );
      case 'chat': {
        if (tab.id === DRAFT_CHAT_ID) return t`New chat`;
        const thread = threads.find((th) => th.id === tab.id);
        if (!thread) return t({ message: 'Chat', context: 'tab' });
        return chatDisplayTitle(thread);
      }
      case 'page':
        return t(PROJECT_PAGES[projectPage(tab)].name);
    }
  };
}

/**
 * Center Stage: a tab for each open PDF, note, saved item, item of a plugin or chat, in one
 * group or two side by side. The URL names the focused tab; `useTabsUrlSync` keeps the two in step.
 * The pages of the project itself are tabs like the others, and one of them opens when nothing else
 * is.
 */
export const CenterStage = memo(function CenterStage() {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const tabs = useTabsOnScreen();
  const splitFraction = useWorkbenchTabs((s) => s.splitFraction);
  const actions = useTabActions();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const fraction = dragFraction ?? splitFraction ?? defaultSplit(tabs);
  const split = tabs.groups.length > 1;
  const groupKeys = useGroupKeys(tabs);
  // For a moment only: with nothing open the overview comes up (`useTabsUrlSync`).
  const empty = !split && (tabs.groups[0]?.tabs.length ?? 0) === 0;

  // Ctrl+Tab / Ctrl+Shift+Tab (and Ctrl+PageDown / PageUp) step through tabs; Ctrl+1…9 picks
  // one in the focused group; Ctrl+W closes the focused tab (the desktop menu leaves it free)
  // and Ctrl+Shift+T reopens the last one closed.
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (letterOf(e) === 'w' && !e.shiftKey) {
        // Also with nothing to close, or it would take the window.
        e.preventDefault();
        const tab = activeTab(tabs.groups[tabs.focused]);
        if (tab) actions.close(tabKey(tab));
        return;
      }
      if (letterOf(e) === 't' && e.shiftKey) {
        e.preventDefault();
        actions.reopenClosed();
        return;
      }
      if (e.key === 'Tab' || e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault();
        actions.cycle(e.key === 'PageUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1);
        return;
      }
      if (!e.shiftKey && /^[1-9]$/.test(e.key)) {
        const group = tabs.groups[tabs.focused];
        const tab = group?.tabs[Number(e.key) - 1];
        if (!tab) return;
        e.preventDefault();
        actions.select(tab);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actions, tabs]);

  return (
    <main className="frame" data-alone={!hasPanel(tabs) || undefined}>
      <WorkGuide />
      {empty ? null : (
        <div
          ref={containerRef}
          className="grid min-h-0 flex-1"
          style={{
            gridTemplateColumns: split
              ? `minmax(16rem,${fraction}fr) minmax(16rem,${1 - fraction}fr)`
              : 'minmax(0,1fr)',
          }}
        >
          {tabs.groups.map((group, index) => (
            <TabGroupView
              key={groupKeys[index]}
              projectId={projectId}
              group={group}
              index={index}
              focused={index === tabs.focused}
              groupCount={tabs.groups.length}
              splitHandle={
                index === 1 ? (
                  <SplitHandle
                    containerRef={containerRef}
                    fraction={fraction}
                    onDrag={setDragFraction}
                    onCommit={(f) => {
                      setDragFraction(null);
                      useWorkbenchTabs.getState().setSplitFraction(f);
                    }}
                  />
                ) : null
              }
            />
          ))}
        </div>
      )}
    </main>
  );
});

/**
 * A side keeps its key while another one opens before it or closes, so that the chat in it stays as
 * it is: groups have no ids, but what is in front of one tells them apart.
 */
function useGroupKeys({ groups }: ProjectTabs): number[] {
  const last = useRef<{ keys: number[]; fronts: (string | null)[]; next: number }>({
    keys: [],
    fronts: [],
    next: 0,
  });
  return useMemo(() => {
    const { keys: before, fronts } = last.current;
    let { next } = last.current;
    const same = groups.map((group) => before[fronts.indexOf(group.activeKey)]);
    const left = before.filter((key) => !same.includes(key));
    const keys = same.map((key, i) => {
      if (key !== undefined && same.indexOf(key) === i) return key;
      return left.shift() ?? next++;
    });
    last.current = { keys, fronts: groups.map((group) => group.activeKey), next };
    return keys;
  }, [groups]);
}

function TabGroupView({
  projectId,
  group,
  index,
  focused,
  groupCount,
  splitHandle,
}: {
  projectId: string | undefined;
  group: TabGroup;
  index: number;
  focused: boolean;
  groupCount: number;
  splitHandle: ReactNode;
}) {
  const { t } = useLingui();
  const actions = useTabActions();
  const tab = activeTab(group);

  return (
    <section
      aria-label={
        groupCount > 1 ? (index === 0 ? t`First tab group` : t`Second tab group`) : undefined
      }
      className={`relative flex min-h-0 min-w-0 flex-col ${index > 0 ? 'border-s border-stone-200' : ''} ${groupCount > 1 ? 'tab-side' : ''}`}
      data-side={index === 0 ? 'start' : 'end'}
      data-side-in-use={focused || undefined}
      // Working in a group brings it into focus, so the URL and the tutor follow it.
      onPointerDownCapture={(e) => {
        // A click on the tab bar picks its own tab.
        if ((e.target as Element).closest('[role="tablist"]')) return;
        if (!focused && tab) actions.open(tab);
      }}
    >
      {splitHandle}
      <TabStrip
        projectId={projectId}
        group={group}
        index={index}
        focused={focused}
        groupCount={groupCount}
      />
      <div className={`flex min-h-0 flex-1 flex-col ${focused ? 'work-stage' : ''}`}>
        <HeldPage
          pageKey={group.activeKey ?? ''}
          place={projectId}
          className="flex min-h-0 flex-col"
        >
          {/* An open tab is remembered. One that throws costs only itself, and can be closed. */}
          <Contained
            resetKey={group.activeKey}
            instead={(startAgain) => <BrokenPage reset={startAgain} />}
          >
            <StartsAgain resetKey={group.activeKey}>
              {tab ? (
                <Suspense
                  fallback={
                    <p className="p-4 text-xs text-stone-500">
                      <Opening />
                    </p>
                  }
                >
                  <TabContent key={tabKey(tab)} tab={tab} focused={focused} />
                </Suspense>
              ) : null}
            </StartsAgain>
          </Contained>
        </HeldPage>
      </div>
    </section>
  );
}

function TabStrip({
  projectId,
  group,
  index,
  focused,
  groupCount,
}: {
  projectId: string | undefined;
  group: TabGroup;
  index: number;
  focused: boolean;
  groupCount: number;
}) {
  const { t } = useLingui();
  const actions = useTabActions();
  const titleOf = useTabTitle(projectId);
  const { threads } = useThreadsData(projectId);
  const sideChatIds = useMemo(
    () => new Set(threads.filter((th) => th.parentMessageId).map((th) => th.id)),
    [threads],
  );
  const { resources } = useResourcesData(projectId);
  const { items } = usePluginItemsData(projectId);
  const { artifacts } = useArtifactsData(projectId);
  const { notePages } = useNotePagesData(projectId);
  const iconOf = (tab: WorkbenchTab) => {
    if (tab.kind === 'page') return PROJECT_PAGES[projectPage(tab)].Icon;
    if (tab.kind === 'chat' && sideChatIds.has(tab.id)) return SideChatIcon;
    if (tab.kind === 'plugin_item') {
      const item = items.find(({ id }) => id === tab.id);
      return (item && itemKind(item)?.icon) ?? FileIcon;
    }
    const note = tab.kind === 'note' && notePages.find(({ id }) => id === tab.id);
    if (note) return noteIcon(note);
    const file = resources.find((res) => res.id === tab.id);
    if (file) return resourceIcon(file.kind);
    const saved = artifacts.find((art) => art.id === tab.id);
    return saved ? artifactIcon(saved) : KIND_ICONS[tab.kind];
  };
  const listRef = useRef<HTMLDivElement | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null | undefined>(undefined);
  const active = activeTab(group);
  const other = otherGroup(index);
  const [renamed, setRenamed] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const renamedChat = threads.find((thread) => thread.id === renamed);
  const canSplit = groupCount > 1 || group.tabs.length > 1;
  const tabs = useTabsOnScreen();
  const isAlone = isOnlyOverview(tabs);
  /**
   * Quiet is one that is open in passing, or in the side that is not in use. Of several chats on screen,
   * the one in use has a bold name, as in the panel, and the others are quiet: it gets what is added.
   */
  const lookOfName = (tab: WorkbenchTab) => {
    const isActive = tabKey(tab) === group.activeKey;
    if (isActive && tab.kind === 'chat' && hasSeveralChats(tabs)) {
      return tab.id === chatInUse(tabs).id ? 'font-semibold' : 'is-quiet';
    }
    return tab.preview || (isActive && !focused) ? 'is-quiet' : '';
  };

  // Keep the active tab in view when the strip scrolls, or has room for fewer beside another group.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [group.activeKey, groupCount]);

  function onDrop(e: DragEvent, beforeKey: string | null) {
    const key = e.dataTransfer.getData(TAB_DRAG_TYPE);
    setDropBefore(undefined);
    if (!key || key === beforeKey) return;
    e.preventDefault();
    actions.move(key, index, beforeKey);
  }

  function onDragOver(e: DragEvent, beforeKey: string | null) {
    if (!e.dataTransfer.types.includes(TAB_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropBefore(beforeKey);
  }

  function onTabKeyDown(e: KeyboardEvent<HTMLElement>, tabIndex: number) {
    const tabs = group.tabs;
    let next: WorkbenchTab | undefined;
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === forward) next = tabs[(tabIndex + 1) % tabs.length];
    else if (e.key === back) next = tabs[(tabIndex - 1 + tabs.length) % tabs.length];
    else if (e.key === 'Home') next = tabs[0];
    else if (e.key === 'End') next = tabs[tabs.length - 1];
    else if (e.key === 'Delete') {
      const current = tabs[tabIndex];
      if (current) actions.close(tabKey(current));
      e.preventDefault();
      return;
    }
    if (!next) return;
    e.preventDefault();
    actions.select(next);
    const key = tabKey(next);
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-tab-key="${CSS.escape(key)}"]`)?.focus(),
    );
  }

  return (
    <div className="frame-strip">
      <div
        ref={listRef}
        role="tablist"
        aria-label={t`Open tabs`}
        onDragOver={(e) => onDragOver(e, null)}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropBefore(undefined);
        }}
        onDrop={(e) => onDrop(e, null)}
      >
        {group.tabs.map((tab, tabIndex) => {
          const key = tabKey(tab);
          const isActive = key === group.activeKey;
          const Icon = iconOf(tab);
          const title = titleOf(tab);
          return (
            <ContextMenu.Root key={key}>
              <ContextMenu.Trigger
                render={
                  <div
                    role="tab"
                    data-tab-key={key}
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    // Its name is marked with the mouse while it is changed.
                    draggable={renamed !== tab.id}
                    title={
                      tab.preview
                        ? [title, t`Preview tab. Double-click to keep open.`].join('\n')
                        : title
                    }
                    onClick={() => actions.select(tab)}
                    onDoubleClick={() => actions.keep(key)}
                    onAuxClick={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        actions.close(key);
                      }
                    }}
                    onMouseDown={(e) => {
                      // Middle-click closes; don't start autoscroll.
                      if (e.button === 1) e.preventDefault();
                    }}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        actions.select(tab);
                        return;
                      }
                      onTabKeyDown(e, tabIndex);
                    }}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(TAB_DRAG_TYPE, key);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => setDropBefore(undefined)}
                    onDragOver={(e) => {
                      e.stopPropagation();
                      onDragOver(e, key);
                    }}
                    onDrop={(e) => {
                      e.stopPropagation();
                      onDrop(e, key);
                    }}
                    className="frame-tab is-open"
                  />
                }
              >
                {dropBefore === key ? (
                  <span aria-hidden className="absolute inset-y-1 start-0 w-0.5 bg-nuqta" />
                ) : null}
                <Icon size={16} />
                {renamedChat && tab.kind === 'chat' && tab.id === renamed ? (
                  <ChatNameField
                    thread={renamedChat}
                    inputRef={nameInput}
                    onDone={() => setRenamed(null)}
                    className="h-6 px-1 text-sm"
                  />
                ) : (
                  <span
                    dir="auto"
                    className={`frame-tab-name min-w-0 flex-1 truncate ${lookOfName(tab)}`}
                  >
                    {title}
                  </span>
                )}
                {isAlone ? null : (
                  <Button
                    variant="ghost"
                    icon={<CloseIcon size={11} />}
                    tabIndex={-1}
                    aria-label={t({
                      message: `Close ${title}`,
                      comment: 'Close button on a tab; title is the tab title',
                    })}
                    title={t({ message: 'Close', context: 'tab' })}
                    onClick={(e) => {
                      e.stopPropagation();
                      actions.close(key);
                    }}
                  />
                )}
              </ContextMenu.Trigger>
              <ContextMenuPopup>
                {tab.preview ? (
                  <MenuItem onClick={() => actions.keep(key)}>
                    <PinIcon size={14} />
                    <Trans>Keep open</Trans>
                  </MenuItem>
                ) : null}
                <MenuItem
                  disabled={!canSplit}
                  onClick={() => actions.move(key, groupCount > 1 ? other : 1)}
                >
                  <SplitIcon size={14} />
                  {groupCount > 1 ? (
                    <Trans>Move to the other side</Trans>
                  ) : (
                    <Trans>Open to the side</Trans>
                  )}
                </MenuItem>
                <MenuSeparator />
                <MenuItem disabled={isAlone} onClick={() => actions.close(key)}>
                  <CloseIcon size={14} />
                  <Trans context="tab">Close</Trans>
                </MenuItem>
                <MenuItem disabled={group.tabs.length < 2} onClick={() => actions.closeOthers(key)}>
                  <CloseOthersIcon size={14} />
                  <Trans>Close others</Trans>
                </MenuItem>
              </ContextMenuPopup>
            </ContextMenu.Root>
          );
        })}
        {dropBefore === null ? <span aria-hidden className="my-1 w-0.5 shrink-0 bg-nuqta" /> : null}
      </div>

      <div className="frame-end">
        {active?.kind === 'page' && projectId ? (
          <>
            <OnlyType projectId={projectId} page={projectPage(active)} />
            <OnlyFile projectId={projectId} page={projectPage(active)} />
          </>
        ) : null}
        {active?.kind === 'chat' ? (
          <ChatTabTools
            threadId={active.id === DRAFT_CHAT_ID ? undefined : active.id}
            nameInput={nameInput}
            onRename={() => setRenamed(active.id)}
          />
        ) : null}
        {active ? (
          <Button
            variant="ghost"
            icon={<SplitIcon size={16} />}
            disabled={!canSplit}
            onClick={() => actions.move(tabKey(active), groupCount > 1 ? other : 1)}
            aria-label={
              groupCount > 1 ? t`Move this tab to the other side` : t`Open this tab to the side`
            }
            title={
              canSplit
                ? groupCount > 1
                  ? t`Move to the other side`
                  : t`Open to the side`
                : t`Open another tab to split view`
            }
          />
        ) : null}
        <CreateMenu
          projectId={projectId}
          trigger={
            <MenuTrigger
              aria-label={t`New tab`}
              title={t({ message: 'New', context: 'create menu' })}
              render={<Button variant="ghost" icon={<PlusIcon size={16} />} />}
            />
          }
        />
      </div>
    </div>
  );
}

/** What a tab shows. Only the active tab of each group is mounted. */
function TabContent({ tab, focused }: { tab: WorkbenchTab; focused: boolean }) {
  const navigate = useNavigate();
  const actions = useTabActions();
  const key = tabKey(tab);
  const pathname = useShownPath();
  const urlResourceId = useSearch({ from: '__root__', select: (s) => s.resourceId });
  const urlPage = useSearch({ from: '__root__', select: (s) => s.page });

  switch (tab.kind) {
    case 'page':
      return (
        <DropToAdd className="flex min-h-0 flex-1 flex-col">
          <ProjectPage page={projectPage(tab)} />
        </DropToAdd>
      );
    case 'pdf': {
      // The focused PDF reads its page from the URL, so Back and Forward move through pages.
      const urlOwnsPage = focused && pathname === TAB_PATHS.pdf && urlResourceId === tab.id;
      const page = urlOwnsPage ? urlPage : (tab.page ?? 1);
      return (
        <DropToAdd className="flex min-h-0 flex-1 flex-col">
          <PdfStage
            resourceId={tab.id}
            page={page}
            onClose={() => actions.close(key)}
            onPageChange={(nextPage, options) => {
              actions.keep(key);
              if (urlOwnsPage) {
                void navigate({
                  to: '.',
                  search: (prev) => ({ ...prev, page: nextPage }),
                  replace: options?.replace,
                });
              } else {
                actions.setPage(key, nextPage);
              }
            }}
          />
        </DropToAdd>
      );
    }
    case 'artifact':
      return <ArtifactStage artifactId={tab.id} onClose={() => actions.close(key)} />;
    case 'plugin_item':
      return <ItemStage itemId={tab.id} onClose={() => actions.close(key)} />;
    case 'note':
      return <NoteStage notePageId={tab.id} onClose={() => actions.close(key)} />;
    case 'chat':
      // Each chat tab shows its own chat; several can reply at once.
      return <TutorPane placement="tab" threadId={tab.id === DRAFT_CHAT_ID ? undefined : tab.id} />;
  }
}

/** Drag handle between two tab groups; double-click splits them evenly. */
function SplitHandle({
  containerRef,
  fraction,
  onDrag,
  onCommit,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  fraction: number;
  onDrag: (fraction: number) => void;
  onCommit: (fraction: number) => void;
}) {
  const { t } = useLingui();
  const dragging = useRef<number | null>(null);

  function fractionAt(clientX: number): number {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0.5;
    const rtl = containerRef.current && getComputedStyle(containerRef.current).direction === 'rtl';
    const x = rtl ? rect.right - clientX : clientX - rect.left;
    return Math.min(0.8, Math.max(0.2, x / rect.width));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t`Resize tab groups`}
      tabIndex={0}
      title={t`Drag to resize. Double-click to split evenly.`}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = fractionAt(e.clientX);
        document.documentElement.dataset.resizing = 'col';
      }}
      onPointerMove={(e) => {
        if (dragging.current === null) return;
        dragging.current = fractionAt(e.clientX);
        onDrag(dragging.current);
      }}
      onPointerUp={() => {
        if (dragging.current === null) return;
        onCommit(dragging.current);
        dragging.current = null;
        delete document.documentElement.dataset.resizing;
      }}
      onPointerCancel={() => {
        dragging.current = null;
        delete document.documentElement.dataset.resizing;
      }}
      onDoubleClick={() => onCommit(0.5)}
      onKeyDown={(e) => {
        const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
        const step = 0.05 * (rtl ? -1 : 1);
        if (e.key === 'ArrowLeft') onCommit(fraction - step);
        else if (e.key === 'ArrowRight') onCommit(fraction + step);
        else if (e.key === 'Enter') onCommit(0.5);
        else return;
        e.preventDefault();
      }}
      className="group absolute inset-y-0 start-0 z-20 w-2 -translate-x-1/2 cursor-col-resize touch-none outline-none rtl:translate-x-1/2"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 start-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors group-hover:bg-nuqta/60 group-focus-visible:bg-nuqta group-active:bg-nuqta rtl:translate-x-1/2"
      />
    </div>
  );
}
