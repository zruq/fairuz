import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import {
  type GuidedMove,
  type GuidedPart,
  type GuidedReading,
  isRead,
  partAt,
  placeIn,
  READ_TOGETHER_SKILL_ID,
} from '@fairuz/contracts';
import { useSearch } from '@tanstack/react-router';
import { create } from 'zustand';
import { isolate } from '../../lib/isolate.ts';
import { useNow } from '../../lib/use-now.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import {
  getReadyRpcClient,
  useGoInReadingMutation,
  useGuidedReadings,
  useThreadsData,
} from '../../state/use-workbench-data.ts';
import { useTabsOnScreen } from '../../state/use-workbench-tabs.ts';
import {
  chatsOnScreen,
  findTab,
  getProjectTabs,
  openTab,
  revealTab,
  tabKey,
  visibleTabKeys,
} from '../../state/workbench-tabs.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { useLastWorkChat } from '../guide/last-work.ts';
import { isSecondPress, notePress } from '../guide/second-press.ts';
import { useGreeting } from '../guide/use-greeting.ts';
import { useShowWork } from '../guide/use-show-work.ts';
import { useNewChat } from '../chat/use-new-chat.ts';
import {
  isAwayFrom,
  type ReadWith,
  readNow,
  type WayInReading,
  wayInReading,
} from './current-reading.ts';

/**
 * For chats whose reader was scrolled past the end of a part: whether they are still in the part they
 * came to. The tutor waits to see if they stay.
 */
export const usePassedBy = create<Record<string, 'here' | 'back' | undefined>>()(() => ({}));

export function noteStay(threadId: string, isInPart: boolean): void {
  const was = usePassedBy.getState()[threadId];
  const now = isInPart ? 'here' : 'back';
  if (was && was !== now) usePassedBy.setState({ [threadId]: now });
}

/** Names a greeting that waits, apart from one for the item of a plan in the same chat. */
export const waitingInReading = (threadId: string): string => `reading ${threadId}`;

export interface ReadingWork extends ReadWith {
  part: GuidedPart;
  isReplying: boolean;
  isAway: boolean;
  /** The same at this moment, for what happens long after the last look. */
  isAwayNow: () => boolean;
  way: WayInReading | null;
  /** A button for the way on. */
  go: { label: string; disabled: boolean; run: () => void } | null;
}

/** The reading of a chat, whether or not it is on screen. */
export function useReadingOfChat(threadId: string | null | undefined): GuidedReading | null {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const readings = useGuidedReadings(projectId);
  return readings.find((reading) => reading.threadId === threadId) ?? null;
}

/** What to say to begin with a chapter or section. The same as in a new chat. */
export function useGuideMeThrough() {
  const { t } = useLingui();
  return (title: string) =>
    t({
      message: `Guide me through “${ph({ section: isolate(title) })}”`,
      comment: 'Message to the tutor. {section} is the title of a chapter or section',
    });
}

/** Going on in something read together with the tutor. */
export function useReadingActions() {
  const goOn = useGoInReadingMutation();
  const greeting = useGreeting();
  const showWork = useShowWork();
  const newChat = useNewChat();
  const guideMeThrough = useGuideMeThrough();

  const greet = ({ projectId, threadId }: GuidedReading) =>
    greeting.greet(
      projectId,
      threadId,
      (how) => getReadyRpcClient().greetGuidedReading(how),
      waitingInReading(threadId),
    );

  /** The book at the start of the part they are at, or as they left it when it is still open. */
  const showBook = async (reading: GuidedReading, asLeft: boolean) => {
    const { projectId, threadId, resourceId, parts, at } = reading;
    const { from } = partAt(reading);
    const book = { kind: 'pdf', id: resourceId } as const;
    const open = getProjectTabs(projectId);
    const fromStart = !asLeft || !open || !findTab(open, tabKey(book));
    if (fromStart) {
      const before = parts[at - 1]?.end ?? null;
      const startsAfter = before?.pageNum === from ? before : null;
      useReaderFocus.getState().showPart(resourceId, from, startsAfter);
    }
    await showWork(projectId, threadId, (tabs) => {
      if (visibleTabKeys(tabs).includes(tabKey(book)))
        return revealTab(tabs, book, { preview: true });
      return openTab(tabs, book, { preview: false, ...(fromStart ? { page: from } : {}) });
    });
  };

  const move = async (reading: GuidedReading, to: GuidedMove) => {
    const { threadId, at } = reading;
    if (goOn.isPending) return;
    const from = placeIn(reading);
    const next = await goOn.mutateAsync({ threadId, from, move: to }).catch(() => null);
    if (!next) return;
    usePassedBy.setState({ [threadId]: to === 'past' && next.at !== at ? 'here' : undefined });
    if (to === 'past') return;
    // The page stays for a question and at the end. The chat comes back beside it for what is said.
    const turnsPage = next.at !== at || typeof to === 'object' || to === 'resume';
    await showBook(next, !turnsPage);
    if (to === 'resume') await greet(next);
  };

  return {
    busy: goOn.isPending,
    hasTutor: greeting.hasTutor,
    greet: (reading: GuidedReading) => void greet(reading),
    move: (reading: GuidedReading, to: GuidedMove) => void move(reading, to),
    showBook: (reading: GuidedReading) => void showBook(reading, true),
    startNext: ({ next, projectId }: GuidedReading) => {
      if (!next) return;
      newChat.start(guideMeThrough(next.title), { projectId, skillId: READ_TOGETHER_SKILL_ID });
    },
  };
}

