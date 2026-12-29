import type { MentionRef, Thread } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useMemo, useRef } from 'react';
import { chatRefFromSearch, tabLocation, tabRefFromLocation } from '../lib/tab-location.ts';
import {
  isTabPath,
  OVERVIEW_SECTIONS,
  type OverviewSection,
  parseWorkbenchSearch,
  TAB_PATHS,
} from '../lib/workbench-search.ts';
import { i18n } from '../i18n/i18n.ts';
import { ITEM_MISSING_LABELS } from '../lib/labels.ts';
import { useOpenItemsData } from './plugin-items.ts';
import { queryKeys } from './query-keys.ts';
import { useReaderFocus } from './reader-focus.ts';
import { useRecentlyOpened } from './recently-opened.ts';
import {
  useArtifactsData,
  useNotePagesData,
  useResourcesData,
  useThreadsData,
} from './use-workbench-data.ts';
import { type ShowOptions, showTabs, tabsNow, withNamedChat } from './show-tabs.ts';
import { isNewChatEmpty, useWorkbenchStore, workbenchStore } from './workbench-store.ts';
import {
  bringChat,
  chatInFront,
  chatInUse,
  chatOfPanel,
  DRAFT_CHAT_ID,
  closeOtherTabs,
  closeTab,
  dockChat,
  emptyProjectTabs,
  findTab,
  focusedTab,
  getProjectTabs,
  hasDocument,
  hasPanel,
  isOnlyOverview,
  keepTab,
  keysOnScreen,
  moveTab,
  openBeside as besideTab,
  openForTutor,
  openTab,
  otherGroup,
  OVERVIEW_TAB,
  type ProjectTabs,
  pickForPanel,
  pruneTabs,
  relativeTab,
  replaceTab,
  revealTab,
  setTabPage,
  showChat,
  type TabRef,
  tabKey,
  useProjectTabs,
  useWorkbenchTabs,
  visibleTabKeys,
  type WorkbenchTab,
  workInChat,
} from './workbench-tabs.ts';

const DRAFT_CHAT: TabRef = { kind: 'chat', id: DRAFT_CHAT_ID };

/** Tabs closed in this window, most recent last, per project (for Ctrl+Shift+T). */
const closedTabs = new Map<string, WorkbenchTab[]>();
const MAX_CLOSED_TABS = 20;

function rememberClosed(projectId: string, tab: WorkbenchTab) {
  const stack = closedTabs.get(projectId) ?? [];
  stack.push(tab);
  if (stack.length > MAX_CLOSED_TABS) stack.shift();
  closedTabs.set(projectId, stack);
}

function forgetClosed(projectId: string, key: string) {
  const stack = closedTabs.get(projectId);
  if (!stack) return;
  closedTabs.set(
    projectId,
    stack.filter((tab) => tabKey(tab) !== key),
  );
}

