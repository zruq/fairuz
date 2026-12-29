import { useLingui } from '@lingui/react/macro';
import {
  isPartUnderWay,
  isSamePart,
  kindOfStep,
  type ThreadDetailResult,
  type WorkRef,
} from '@fairuz/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { settingsAt } from '../../lib/workbench-search.ts';
import { useFinishWorkMutation } from '../../plugins/items/finish-part.ts';
import { renewParts } from '../../plugins/items/renew-parts.ts';
import { useDrawing } from '../../plugins/use-plugins.ts';
import { newsWaiting, reportsOnScreen, resolveActiveView } from '../../state/active-view.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { threadDetailQueryOptions } from '../../state/query-options.ts';
import {
  getReadyRpcClient,
  useEffectiveProvider,
  useHandInMutation,
  useOpenWorkMutation,
  useThreadsData,
} from '../../state/use-workbench-data.ts';
import { type BegunPart, begunPart, useBegunParts } from '../../state/work-places.ts';
import { saveAll } from '../../state/work-under-way.ts';
import { showTabs, tabsNow } from '../../state/show-tabs.ts';
import { useTabsOnScreen } from '../../state/use-workbench-tabs.ts';
import {
  bringChat,
  chatsOnScreen,
  focusedTab,
  keepTab,
  keysOnScreen,
  revealTab,
  tabKey,
} from '../../state/workbench-tabs.ts';
import { type QueuedMessage, workbenchStore } from '../../state/workbench-store.ts';
import { movingSheet } from './moving-sheet.ts';
import { useNewChat } from '../chat/use-new-chat.ts';
import { type WorkedOn, workedOn } from './current-work.ts';
import { useLastWorkChat } from './last-work.ts';
import { showStep, stepOf, tabOfSource } from './step-tabs.ts';
import { tellOnce, useIsTelling } from './telling-tutor.ts';
import { useGreeting } from './use-greeting.ts';
import { useShowWork } from './use-show-work.ts';

export interface OpenOptions {
  /** Another step than the one they are at. */
  stepId?: string;
  /** Once more from the beginning, though it was done. */
  again?: boolean;
  /** They did not ask for it with a click, so the tutor says nothing by itself. */
  isQuiet?: boolean;
}

/** What the learner works on with the tutor, also while they talk about something else. */
export function useCurrentWork(): WorkedOn | null {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const tabs = useTabsOnScreen();
  const begun = useBegunParts();
  const { threads } = useThreadsData(projectId);
  const last = useLastWorkChat(projectId);
  return workedOn(
    begun.filter((work) => work.projectId === projectId),
    chatsOnScreen(tabs),
    // Deleting its chat ends it too.
    threads.find((thread) => thread.id === last)?.id ?? null,
  );
}

/** The same for one chat: two can be on screen, each with work of its own. */
export function useCurrentWorkOfChat(threadId: string | undefined): WorkedOn | null {
  const work = useWorkOfChat(threadId);
  const tabs = useTabsOnScreen();
  if (!work || !threadId) return null;
  return { ...work, threadId, isChatOnScreen: chatsOnScreen(tabs).includes(threadId) };
}

/** What a chat works on, whether or not it is on screen. */
export function useWorkOfChat(threadId: string | undefined): BegunPart | null {
  const begun = useBegunParts();
  return (threadId && begun.find(({ place }) => place.threadId === threadId)) || null;
}

/** What a note is to the work it was made for: the tutor’s marks, and whether they write in it now. */
export function useWorkInNote(notePageId: string) {
  const begun = useBegunParts();
  const work = begun.find(({ place }) => place.noteId === notePageId);
  if (!work) return null;
  const { part, place } = work;
  const isHere = isPartUnderWay(part, place) && kindOfStep(stepOf(work)) === 'note';
  return { marks: place.marks, isHere };
}

/**
 * Working on something with the tutor, the same from wherever it is begun: each step puts what it
 * needs on screen, with the chat of the work beside it.
 */
