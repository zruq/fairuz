import { describe, expect, it } from 'vite-plus/test';
import {
  activeDocumentTab,
  bringChat,
  chatInUse,
  chatOfPanel,
  chatsOnScreen,
  closeOtherTabs,
  closeTab,
  dockChat,
  DRAFT_CHAT_ID,
  emptyProjectTabs,
  focusedTab,
  getProjectTabs,
  hasPanel,
  hasSeveralChats,
  keepTab,
  moveTab,
  pickForPanel,
  type ProjectTabs,
  pruneTabs,
  relativeTab,
  replaceTab,
  revealTab,
  showChat,
  type TabRef,
  tabKey,
  openBeside,
  openForTutor,
  openTab,
  isBeingRead,
  pdfBeside,
  shownDocumentTab,
  useWorkbenchTabs,
  visibleTabKeys,
  workInChat,
} from './workbench-tabs.ts';

const pdfA: TabRef = { kind: 'pdf', id: 'a' };
const pdfB: TabRef = { kind: 'pdf', id: 'b' };
const board: TabRef = { kind: 'plugin_item', id: 'w' };
const chat: TabRef = { kind: 'chat', id: 't1' };

function keys(state: ProjectTabs, group = 0): string[] {
  return (state.groups[group]?.tabs ?? []).map(tabKey);
}

function open(...refs: TabRef[]): ProjectTabs {
  return refs.reduce((s, ref) => revealTab(s, ref, { preview: false }), emptyProjectTabs());
}