/** Actions on the open project's tabs. Bringing a tab forward always goes through the URL. */
export function useTabActions() {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });

  return useMemo(() => {
    const update = (fn: (state: ProjectTabs) => ProjectTabs) => {
      if (projectId) useWorkbenchTabs.getState().update(projectId, fn);
    };
    const current = () => tabsNow(router, projectId);
    /** Changes what is open, and goes there. */
    const change = (fn: (state: ProjectTabs) => ProjectTabs, options?: ShowOptions) => {
      if (projectId) void showTabs(router, projectId, fn, options);
    };

    /** Shows the focused tab, or the overview when none is open (`useTabsUrlSync`). */
    const goToFocused = (replace = false) => {
      const tab = focusedTab(current());
      if (tab) {
        void navigate({ ...tabLocation(tab), replace });
        return;
      }
      void navigate({
        to: TAB_PATHS.pdf,
        search: (prev) => ({ ...prev, resourceId: undefined, page: 1 }),
        replace,
      });
    };

    /** Does something with a tab, which comes to the front. A chat is the one in use then. */
    const changeTab = (key: string, fn: (state: ProjectTabs) => ProjectTabs) =>
      change((s) => {
        const next = fn(s);
        const tab = findTab(next, key)?.tab;
        if (!tab) return next;
        const shown = revealTab(next, tab, { preview: true });
        return tab.kind === 'chat' ? workInChat(shown, tab) : shown;
      });
    const select = (tab: WorkbenchTab) => changeTab(tabKey(tab), (s) => s);

    /**
     * Opens or switches to a tab, beside a chat that is in front. A chat comes up where the one in use
     * is, unless `keep` asks for a tab. `keep` opens a lasting tab rather than one in passing; a PDF
     * reopens at its last page unless `page` is given. `startAt` is for one that has no tab.
     */
    const open = (
      ref: TabRef,
      options: { keep?: boolean; page?: number; startAt?: number; group?: number } = {},
    ) => {
      if (!projectId) return;
      const { keep = false, group } = options;
      if (ref.kind === 'chat') {
        change((s) => {
          if (!keep && group === undefined) return showChat(s, ref);
          const shown =
            group === undefined
              ? openTab(s, ref, { preview: false })
              : revealTab(s, ref, { preview: !keep, group });
          // An empty message box beside a chat is no use.
          const isNoUse = chatOfPanel(s).id === DRAFT_CHAT_ID && isNewChatEmpty(projectId);
          return workInChat(isNoUse ? { ...shown, panelChat: ref.id } : shown, ref);
        });
        return;
      }
      const existing = findTab(current(), tabKey(ref))?.tab;
      const page =
        ref.kind === 'pdf' ? (options.page ?? existing?.page ?? options.startAt) : undefined;
      if (keep || group !== undefined) {
        const shown = { preview: !keep, ...(page !== undefined ? { page } : {}) };
        update((s) =>
          group === undefined ? openTab(s, ref, shown) : revealTab(s, ref, { ...shown, group }),
        );
      }
      void navigate(tabLocation({ ...ref, ...(page !== undefined ? { page } : {}) }));
    };

    return {
      open,
      /** Opens a page of the project, about all of it or about one file. */
      openPage: (section: OverviewSection, onlyFile?: string) => {
        const location = tabLocation({ kind: 'page', id: section });
        void navigate({
          to: location.to,
          search: (prev) => ({ ...location.search(prev), onlyFile }),
        });
      },
      /** Opens an item beside another tab, which stays in view, or shows it where it is. */
      openBeside: (ref: TabRef, other: TabRef, page?: number) => {
        change((s) => besideTab(s, ref, tabKey(other), { preview: true, page }));
      },
      /** Opens something next to what is on screen, or shows it on its own side. */
      openToSide: (ref: TabRef, startAt?: number) => {
        const inUse = focusedTab(current());
        const page = findTab(current(), tabKey(ref))?.tab.page ?? startAt;
        change((s) =>
          inUse && tabKey(inUse) !== tabKey(ref)
            ? besideTab(s, ref, tabKey(inUse), { preview: true, page })
            : // It is what is on screen.
              moveTab(s, tabKey(ref), otherGroup(s.focused)),
        );
      },
      /** Opens an item that is named in a note, where it still is one. */
      openMention: ({ kind, id }: MentionRef) => {
        if (kind !== 'chat') {
          open({ kind, id });
          return;
        }
        const threads = queryClient.getQueryData<Thread[]>(queryKeys.threads(projectId ?? ''));
        if (threads?.some((thread) => thread.id === id)) open({ kind, id });
        else workbenchStore.getState().setGlobalError(i18n._(ITEM_MISSING_LABELS.chat));
      },
      /** Brings a tab forward where it is, also over a chat: its own tab was picked. */
      select,
      close: (key: string, options?: { forget?: boolean }) => {
        const before = current();
        if (key === tabKey(OVERVIEW_TAB) && isOnlyOverview(before)) return;
        const closing = findTab(before, key)?.tab;
        if (projectId) {
          if (options?.forget) forgetClosed(projectId, key);
          else if (closing) rememberClosed(projectId, closing);
        }
        change((s) => closeTab(s, key), { isQuiet: true });
      },
      closeOthers: (key: string) => {
        changeTab(key, (s) => closeOtherTabs(s, key));
      },
      keep: (key: string) => {
        update((s) => keepTab(s, key));
      },
      /** Moves a tab to a group (1 opens a second group), before `beforeKey` or at the end. */
      move: (key: string, toGroup: number, beforeKey: string | null = null) => {
        changeTab(key, (s) => moveTab(s, key, toGroup, beforeKey));
      },
      setPage: (key: string, page: number) => {
        update((s) => setTabPage(s, key, page));
      },
      /** Ctrl+Tab and friends: the next or previous tab across groups. */
      cycle: (delta: number) => {
        const tab = relativeTab(current(), delta);
        if (tab) select(tab);
      },
      /**
       * Shows another chat in a chat tab's place: the chat a new one became once it got its
       * first message, or one picked in that tab. One that is on screen or in another tab is
       * switched to.
       */
      showChatInTab: (key: string, ref: TabRef, replace = false) => {
        change(
          (s) =>
            findTab(s, tabKey(ref)) || keysOnScreen(s).includes(tabKey(ref))
              ? showChat(s, ref)
              : replaceTab(s, key, ref),
          { replace, isQuiet: replace },
        );
      },
      /** Shows another chat in the panel, or goes to it where it is on screen in a tab. */
      showChatInPanel: (ref: TabRef, replace = false) => {
        change((s) => pickForPanel(s, ref), { replace, isQuiet: replace });
      },
      /**
       * Shows a chat. While reading, one about a highlight also turns the reader to its page.
       */
      openChat: (thread: Pick<Thread, 'id' | 'scope' | 'resourceId' | 'pageNum'>) => {
        const ref = { kind: 'chat' as const, id: thread.id };
        const { resourceId, pageNum } = thread;
        change((s) => {
          const focused = focusedTab(s);
          const shown = showChat(s, ref);
          // From a page of the project it comes up beside that, which stays.
          const isReading = focused && focused.kind !== 'page' && chatInFront(s) === null;
          if (thread.scope !== 'anchor' || !resourceId || !isReading) return shown;
          const file = { kind: 'pdf' as const, id: resourceId };
          const page = pageNum ?? findTab(s, tabKey(file))?.tab.page;
          return openTab(shown, file, { preview: true, ...(page ? { page } : {}) });
        });
      },
      /** Shows a chat that nobody clicked on, such as one that has just begun. */
      bringChat: (ref: TabRef, replace = false) =>
        projectId
          ? showTabs(router, projectId, (s) => bringChat(s, ref), { replace, isQuiet: true })
          : Promise.resolve(),
      /** They clicked or typed in a chat, so that is the one in use. */
      workInChat: (ref: TabRef) => update((s) => workInChat(s, ref)),
      newChat: () => open(DRAFT_CHAT),
      /** Takes a chat out of its tab and into the panel, beside what was read last. */
      dockChat: (ref: TabRef) => change((s) => dockChat(s, ref)),
      /** Ctrl+Shift+T: opens the most recently closed tab that is not open again already. */
      reopenClosed: () => {
        if (!projectId) return;
        const stack = closedTabs.get(projectId) ?? [];
        let tab = stack.pop();
        while (tab && findTab(current(), tabKey(tab))) tab = stack.pop();
        if (!tab) return;
        update((s) => openTab(s, tab, { preview: false, ...(tab.page ? { page: tab.page } : {}) }));
        void navigate(tabLocation(tab));
      },
      goToFocused,
    };
  }, [navigate, router, queryClient, projectId]);
}

