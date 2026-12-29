import { Trans } from '@lingui/react/macro';
import {
  AskTutorInputSchema,
  type PluginItem,
  PLUGIN_REPORT_MAX_CHARS,
  type PluginReport,
} from '@fairuz/contracts';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNewChat } from '../../components/chat/use-new-chat.ts';
import { toChat } from '../../state/to-chat.ts';
import { Button } from '../../components/ui/button.tsx';
import { Stone } from '../../components/ui/stone.tsx';
import { pictureFile } from '../../lib/pictures.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { sideChatSearch } from '../../lib/tab-location.ts';
import { settingsAt } from '../../lib/workbench-search.ts';
import { reportsOnScreen, resolveActiveView } from '../../state/active-view.ts';
import { resolveEffectiveModelId } from '../../state/provider-selection.ts';
import { threadDetailQueryOptions } from '../../state/query-options.ts';
import { chatsOfStepsIn } from '../../state/work-places.ts';
import {
  getReadyRpcClient,
  useEffectiveProvider,
  useSaveDrawingMutation,
} from '../../state/use-workbench-data.ts';
import {
  type ItemOnScreen,
  newChatKey,
  type QueuedMessage,
  workbenchStore,
} from '../../state/workbench-store.ts';
import { getProjectTabs, tabKey, visibleTabKeys } from '../../state/workbench-tabs.ts';
import { writeDown } from '../added/errors.ts';
import type { ItemViewProps, Tutor, TutorQuestion } from '../plugin.ts';

/** How long after a click or a key a plugin can still say that the learner wanted it. */
const JUST_NOW_MS = 5_000;

const shortened = (text: string) => {
  const words = text.trim();
  return words.length > PLUGIN_REPORT_MAX_CHARS
    ? `${words.slice(0, PLUGIN_REPORT_MAX_CHARS - 1)}…`
    : words;
};