describe('workbench tabs', () => {
  it('opens a tab once and switches to it when opened again', () => {
    let s = open(pdfA, board);
    s = revealTab(s, pdfA, { preview: true, page: 12 });
    expect(keys(s)).toEqual(['pdf:a', 'plugin_item:w']);
    expect(focusedTab(s)).toMatchObject({ id: 'a', page: 12, preview: false });
  });

  it('leaves state alone when the tab is already in front', () => {
    const s = revealTab(open(pdfA, pdfB), pdfB, { preview: true, page: 3 });
    expect(revealTab(s, pdfB, { preview: true, page: 3 })).toBe(s);
    expect(revealTab(s, pdfB, { preview: true })).toBe(s);
  });

  it('opens a file beside an item that shares its side with it, and both are in view', () => {
    const item: TabRef = { kind: 'artifact', id: 'm' };
    const beside = (state: ProjectTabs) =>
      openBeside(state, pdfA, tabKey(item), { preview: true, page: 58 });
    for (const state of [open(pdfA, item), open(item, pdfA), open(pdfB, item), open(item)]) {
      const shown = beside(state);
      expect(visibleTabKeys(shown).toSorted()).toEqual(['artifact:m', 'pdf:a']);
      expect(focusedTab(shown)).toMatchObject({ id: 'a', page: 58 });
      // Pressed again, it stays as it is.
      expect(visibleTabKeys(beside(shown)).toSorted()).toEqual(['artifact:m', 'pdf:a']);
    }
  });

  it('replaces the tab opened in passing, until it is kept', () => {
    let s = revealTab(emptyProjectTabs(), pdfA, { preview: true });
    s = revealTab(s, pdfB, { preview: true });
    expect(keys(s)).toEqual(['pdf:b']);
    s = keepTab(s, 'pdf:b');
    s = revealTab(s, pdfA, { preview: true });
    expect(keys(s)).toEqual(['pdf:b', 'pdf:a']);
  });

  it('turns an unsaved chat tab into the chat it became, in place', () => {
    const draft = tabKey({ kind: 'chat', id: DRAFT_CHAT_ID });
    let s = open({ kind: 'chat', id: DRAFT_CHAT_ID }, pdfA);
    s = replaceTab(s, draft, chat);
    expect(keys(s)).toEqual(['chat:t1', 'pdf:a']);
    expect(s.groups[0]?.activeKey).toBe('pdf:a');
    expect(s.groups[0]?.tabs[0]?.preview).toBe(false);
    // A chat already open elsewhere is not opened twice.
    expect(replaceTab(s, 'pdf:a', chat)).toBe(s);
  });

  it('keeps several chats open side by side', () => {
    const other: TabRef = { kind: 'chat', id: 't2' };
    let s = open(chat, other);
    s = moveTab(s, tabKey(other), 1);
    expect(visibleTabKeys(s)).toEqual(['chat:t1', 'chat:t2']);
    // Opening a chat never replaces an unsaved one on screen.
    s = open({ kind: 'chat', id: DRAFT_CHAT_ID });
    s = revealTab(s, chat, { preview: false });
    expect(keys(s)).toEqual(['chat:draft', 'chat:t1']);
  });

  it('closes to the neighbour and drops an emptied second group', () => {
    let s = open(pdfA, pdfB, board);
    s = revealTab(s, pdfB, { preview: false });
    s = closeTab(s, 'pdf:b');
    expect(focusedTab(s)?.id).toBe('w');
    s = moveTab(s, 'plugin_item:w', 1);
    expect(s.groups).toHaveLength(2);
    expect(s.focused).toBe(1);
    s = closeTab(s, 'plugin_item:w');
    expect(s.groups).toHaveLength(1);
    expect(s.focused).toBe(0);
    expect(focusedTab(s)?.id).toBe('a');
  });

  it('splits into two groups and never leaves the first empty', () => {
    const single = open(pdfA);
    expect(moveTab(single, 'pdf:a', 1)).toBe(single);

    let s = open(pdfA, pdfB);
    s = moveTab(s, 'pdf:b', 1);
    expect(keys(s, 0)).toEqual(['pdf:a']);
    expect(keys(s, 1)).toEqual(['pdf:b']);
    expect(visibleTabKeys(s)).toEqual(['pdf:a', 'pdf:b']);

    // Moving the first group's only tab across leaves one group.
    s = moveTab(s, 'pdf:a', 1, 'pdf:b');
    expect(s.groups).toHaveLength(1);
    expect(keys(s)).toEqual(['pdf:a', 'pdf:b']);
    expect(s.focused).toBe(0);
  });

  it('reorders within a group', () => {
    let s = open(pdfA, pdfB, board);
    s = moveTab(s, 'plugin_item:w', 0, 'pdf:a');
    expect(keys(s)).toEqual(['plugin_item:w', 'pdf:a', 'pdf:b']);
  });

  it('tells the tutor what is on screen, or the last document seen', () => {
    let s = open(pdfA, chat);
    expect(activeDocumentTab(s)?.id).toBe('a');
    expect(shownDocumentTab(s)).toBeNull();
    s = moveTab(s, 'chat:t1', 1);
    s = revealTab(s, chat, { preview: false });
    expect(activeDocumentTab(s)?.id).toBe('a');
    expect(shownDocumentTab(s)?.id).toBe('a');
    s = closeTab(s, 'pdf:a');
    expect(activeDocumentTab(s)).toBeNull();
  });

  it('tells the tutor of a whiteboard, with the page open beside it', () => {
    let s = open(pdfA, board);
    expect(activeDocumentTab(s)?.id).toBe('w');
    expect(pdfBeside(s, activeDocumentTab(s)!)).toBeNull();
    s = moveTab(s, 'plugin_item:w', 1);
    s = revealTab(s, board, { preview: false });
    expect(activeDocumentTab(s)?.id).toBe('w');
    expect(pdfBeside(s, activeDocumentTab(s)!)?.id).toBe('a');
  });

  it('knows which file is being read: the one in focus, or the only one on screen', () => {
    let s = open(pdfA, pdfB);
    const read = () => ['a', 'b'].filter((id) => isBeingRead(s, id));
    expect(read()).toEqual(['b']);
    s = moveTab(s, 'pdf:b', 1);
    expect(read()).toEqual(['b']);
    s = revealTab(s, pdfA, { preview: false });
    expect(read()).toEqual(['a']);
    // Beside what they write in, and covered by a chat.
    s = revealTab(s, board, { preview: false });
    expect(read()).toEqual(['b']);
    expect(isBeingRead(open(pdfA, chat), 'a')).toBe(false);
  });

  it('closes others, prunes deleted items and cycles across groups', () => {
    let s = open(pdfA, pdfB, board);
    expect(keys(closeOtherTabs(s, 'pdf:b'))).toEqual(['pdf:b']);
    expect(keys(pruneTabs(s, (ref) => ref.kind !== 'pdf'))).toEqual(['plugin_item:w']);
    s = revealTab(s, board, { preview: false });
    expect(relativeTab(s, 1)?.id).toBe('a');
    expect(relativeTab(s, -1)?.id).toBe('b');
  });

  it('prunes deleted chat tabs while keeping the draft chat tab', () => {
    const draft: TabRef = { kind: 'chat', id: DRAFT_CHAT_ID };
    const deleted: TabRef = { kind: 'chat', id: 't_deleted' };
    const kept: TabRef = { kind: 'chat', id: 't_kept' };
    const s = open(draft, deleted, kept);
    const liveChatIds = new Set(['t_kept']);
    const pruned = pruneTabs(s, (ref) =>
      ref.kind === 'chat' ? ref.id === DRAFT_CHAT_ID || liveChatIds.has(ref.id) : true,
    );
    expect(keys(pruned)).toEqual(['chat:draft', 'chat:t_kept']);
  });

  it('forgets the chat of the panel once that is deleted', () => {
    const s = { ...open(pdfA), panelChat: 't1' };
    expect(pruneTabs(s, () => true)).toBe(s);
    expect(chatOfPanel(pruneTabs(s, ({ kind }) => kind !== 'chat')).id).toBe(DRAFT_CHAT_ID);
  });
});