export type ReadingActions = ReturnType<typeof useReadingActions>;

/** What the learner reads with the tutor now, and the way on from there. For the bar, which is one. */
export function useReadingWork(actions: ReadingActions): ReadingWork | null {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const tabs = useTabsOnScreen();
  const readings = useGuidedReadings(projectId);
  const last = useLastWorkChat(projectId);
  return useReadingWorkIn(readNow(readings, chatsOnScreen(tabs), last), actions);
}

/** The same for what stands in a chat. */
export function useReadingWorkOfChat(
  threadId: string | undefined,
  actions: ReadingActions,
): ReadingWork | null {
  const reading = useReadingOfChat(threadId);
  const tabs = useTabsOnScreen();
  const isChatOnScreen = threadId !== undefined && chatsOnScreen(tabs).includes(threadId);
  return useReadingWorkIn(reading && { reading, isChatOnScreen }, actions);
}

function useReadingWorkIn(now: ReadWith | null, actions: ReadingActions): ReadingWork | null {
  const { t } = useLingui();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { threads } = useThreadsData(projectId);
  const minute = useNow();
  const visible = visibleTabKeys(useTabsOnScreen());
  const threadId = now?.reading.threadId ?? '';
  const isReplying = useWorkbenchStore((s) =>
    Boolean(s.streamingTurns[threadId] ?? s.sendingChats[threadId]),
  );
  if (!now) return null;
  const { reading } = now;
  const chat = threads.find(({ id }) => id === threadId);
  const isAwayAt = (moment: number) => !isReplying && isAwayFrom(reading, chat?.updatedAt, moment);
  const isAway = isAwayAt(minute);
  const isOnScreen = visible.includes(tabKey({ kind: 'pdf', id: reading.resourceId }));
  const way = wayInReading(reading, { isOnScreen, isAway });
  const labels: Record<WayInReading, string> = {
    open: partAt(reading).to > partAt(reading).from ? t`Open the pages` : t`Open the page`,
    resume: t({ message: 'Go on', comment: 'Goes on with what is read together, after a while' }),
    next: t({ message: 'Next', comment: 'Goes to the next part of what is read together' }),
    skip: t({ message: 'Skip', comment: 'Goes on reading without answering a question' }),
    done: t({ message: 'Done', comment: 'The learner has read the last part' }),
    start: t({ message: 'Start', comment: 'Begins to read the next chapter together' }),
  };
  const run = () => {
    if (isSecondPress()) return;
    notePress();
    if (way === 'open') actions.showBook(reading);
    else if (way === 'start') actions.startNext(reading);
    else actions.move(reading, way === 'resume' ? 'resume' : 'on');
  };
  return {
    ...now,
    part: partAt(reading),
    isReplying,
    isAway,
    isAwayNow: () => isAwayAt(Date.now()),
    way,
    go: way && { label: labels[way], disabled: actions.busy, run },
  };
}

/** Whether the learner is in the middle of a reading in this chat. */
export const isReadingOn = (reading: GuidedReading | null): boolean =>
  reading !== null && !isRead(reading);
