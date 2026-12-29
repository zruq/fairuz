import { z } from 'zod';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * Center Stage tabs: one tab per open PDF, note, saved item, item of a plugin or chat, in one
 * group or two side by side, and the panel beside them, which has a chat of its own. What is open is
 * window layout, not study data, so it stays in the renderer's localStorage, per project. The URL names
 * the focused tab and the chat of the panel (see `use-workbench-tabs.ts`); this module holds what is
 * open and in what order.
 */

export const TAB_KINDS = ['pdf', 'artifact', 'plugin_item', 'note', 'chat', 'page'] as const;
export type TabKind = (typeof TAB_KINDS)[number];

/** Stands in for a thread id while a new chat has no messages yet. */
export const DRAFT_CHAT_ID = 'draft';

export interface TabRef {
  kind: TabKind;
  /**
   * Resource, artifact, note, item or thread id (`DRAFT_CHAT_ID` for an unsaved chat), or for a page
   * of the project which one it is (`OVERVIEW_SECTIONS`).
   */
  id: string;
}

export interface WorkbenchTab extends TabRef {
  /** Opened in passing: the next item opened in passing replaces it, until it is kept. */
  preview: boolean;
  /** Last page shown, for PDFs. */
  page?: number;
}

export interface TabGroup {
  tabs: WorkbenchTab[];
  activeKey: string | null;
}

export interface ProjectTabs {
  /** One group, or two side by side. A second group is never left empty. */
  groups: TabGroup[];
  focused: number;
  /** The last PDF or saved item brought forward: what the tutor sees from a chat tab. */
  lastDocKey: string | null;
  /**
   * The chat in the panel beside the tabs, by its id. No tab changes it, and it stays the same while
   * the panel is away (`hasPanel`). Null until one was chosen.
   */
  panelChat: string | null;
  /** With a chat in a tab as well: they clicked last in the one in the panel (`chatInUse`). */
  isPanelInUse: boolean;
}

export const MAX_GROUPS = 2;

/** All there is in the project. It opens when nothing else is open. */
export const OVERVIEW_TAB = { kind: 'page', id: 'overview' } as const satisfies TabRef;

export function tabKey(ref: TabRef): string {
  return `${ref.kind}:${ref.id}`;
}

export function emptyProjectTabs(): ProjectTabs {
  return {
    groups: [{ tabs: [], activeKey: null }],
    focused: 0,
    lastDocKey: null,
    panelChat: null,
    isPanelInUse: true,
  };
}

export function activeTab(group: TabGroup | undefined): WorkbenchTab | null {
  if (!group || group.activeKey === null) return null;
  return group.tabs.find((t) => tabKey(t) === group.activeKey) ?? null;
}

export function focusedTab(state: ProjectTabs): WorkbenchTab | null {
  return activeTab(state.groups[state.focused]);
}

export function findTab(
  state: ProjectTabs,
  key: string,
): { group: number; index: number; tab: WorkbenchTab } | null {
  for (let g = 0; g < state.groups.length; g++) {
    const group = state.groups[g];
    if (!group) continue;
    const index = group.tabs.findIndex((t) => tabKey(t) === key);
    const tab = group.tabs[index];
    if (tab) return { group: g, index, tab };
  }
  return null;
}

/** Keys of the tabs on screen: the active tab of each group. */
export function visibleTabKeys(state: ProjectTabs): string[] {
  return state.groups.flatMap((g) => (g.activeKey ? [g.activeKey] : []));
}

/** The chat that is on screen in a tab: the one in use, else the one next to it. */
export function chatInFront(state: ProjectTabs): { tab: WorkbenchTab; group: number } | null {
  const sides = [state.focused, ...state.groups.keys()];
  for (const group of sides) {
    const tab = activeTab(state.groups[group]);
    if (tab?.kind === 'chat') return { tab, group };
  }
  return null;
}

/** The chat of the panel, also while that is away. With none chosen yet, it is a new one. */
export function chatOfPanel(state: ProjectTabs): TabRef {
  const id = state.panelChat ?? chatInFront(state)?.tab.id ?? DRAFT_CHAT_ID;
  return { kind: 'chat', id };
}

/**
 * A chat is on screen once: the panel is away for as long as its own chat is in front in a tab, which
 * has the whole width then. Another chat in a tab leaves the panel as it is.
 */