const chat2: TabRef = { kind: 'chat', id: 't2' };
const chat3: TabRef = { kind: 'chat', id: 't3' };
const draft: TabRef = { kind: 'chat', id: DRAFT_CHAT_ID };
const passing = { preview: true };
const kept = { preview: false };
const sides = (state: ProjectTabs) => state.groups.map((_, i) => keys(state, i));
/** The tabs in front, then the chat of the panel in brackets, and a star at the chat in use. */
const screen = (state: ProjectTabs): string => {
  const inUse = tabKey(chatInUse(state));
  const star = (key: string) => (key === inUse ? `${key}*` : key);
  const tabs = visibleTabKeys(state).map(star).join(' | ');
  return hasPanel(state) ? `${tabs} [${star(tabKey(chatOfPanel(state)))}]` : tabs;
};
const withPanel = (state: ProjectTabs, ref: TabRef): ProjectTabs => ({
  ...state,
  panelChat: ref.id,
  isPanelInUse: true,
});
/** A file in front, and a chat in the panel. */
const reading = withPanel(open(pdfA), chat);

describe('the panel', () => {
  it('keeps its chat while another one is in a tab', () => {
    const both = openTab(reading, chat2, kept);
    expect(screen(both)).toBe('chat:t2* [chat:t1]');
    // Back to the file, and to the chat once more.
    const back = revealTab(both, pdfA, passing);
    expect(screen(back)).toBe('pdf:a [chat:t1*]');
    expect(screen(revealTab(back, chat2, passing))).toBe('chat:t2* [chat:t1]');
    expect(screen(closeTab(both, 'chat:t2'))).toBe('pdf:a [chat:t1*]');
  });

  it('is away only while its own chat is in front in a tab', () => {
    const whole = openTab(reading, chat, kept);
    expect(screen(whole)).toBe('chat:t1*');
    expect(screen(revealTab(whole, pdfA, passing))).toBe('pdf:a [chat:t1*]');
    // Another one in a tab brings it back too.
    expect(screen(openTab(whole, chat2, kept))).toBe('chat:t2* [chat:t1]');
    // So a file does not have to stand beside it.
    const next = openTab(whole, pdfB, passing);
    expect(screen(next)).toBe('pdf:b [chat:t1*]');
    expect(next.groups).toHaveLength(1);
  });

  it('has the chat in front until another one was chosen', () => {
    // As it was saved before the panel had a chat of its own.
    expect(screen(open(pdfA, chat))).toBe('chat:t1*');
    expect(screen(open(pdfA))).toBe('pdf:a [chat:draft*]');
    const { update, forget } = useWorkbenchTabs.getState();
    update('p', () => open(pdfA, chat));
    update('p', (s) => revealTab(s, pdfA, passing));
    expect(screen(getProjectTabs('p')!)).toBe('pdf:a [chat:t1*]');
    forget('p');
  });

  it('gets the chat that a new one became, also when that is in a tab', () => {
    const whole = openTab(withPanel(open(pdfA), draft), draft, kept);
    expect(screen(replaceTab(whole, 'chat:draft', chat2))).toBe('chat:t2*');
    const other = openTab(reading, draft, kept);
    expect(screen(replaceTab(other, 'chat:draft', chat2))).toBe('chat:t2* [chat:t1]');
  });

  it('shows another chat, or goes to the tab where that is on screen', () => {
    expect(screen(pickForPanel(reading, chat2))).toBe('pdf:a [chat:t2*]');
    const both = workInChat(openTab(reading, chat2, kept), chat);
    expect(screen(pickForPanel(both, chat3))).toBe('chat:t2 [chat:t3*]');
    expect(screen(pickForPanel(both, chat2))).toBe('chat:t2* [chat:t1]');
  });
});