/** What is open in the project, with the panel. */
export function useTabsOnScreen(): ProjectTabs {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const threadId = useSearch({ from: '__root__', select: (s) => s.threadId });
  const draftThread = useSearch({ from: '__root__', select: (s) => s.draftThread });
  const tabs = useProjectTabs(projectId);
  return useMemo(
    () => withNamedChat(tabs, { threadId, draftThread }),
    [tabs, threadId, draftThread],
  );
}

/** The chat of the panel and the one in use, which is that or one in a tab. */
export function useChatPlacement() {
  const tabs = useTabsOnScreen();
  const actions = useTabActions();
  const inPanel = chatOfPanel(tabs);
  const inUse = chatInUse(tabs);
  const isInPanel = hasPanel(tabs) && tabKey(inUse) === tabKey(inPanel);

  return {
    inPanel,
    hasPanel: hasPanel(tabs),
    inUse,
    /** Something is open that a chat could go beside. */
    canDock: hasDocument(tabs),
    /** Ctrl+Shift+F: the whole page for the chat in use, and back beside what is read. */
    toggle: () => {
      if (isInPanel) actions.open(inUse, { keep: true });
      else actions.dockChat(inUse);
    },
  };
}

/** The id of a chat for what asks the server about it. A new one has none yet. */
export const threadIdOf = ({ id }: TabRef): string | undefined =>
  id === DRAFT_CHAT_ID ? undefined : id;