export const hasPanel = (state: ProjectTabs): boolean =>
  !visibleTabKeys(state).includes(tabKey(chatOfPanel(state)));

/** All that is on screen, in front in a tab or in the panel. */
export const keysOnScreen = (state: ProjectTabs): string[] => [
  ...visibleTabKeys(state),
  ...(hasPanel(state) ? [tabKey(chatOfPanel(state))] : []),
];

/** The chat that gets what is added to a chat: of those on screen, the one they clicked in last. */
export function chatInUse(state: ProjectTabs): TabRef {
  const front = chatInFront(state);
  if (!front || (state.isPanelInUse && hasPanel(state))) return chatOfPanel(state);
  return { kind: 'chat', id: front.tab.id };
}

/** The ids of the chats on screen, the one in use first. */
export function chatsOnScreen(state: ProjectTabs): string[] {
  const inUse = chatInUse(state).id;
  const all = keysOnScreen(state).flatMap((key) => (key.startsWith('chat:') ? [key.slice(5)] : []));
  return all.toSorted((a, b) => Number(b === inUse) - Number(a === inUse));
}

/** Only with more than one on screen does it have to show which chat is in use. */
export const hasSeveralChats = (state: ProjectTabs): boolean => chatsOnScreen(state).length > 1;

/** The panel's own chat is in a tab that has all the room. Whatever covers it, the panel brings it back. */
const hasWholeWidth = (state: ProjectTabs): boolean =>
  state.groups.length === 1 && chatInFront(state) !== null && !hasPanel(state);

/**
 * Tabs whose content goes to the tutor as [Active View]: everything but chats and the pages of the
 * project, which only lead to things.
 */
export function isViewableTab(tab: TabRef): boolean {
  return tab.kind !== 'chat' && tab.kind !== 'page';
}

/** What a chat can stand beside. */
const isNoChat = (tab: TabRef): boolean => tab.kind !== 'chat';

/**
 * The document the tutor sees: the focused tab, unless it is a chat; then the one on screen beside
 * it; otherwise the last one brought forward.
 */
export function activeDocumentTab(state: ProjectTabs): WorkbenchTab | null {
  const shown = shownDocumentTab(state);
  if (shown) return shown;
  return state.lastDocKey ? (findTab(state, state.lastDocKey)?.tab ?? null) : null;
}

/** The document on screen, which a chat can cover: the focused one when there are two. */
export function shownDocumentTab(state: ProjectTabs): WorkbenchTab | null {
  const focused = focusedTab(state);
  if (focused && isViewableTab(focused)) return focused;
  return state.groups.map(activeTab).find((tab) => tab && isViewableTab(tab)) ?? null;
}

/** All that is on screen, side by side. */
export const tabsOnScreen = (state: ProjectTabs): WorkbenchTab[] =>
  state.groups.flatMap((group) => activeTab(group) ?? []);

/** Whether a file is the one being read. Of two side by side, that is the one in focus. */
export function isBeingRead(state: ProjectTabs, resourceId: string): boolean {
  const shown = shownDocumentTab(state);
  if (shown?.kind === 'pdf') return shown.id === resourceId;
  return state.groups.map(activeTab).some((tab) => tab?.kind === 'pdf' && tab.id === resourceId);
}

/** The PDF open next to that document, in the other tab group. */
export function pdfBeside(state: ProjectTabs, viewed: WorkbenchTab): WorkbenchTab | null {
  const others = state.groups.map(activeTab).filter((tab) => tab && tabKey(tab) !== tabKey(viewed));
  return others.find((tab) => tab?.kind === 'pdf') ?? null;
}

/** The overview alone: closing it would only bring it back. */
export const isOnlyOverview = ({ groups }: ProjectTabs): boolean => {
  const [only, ...others] = groups.flatMap(({ tabs }) => tabs);
  return others.length === 0 && only !== undefined && tabKey(only) === tabKey(OVERVIEW_TAB);
};

/** The other of two sides. */
export const otherGroup = (group: number): number => (group === 0 ? 1 : 0);

/**
 * Room for what opens beside the chat in `group`: the other side, or a new one before it. The book
 * is on the left of a chat, as it is while reading.
 */
