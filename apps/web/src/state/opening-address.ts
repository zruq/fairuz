import type { Resource, Thread } from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { chatRefFromSearch, tabLocation, tabRefFromLocation } from '../lib/tab-location.ts';
import {
  isTabPath,
  parseWorkbenchSearch,
  type TabPath,
  type WorkbenchSearch,
  type WorkbenchSearchInput,
} from '../lib/workbench-search.ts';
import { chatToOpen } from './load-project.ts';
import { queryKeys } from './query-keys.ts';
import {
  bringChat,
  chatInFront,
  chatOfPanel,
  DRAFT_CHAT_ID,
  emptyProjectTabs,
  focusedTab,
  getProjectTabs,
  openTab,
  OVERVIEW_TAB,
  type ProjectTabs,
  type TabRef,
  useWorkbenchTabs,
  type WorkbenchTab,
} from './workbench-tabs.ts';

type NamedChat = Pick<WorkbenchSearch, 'threadId' | 'draftThread'>;

/**
 * What an address leads to that names no tab, and the tabs with it: the one in focus, else the
 * overview. A project that nobody has read in yet has its first file, or the chat it starts with. Null
 * while its files are not known and it takes them to say.
 */
export function openingTab(
  projectId: string,
  search: NamedChat,
  files: readonly Resource[] | undefined,
): { tabs: ProjectTabs; front: TabRef & Pick<WorkbenchTab, 'page'> } | null {
  const named = chatRefFromSearch(search);
  const before = getProjectTabs(projectId);
  if (before) {
    // A project that is opened with a new chat has that where its last one was.
    const isThere = !named || chatOfPanel(before).id === named.id;
    const tabs = isThere ? before : bringChat(before, named);
    const focused = focusedTab(tabs);
    if (focused) return { tabs, front: focused };
    return files ? { tabs, front: OVERVIEW_TAB } : null;
  }
  if (!files) return null;
  const isUnread = files.every((file) => file.lastViewedAt === null);
  const first = files[0] ? { kind: 'pdf' as const, id: files[0].id } : named;
  return { tabs: emptyProjectTabs(), front: (isUnread && first) || OVERVIEW_TAB };
}

/** The tabs with the one that an address names in front, and its chat in the panel. */
export function withNamedTab(
  tabs: ProjectTabs,
  target: TabRef,
  search: NamedChat & Pick<WorkbenchSearch, 'page'>,
  show: typeof openTab = openTab,
): ProjectTabs {
  const chat = chatRefFromSearch(search);
  const state = chat && chat.id !== tabs.panelChat ? { ...tabs, panelChat: chat.id } : tabs;
  return show(state, target, {
    preview: true,
    ...(target.kind === 'pdf' ? { page: search.page } : {}),
  });
}

/** The chat that the address of a project is to name: the one it does, if there is one like that. */
export function chatToName(
  projectId: string,
  threads: readonly Thread[],
  { threadId, draftThread }: NamedChat,
): NamedChat {
  if (draftThread && threadId === undefined) return { threadId, draftThread };
  const chat = chatToOpen(projectId, threads, threadId);
  if (chat !== undefined) return { threadId: chat, draftThread: false };
  const tabs = getProjectTabs(projectId);
  const isNew = tabs !== undefined && chatInFront(tabs)?.tab.id === DRAFT_CHAT_ID;
  return { threadId: undefined, draftThread: draftThread || isNew };
}

/**
 * Where a project really opens, when its address leaves out the tab or the chat. The router goes there
 * before anything is drawn: each address that comes after that has the whole window drawn once more.
 * Null when it is there already, or while the project is not loaded. Then `useTabsUrlSync` finds the tab.
 */
export function openingAddress(
  queryClient: QueryClient,
  { pathname, search: raw }: { pathname: string; search: Record<string, unknown> },
): { to: TabPath; search: () => WorkbenchSearchInput } | null {
  if (!isTabPath(pathname)) return null;
  const search = parseWorkbenchSearch(raw);
  const { projectId } = search;
  const target = tabRefFromLocation(pathname, search);
  if (!projectId || (target && chatRefFromSearch(search))) return null;
  const threads = queryClient.getQueryData<Thread[]>(queryKeys.threads(projectId));
  const files = queryClient.getQueryData<Resource[]>(queryKeys.resources(projectId));
  if (!threads || !files) return null;

  const chat = chatToName(projectId, threads, search);
  // Without a chat to name, it is there already.
  if (target && !chatRefFromSearch(chat)) return null;
  const opening = target
    ? {
        tabs: getProjectTabs(projectId) ?? emptyProjectTabs(),
        front: { ...target, page: search.page },
      }
    : openingTab(projectId, search, files);
  if (!opening) return null;
  const location = tabLocation(opening.front);
  const next = parseWorkbenchSearch(location.search({ ...search, ...chat }));
  // In front from the start, or the page would be empty until the tabs follow the address.
  useWorkbenchTabs
    .getState()
    .update(projectId, () => withNamedTab(opening.tabs, opening.front, next));
  return { to: location.to, search: () => next };
}
