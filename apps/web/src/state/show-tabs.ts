import type { RegisteredRouter } from '@tanstack/react-router';
import { chatRefFromSearch, sideChatSearch, tabLocation } from '../lib/tab-location.ts';
import { isTabPath, parseWorkbenchSearch } from '../lib/workbench-search.ts';
import {
  emptyProjectTabs,
  focusedTab,
  getProjectTabs,
  OVERVIEW_TAB,
  type ProjectTabs,
  tabKey,
  useWorkbenchTabs,
} from './workbench-tabs.ts';

type Router = Pick<RegisteredRouter, 'navigate' | 'state'>;

/** With the chat that the address names, until one is known for the panel. */
export function withNamedChat(
  tabs: ProjectTabs,
  search: Parameters<typeof chatRefFromSearch>[0],
): ProjectTabs {
  if (tabs.panelChat !== null) return tabs;
  const named = chatRefFromSearch(search);
  return named ? { ...tabs, panelChat: named.id } : tabs;
}

/** What is open in a project now, for a change to it. */
export function tabsNow(router: Router, projectId: string | undefined): ProjectTabs {
  const tabs = (projectId ? getProjectTabs(projectId) : undefined) ?? emptyProjectTabs();
  const search = parseWorkbenchSearch(router.state.location.search);
  return search.projectId === projectId ? withNamedChat(tabs, search) : tabs;
}

export interface ShowOptions {
  replace?: boolean;
  /** Nobody clicked: it takes them out of no other page, such as Settings. */
  isQuiet?: boolean;
}

/**
 * Changes what is open in a project and goes there: the address names the tab in focus and the chat of
 * the panel. Whatever brings up a chat comes through here.
 */
export async function showTabs(
  router: Router,
  projectId: string,
  change: (tabs: ProjectTabs) => ProjectTabs,
  { replace = false, isQuiet = false }: ShowOptions = {},
): Promise<void> {
  const before = tabsNow(router, projectId);
  const tabs = change(before);
  useWorkbenchTabs.getState().update(projectId, () => tabs);

  const { pathname, search } = router.state.location;
  const isOpen = search.projectId === projectId;
  const isHere = isOpen && isTabPath(pathname);
  const front = focusedTab(tabs);
  const wasInFront = focusedTab(before);
  const isSameTab =
    front !== null &&
    wasInFront !== null &&
    tabKey(front) === tabKey(wasInFront) &&
    front.page === wasInFront.page;
  if (isHere && isSameTab && tabs.panelChat === before.panelChat) return;

  const chat = tabs.panelChat === null ? {} : sideChatSearch({ kind: 'chat', id: tabs.panelChat });
  if (isOpen && ((isHere && isSameTab) || (isQuiet && !isHere))) {
    await router.navigate({
      to: '.',
      search: (prev) => ({ ...prev, ...chat }),
      // Settings can be open, whose page is in the hash, and the way back out of it in the state.
      hash: true,
      state: true,
      replace,
    });
    return;
  }
  const location = tabLocation(front ?? OVERVIEW_TAB);
  await router.navigate({
    to: location.to,
    // The tabs of another project have nothing to do with what is open now.
    search: (prev) => ({
      ...location.search(isOpen ? prev : { projectId }),
      ...chat,
    }),
    replace,
  });
}
