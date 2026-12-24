import {
  DRAFT_CHAT_ID,
  OVERVIEW_TAB,
  type TabRef,
  type WorkbenchTab,
} from '../state/workbench-tabs.ts';
import {
  OVERVIEW_SECTIONS,
  type OverviewSection,
  TAB_PATHS,
  type TabPath,
  type WorkbenchSearch,
  type WorkbenchSearchInput,
} from './workbench-search.ts';

/** The page of the project that a tab shows. Left out of the address for the overview. */
const sectionOf = ({ id }: TabRef): OverviewSection | undefined =>
  OVERVIEW_SECTIONS.find((section) => section === id && section !== OVERVIEW_TAB.id);

/** The tab a URL names, if any: `/` + resourceId, `/artifact` + artifactId, and so on. */
export function tabRefFromLocation(pathname: string, search: WorkbenchSearch): TabRef | null {
  switch (pathname) {
    case TAB_PATHS.pdf:
      return search.resourceId ? { kind: 'pdf', id: search.resourceId } : null;
    case TAB_PATHS.artifact:
      return search.artifactId ? { kind: 'artifact', id: search.artifactId } : null;
    case TAB_PATHS.plugin_item:
      return search.itemId ? { kind: 'plugin_item', id: search.itemId } : null;
    case TAB_PATHS.note:
      return search.notePageId ? { kind: 'note', id: search.notePageId } : null;
    case TAB_PATHS.chat:
      return search.chatTab ? { kind: 'chat', id: search.chatTab } : null;
    case TAB_PATHS.page:
      return { kind: 'page', id: search.section ?? OVERVIEW_TAB.id };
    default:
      return null;
  }
}

/** The chat at hand (`threadId`, or a new chat), if the URL names one. */
export function chatRefFromSearch(
  search: Pick<WorkbenchSearch, 'threadId' | 'draftThread'>,
): TabRef | null {
  if (search.threadId) return { kind: 'chat', id: search.threadId };
  if (search.draftThread) return { kind: 'chat', id: DRAFT_CHAT_ID };
  return null;
}

/** Search that puts a chat at hand: beside the reader, or in front where a chat is. */
export function sideChatSearch(
  ref: TabRef,
): Pick<WorkbenchSearchInput, 'threadId' | 'draftThread'> {
  return ref.id === DRAFT_CHAT_ID
    ? { threadId: undefined, draftThread: true }
    : { threadId: ref.id, draftThread: false };
}

/**
 * Where to navigate to bring a tab forward. Other ids stay in the search, so the URL keeps the
 * last PDF a page-only citation jumps in. A chat brought forward is the chat at hand from then on,
 * also once something covers it.
 */
export function tabLocation(tab: TabRef & Pick<WorkbenchTab, 'page'>): {
  to: TabPath;
  search: (prev: WorkbenchSearchInput) => WorkbenchSearchInput;
} {
  switch (tab.kind) {
    case 'pdf':
      return {
        to: TAB_PATHS.pdf,
        search: (prev) => ({ ...prev, resourceId: tab.id, page: tab.page ?? 1 }),
      };
    case 'artifact':
      return { to: TAB_PATHS.artifact, search: (prev) => ({ ...prev, artifactId: tab.id }) };
    case 'plugin_item':
      return { to: TAB_PATHS.plugin_item, search: (prev) => ({ ...prev, itemId: tab.id }) };
    case 'note':
      return { to: TAB_PATHS.note, search: (prev) => ({ ...prev, notePageId: tab.id }) };
    case 'page':
      return { to: TAB_PATHS.page, search: (prev) => ({ ...prev, section: sectionOf(tab) }) };
    case 'chat':
      return {
        to: TAB_PATHS.chat,
        search: (prev) => ({ ...prev, chatTab: tab.id, ...sideChatSearch(tab) }),
      };
  }
}