/** Fails as soon as the work is stopped, whatever becomes of it. */
function untilStopped<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason as DOMException);
    signal.addEventListener('abort', stop, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** What a view is about. Without an item, it is beside a passage. */
interface ViewOf {
  pluginId: string;
  projectId: string;
  item: { id: string; notePageId: string | null; place: ItemViewProps['place'] } | null;
  /** The chat in which the tutor made it. */
  madeIn?: string | null;
  /** A note in a margin that it draws: what `start` sends goes along with what that says. */
  about?: { itemId: string; text: string };
  /** What the item is called now. */
  title?: string;
  /** They did something in it that the plugin found worth telling. */
  onHappened?: (() => void) | undefined;
}

export function useItemTutor(
  { id, title, pluginId, projectId, notePageId, madeInThreadId }: PluginItem,
  place: ItemViewProps['place'],
  onHappened?: () => void,
) {
  if (projectId === null) throw new Error('Only what is in a project has a tutor.');
  const item = useMemo(() => ({ id, notePageId, place }), [id, notePageId, place]);
  return useTutor({ pluginId, projectId, item, title, madeIn: madeInThreadId, onHappened });
}

/**
 * What an open view of a plugin tells the tutor and asks it, and what core shows for that. It
 * ends with the view: one that starts again has nobody left to hear an answer.
 */
export function useTutor({
  pluginId,
  projectId,
  item,
  madeIn = null,
  about,
  title,
  onHappened,
}: ViewOf): {
  tutor: Tutor;
  /** For the element around the view. */
  watch: { onClickCapture: (e: MouseEvent) => void; onKeyDownCapture: (e: KeyboardEvent) => void };
  /** Over the view: that it asks something, or why nothing was sent. */
  notice: ReactNode;
} {
  const itemId = item?.id ?? null;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const newChat = useNewChat();
  const { effectiveProviderId, settings } = useEffectiveProvider();
  const saveDrawing = useSaveDrawingMutation();
  /** Each click and key is for one thing. */
  const lastAct = useRef(Number.NEGATIVE_INFINITY);
  const shown = useRef<ItemOnScreen | null>(null);
  const question = useRef<AbortController | null>(null);
  /** What it said last had happened, also once that went out with a message. */
  const lastNews = useRef<PluginReport | null>(null);
  /** What the learner was done with last, and the chat that went to. */
  const finishedWith = useRef<{
    newsId: string | undefined;
    chatKey: string;
    isStarting: boolean;
    /** Whether the tutor is told in the end. */
    isTold: Promise<boolean>;
  } | null>(null);
  /** The view has said that they came to its end. */
  const hasEnded = useRef(false);
  const isOpen = useRef(true);
  const [isAsking, setIsAsking] = useState(false);
  /** It wanted to start something and there is no provider. Until the next click or key. */
  const [wasRefused, setWasRefused] = useState(false);

  useLayoutEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      question.current?.abort();
      const { itemsOnScreen, setItemOnScreen } = workbenchStore.getState();
      // Another view of it may be open.
      if (itemId && shown.current && itemsOnScreen[itemId] === shown.current) {
        setItemOnScreen(itemId, null);
      }
      shown.current = null;
    };
  }, [itemId]);

  function requireAct(what: string): void {
    if (performance.now() - lastAct.current > JUST_NOW_MS) {
      throw new Error(`${what} needs something the learner just did in the view, such as a click.`);
    }
    lastAct.current = Number.NEGATIVE_INFINITY;
  }

  const savePicture = async (picture: Blob) =>
    saveDrawing.mutateAsync({
      projectId,
      kind: 'ink',
      ...(await pictureFile(picture)),
    });

  const reportOf = (how: PluginReport['about'], text: string): PluginReport | null => {
    const words = shortened(text);
    if (!words) return null;
    const of = itemId ?? about?.itemId ?? null;
    return { id: crypto.randomUUID(), pluginId, itemId: of, about: how, text: words };
  };

  /** What it said had happened, which waits for the next message of a chat. */
  const waitingNews = () => {
    const { composerReports } = workbenchStore.getState();
    return Object.values(composerReports).flatMap((waiting) =>
      waiting.filter(
        ({ itemId: of, about }) => itemId !== null && of === itemId && about === 'happened',
      ),
    );
  };
  const isDoneWithIt = ({ reports }: Pick<QueuedMessage, 'reports'>) =>
    reports.some((r) => r.about === 'finished' && r.itemId === itemId);
  /** The tutor is already being told, and nothing has happened in the view since. */
  const isBeingTold = () => {
    const { sendingChats, streamingTurns, queuedMessages, lastActiveThreadId } =
      workbenchStore.getState();
    const isBusy = (key: string) => Boolean(sendingChats[key] || streamingTurns[key]);
    const newest = lastNews.current?.id ?? waitingNews().at(-1)?.id;
    const told = finishedWith.current;
    if (newest !== undefined && newest !== told?.newsId) return false;
    // One that waits for the learner, as after a Stop, may wait for ever.
    const isOnItsWay = Object.entries(queuedMessages).some(([key, queue]) =>
      queue.some((each) => isDoneWithIt(each) && (each.isGoing || (!each.held && isBusy(key)))),
    );
    if (isOnItsWay || !told) return isOnItsWay;
    // Taken out of the queue, or not sent: it waits again.
    if (!told.isStarting && waitingNews().some(({ id }) => id === newest)) return false;
    // A new chat has another key once it is made.
    return told.isStarting || isBusy(told.chatKey) || isBusy(lastActiveThreadId ?? told.chatKey);
  };
  /**
   * How it went, for when they are done. A result that still waits in a queue is not sent as well:
   * this takes its place, and is the same one when nothing has happened since.
   */
  const howItWent = (): PluginReport => {
    const { queuedMessages, setQueuedMessages, giveBackReports } = workbenchStore.getState();
    const own = lastNews.current;
    for (const [key, queue] of Object.entries(queuedMessages)) {
      const isOld = (each: QueuedMessage) => !each.isGoing && isDoneWithIt(each);
      if (!queue.some(isOld)) continue;
      setQueuedMessages(
        key,
        queue.filter((each) => !isOld(each)),
      );
      const past = queue
        .filter(isOld)
        .flatMap(({ reports }) => reports)
        .filter((r) => r.about === 'finished' && (!own || own.id === r.id))
        .map((r) => ({ ...r, about: 'happened' as const }));
      // Where something newer may be waiting, which stands then.
      giveBackReports(key, past.slice(-1));
    }
    const waiting = waitingNews();
    const latest = own ? (waiting.find(({ id }) => id === own.id) ?? null) : waiting.at(-1);
    return {
      // The same id, so that it is taken out as it goes and given back if it can't.
      id: latest?.id ?? crypto.randomUUID(),
      pluginId,
      itemId,
      about: 'finished',
      // Without anything that happened there is still a name.
      text: latest?.text ?? own?.text ?? (shortened(title ?? '') || pluginId),
    };
  };

  /**
   * The chat that hears that they are done with it: that of what they work on, where the step they are
   * at is done in this, or else the one in which the tutor made it, which knows what it was
   * for. Without those, the one they were last in.
   */
  async function chatForResult(): Promise<string | null> {
    const last = workbenchStore.getState().lastActiveThreadId;
    const chats = chatsOfStepsIn(queryClient, projectId, itemId);
    if (chats.length > 0) return last !== null && chats.includes(last) ? last : chats[0]!;
    if (!madeIn || madeIn === last) return last;
    const isGone = await queryClient
      // It can have been deleted a moment ago, which is no error to show.
      .query({
        ...threadDetailQueryOptions(madeIn, true),
        staleTime: 'static',
        meta: { suppressGlobalError: true },
      })
      // With another error, such as no connection, no other chat is the right one either.
      .then(
        () => false,
        (err) => err instanceof RpcError && err.notice.code === 'chat_not_found',
      );
    return isGone ? last : madeIn;
  }

  /**
   * Sends words of the learner's, or without any that they are done, which is not said as theirs.
   * False when it could not be sent.
   */
  async function start(message: string, threadId: string | null): Promise<boolean> {
    const told: PluginReport[] = message ? waitingNews().slice(-1) : [howItWent()];
    if (about) {
      const id = crypto.randomUUID();
      const text = shortened(about.text);
      told.push({ id, pluginId, itemId: about.itemId, about: 'screen', text });
    }
    if (!threadId) return newChat.begin(message, { projectId, happened: told, title });
    const chat = { kind: 'chat', id: threadId } as const;
    const tabs = getProjectTabs(projectId);
    if (!tabs || !visibleTabKeys(tabs).includes(tabKey(chat))) {
      void navigate({ to: '.', search: (prev) => ({ ...prev, ...sideChatSearch(chat) }) });
    }
    // What else waits in the message box is for a message of their own.
    const detail = await queryClient
      .query({ ...threadDetailQueryOptions(threadId, true), staleTime: 'static' })
      .catch(() => null);
    const { streamingTurns, sendingChats, queuedMessages, setQueuedMessages, takeNews } =
      workbenchStore.getState();
    if (streamingTurns[threadId] || sendingChats[threadId]) {
      setQueuedMessages(threadId, [
        ...(queuedMessages[threadId] ?? []),
        {
          id: crypto.randomUUID(),
          content: message,
          drawings: [],
          quiz: null,
          reports: [...reportsOnScreen(projectId), ...told],
          sendNow: false,
          activeView: resolveActiveView(projectId) ?? null,
        },
      ]);
      takeNews(told);
      return true;
    }
    return newChat.begin(message, {
      projectId,
      threadId,
      heldCaptureIds: detail?.queuedCaptureIds,
      happened: told,
    });
  }

  /**
   * Settings take the place of the view, and with it what the learner is in the middle of. So it is
   * theirs to go there.
   */
  function hasTutor(): boolean {
    if (!effectiveProviderId) setWasRefused(true);
    return Boolean(effectiveProviderId);
  }
  async function say(message: string): Promise<void> {
    if (hasTutor()) await start(message, workbenchStore.getState().lastActiveThreadId);
  }

  /** `atEnd`: the view says so, and nobody clicked. False when the tutor could not be told. */
  async function finish(atEnd: boolean): Promise<boolean> {
    // Without a click nobody asked for a tutor, so nothing is said about there being none.
    if (atEnd ? !effectiveProviderId : !hasTutor()) return false;
    // What is on its way can still fail.
    if (isBeingTold()) return finishedWith.current?.isTold ?? true;
    const told = {
      newsId: lastNews.current?.id ?? waitingNews().at(-1)?.id,
      chatKey: newChatKey(projectId),
      isStarting: true,
      isTold: Promise.resolve(false),
    };
    finishedWith.current = told;
    const tell = async () => {
      try {
        const threadId = await chatForResult();
        told.chatKey = threadId ?? told.chatKey;
        const isTold = await start('', threadId);
        // Or the next reply in that chat would pass for the one to this. Something newer may be on its
        // way by now, which stays.
        if (!isTold && finishedWith.current === told) finishedWith.current = null;
        return isTold;
      } finally {
        told.isStarting = false;
      }
    };
    told.isTold = tell();
    return told.isTold;
  }

  async function ask({
    question: words,
    material = '',
    pictures = [],
    signal,
  }: TutorQuestion): Promise<string> {
    if (question.current) throw new Error('This view is asking something already.');
    requireAct('ask');
    if (!effectiveProviderId) {
      setWasRefused(true);
      throw new DOMException('No AI provider is set up.', 'AbortError');
    }
    const askId = crypto.randomUUID();
    const stop = new AbortController();
    const stopWithIt = () => stop.abort();
    if (signal?.aborted || !isOpen.current) stopWithIt();
    stop.signal.throwIfAborted();
    signal?.addEventListener('abort', stopWithIt, { once: true });
    question.current = stop;
    setIsAsking(true);
    /** Something to do once the server knows of the question. */
    let stopAtServer = () => {};
    try {
      return await untilStopped(
        stop.signal,
        (async () => {
          const saved = await Promise.all(pictures.map((picture) => savePicture(picture)));
          stop.signal.throwIfAborted();
          const client = getReadyRpcClient();
          const input = AskTutorInputSchema.parse({
            askId,
            pluginId,
            projectId,
            question: words,
            material,
            drawingIds: saved.map(({ id }) => id),
            providerId: effectiveProviderId,
            model:
              resolveEffectiveModelId({
                providerId: effectiveProviderId,
                settings,
              }) ?? undefined,
          });
          // Without a connection the server has stopped it already.
          stopAtServer = () => void client.stopAskingTutor(askId).catch(() => undefined);
          return client.askTutor(input);
        })(),
      );
    } catch (err) {
      // Nobody hears an answer any more, also when the window only gave up waiting for it.
      stopAtServer();
      // Such as a question that is too long. What the provider says is not about the plugin.
      if (!stop.signal.aborted && !(err instanceof RpcError)) writeDown(err, { pluginId });
      throw err;
    } finally {
      signal?.removeEventListener('abort', stopWithIt);
      question.current = null;
      setIsAsking(false);
    }
  }

  // The view gets one tutor for as long as it is open.
  const own = { say, finish, ask, reportOf, savePicture, requireAct, onHappened };
  const latest = useRef(own);
  latest.current = own;

  const tutor = useMemo<Tutor>(() => {
    const finished = () => {
      if (!item) throw new Error('Only a view of an item can be finished.');
      latest.current.requireAct('finished');
      return latest.current.finish(false);
    };
    return {
      onScreen: (text) => {
        if (!isOpen.current || !item) return;
        const words = shortened(text ?? '');
        if ((shown.current?.text ?? '') === words) return;
        const tab =
          item.place === 'tab'
            ? ({ kind: 'plugin_item', id: item.id } as const)
            : item.notePageId && ({ kind: 'note', id: item.notePageId } as const);
        shown.current = words && tab ? { pluginId, text: words, tab } : null;
        workbenchStore.getState().setItemOnScreen(item.id, shown.current);
      },
      happened: (text) => {
        if (!text?.trim()) {
          lastNews.current = null;
          workbenchStore.getState().forgetNews({ pluginId, itemId });
          return;
        }
        const news = latest.current.reportOf('happened', text);
        lastNews.current = news;
        if (news) workbenchStore.getState().addComposerReport(news);
        latest.current.onHappened?.();
      },
      sendToChat: async (what) => {
        if (typeof what === 'string') {
          const report = latest.current.reportOf('excerpt', what);
          if (report) toChat({ kind: 'report', report });
        } else if (what instanceof Blob) {
          const drawing = await latest.current.savePicture(what);
          toChat({ kind: 'drawing', drawing });
        } else {
          const ref = { kind: 'plugin_item', id: what.id } as const;
          toChat({ kind: 'item', ref, label: what.title });
        }
      },
      start: (message) => {
        latest.current.requireAct('start');
        const words = message.trim();
        if (words) void latest.current.say(words);
      },
      finished: () => void finished(),
      ask: (input) => latest.current.ask(input),
      next: {
        finished,
        reachedEnd: async () => {
          if (!item) throw new Error('Only a view of an item can come to an end.');
          // Once while it is open, whatever a plugin says. That it is once for good is up to the plugin.
          if (hasEnded.current) return false;
          hasEnded.current = true;
          // Not told is still to come.
          hasEnded.current = await latest.current.finish(true);
          return hasEnded.current;
        },
      },
    };
  }, [item, itemId, pluginId]);

  return {
    tutor,
    watch: {
      onClickCapture: (e) => {
        setWasRefused(false);
        // The second click of a double one is not another wish.
        if (e.detail <= 1) lastAct.current = performance.now();
      },
      onKeyDownCapture: (e) => {
        // Those lead to the button in it.
        if (e.key !== 'Tab' && e.key !== 'Shift') setWasRefused(false);
        if (!e.repeat) lastAct.current = performance.now();
      },
    },
    notice: isAsking ? (
      <Notice>
        <Stone />
        <Trans>Fairuz is thinking…</Trans>
        <Button onClick={() => question.current?.abort()}>
          <Trans>Stop</Trans>
        </Button>
      </Notice>
    ) : wasRefused && !effectiveProviderId ? (
      <Notice>
        <Trans>Connect an AI provider to start chatting.</Trans>
        <Button onClick={() => void navigate({ ...settingsAt('ai'), search: (prev) => prev })}>
          <Trans>Open settings</Trans>
        </Button>
      </Notice>
    ) : null,
  };
}

/** Over the view, so that it can't be missed and looks the same in every plugin. */
function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3">
      <div
        role="status"
        className="fairuz-sheet pointer-events-auto flex items-center gap-2 p-1 ps-3 text-xs"
      >
        {children}
      </div>
    </div>
  );
}