describe('the chat in use', () => {
  const both = openTab(reading, chat2, kept);

  it('is the one they clicked in last', () => {
    expect(screen(workInChat(both, chat))).toBe('chat:t2 [chat:t1*]');
    expect(screen(workInChat(workInChat(both, chat), chat2))).toBe('chat:t2* [chat:t1]');
    expect(workInChat(both, chat2)).toBe(both);
  });

  it('comes first of those on screen', () => {
    expect(chatsOnScreen(both)).toEqual(['t2', 't1']);
    expect(chatsOnScreen(workInChat(both, chat))).toEqual(['t1', 't2']);
    expect(chatsOnScreen(openTab(reading, chat, kept))).toEqual(['t1']);
  });

  it('has to be told from the others only where there are some', () => {
    expect(hasSeveralChats(reading)).toBe(false);
    expect(hasSeveralChats(openTab(reading, chat, kept))).toBe(false);
    expect(hasSeveralChats(both)).toBe(true);
    // Side by side in tabs, one of them the panel's own, which is away.
    const sideBySide = moveTab(openTab(openTab(reading, chat, kept), chat2, passing), 'chat:t2', 1);
    expect(screen(sideBySide)).toBe('chat:t1 | chat:t2*');
    expect(hasSeveralChats(sideBySide)).toBe(true);
  });

  it('stays the one in the panel when a chat comes up behind a closed tab', () => {
    const { update, forget } = useWorkbenchTabs.getState();
    update('p', () => both);
    update('p', (s) => openTab(revealTab(s, pdfA, passing), pdfB, kept));
    update('p', (s) => closeTab(closeTab(s, 'pdf:b'), 'pdf:a'));
    expect(screen(getProjectTabs('p')!)).toBe('chat:t2 [chat:t1*]');
    forget('p');
  });

  it('gives its place to a chat that is picked', () => {
    expect(screen(showChat(reading, chat2))).toBe('pdf:a [chat:t2*]');
    expect(screen(showChat(both, chat3))).toBe('chat:t3* [chat:t1]');
    expect(screen(showChat(workInChat(both, chat), chat3))).toBe('chat:t2 [chat:t3*]');
    // With the whole width, that one has it then.
    expect(screen(showChat(openTab(reading, chat, kept), chat3))).toBe('chat:t3*');
    // One that is on screen stays where it is.
    expect(screen(showChat(both, chat))).toBe('chat:t2 [chat:t1*]');
    expect(screen(showChat(workInChat(both, chat), chat2))).toBe('chat:t2* [chat:t1]');
    // With nothing open there is nothing to be beside.
    expect(screen(showChat(emptyProjectTabs(), chat))).toBe('chat:t1*');
  });

  it('leaves the focus where the learner works when nobody picked it', () => {
    const quiz: TabRef = { kind: 'artifact', id: 'q' };
    const beside = moveTab(openTab(reading, chat, kept), 'chat:t1', 1);
    const s = bringChat(revealTab(openTab(beside, quiz, kept), quiz, passing), chat2);
    expect(screen(s)).toBe('artifact:q | chat:t2*');
    expect(focusedTab(s)?.id).toBe('q');
  });
});