function besideChat(state: ProjectTabs, group: number): { state: ProjectTabs; group: number } {
  if (state.groups.length > 1) return { state, group: otherGroup(group) };
  const empty: TabGroup = { tabs: [], activeKey: null };
  return {
    state: { ...state, groups: [empty, ...state.groups], focused: state.focused + 1 },
    group: 0,
  };
}

/** Brings a tab to a side, wherever it was. */
export function put(
  state: ProjectTabs,
  ref: TabRef,
  group: number,
  options: RevealOptions,
): ProjectTabs {
  const found = findTab(state, tabKey(ref));
  const moved = found && found.group !== group ? moveTab(state, tabKey(ref), group) : state;
  return revealTab(moved, ref, { ...options, group });
}

/**
 * Opens something on the other side from an item, so that the item stays in view, also when both
 * are on one side now.
 */
export function openBeside(
  state: ProjectTabs,
  ref: TabRef,
  itemKey: string,
  options: Omit<RevealOptions, 'group' | 'focus'>,
): ProjectTabs {
  const item = findTab(state, itemKey);
  if (!item) return openTab(state, ref, options);
  const shown = put(state, ref, otherGroup(item.group), options);
  // It is in front on its own side, wherever that is now.
  const still = findTab(shown, itemKey);
  return still ? { ...revealTab(shown, still.tab, { preview: true, focus: false }) } : shown;
}

/**
 * Opens something in a tab. A chat takes the place of the chat that is in front. Anything else opens
 * beside that chat and not over it, unless the panel brings the chat back.
 */
export function openTab(
  state: ProjectTabs,
  ref: TabRef,
  options: Omit<RevealOptions, 'group' | 'focus'>,
): ProjectTabs {
  const chat = chatInFront(state);
  if (!chat || visibleTabKeys(state).includes(tabKey(ref))) return revealTab(state, ref, options);
  if (ref.kind === 'chat') return takePlace(state, chat, ref, options);
  if (hasWholeWidth(state)) return revealTab(state, ref, options);
  const found = findTab(state, tabKey(ref));
  if (found && found.group !== chat.group) return revealTab(state, ref, options);
  const room = besideChat(state, chat.group);
  return put(room.state, ref, room.group, options);
}

/** A new chat in which nothing was said yet does not stay behind as a tab. */
function takePlace(
  state: ProjectTabs,
  chat: { tab: WorkbenchTab; group: number },
  ref: TabRef,
  options: RevealOptions,
): ProjectTabs {
  const next = put(state, ref, chat.group, options);
  return chat.tab.id === DRAFT_CHAT_ID ? closeTab(next, tabKey(chat.tab)) : next;
}

/** Marks which chat they are in, of one in a tab and one in the panel. */
export const workInChat = (state: ProjectTabs, ref: TabRef): ProjectTabs => {
  const isPanelInUse = hasPanel(state) && tabKey(ref) === tabKey(chatOfPanel(state));
  return isPanelInUse === state.isPanelInUse ? state : { ...state, isPanelInUse };
};

/** Another chat for the panel, or the tab where that one is on screen already. */
export function pickForPanel(state: ProjectTabs, ref: TabRef): ProjectTabs {
  const isInFront = visibleTabKeys(state).includes(tabKey(ref));
  const shown = isInFront
    ? revealTab(state, ref, { preview: true })
    : { ...state, panelChat: ref.id };
  return workInChat(shown, ref);
}

/**
 * Shows a chat where the one in use is, in the panel or in its tab. One that is on screen stays where
 * it is.
 */
export function showChat(state: ProjectTabs, ref: TabRef): ProjectTabs {
  const isThePanels = tabKey(chatInUse(state)) === tabKey(chatOfPanel(state));
  const isOnScreen = keysOnScreen(state).includes(tabKey(ref));
  // With nothing open there is nothing to be beside, and it gets a tab.
  if (focusedTab(state) && (isOnScreen || (isThePanels && hasPanel(state)))) {
    return pickForPanel(state, ref);
  }
  const shown = openTab(state, ref, { preview: Boolean(focusedTab(state)) });
  // With the whole width, the place of the chat is the one in the panel too.
  const panelChat = isThePanels ? ref.id : state.panelChat;
  return { ...shown, panelChat, isPanelInUse: false };
}

/** The same without a click of theirs: what they are working in stays in focus. */
export const bringChat = (state: ProjectTabs, ref: TabRef): ProjectTabs => ({
  ...showChat(state, ref),
  focused: state.focused,
});