/** Whether a page of a file is before the learner right now. */
const isOnScreen = (tabs: ProjectTabs, ref: TabRef, page: number | undefined): boolean => {
  const pages = useReaderFocus.getState().onScreen[ref.id];
  if (!pages || !visibleTabKeys(tabs).includes(tabKey(ref))) return false;
  return page === undefined || (page >= pages.first && page <= pages.last);
};

/**
 * Opens what the learner asked the tutor to open, the way a click in the sidebar would.
 * Dropped when they have moved on to another project or Settings: nothing pulls them back.
 */
export function useTutorOpenRequests() {
  const router = useRouter();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const waiting = useWorkbenchStore((s) => s.openRequests);
  /** What the latest reply opened, so that its next item does not replace it. */
  const opened = useRef<{ turnId?: string; keys: Set<string>; drawing?: string }>({
    keys: new Set(),
  });

  useEffect(() => {
    if (waiting.length === 0) return;
    for (const request of workbenchStore.getState().takeOpenRequests()) {
      if (request.projectId !== projectId || !isTabPath(router.state.location.pathname)) continue;
      const { kind, id, page } = request.item;
      const ref: TabRef = { kind, id };
      const { turnId } = request;
      if (!turnId || opened.current.turnId !== turnId) opened.current = { turnId, keys: new Set() };
      const openedBefore = opened.current.keys;
      const before = tabsNow(router, request.projectId);
      // What the tutor points at by itself is for who has the page before them, and what it draws on
      // more pages than one does not take them along.
      const { drawing } = request.item;
      const first = opened.current.drawing;
      const isAnother = drawing !== undefined && first !== undefined && first !== request.insteadOf;
      if ((request.onlyIfShown || isAnother) && !isOnScreen(before, ref, page)) continue;
      if (drawing && !isAnother) opened.current.drawing = drawing;
      void showTabs(router, request.projectId, (tabs) =>
        openForTutor(tabs, ref, {
          chatId: request.threadId,
          beside: request.beside,
          openedBefore,
          ...(page ? { page } : {}),
        }),
      );
      openedBefore.add(tabKey(ref));
      useReaderFocus.getState().showItem(request.item, turnId);
    }
  }, [waiting, projectId, router]);
}

/**
 * Keeps tabs and URL in step. Any navigation that names something with a tab (sidebar, citation,
 * palette, finished study aid) opens it as a tab, in passing, or switches to it where it is open.
 * `threadId` names the chat of the panel. A URL naming nothing goes to the focused tab, and with
 * nothing open to the overview. A project that nobody has read in yet opens its first file, or the
 * chat it starts with.
 */