describe('where things open when a chat is in front', () => {
  /** One in a tab, with another in the panel. */
  const inTab = openTab(reading, chat2, kept);
  /** The book on the left, the chat next to it. */
  const split = openTab(inTab, pdfB, passing);

  it('opens a file on the left of a chat, which stays in view', () => {
    expect(sides(split)).toEqual([['pdf:b'], ['pdf:a', 'chat:t2']]);
    expect(screen(split)).toBe('pdf:b | chat:t2* [chat:t1]');
    expect(focusedTab(split)?.id).toBe('b');
    // Also when its tab was under the chat.
    const covered = openTab(inTab, pdfA, { ...passing, page: 7 });
    expect(sides(covered)).toEqual([['pdf:a'], ['chat:t2']]);
    expect(focusedTab(covered)?.page).toBe(7);
  });

  it('opens the next one where the first was', () => {
    expect(screen(openTab(split, board, passing))).toBe('plugin_item:w | chat:t2* [chat:t1]');
    // From the side the chat is on, too.
    const inChat = revealTab(split, chat2, passing);
    expect(screen(openTab(inChat, board, passing))).toBe('plugin_item:w | chat:t2* [chat:t1]');
    // One that is on screen stays where it is.
    expect(openTab(split, pdfB, passing)).toBe(split);
  });

  it('gives another chat the place of the one in front', () => {
    const s = openTab(split, chat3, passing);
    expect(screen(s)).toBe('pdf:b | chat:t3* [chat:t1]');
    expect(focusedTab(s)?.id).toBe('t3');
    // Without one it covers what is there: it was asked for as a tab.
    expect(visibleTabKeys(openTab(open(pdfA), chat, passing))).toEqual(['chat:t1']);
  });

  it('leaves no unused new chat behind', () => {
    const s = openTab(openTab(open(chat), draft, kept), chat2, passing);
    expect(sides(s)).toEqual([['chat:t1', 'chat:t2']]);
  });

  it('only covers a chat when its own tab is picked', () => {
    expect(screen(revealTab(inTab, pdfA, passing))).toBe('pdf:a [chat:t1*]');
  });

  it('takes a chat out of its tab and into the panel, beside what was read last', () => {
    expect(screen(dockChat(inTab, chat2))).toBe('pdf:a [chat:t2*]');
    expect(screen(dockChat(split, chat2))).toBe('pdf:b | pdf:a [chat:t2*]');
    expect(screen(dockChat(open(pdfA, chat), chat))).toBe('pdf:a [chat:t1*]');
    // Other chats do not come up in its place.
    expect(screen(dockChat(open(pdfA, chat2, chat), chat))).toBe('pdf:a [chat:t1*]');
    const chats = moveTab(open(pdfA, chat2, chat), 'chat:t2', 1);
    const twoChats = dockChat(moveTab(chats, 'chat:t1', 1), chat);
    expect(sides(twoChats)).toEqual([['pdf:a', 'chat:t2']]);
    // One that was on screen stays there.
    expect(screen(dockChat(chats, chat))).toBe('pdf:a | chat:t2 [chat:t1*]');
    // Without anything to be beside it stays.
    const alone = open(chat2, chat);
    expect(dockChat(alone, chat)).toBe(alone);
  });
});