/** Whether something is open that a chat could be beside. */
export function hasDocument(state: ProjectTabs): boolean {
  return state.groups.some((group) => group.tabs.some(isNoChat));
}

/**
 * Takes a chat out of its tab and into the panel, beside what was read last. Another chat that would
 * come up in its place goes behind that. Unchanged when only chats are open.
 */
export function dockChat(state: ProjectTabs, ref: TabRef): ProjectTabs {
  if (!hasDocument(state)) return state;
  const wasOnScreen = visibleTabKeys(state);
  let next: ProjectTabs = {
    ...closeTab(state, tabKey(ref)),
    panelChat: ref.id,
    isPanelInUse: true,
  };
  const comesUp = () =>
    next.groups.findIndex(({ activeKey }) => {
      const tab = activeKey ? findTab(next, activeKey)?.tab : undefined;
      return tab?.kind === 'chat' && !wasOnScreen.includes(tabKey(tab));
    });
  for (let group = comesUp(); group >= 0; group = comesUp()) {
    const tabs = next.groups[group]?.tabs ?? [];
    const documents = tabs.filter(isNoChat);
    const last = documents.find((tab) => tabKey(tab) === next.lastDocKey) ?? documents.at(-1);
    if (last) {
      next = revealTab(next, last, { preview: true });
      continue;
    }
    // Only chats on this side: they join the other one.
    const other = next.groups[otherGroup(group)];
    if (!other) return state;
    next = { ...next, groups: [{ ...other, tabs: [...other.tabs, ...tabs] }], focused: 0 };
  }
  return next;
}

/**
 * Opens an item the learner asked the tutor for, in passing: on the side in use, or on the
 * other one for `beside`, never over the chat they asked in, so the rest of the reply stays in view.
 * A tab that is already open is shown where it is, unless that would cover the asking chat, or
 * `beside` asks for it next to the tab in front: then it moves. `openedBefore` holds the tabs the
 * same reply opened: the item takes the place of none of them.
 *
 * A chat that has the whole width goes on in the panel. They stay in the chat they asked in.
 */
export function openForTutor(
  state: ProjectTabs,
  ref: TabRef,
  options: {
    chatId: string;
    beside: boolean;
    page?: number;
    openedBefore?: ReadonlySet<string>;
  },
): ProjectTabs {
  const key = tabKey(ref);
  const chatKey = tabKey({ kind: 'chat', id: options.chatId });
  if (hasPanel(state) && key === tabKey(chatOfPanel(state))) return state;
  const isUsed = (state.groups[state.focused]?.tabs.length ?? 0) > 0;
  const askingGroup = state.groups.findIndex((g) => g.activeKey === chatKey);
  const goesToPanel = askingGroup >= 0 && hasWholeWidth(state);
  let next = state;
  let group = options.beside && isUsed && !goesToPanel ? otherGroup(state.focused) : state.focused;
  if (!goesToPanel && askingGroup >= 0 && (askingGroup === group || state.groups.length === 1)) {
    ({ state: next, group } = besideChat(state, askingGroup));
  }
  const found = findTab(next, key);
  if (found) {
    const front = next.groups[found.group]?.activeKey;
    const moves = front === chatKey || (options.beside && found.group === next.focused);
    if (front !== key && moves && group !== found.group) next = moveTab(next, key, group);
  } else {
    const passing = next.groups[group]?.tabs.find((t) => t.preview);
    if (passing && options.openedBefore?.has(tabKey(passing))) {
      next = keepTab(next, tabKey(passing));
    }
  }
  const isPanelInUse = tabKey(chatInUse(state)) === tabKey(chatOfPanel(state));
  const shown = revealTab(next, ref, {
    preview: true,
    group,
    ...(options.page !== undefined ? { page: options.page } : {}),
  });
  return { ...shown, isPanelInUse };
}

function replaceGroup(state: ProjectTabs, index: number, group: TabGroup): ProjectTabs {
  return { ...state, groups: state.groups.map((g, i) => (i === index ? group : g)) };
}

/** Drops empty groups (keeping at least one) and keeps `focused` in range. */
function normalize(state: ProjectTabs): ProjectTabs {
  const kept = state.groups.filter((g) => g.tabs.length > 0);
  const groups = kept.length > 0 ? kept : [{ tabs: [], activeKey: null }];
  const focusedGroup = state.groups[state.focused];
  let focused = focusedGroup ? groups.indexOf(focusedGroup) : -1;
  if (focused < 0) focused = Math.min(state.focused, groups.length - 1);
  return { ...state, groups, focused: Math.max(0, focused) };
}