export function useTabsUrlSync() {
  const navigate = useNavigate();
  const router = useRouter();
  // Read path and search from one location: during a navigation the root match's search can
  // lag the pathname, and a new path with the old search would look like it names no tab.
  const href = useLocation({ select: (loc) => loc.href });
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { resources, isReady: resourcesReady } = useResourcesData(projectId);
  const { artifacts, isReady: artifactsReady } = useArtifactsData(projectId);
  const { items, isReady: itemsReady } = useOpenItemsData(projectId);
  const { notePages, isReady: notePagesReady } = useNotePagesData(projectId);
  const { threads, isReady: threadsReady } = useThreadsData(projectId);
  const update = useWorkbenchTabs((s) => s.update);
  const { goToFocused } = useTabActions();
  /** The address the tabs already follow. */
  const handled = useRef<string | null>(null);
  /** Going back or forward shows a tab where it is, also over a chat. */
  const isReturning = useRef(false);
  useEffect(
    () =>
      router.history.subscribe(({ action }) => {
        isReturning.current = action.type !== 'PUSH' && action.type !== 'REPLACE';
      }),
    [router],
  );
  // A string, not the list: an empty list is a new array on every render while loading.
  const firstResourceId = resources[0]?.id;
  const isUnread = resources.every((resource) => resource.lastViewedAt === null);

  // Close tabs whose item was deleted, or whose plugin was turned off. Runs when the lists change,
  // not when tabs open, so an item opened right after it was made is never closed before the list
  // catches up.
  useEffect(() => {
    if (
      !projectId ||
      !resourcesReady ||
      !artifactsReady ||
      !itemsReady ||
      !notePagesReady ||
      !threadsReady
    )
      return;
    if (!getProjectTabs(projectId)) return;
    const ids = {
      pdf: new Set(resources.map((r) => r.id)),
      artifact: new Set(artifacts.map((a) => a.id)),
      plugin_item: new Set(items.map((item) => item.id)),
      note: new Set(notePages.map((n) => n.id)),
      chat: new Set(threads.map((t) => t.id)),
      page: new Set<string>(OVERVIEW_SECTIONS),
    };
    const exists = (ref: TabRef) =>
      ref.kind === 'chat'
        ? ref.id === DRAFT_CHAT_ID || ids.chat.has(ref.id)
        : ids[ref.kind].has(ref.id);
    const before = getProjectTabs(projectId) ?? emptyProjectTabs();
    update(projectId, (s) => pruneTabs(s, exists));
    // Deleted from another window while it was in front here: the next tab takes its place.
    const { pathname, search } = router.state.location;
    const inFront = isTabPath(pathname)
      ? tabRefFromLocation(pathname, parseWorkbenchSearch(search))
      : null;
    if (inFront && findTab(before, tabKey(inFront)) && !exists(inFront)) goToFocused(true);
  }, [
    projectId,
    resourcesReady,
    artifactsReady,
    itemsReady,
    notePagesReady,
    threadsReady,
    resources,
    artifacts,
    items,
    notePages,
    threads,
    update,
    router,
    goToFocused,
  ]);

  useEffect(() => {
    const { pathname } = router.state.location;
    const search = parseWorkbenchSearch(router.state.location.search);
    if (!projectId || search.projectId !== projectId || !isTabPath(pathname)) {
      handled.current = null;
      return;
    }
    const isHandled = handled.current === href;
    handled.current = href;
    const target = tabRefFromLocation(pathname, search);

    if (target) {
      // Once per address, or a tab closed because its file was deleted would open again.
      if (isHandled) return;
      const options = { preview: true, ...(target.kind === 'pdf' ? { page: search.page } : {}) };
      const chat = chatRefFromSearch(search);
      useRecentlyOpened.getState().opened(projectId, tabKey(target));
      update(projectId, (before) => {
        const s = chat ? { ...before, panelChat: chat.id } : before;
        const isInPlace = isReturning.current && findTab(s, tabKey(target)) !== null;
        return isInPlace ? revealTab(s, target, options) : openTab(s, target, options);
      });
      return;
    }

    // A project that is opened with a new chat has that where its last one was.
    const named = chatRefFromSearch(search);
    if (named && getProjectTabs(projectId)) {
      update(projectId, (s) => (chatOfPanel(s).id === named.id ? s : bringChat(s, named)));
    }
    const state = getProjectTabs(projectId);
    const focused = state ? focusedTab(state) : null;
    if (focused) {
      void navigate({ ...tabLocation(focused), replace: true });
      return;
    }
    if (!resourcesReady) return;
    if (!state && isUnread) {
      const first = firstResourceId ? ({ kind: 'pdf', id: firstResourceId } as const) : named;
      if (first) {
        void navigate({ ...tabLocation(first), replace: true });
        return;
      }
    }
    void navigate({ ...tabLocation(OVERVIEW_TAB), replace: true });
  }, [href, projectId, router, resourcesReady, isUnread, firstResourceId, update, navigate]);
}