describe('where the tutor opens things', () => {
  const place = (state: ProjectTabs, ref: TabRef, beside = false, ...before: TabRef[]) =>
    openForTutor(state, ref, { chatId: 't1', beside, openedBefore: new Set(before.map(tabKey)) });

  it('uses the focused group, or the other one for beside', () => {
    let s = place(emptyProjectTabs(), pdfA, true);
    expect(s.groups).toHaveLength(1);
    s = place(s, board, true);
    expect([keys(s, 0), keys(s, 1)]).toEqual([['pdf:a'], ['plugin_item:w']]);
    s = place(s, pdfB);
    expect([keys(s, 0), keys(s, 1)]).toEqual([['pdf:a'], ['pdf:b']]);
  });

  /** Two chats, of which the one in a tab is asked. */
  const asked = withPanel(open(pdfA, chat), chat2);

  it('never covers the chat that asked', () => {
    const s = place(asked, pdfB);
    expect(visibleTabKeys(s)).toEqual(['pdf:b', 'chat:t1']);
    expect(visibleTabKeys(place(asked, pdfB, true))).toEqual(['pdf:b', 'chat:t1']);
    // Next to a PDF, the chat's group is skipped too.
    const split = moveTab(open(pdfA, chat), 'chat:t1', 1);
    expect(visibleTabKeys(place(split, board))).toEqual(['plugin_item:w', 'chat:t1']);
  });

  it('goes on in the panel with a chat that had the whole width', () => {
    const whole = withPanel(open(pdfA, chat), chat);
    for (const beside of [false, true]) {
      const s = place(whole, pdfB, beside);
      expect(screen(s)).toBe('pdf:b [chat:t1*]');
      expect(s.groups).toHaveLength(1);
    }
    expect(screen(place(whole, chat2))).toBe('chat:t2 [chat:t1*]');
  });

  it('moves a tab that is already open when it would cover the chat', () => {
    let s = place(asked, pdfA);
    expect([keys(s, 0), keys(s, 1)]).toEqual([['pdf:a'], ['chat:t1']]);
    expect(focusedTab(s)?.id).toBe('a');
    // The chat's group is not the focused one.
    s = moveTab(open(pdfA, chat, board), 'plugin_item:w', 1);
    s = place(s, pdfA);
    expect([keys(s, 0), keys(s, 1)]).toEqual([['chat:t1'], ['plugin_item:w', 'pdf:a']]);
  });

  it('moves a tab that is already open next to the one in front for beside', () => {
    const s = place(open(board, pdfA), board, true);
    expect(visibleTabKeys(s)).toEqual(['pdf:a', 'plugin_item:w']);
    // Already side by side, or the chat is beside: nothing moves.
    expect(place(s, pdfA, true).groups.map((g) => g.tabs.length)).toEqual([1, 1]);
    const inPlace = place(open(board, pdfA), board);
    expect([keys(inPlace, 0), inPlace.groups.length]).toEqual([['plugin_item:w', 'pdf:a'], 1]);
  });

  it('opens a chat in a tab and leaves the panel, which is still in use', () => {
    expect(screen(place(reading, chat2))).toBe('chat:t2 [chat:t1*]');
    // It covers one of two files, and not both.
    const files = withPanel(moveTab(open(pdfA, pdfB), 'pdf:b', 1), chat);
    expect(screen(place(files, chat2))).toBe('pdf:a | chat:t2 [chat:t1*]');
    // It is there already.
    expect(place(reading, chat)).toBe(reading);
    // A file still opens beside it as usual.
    expect(screen(place(revealTab(reading, pdfB, passing), pdfB))).toBe('pdf:b [chat:t1*]');
  });

  it('keeps what the same reply opened before', () => {
    let s = place(withPanel(open(chat), chat2), pdfA);
    s = place(s, board, true, pdfA);
    expect([keys(s, 0), keys(s, 1)]).toEqual([['pdf:a', 'plugin_item:w'], ['chat:t1']]);
    // The next reply's item takes the passing tab's place as usual.
    expect(keys(place(s, pdfB, true), 0)).toEqual(['pdf:a', 'pdf:b']);
  });
});