/** What follows from a tab that comes to the front, and into focus or not. */
function withInFront(state: ProjectTabs, ref: TabRef, focus: boolean): ProjectTabs {
  if (ref.kind === 'chat') return focus ? { ...state, isPanelInUse: false } : state;
  return isViewableTab(ref) ? { ...state, lastDocKey: tabKey(ref) } : state;
}

export interface RevealOptions {
  /** Open in passing (replaceable). An existing tab is never turned back into a preview. */
  preview: boolean;
  page?: number;
  /** Group to open a new tab in; defaults to the focused group. */
  group?: number;
  /** Bring the tab's group into focus (default true). */
  focus?: boolean;
}

/**
 * Shows a tab: switches to it where it is already open, or opens it. A new tab opened in
 * passing replaces the group's current passing tab. It goes in the side in use, over what is there:
 * `openTab` leaves a chat in view.
 */
export function revealTab(state: ProjectTabs, ref: TabRef, options: RevealOptions): ProjectTabs {
  const key = tabKey(ref);
  const focus = options.focus ?? true;
  const found = findTab(state, key);
  if (found) {
    const group = state.groups[found.group];
    if (!group) return state;
    const unchanged =
      group.activeKey === key &&
      (!focus || state.focused === found.group) &&
      (options.preview || !found.tab.preview) &&
      (options.page === undefined || options.page === found.tab.page) &&
      (!isViewableTab(ref) || state.lastDocKey === key);
    if (unchanged) return state;
    const tab: WorkbenchTab = {
      ...found.tab,
      preview: found.tab.preview && options.preview,
      ...(options.page !== undefined ? { page: options.page } : {}),
    };
    const next = replaceGroup(state, found.group, {
      tabs: group.tabs.map((t, i) => (i === found.index ? tab : t)),
      activeKey: key,
    });
    return withInFront({ ...next, focused: focus ? found.group : next.focused }, ref, focus);
  }

  const target = options.group ?? state.focused;
  const group = state.groups[target] ?? { tabs: [], activeKey: null };
  const tab: WorkbenchTab = {
    kind: ref.kind,
    id: ref.id,
    preview: options.preview,
    ...(options.page !== undefined ? { page: options.page } : {}),
  };
  const active = activeTab(group);
  const activeIndex = active ? group.tabs.indexOf(active) : -1;
  let tabs: WorkbenchTab[];
  const previewIndex = options.preview ? group.tabs.findIndex((t) => t.preview) : -1;
  if (previewIndex >= 0) {
    tabs = group.tabs.map((t, i) => (i === previewIndex ? tab : t));
  } else {
    tabs = [...group.tabs];
    tabs.splice(activeIndex >= 0 ? activeIndex + 1 : tabs.length, 0, tab);
  }
  const groups = state.groups.length > target ? state.groups : [...state.groups, group];
  const next = replaceGroup({ ...state, groups }, target, { tabs, activeKey: key });
  return withInFront({ ...next, focused: focus ? target : next.focused }, ref, focus);
}

/**
 * Puts another item in a tab's place, keeping its position: a new chat that got its first
 * message becomes that chat, or a chat tab switches to another chat. So it does in the panel, where
 * that has the same one. Unchanged when `ref` is already open elsewhere (switch to that tab instead).
 */
export function replaceTab(state: ProjectTabs, key: string, ref: TabRef): ProjectTabs {
  const found = findTab(state, key);
  const nextKey = tabKey(ref);
  if (!found || nextKey === key || findTab(state, nextKey)) return state;
  const group = state.groups[found.group];
  if (!group) return state;
  const tab: WorkbenchTab = { kind: ref.kind, id: ref.id, preview: found.tab.preview };
  const isThePanels = key === tabKey(chatOfPanel(state));
  const next = isThePanels ? { ...state, panelChat: ref.id } : state;
  return replaceGroup(next, found.group, {
    tabs: group.tabs.map((t, i) => (i === found.index ? tab : t)),
    activeKey: group.activeKey === key ? nextKey : group.activeKey,
  });
}

