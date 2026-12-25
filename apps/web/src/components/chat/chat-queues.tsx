import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { canSendQueued } from '../../lib/chat-queue.ts';
import { capturesToSend } from '../../lib/composer-attachments.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { useChatAi } from '../../state/chat-ai.ts';
import {
  useSendMessageMutation,
  useThreadDetailData,
  useUnsentCaptures,
} from '../../state/use-workbench-data.ts';
import { useWorkbenchStore, workbenchStore } from '../../state/workbench-store.ts';

/** Sends what waits for its turn in each chat, whether or not the chat is on screen. */
export function ChatQueues() {
  const chats = useWorkbenchStore(useShallow((s) => Object.keys(s.queuedMessages)));
  return chats.map((threadId) => <ChatQueue key={threadId} threadId={threadId} />);
}

/**
 * Sends the first message in the queue once the chat is idle and the last turn got its reply. After
 * a Stop or an error the queue waits, unless the learner chose Send now.
 */
function ChatQueue({ threadId }: { threadId: string }) {
  const next = useWorkbenchStore((s) => s.queuedMessages[threadId]?.[0] ?? null);
  const setQueuedMessages = useWorkbenchStore((s) => s.setQueuedMessages);
  const replying = useWorkbenchStore((s) =>
    Boolean(s.sendingChats[threadId] ?? s.streamingTurns[threadId]),
  );
  const hasError = useWorkbenchStore((s) => threadId in s.threadErrors);
  const isConnected = useWorkbenchStore(
    (s) => s.rpcClient !== null && s.connection.status === 'connected',
  );
  const { threadDetail, messages } = useThreadDetailData(threadId);
  const captures = useUnsentCaptures(threadId);
  const sendMessage = useSendMessageMutation();
  const dismissThreadError = useWorkbenchStore((s) => s.dismissThreadError);
  const last = messages.at(-1) ?? null;
  const projectId = threadDetail?.thread.projectId;
  const { ai } = useChatAi({ threadId, projectId });

  const isDue =
    isConnected &&
    projectId !== undefined &&
    ai !== null &&
    !next?.isGoing &&
    canSendQueued({ replying, last, hasError }, next);

  useEffect(() => {
    if (!isDue || !next || !projectId || !ai) return;
    const change = (isSent: boolean) => {
      const { queuedMessages } = workbenchStore.getState();
      const left = queuedMessages[threadId] ?? [];
      setQueuedMessages(
        threadId,
        isSent
          ? left.filter(({ id }) => id !== next.id)
          : left.map((each) =>
              each.id === next.id ? { ...each, sendNow: false, isGoing: false } : each,
            ),
      );
    };
    const { queuedMessages, sendingChats, streamingTurns } = workbenchStore.getState();
    const queue = queuedMessages[threadId] ?? [];
    // Something else can have gone out since this was drawn.
    if (sendingChats[threadId] || streamingTurns[threadId]) return;
    if (!queue.some(({ id, isGoing }) => id === next.id && !isGoing)) return;
    // It stays in the queue until it is in the chat, so that what is attached to it is not free yet.
    setQueuedMessages(
      threadId,
      queue.map((each) => (each.id === next.id ? { ...each, isGoing: true } : each)),
    );
    const takenOut = workbenchStore.getState().takenOutCaptures[threadId] ?? [];
    sendMessage
      .mutateAsync({
        content: next.content,
        skillId: next.skillId,
        projectId,
        activeThreadId: threadId,
        ai,
        ...capturesToSend(next.content, [...captures, ...takenOut]),
        drawingIds: next.drawings.map(({ id }) => id),
        activeView: next.activeView ?? undefined,
        hasWaited: !next.sendNow,
        quizRef: next.quiz?.ref,
        workRef: next.workRef,
        reports: next.reports,
        onThreadCreated: () => {},
      })
      // The chat says why, and the message waits.
      .then(
        () => change(true),
        // Nor would it ever go out once what it is about is gone.
        (err: unknown) => {
          const isGone = err instanceof RpcError && err.notice.code === 'result_gone';
          change(isGone);
          // An item they have opened again is there, and what they wrote after it can go.
          if (isGone && next.workRef) dismissThreadError(threadId);
        },
      );
    // Goes by the latest of everything else when it is due.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDue]);

  return null;
}
