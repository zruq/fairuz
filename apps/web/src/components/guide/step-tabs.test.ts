import { describe, expect, it } from 'vite-plus/test';
import {
  emptyProjectTabs,
  focusedTab,
  moveTab,
  type ProjectTabs,
  revealTab,
  type TabRef,
  tabKey,
  visibleTabKeys,
  hasPanel,
  keysOnScreen,
} from '../../state/workbench-tabs.ts';
import type { BegunPart } from '../../state/work-places.ts';
import { begunItem } from '../../testing/plan-items.ts';
import { isAnyOfStepOpen, isStepOnScreen, showStep } from './step-tabs.ts';

const book: TabRef = { kind: 'pdf', id: 'book' };
const plan: TabRef = { kind: 'plugin_item', id: 'plan' };
const note: TabRef = { kind: 'note', id: 'note' };
const chat: TabRef = { kind: 'chat', id: 'chat' };

const open = (...refs: TabRef[]): ProjectTabs =>
  refs.reduce((s, ref) => revealTab(s, ref, { preview: false }), emptyProjectTabs());

const itemAt = (at: number, work: object = {}): BegunPart =>
  begunItem({
    id: 'i',
    kind: 'practice',
    title: 'Write the numbers',
    steps: [
      { kind: 'read', text: 'Read', pages: { resourceId: 'book', from: 7, to: 9 } },
      { kind: 'note', text: 'Write', check: true },
      { kind: 'note', text: 'Correct', pages: { resourceId: 'book', from: 7, to: 7 } },
      { kind: 'talk', text: 'Say it' },
      { kind: 'quiz', text: 'Quiz' },
      {
        kind: 'away',
        text: 'Say it aloud',
        pages: { resourceId: 'book', from: 7, to: 7 },
      },
      { kind: 'read', text: 'Read it on paper' },
    ],
    work: { at, threadId: 'chat', noteId: 'note', ...work },
  });

describe('showStep', () => {
  it('opens the book at the first page of the step', () => {
    const tabs = showStep(open(plan), itemAt(0))!;
    expect(focusedTab(tabs)).toMatchObject({ ...book, page: 7 });
  });

  it('goes on where they stopped reading, unless they start over', () => {
    const tabs = revealTab(open(plan), book, { preview: false, page: 8 });
    expect(focusedTab(showStep(tabs, itemAt(0))!)?.page).toBe(8);
    expect(focusedTab(showStep(tabs, itemAt(0), { fromStart: true })!)?.page).toBe(7);
    const elsewhere = revealTab(tabs, book, { preview: false, page: 2 });
    expect(focusedTab(showStep(elsewhere, itemAt(0))!)?.page).toBe(7);
  });

  it('puts the note over the book when it is done without it', () => {
    const tabs = showStep(open(plan, book), itemAt(1))!;
    expect(visibleTabKeys(tabs)).toEqual([tabKey(note)]);
  });

  it('puts the book away when it was beside the note', () => {
    const beside = showStep(open(plan), itemAt(2))!;
    expect(visibleTabKeys(beside)).toEqual([tabKey(note), tabKey(book)]);
    expect(focusedTab(beside)).toMatchObject(note);
    expect(visibleTabKeys(showStep(beside, itemAt(1))!)).toEqual([tabKey(note)]);
    // The conversation goes on over the note, without the book.
    expect(visibleTabKeys(showStep(beside, itemAt(3))!)).toEqual([tabKey(note)]);
  });

  it('keeps the note where it is when the book comes beside it', () => {
    const tabs = moveTab(open(book, note), tabKey(note), 1);
    const shown = showStep(tabs, itemAt(2))!;
    expect(visibleTabKeys(shown)).toEqual([tabKey(book), tabKey(note)]);
  });

  it('has the tutor beside the work, not in a tab over it', () => {
    const tabs = showStep(open(plan, chat), itemAt(1))!;
    expect(tabs.groups.flatMap((g) => g.tabs.map(tabKey))).not.toContain(tabKey(chat));
  });

  it('opens the book with the chat that has the page still there', () => {
    // With the whole width, that goes on in the panel.
    const tabs = showStep({ ...open(chat), panelChat: chat.id }, itemAt(0))!;
    expect(keysOnScreen(tabs)).toEqual([tabKey(book), tabKey(chat)]);
    expect(hasPanel(tabs)).toBe(true);
    // One in a tab next to the panel stays there, on the right of the book.
    const beside = showStep({ ...open(chat), panelChat: 'another' }, itemAt(0))!;
    expect(visibleTabKeys(beside)).toEqual([tabKey(book), tabKey(chat)]);
  });

  it('leaves the screen alone for a conversation, and for a quiz that is not made yet', () => {
    expect(showStep(open(plan, note), itemAt(3))).toBeNull();
    expect(showStep(open(plan, note), itemAt(4))).toBeNull();
  });
});

describe('a step by hand', () => {
  const item = begunItem({
    id: 'i',
    kind: 'practice',
    title: 'Draw the tree',
    steps: [{ kind: 'board', text: 'Draw', check: true }],
    work: { at: 0, threadId: 'chat', boardId: 'board' },
  });
  const board: TabRef = { kind: 'plugin_item', id: 'board' };

  it('is done on its whiteboard', () => {
    expect(focusedTab(showStep(open(plan), item)!)).toMatchObject(board);
    expect(isStepOnScreen(open(plan), item)).toBe(false);
    expect(isStepOnScreen(open(board), item)).toBe(true);
  });

  it('opens nothing when it is done on paper', () => {
    expect(showStep(open(plan), item, { onPaper: true })).toBeNull();
    expect(isStepOnScreen(open(plan), item, true)).toBe(true);
  });
});

describe('isStepOnScreen', () => {
  it('has nothing to go back to for what is done off the screen, also with the book open', () => {
    const tabs = showStep(open(plan), itemAt(5))!;
    expect(focusedTab(tabs)).toMatchObject({ ...book, page: 7 });
    for (const at of [5, 6]) expect(isStepOnScreen(open(plan), itemAt(at))).toBe(true);
    // Unlike a reading in their files.
    expect(isStepOnScreen(open(plan), itemAt(0))).toBe(false);
  });

  it('says whether they have what the step is done in before them', () => {
    expect(isStepOnScreen(open(plan), itemAt(0))).toBe(false);
    expect(isStepOnScreen(open(book), itemAt(0))).toBe(true);
    expect(isStepOnScreen(open(note), itemAt(1))).toBe(true);
    expect(isStepOnScreen(open(note), itemAt(1, { noteId: null }))).toBe(false);
    expect(isStepOnScreen(open(plan), itemAt(3))).toBe(true);
  });
});

it('has nothing of a step before them that is done off the screen', () => {
  const isOpen = (tabs: ProjectTabs) =>
    [0, 1, 2, 3, 5, 6].map((at) => isAnyOfStepOpen(tabs, itemAt(at)));
  // Read, write, correct with the book, talk, aloud with the book, and read on paper.
  expect(isOpen(open(plan))).toEqual([false, false, false, false, false, false]);
  expect(isOpen(open(note))).toEqual([false, true, true, false, false, false]);
  expect(isOpen(open(book))).toEqual([true, false, true, false, true, false]);
});
