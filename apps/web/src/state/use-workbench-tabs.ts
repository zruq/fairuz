import type { MentionRef, Thread } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useMemo, useRef } from 'react';
import {
  chatRefFromSearch,
  sideChatSearch,
  tabLocation,
  tabRefFromLocation,
} from '../lib/tab-location.ts';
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
import { newChatKey, useWorkbenchStore, workbenchStore } from './workbench-store.ts';
import {
  bringChat,
  chatInFront,
  DRAFT_CHAT_ID,
  closeOtherTabs,
  closeTab,
  dockChat,
  emptyProjectTabs,
  findTab,
  focusedTab,
  followChat,
  getProjectTabs,
  hasDocument,
  isOnlyOverview,
  keepTab,
  moveTab,
  openBeside as besideTab,
  openForTutor,
  openTab,
  otherGroup,
  OVERVIEW_TAB,
  type ProjectTabs,
  pruneTabs,
  relativeTab,
  replaceTab,
  revealTab,
  setTabPage,
  type TabRef,
  tabKey,
  useProjectTabs,
  useWorkbenchTabs,
  visibleTabKeys,
  type WorkbenchTab,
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
    const current = () => (projectId ? getProjectTabs(projectId) : undefined) ?? emptyProjectTabs();
    /** The chat at hand: in front, or beside what is read. */
    const chatAtHand = () =>
      chatRefFromSearch(parseWorkbenchSearch(router.state.location.search)) ?? DRAFT_CHAT;

    /** Changes the tabs. The chat at hand from then on, for the address. */
    const change = (fn: (state: ProjectTabs) => ProjectTabs): TabRef => {
      const before = current();
      const { tabs, atHand } = followChat(before, fn(before), chatAtHand());
      update(() => tabs);
      return atHand;
    };
    /** Goes to a tab. A chat's own tab is the chat at hand, whatever `atHand` says. */
    const goTo = (tab: Parameters<typeof tabLocation>[0], atHand?: TabRef, replace = false) => {
      const location = tabLocation(tab);
      const side = atHand ? sideChatSearch(atHand) : {};
      void navigate({
        to: location.to,
        search: (prev) => location.search({ ...prev, ...side }),
        replace,
      });
    };

    /**
     * Shows the focused tab, or the overview when none is open (`useTabsUrlSync`).
     * `sideChat` also puts that chat beside the reader in the same navigation.
     */
    const goToFocused = (replace = false, sideChat?: TabRef) => {
      const tab = focusedTab(current());
      if (tab) {
        goTo(tab, sideChat, replace);
        return;
      }
      const side = sideChat ? sideChatSearch(sideChat) : {};
      void navigate({
        to: TAB_PATHS.pdf,
        search: (prev) => ({ ...prev, resourceId: undefined, page: 1, ...side }),
        replace,
      });
    };

    /** Shows a chat: in the place of the one in front, or beside what is read. */
    const showChat = (ref: TabRef) => {
      const tabs = current();
      if (chatInFront(tabs) || !focusedTab(tabs)) {
        update((s) => openTab(s, ref, { preview: Boolean(focusedTab(s)) }));
        void navigate(tabLocation(ref));
      } else goToFocused(false, ref);
    };

    /** Does something with a tab, which comes to the front. A chat is the one at hand then. */
    const changeTab = (key: string, fn: (state: ProjectTabs) => ProjectTabs) => {
      const isChat = findTab(current(), key)?.tab.kind === 'chat';
      const atHand = isChat ? undefined : change(fn);
      if (isChat) update(fn);
      const found = findTab(current(), key);
      if (found) goTo(found.tab, atHand);
    };
    const select = (tab: WorkbenchTab) =>
      changeTab(tabKey(tab), (s) => revealTab(s, tab, { preview: true }));

    /**
     * Opens or switches to a tab, beside a chat that is in front. `keep` opens it as a lasting tab
     * rather than in passing; a PDF reopens at its last page unless `page` is given. `startAt` is for
     * one that has no tab.
     */
    const open = (
      ref: TabRef,
      options: { keep?: boolean; page?: number; startAt?: number; group?: number } = {},
    ) => {
      if (!projectId) return;
      const existing = findTab(current(), tabKey(ref))?.tab;
      const page =
        ref.kind === 'pdf' ? (options.page ?? existing?.page ?? options.startAt) : undefined;
      const { group } = options;
      if (ref.kind === 'chat' && !options.keep && group === undefined) {
        showChat(ref);
        return;
      }
      if (options.keep || group !== undefined) {
        const shown = { preview: !options.keep, ...(page !== undefined ? { page } : {}) };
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
        const atHand = change((s) => besideTab(s, ref, tabKey(other), { preview: true, page }));
        const found = findTab(current(), tabKey(ref));
        if (found) goTo(found.tab, atHand);
      },
      /** Opens something next to what is on screen, or shows it on its own side. */
      openToSide: (ref: TabRef, startAt?: number) => {
        const inUse = focusedTab(current());
        const page = findTab(current(), tabKey(ref))?.tab.page ?? startAt;
        const atHand = change((s) =>
          inUse && tabKey(inUse) !== tabKey(ref)
            ? besideTab(s, ref, tabKey(inUse), { preview: true, page })
            : // It is what is on screen.
              moveTab(s, tabKey(ref), otherGroup(s.focused)),
        );
        goToFocused(false, atHand);
      },
      /** Opens something with a new chat, to ask about it. */
      askAbout: (ref: TabRef, startAt?: number) => {
        const page = findTab(current(), tabKey(ref))?.tab.page ?? startAt;
        goTo({ ...ref, ...(page ? { page } : {}) }, DRAFT_CHAT);
      },
      /** Opens an item that is named in a note, where it still is one. */
      openMention: ({ kind, id }: MentionRef) => {
        if (kind !== 'chat') {
          open({ kind, id });
          return;
        }
        const threads = queryClient.getQueryData<Thread[]>(queryKeys.threads(projectId ?? ''));
        if (threads?.some((thread) => thread.id === id)) showChat({ kind, id });
        else workbenchStore.getState().setGlobalError(i18n._(ITEM_MISSING_LABELS.chat));
      },
      /** Brings a tab forward where it is, also over a chat: its own tab was picked. */
      select,
      close: (key: string, options?: { forget?: boolean }) => {
        const before = current();
        if (key === tabKey(OVERVIEW_TAB) && isOnlyOverview(before)) return;
        const wasFocused = focusedTab(before);
        const closing = findTab(before, key)?.tab;
        if (projectId) {
          if (options?.forget) forgetClosed(projectId, key);
          else if (closing) rememberClosed(projectId, closing);
        }
        const atHand = change((s) => closeTab(s, key));
        if (!focusedTab(current())) {
          goTo(OVERVIEW_TAB, atHand);
        } else if (wasFocused && tabKey(wasFocused) === key) {
          goToFocused(false, atHand);
        } else if (tabKey(atHand) !== tabKey(chatAtHand())) {
          void navigate({
            to: '.',
            search: (prev) => ({ ...prev, ...sideChatSearch(atHand) }),
            replace: true,
          });
        }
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
       * first message, or one picked in that tab. A chat open in another tab is switched to.
       */
      showChatInTab: (key: string, ref: TabRef, replace = false) => {
        if (findTab(current(), tabKey(ref))) {
          void navigate(tabLocation(ref));
          return;
        }
        const wasFocused = focusedTab(current());
        update((s) => replaceTab(s, key, ref));
        if (wasFocused && tabKey(wasFocused) === key) {
          void navigate({ ...tabLocation(ref), replace });
        } else if (tabKey(chatAtHand()) === key) {
          void navigate({
            to: '.',
            search: (prev) => ({ ...prev, ...sideChatSearch(ref) }),
            replace: true,
          });
        }
      },
      /**
       * Shows a chat. While reading, one about a highlight also turns the reader to its page.
       */
      openChat: (thread: Pick<Thread, 'id' | 'scope' | 'resourceId' | 'pageNum'>) => {
        const ref = { kind: 'chat' as const, id: thread.id };
        const { resourceId, pageNum } = thread;
        const tabs = current();
        const focused = focusedTab(tabs);
        // From a page of the project it comes up beside that, which stays.
        const isReading = focused && focused.kind !== 'page' && chatInFront(tabs) === null;
        if (thread.scope !== 'anchor' || !resourceId || !isReading) {
          showChat(ref);
          return;
        }
        void navigate({
          to: TAB_PATHS.pdf,
          search: (prev) => ({
            ...prev,
            ...sideChatSearch(ref),
            resourceId,
            page: pageNum ?? prev.page,
          }),
        });
      },
      newChat: () => showChat(DRAFT_CHAT),
      /** Takes a chat out of its tab, to go beside what was read last. */
      dockChat: (ref: TabRef) => {
        update((s) => dockChat(s, ref));
        goToFocused(false, ref);
      },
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

/** The chat at hand, and whether it is in front in a tab instead of beside what is read. */
export function useChatPlacement() {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const threadId = useSearch({ from: '__root__', select: (s) => s.threadId });
  const draftThread = useSearch({ from: '__root__', select: (s) => s.draftThread });
  const tabs = useProjectTabs(projectId);
  const actions = useTabActions();
  // With no chat chosen yet, it is a new one.
  const chat = chatRefFromSearch({ threadId, draftThread }) ?? DRAFT_CHAT;
  const front = chatInFront(tabs);

  return {
    chat,
    /** Its message box. */
    chatKey: chat.id === DRAFT_CHAT_ID ? newChatKey(projectId) : chat.id,
    inTab: front !== null,
    /** Something is open that it could go beside. */
    canDock: hasDocument(tabs),
    /** Ctrl+Shift+F: the whole page for the chat, and back beside what is read. */
    toggle: () => {
      if (!front) actions.open(chat, { keep: true });
      else if (hasDocument(tabs)) actions.dockChat(front.tab);
    },
  };
}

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
  const navigate = useNavigate();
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
      const search = parseWorkbenchSearch(router.state.location.search);
      const chat = chatRefFromSearch(search) ?? DRAFT_CHAT;
      const before = getProjectTabs(request.projectId) ?? emptyProjectTabs();
      // What the tutor points at by itself is for who has the page before them, and what it draws on
      // more pages than one does not take them along.
      const { drawing } = request.item;
      const first = opened.current.drawing;
      const isAnother = drawing !== undefined && first !== undefined && first !== request.insteadOf;
      if ((request.onlyIfShown || isAnother) && !isOnScreen(before, ref, page)) continue;
      if (drawing && !isAnother) opened.current.drawing = drawing;
      const isBeside = focusedTab(before) !== null && chatInFront(before) === null;
      const after = openForTutor(before, ref, {
        chatId: request.threadId,
        beside: request.beside,
        openedBefore,
        ...(isBeside ? { docked: chat } : {}),
        ...(page ? { page } : {}),
      });
      const { tabs, atHand } = followChat(before, after, chat);
      useWorkbenchTabs.getState().update(request.projectId, () => tabs);
      openedBefore.add(tabKey(ref));
      useReaderFocus.getState().showItem(request.item, turnId);
      const shown = findTab(tabs, tabKey(ref))?.tab;
      // A chat that is beside what is read already has no tab to go to.
      if (!shown) continue;
      const location = tabLocation(shown);
      void navigate({
        to: location.to,
        search: (prev) => location.search({ ...prev, ...sideChatSearch(atHand) }),
      });
    }
  }, [waiting, projectId, router, navigate]);
}

/**
 * Keeps tabs and URL in step. Any navigation that names something with a tab (sidebar, citation,
 * palette, finished study aid) opens it as a tab, in passing, or switches to it where it is open.
 * `threadId` names the chat at hand: when it is not the one in front, it takes that place. A
 * URL naming nothing goes to the focused tab, and with nothing open to the overview. A project
 * that nobody has read in yet opens its first file, or the chat it starts with.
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
      update(projectId, (s) => {
        const isInPlace = isReturning.current && findTab(s, tabKey(target)) !== null;
        const shown = isInPlace ? revealTab(s, target, options) : openTab(s, target, options);
        return chat ? bringChat(shown, chat) : shown;
      });
      const shown = visibleTabKeys(getProjectTabs(projectId) ?? emptyProjectTabs());
      // Another chat took the place of the one the address names.
      if (target.kind === 'chat' && chat && !shown.includes(tabKey(target))) {
        void navigate({ ...tabLocation(chat), replace: true });
      }
      return;
    }

    // A project that is opened with a new chat has that where its last one was.
    const named = chatRefFromSearch(search);
    if (named && getProjectTabs(projectId)) update(projectId, (s) => bringChat(s, named));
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