/**
 * Closes a tab. Its group switches to the tab on its right (or left); a second group left
 * empty goes away.
 */
export function closeTab(state: ProjectTabs, key: string): ProjectTabs {
  const found = findTab(state, key);
  if (!found) return state;
  const group = state.groups[found.group];
  if (!group) return state;
  const tabs = group.tabs.filter((_, i) => i !== found.index);
  let activeKey = group.activeKey;
  if (activeKey === key) {
    const neighbour = tabs[found.index] ?? tabs[found.index - 1];
    activeKey = neighbour ? tabKey(neighbour) : null;
  }
  const lastDocKey = state.lastDocKey === key ? null : state.lastDocKey;
  return normalize({ ...replaceGroup(state, found.group, { tabs, activeKey }), lastDocKey });
}

/** Closes every tab in the group except `key`. */
export function closeOtherTabs(state: ProjectTabs, key: string): ProjectTabs {
  const found = findTab(state, key);
  if (!found) return state;
  const others = (state.groups[found.group]?.tabs ?? []).filter((t) => tabKey(t) !== key);
  return others.reduce((acc, t) => closeTab(acc, tabKey(t)), state);
}

export function keepTab(state: ProjectTabs, key: string): ProjectTabs {
  const found = findTab(state, key);
  if (!found || !found.tab.preview) return state;
  const group = state.groups[found.group];
  if (!group) return state;
  return replaceGroup(state, found.group, {
    ...group,
    tabs: group.tabs.map((t, i) => (i === found.index ? { ...t, preview: false } : t)),
  });
}

export function setTabPage(state: ProjectTabs, key: string, page: number): ProjectTabs {
  const found = findTab(state, key);
  if (!found || found.tab.page === page) return state;
  const group = state.groups[found.group];
  if (!group) return state;
  return replaceGroup(state, found.group, {
    ...group,
    tabs: group.tabs.map((t, i) => (i === found.index ? { ...t, page } : t)),
  });
}

/**
 * Moves a tab into the other group (opening a second group if there is one only), placing it
 * before `beforeKey` or at the end, and focuses it. A group's only tab cannot open a second
 * group: the first would be left empty.
 */
export function moveTab(
  state: ProjectTabs,
  key: string,
  toGroup: number,
  beforeKey: string | null = null,
): ProjectTabs {
  const found = findTab(state, key);
  if (!found || toGroup < 0 || toGroup >= MAX_GROUPS || toGroup > state.groups.length) {
    return state;
  }
  const source = state.groups[found.group];
  if (!source) return state;
  if (toGroup === state.groups.length && source.tabs.length < 2) return state;

  const tab = { ...found.tab, preview: false };
  let next = state;
  if (found.group !== toGroup) {
    const remaining = source.tabs.filter((_, i) => i !== found.index);
    const neighbour = remaining[found.index] ?? remaining[found.index - 1];
    next = replaceGroup(next, found.group, {
      tabs: remaining,
      activeKey:
        source.activeKey === key ? (neighbour ? tabKey(neighbour) : null) : source.activeKey,
    });
  }
  const target =
    found.group === toGroup
      ? { ...source, tabs: source.tabs.filter((_, i) => i !== found.index) }
      : (next.groups[toGroup] ?? { tabs: [], activeKey: null });
  const tabs = [...target.tabs];
  const beforeIndex = beforeKey ? tabs.findIndex((t) => tabKey(t) === beforeKey) : -1;
  tabs.splice(beforeIndex >= 0 ? beforeIndex : tabs.length, 0, tab);
  const groups = next.groups.length > toGroup ? next.groups : [...next.groups, target];
  next = replaceGroup({ ...next, groups }, toGroup, { tabs, activeKey: key });
  // Only now drop an emptied source group, so `toGroup` still points at the right group.
  const moved = { ...next, focused: toGroup };
  const normalized = normalize(moved);
  return { ...normalized, focused: normalized.groups.indexOf(moved.groups[toGroup] as TabGroup) };
}

/** Closes tabs of what no longer exists. The panel has a new chat once its own is gone. */
export function pruneTabs(state: ProjectTabs, exists: (ref: TabRef) => boolean): ProjectTabs {
  let next = state;
  for (const group of state.groups) {
    for (const tab of group.tabs) {
      if (!exists(tab)) next = closeTab(next, tabKey(tab));
    }
  }
  const { panelChat } = next;
  const isGone = panelChat !== null && !exists({ kind: 'chat', id: panelChat });
  return isGone ? { ...next, panelChat: null } : next;
}

