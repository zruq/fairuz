import { describe, expect, it } from 'vite-plus/test';
import {
  activeDocumentTab,
  bringChat,
  chatInFront,
  closeOtherTabs,
  closeTab,
  dockChat,
  DRAFT_CHAT_ID,
  emptyProjectTabs,
  focusedTab,
  followChat,
  keepTab,
  moveTab,
  type ProjectTabs,
  pruneTabs,
  relativeTab,
  replaceTab,
  revealTab,
  type TabRef,
  tabKey,
  openBeside,
  openForTutor,
  openTab,
  isBeingRead,
  pdfBeside,
  shownDocumentTab,
  visibleTabKeys,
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
});

describe('where things open when a chat is in front', () => {
  const chat2: TabRef = { kind: 'chat', id: 't2' };
  const draft: TabRef = { kind: 'chat', id: DRAFT_CHAT_ID };
  const passing = { preview: true };
  const sides = (state: ProjectTabs) => state.groups.map((_, i) => keys(state, i));
  /** The book on the left, the chat next to it. */
  const split = openTab(open(chat), pdfA, passing);

  it('opens a file on the left of a chat, which stays in view', () => {
    expect(sides(split)).toEqual([['pdf:a'], ['chat:t1']]);
    expect(focusedTab(split)?.id).toBe('a');
    // Also when its tab was under the chat.
    const covered = openTab(open(pdfA, chat), pdfA, { ...passing, page: 7 });
    expect(sides(covered)).toEqual([['pdf:a'], ['chat:t1']]);
    expect(focusedTab(covered)?.page).toBe(7);
  });

  it('opens the next one where the first was', () => {
    expect(sides(openTab(split, board, passing))).toEqual([['plugin_item:w'], ['chat:t1']]);
    // From the side the chat is on, too.
    const inChat = revealTab(split, chat, passing);
    expect(visibleTabKeys(openTab(inChat, board, passing))).toEqual(['plugin_item:w', 'chat:t1']);
    // One that is on screen stays where it is.
    expect(openTab(split, pdfA, passing)).toBe(split);
  });

  it('gives another chat the place of the one in front', () => {
    expect(visibleTabKeys(openTab(open(pdfA, chat), chat2, passing))).toEqual(['chat:t2']);
    const s = openTab(split, chat2, passing);
    expect(visibleTabKeys(s)).toEqual(['pdf:a', 'chat:t2']);
    expect(focusedTab(s)?.id).toBe('t2');
    // Without one it covers what is there: it was asked for as a tab.
    expect(visibleTabKeys(openTab(open(pdfA), chat, passing))).toEqual(['chat:t1']);
  });

  it('leaves no unused new chat behind', () => {
    const s = openTab(openTab(open(chat), draft, { preview: false }), chat2, passing);
    expect(sides(s)).toEqual([['chat:t1', 'chat:t2']]);
  });

  it('puts the chat at hand in front, and leaves the focus where the learner works', () => {
    const s = bringChat(split, chat2);
    expect(visibleTabKeys(s)).toEqual(['pdf:a', 'chat:t2']);
    expect(focusedTab(s)?.id).toBe('a');
    expect(bringChat(s, chat2)).toBe(s);
    // Nothing to do while it goes beside what is read.
    const reading = open(pdfA);
    expect(bringChat(reading, chat2)).toBe(reading);
  });

  it('only covers a chat when its own tab is picked', () => {
    const s = revealTab(open(pdfA, chat), pdfA, passing);
    expect(visibleTabKeys(s)).toEqual(['pdf:a']);
    expect(chatInFront(s)).toBeNull();
  });

  it('gives the place of a closed file to the chat that was beside it', () => {
    const reading = revealTab(open(pdfA, chat2), pdfA, passing);
    const { tabs, atHand } = followChat(reading, closeTab(reading, 'pdf:a'), chat);
    expect(visibleTabKeys(tabs)).toEqual(['chat:t1']);
    expect(atHand).toBe(chat);
    // On the other side, the learner goes on where they were.
    const right = revealTab(open(pdfA), chat2, { preview: false, group: 1 });
    const s = revealTab(revealTab(right, pdfB, { preview: false, group: 1 }), pdfA, passing);
    const after = followChat(s, closeTab(s, 'pdf:b'), chat).tabs;
    expect(visibleTabKeys(after)).toEqual(['pdf:a', 'chat:t1']);
    expect(focusedTab(after)?.id).toBe('a');
  });

  it('has the chat in front at hand once the one before it is gone', () => {
    const s = revealTab(openTab(split, chat2, passing), pdfA, passing);
    const closed = followChat(s, closeTab(s, 'chat:t2'), chat2);
    expect(visibleTabKeys(closed.tabs)).toEqual(['pdf:a', 'chat:t1']);
    expect(closed.atHand.id).toBe('t1');
    // Covered by a tab that was picked, with another chat next to it: that one stays.
    const both = revealTab(open(pdfA, chat), chat2, { preview: false, group: 1 });
    const inFirst = revealTab(both, chat, passing);
    const picked = followChat(inFirst, revealTab(inFirst, pdfA, passing), chat);
    expect(visibleTabKeys(picked.tabs)).toEqual(['pdf:a', 'chat:t2']);
    expect(picked.atHand.id).toBe('t2');
  });

  it('takes a chat out of its tab, to go beside what was read last', () => {
    expect(visibleTabKeys(dockChat(open(pdfA, chat), chat))).toEqual(['pdf:a']);
    expect(visibleTabKeys(dockChat(split, chat))).toEqual(['pdf:a']);
    // Other chats do not come up in its place.
    expect(visibleTabKeys(dockChat(open(pdfA, chat2, chat), chat))).toEqual(['pdf:a']);
    const twoChats = dockChat(openTab(split, chat2, { preview: false }), chat2);
    expect(sides(twoChats)).toEqual([['pdf:a', 'chat:t1']]);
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

  it('never covers the chat that asked', () => {
    const s = place(open(pdfA, chat), pdfB);
    expect(visibleTabKeys(s)).toEqual(['pdf:b', 'chat:t1']);
    expect(visibleTabKeys(place(open(chat), pdfB, true))).toEqual(['pdf:b', 'chat:t1']);
    // Next to a PDF, the chat's group is skipped too.
    const split = moveTab(open(pdfA, chat), 'chat:t1', 1);
    expect(visibleTabKeys(place(split, board))).toEqual(['plugin_item:w', 'chat:t1']);
  });

  it('moves a tab that is already open when it would cover the chat', () => {
    let s = place(open(pdfA, chat), pdfA);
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

  it('gives the chat beside what is read a side of its own when a chat is opened', () => {
    const asked = { chatId: 't1', beside: false, docked: chat };
    const other: TabRef = { kind: 'chat', id: 't2' };
    const reading = revealTab(emptyProjectTabs(), pdfA, { preview: true });
    const s = openForTutor(reading, other, asked);
    expect([keys(s, 0), keys(s, 1)]).toEqual([['pdf:a', 'chat:t2'], ['chat:t1']]);
    expect(visibleTabKeys(s)).toEqual(['chat:t2', 'chat:t1']);
    // It is there already.
    expect(openForTutor(reading, chat, asked)).toBe(reading);
    // A file still opens beside it as usual.
    expect(visibleTabKeys(openForTutor(reading, pdfB, asked))).toEqual(['pdf:b']);
  });

  it('keeps what the same reply opened before', () => {
    let s = place(open(chat), pdfA);
    s = place(s, board, true, pdfA);
    expect([keys(s, 0), keys(s, 1)]).toEqual([['pdf:a', 'plugin_item:w'], ['chat:t1']]);
    // The next reply's item takes the passing tab's place as usual.
    expect(keys(place(s, pdfB, true), 0)).toEqual(['pdf:a', 'pdf:b']);
  });
});
