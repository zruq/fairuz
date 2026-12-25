import {
  beginsWithTutor,
  kindOfStep,
  type PartWork,
  quizOfPart,
  stepOfPart,
  type WorkPart,
  type WorkSource,
  type WorkStep,
} from '@fairuz/contracts';
import {
  activeTab,
  closeTab,
  findTab,
  moveTab,
  openTab,
  otherGroup,
  type ProjectTabs,
  put,
  revealTab,
  type TabRef,
  tabKey,
  visibleTabKeys,
} from '../../state/workbench-tabs.ts';

/** A part, and where the learner is with it. */
interface AtWork {
  part: WorkPart;
  place: PartWork;
}

/** The tab of what the work is a part of. */
export const tabOfSource = ({ kind, id }: WorkSource): TabRef => ({ kind, id });

/** What a step is done in; null for what is done in none, and until it is made. */
export function workOf({ part, place }: AtWork, step: WorkStep, onPaper: boolean): TabRef | null {
  const { doneIn } = step;
  if (!doneIn) return null;
  if ('note' in doneIn) return place.noteId ? { kind: 'note', id: place.noteId } : null;
  if ('itemId' in doneIn) return { kind: 'plugin_item', id: doneIn.itemId };
  if ('drawing' in doneIn) {
    return place.boardId && !onPaper ? { kind: 'plugin_item', id: place.boardId } : null;
  }
  const quizId = quizOfPart(part, place);
  return quizId ? { kind: 'artifact', id: quizId } : null;
}

/** The step the learner is at. */
export const stepOf = ({ part, place }: AtWork): WorkStep => stepOfPart(part, place);

/** What the step they are at is done in is the chat itself: a conversation, or something to be made. */
export const isInChat = (work: AtWork): boolean =>
  beginsWithTutor(stepOf(work), quizOfPart(work.part, work.place));

/** The books that it is about. */
const booksOf = ({ pages, steps }: WorkPart): Set<string> =>
  new Set([pages, ...steps.map((step) => step.pages)].flatMap((p) => p?.resourceId ?? []));

/**
 * Puts what the step they are at needs on screen: what they work in, with the book beside it when
 * the step has pages, and the book behind it when it is to be done without. A step in the chat or
 * off the screen leaves the rest as it is, and so does one by hand that is done `onPaper`. Null when
 * there is nothing to bring forward.
 */
export function showStep(
  tabs: ProjectTabs,
  work: AtWork,
  { fromStart = false, onPaper = false }: { fromStart?: boolean; onPaper?: boolean } = {},
): ProjectTabs | null {
  const step = stepOf(work);
  const doneIn = workOf(work, step, onPaper);
  const { pages } = step;
  let next = tabs;

  if (doneIn) {
    // It has both sides, with the book, and the tutor sits beside them.
    const { threadId } = work.place;
    if (threadId) next = closeTab(next, tabKey({ kind: 'chat', id: threadId }));
  }

  const books = booksOf(work.part);
  const bookInView = next.groups.findIndex((group) => {
    const tab = activeTab(group);
    return tab?.kind === 'pdf' && books.has(tab.id);
  });

  let bookRef: TabRef | null = null;
  let page: number | undefined;
  if (pages) {
    bookRef = { kind: 'pdf', id: pages.resourceId };
    const last = findTab(next, tabKey(bookRef))?.tab.page;
    // They go on where they stopped reading.
    const isInside = last !== undefined && last >= pages.from && last <= pages.to;
    page = isInside && !fromStart ? last : pages.from;
  }

  if (doneIn) {
    const open = findTab(next, tabKey(doneIn));
    const group =
      open?.group ??
      (bookInView >= 0 && next.groups.length > 1 ? otherGroup(bookInView) : next.focused);
    next = put(next, doneIn, group, { preview: false });
    if (bookRef) {
      const at = findTab(next, tabKey(doneIn))?.group ?? 0;
      next = put(next, bookRef, otherGroup(at), { preview: true, page });
    } else if (step.isFromMemory) next = putAway(next, books, doneIn);
    return revealTab(next, doneIn, { preview: false });
  }
  if (bookRef) return openTab(next, bookRef, { preview: true, page });
  // In the chat, without the book: it goes behind what else is open.
  const beside = next.groups.map(activeTab).find((tab) => tab && !books.has(tab.id));
  if (!step.isFromMemory || bookInView < 0 || !beside) return null;
  return revealTab(putAway(next, books, beside), beside, { preview: true });
}

/** Puts the books behind `front`, where they are next to it. */
function putAway(tabs: ProjectTabs, books: ReadonlySet<string>, front: TabRef): ProjectTabs {
  const group = findTab(tabs, tabKey(front))?.group;
  if (group === undefined) return tabs;
  const beside = activeTab(tabs.groups[otherGroup(group)]);
  if (beside?.kind !== 'pdf' || !books.has(beside.id)) return tabs;
  return moveTab(tabs, tabKey(beside), group);
}

/** Whether the learner has what the step they are at is done in before them. */
export function isStepOnScreen(tabs: ProjectTabs, work: AtWork, onPaper = false): boolean {
  const step = stepOf(work);
  const kind = kindOfStep(step);
  const doneIn = workOf(work, step, onPaper);
  const isOpen = (ref: TabRef) => visibleTabKeys(tabs).includes(tabKey(ref));
  if (doneIn) return isOpen(doneIn);
  // It is still to be made. A quiz is the tutor's to make, and it may still be at it.
  if (kind === 'note' || (kind === 'drawing' && !onPaper)) return false;
  return kind !== 'read' || !step.pages || isOpen({ kind: 'pdf', id: step.pages.resourceId });
}

/**
 * Whether they have something of the step before them: what it is done in, or its pages. There is nothing
 * for one that is done off the screen or looked up, and then only its chat says that they are at it.
 */
export function isAnyOfStepOpen(tabs: ProjectTabs, work: AtWork, onPaper = false): boolean {
  const step = stepOf(work);
  const book: TabRef | null = step.pages && { kind: 'pdf', id: step.pages.resourceId };
  const shown = visibleTabKeys(tabs);
  return [workOf(work, step, onPaper), book].some((ref) => ref && shown.includes(tabKey(ref)));
}