export function useWork() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const openWork = useOpenWorkMutation();
  const renewing = useMutation({
    mutationFn: (itemId: string) => renewParts(queryClient, itemId),
  });
  const greeting = useGreeting();
  const showWork = useShowWork();
  const finishWork = useFinishWorkMutation();
  const handIn = useHandInMutation();
  const newChat = useNewChat();
  const onPaper = useDrawing() === null;
  const isTelling = useIsTelling((s) => s.isTelling);
  const { effectiveProviderId } = useEffectiveProvider();

  /** Puts the step they are at on screen, in the project it belongs to. */
  const show = (work: BegunPart, threadId: string, fromStart: boolean) => {
    const source = tabOfSource(work.source);
    return showWork(work.projectId, threadId, (tabs, isHere) => {
      // Kept, so that what is opened next does not take its place.
      const kept = keepTab(tabs, tabKey(source));
      const shown = showStep(kept, work, { fromStart, onPaper });
      if (shown) return shown;
      // A step in the chat leaves the rest as it is, unless there is nothing yet.
      return isHere && focusedTab(kept) ? kept : revealTab(kept, source, { preview: false });
    });
  };

  /** Brings up the chat of the work again, when they had another one there. */
  async function showChat(projectId: string, threadId: string) {
    const chat = { kind: 'chat', id: threadId } as const;
    if (keysOnScreen(tabsNow(router, projectId)).includes(tabKey(chat))) return;
    await showTabs(router, projectId, (tabs) => bringChat(tabs, chat), { isQuiet: true });
    // What waits in its message box has to be known before anything is said there.
    await queryClient
      .query({ ...threadDetailQueryOptions(threadId, true), staleTime: 'static' })
      .catch(() => undefined);
  }

  /** The tutor sits down with them, or begins the step with them. It knows when to stay quiet. */
  const greet = (projectId: string, threadId: string) =>
    greeting.greet(projectId, threadId, (how) => getReadyRpcClient().greetWork(how));

  async function open({ source, partId }: WorkRef, options: OpenOptions = {}) {
    const { stepId, again, isQuiet = false } = options;
    // The tutor can look at what they just wrote or drew.
    await saveAll();
    // An item can be from before its plugin had this to work on.
    await renewing.mutateAsync(source.id);
    const result = await openWork.mutateAsync({ source, partId, stepId, again }).catch(() => null);
    if (!result) return;
    const { place } = result;
    const work = begunPart(place);
    if (!work) return;
    const threadId = result.thread.id;
    await movingSheet(place, () => show(work, threadId, stepId !== undefined || again === true));
    if (!isQuiet) await greet(work.projectId, threadId);
  }

  /** What they are done with is saved so, where it is a part of. */
  async function tickOff({ source, partId }: WorkRef) {
    await finishWork.mutateAsync({ source, partId });
  }

  /** Something of the learner's for the tutor; it waits for the end of the reply being written. */
  function say(
    projectId: string,
    threadId: string,
    content: string,
    /** Without words: what they finished, which Fairuz tells the tutor. */
    workRef?: WorkRef,
  ) {
    const { sendingChats, streamingTurns, queuedMessages, setQueuedMessages, takeNews } =
      workbenchStore.getState();
    const isBusy = Boolean(sendingChats[threadId] || streamingTurns[threadId]);
    // The button for it is gone once it is done, so a result always goes by the queue: there it
    // waits when it can't be sent.
    if (isBusy || workRef) {
      const news = content ? newsWaiting(threadId, projectId) : [];
      const reports = [...reportsOnScreen(projectId), ...news];
      // Done, opened again and done once more is told once.
      const isOld = (each: QueuedMessage) =>
        workRef !== undefined &&
        !each.isGoing &&
        each.workRef !== undefined &&
        isSamePart(each.workRef, workRef);
      const queue = (queuedMessages[threadId] ?? []).filter((each) => !isOld(each));
      const message = {
        id: crypto.randomUUID(),
        content,
        drawings: [],
        quiz: null,
        workRef,
        reports,
        sendNow: !isBusy,
        activeView: resolveActiveView(projectId) ?? null,
      };
      setQueuedMessages(threadId, isBusy ? [...queue, message] : [message, ...queue]);
      takeNews(reports);
      return;
    }
    const chat = queryClient.getQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadId));
    // What waits in the message box is for a message of their own.
    newChat.start(content, {
      projectId,
      threadId,
      heldCaptureIds: chat?.queuedCaptureIds,
    });
  }

  return {
    busy:
      renewing.isPending ||
      openWork.isPending ||
      finishWork.isPending ||
      handIn.isPending ||
      isTelling,
    hasTutor: greeting.hasTutor,
    isLookingForTutor: greeting.isLookingForTutor,
    /** Steps by hand are done on paper: whiteboards are off. */
    onPaper,
    /** Begins a part, goes on with it, or goes to one of its steps. */
    open: (ref: WorkRef, options?: OpenOptions) => void open(ref, options),
    /** What the step is done in came to be while they were at it. */
    show: ({ threadId, ...work }: WorkedOn) => void show(work, threadId, false),
    greet: ({ projectId, threadId }: WorkedOn) => void greet(projectId, threadId),
    /** Hands in the work of the step they are at. */
    check: async ({ projectId, threadId }: WorkedOn) => {
      if (!effectiveProviderId) {
        await navigate({ ...settingsAt('ai'), search: (prev) => prev });
        return;
      }
      await tellOnce(async () => {
        await saveAll();
        await showChat(projectId, threadId);
        await handIn.mutateAsync(threadId);
        say(
          projectId,
          threadId,
          t({ message: 'Check my answer', comment: 'Message to the tutor, and its button' }),
        );
      });
    },
    /** Ticks it off, and lets the tutor close: it hears how that went, and what to make of it is its own. */
    finish: ({ source, partId, projectId, threadId }: WorkedOn) =>
      tellOnce(async () => {
        await saveAll();
        await showChat(projectId, threadId);
        await tickOff({ source, partId });
        if (!effectiveProviderId) return;
        say(projectId, threadId, '', { source, partId });
      }),
  };
}

export type WorkActions = ReturnType<typeof useWork>;