/** The tab `delta` steps from the focused one, across groups, wrapping around. */
export function relativeTab(state: ProjectTabs, delta: number): WorkbenchTab | null {
  const all = state.groups.flatMap((g) => g.tabs);
  if (all.length === 0) return null;
  const current = focusedTab(state);
  const index = current ? all.indexOf(current) : -1;
  return all[(index + delta + all.length * 2) % all.length] ?? null;
}

// ---------------------------------------------------------------------------------------------
// Store

const TabSchema = z.object({
  kind: z.enum(TAB_KINDS),
  id: z.string().min(1),
  preview: z.boolean().catch(false),
  page: z.number().int().min(1).optional().catch(undefined),
});

const ProjectTabsSchema = z.object({
  groups: z
    .array(z.object({ tabs: z.array(TabSchema), activeKey: z.string().nullable() }))
    .min(1)
    .max(MAX_GROUPS),
  focused: z.number().int().min(0),
  lastDocKey: z.string().nullable().catch(null),
  panelChat: z.string().nullable().catch(null),
  isPanelInUse: z.boolean().catch(true),
});

const PersistedTabsSchema = z.object({
  byProject: z.record(z.string(), ProjectTabsSchema.catch(emptyProjectTabs())).catch({}),
  splitFraction: z.number().min(0.2).max(0.8).nullable().catch(null),
});

/**
 * Until a chat was chosen for the panel, the one in front counts as that, and has to be before
 * something covers it. While the panel has the only chat on screen, they are in that one, also when
 * another comes up.
 */
function settled(state: ProjectTabs): ProjectTabs {
  const front = chatInFront(state);
  if (!front) return state.isPanelInUse ? state : { ...state, isPanelInUse: true };
  return state.panelChat === null ? { ...state, panelChat: front.tab.id } : state;
}

interface WorkbenchTabsState {
  /** Absent for a project never opened in this window, so its first PDF can open by itself. */
  byProject: Record<string, ProjectTabs>;
  /** Share of the center the first group takes when two are open; null until it was dragged. */
  splitFraction: number | null;
  update: (projectId: string, fn: (state: ProjectTabs) => ProjectTabs) => void;
  /** For a project that was deleted. */
  forget: (projectId: string) => void;
  setSplitFraction: (fraction: number) => void;
}

export const useWorkbenchTabs = create<WorkbenchTabsState>()(
  persist(
    (set) => ({
      byProject: {},
      splitFraction: null,
      update: (projectId, fn) =>
        set((s) => {
          const current = s.byProject[projectId] ?? emptyProjectTabs();
          const next = settled(fn(settled(current)));
          if (next === current && s.byProject[projectId]) return s;
          return { byProject: { ...s.byProject, [projectId]: next } };
        }),
      forget: (projectId) =>
        set((s) => {
          if (!s.byProject[projectId]) return s;
          const { [projectId]: _gone, ...byProject } = s.byProject;
          return { byProject };
        }),
      setSplitFraction: (fraction) =>
        set({ splitFraction: Math.min(0.8, Math.max(0.2, fraction)) }),
    }),
    {
      name: 'fairuz.tabs',
      version: 1,
      storage: createJSONStorage(() => window.localStorage),
      partialize: (s) => ({ byProject: s.byProject, splitFraction: s.splitFraction }),
      // Stored state is outside input: keep what parses, drop the rest.
      merge: (persisted, current) => {
        const parsed = PersistedTabsSchema.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

/** Until the line was dragged, a book has a little more room than the chat next to it. */
export function defaultSplit({ groups }: ProjectTabs): number {
  const [first, second] = groups.map(activeTab);
  return first && first.kind !== 'chat' && second?.kind === 'chat' ? 0.56 : 0.5;
}

export function getProjectTabs(projectId: string): ProjectTabs | undefined {
  return useWorkbenchTabs.getState().byProject[projectId];
}

const EMPTY = emptyProjectTabs();

/** The project's tabs (an empty layout before any are opened). */
export function useProjectTabs(projectId: string | undefined): ProjectTabs {
  return useWorkbenchTabs((s) => (projectId ? (s.byProject[projectId] ?? EMPTY) : EMPTY));
}
