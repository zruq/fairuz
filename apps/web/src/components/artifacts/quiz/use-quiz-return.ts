import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import {
  afterQuiz,
  type AssessmentPayload,
  type AssessmentRunResult,
  goesBackToChat,
  startOf,
} from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { sideChatSearch } from '../../../lib/tab-location.ts';
import { resolveActiveView } from '../../../state/active-view.ts';
import { isolate } from '../../../lib/isolate.ts';
import { countTakenQuizzes } from '../../../plugins/items/taken-quizzes.ts';
import { useOpenItemsData } from '../../../state/plugin-items.ts';
import {
  useArtifactDetailData,
  useEffectiveProvider,
  useSkillsData,
  useThreadDetailData,
} from '../../../state/use-workbench-data.ts';
import { useTabActions } from '../../../state/use-workbench-tabs.ts';
import { tabKey, useProjectTabs, visibleTabKeys } from '../../../state/workbench-tabs.ts';
import { useWorkbenchStore, workbenchStore } from '../../../state/workbench-store.ts';
import { useNewChat } from '../../chat/use-new-chat.ts';

/** What follows a quiz whose result decides it, as a button. */
export interface QuizNext {
  label: string;
  busy: boolean;
  onClick: () => void;
}

/**
 * Takes the result of a quiz back to the chat it was made in, where the tutor goes on with what it
 * made the quiz for. That happens by itself the first time it is finished; until the chat has
 * the result there is a button for it. After a starting quiz, what was made with it opens from there,
 * such as a study plan.
 * Fairuz says that it is finished, and never the learner, who did not write that.
 */
export function useQuizReturn({
  artifactId,
  title,
  skillId,
  payload,
  result,
}: {
  artifactId: string;
  title: string;
  /** The study aid it was made for. */
  skillId: string | null;
  payload: AssessmentPayload;
  result: AssessmentRunResult | null | undefined;
}): {
  next: QuizNext | null;
  /** This is the sitting the tutor waits for: trying again is not what comes next. */
  isAwaited: boolean;
  /** Something is made from this result, such as a study plan. */
  isStart: boolean;
  onFinished: (result: AssessmentRunResult) => void;
} {
  const { t } = useLingui();
  const navigate = useNavigate();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const tabs = useProjectTabs(projectId);
  const tabActions = useTabActions();
  const newChat = useNewChat();
  const queryClient = useQueryClient();
  const hasTutor = useEffectiveProvider().effectiveProviderId !== null;
  /**
   * The run that was just finished and still has to go back. Not before what it is a quiz of has taken
   * it in, or the tutor would hear that this is not done yet.
   */
  const [finished, setFinished] = useState<{ runId: string; isTakenIn: boolean } | null>(null);

  const run =
    result?.run?.status === 'submitted' && goesBackToChat(payload) ? result.run : undefined;
  const threadId = result?.threadId ?? null;
  const { messages, queuedCaptureIds, threadDetail } = useThreadDetailData(
    run ? (threadId ?? undefined) : undefined,
  );
  const isReplying = useWorkbenchStore(
    (s) => threadId !== null && Boolean(s.streamingTurns[threadId] ?? s.sendingChats[threadId]),
  );
  const isWaiting = useWorkbenchStore(
    (s) =>
      threadId !== null &&
      (s.queuedMessages[threadId] ?? []).some(({ quiz }) => quiz?.ref.runId === run?.id),
  );
  const { skills } = useSkillsData();
  const start = startOf({ payload, skillId }, (id) => {
    const aid = skills.find(({ frontmatter }) => frontmatter.id === id);
    return aid?.plugin?.takesReplies && { skillId: id, tools: aid.plugin.tools };
  });
  const after = run && start ? afterQuiz(messages, run.id, start.tools) : null;
  const made = useNamed(projectId, after?.made ?? null);

  /** Fairuz brings the result, whether it does so by itself or they press the button for it. */
  function goBack() {
    if (!run) return;
    const ref = { artifactId, runId: run.id };
    if (!threadId) {
      // The chat was deleted: a new one needs the recipe again.
      newChat.start('', { quizRef: ref, ...(start ? { skillId: start.skillId } : {}) });
      return;
    }
    const chat = { kind: 'chat', id: threadId } as const;
    if (!visibleTabKeys(tabs).includes(tabKey(chat))) {
      void navigate({ to: '.', search: (prev) => ({ ...prev, ...sideChatSearch(chat) }) });
    }
    if (isReplying) {
      // It goes out after the reply the tutor is still writing.
      const { queuedMessages, setQueuedMessages } = workbenchStore.getState();
      const message = {
        id: crypto.randomUUID(),
        content: '',
        drawings: [],
        reports: [],
        sendNow: false,
        activeView: projectId ? (resolveActiveView(projectId) ?? null) : null,
      };
      setQueuedMessages(threadId, [
        ...(queuedMessages[threadId] ?? []),
        { ...message, quiz: { ref, label: title } },
      ]);
      return;
    }
    newChat.start('', { quizRef: ref, threadId, heldCaptureIds: queuedCaptureIds });
  }

  // Once the chat has a result, further tries are practice. What a starting quiz decided can be brought
  // up to date.
  const isBack = after
    ? after.isSent
    : messages.some((m) => m.quizRef?.artifactId === artifactId && !m.quizRef.itemId);
  const goesBackNow =
    run !== undefined &&
    finished?.isTakenIn === true &&
    run.id === finished.runId &&
    threadDetail !== null &&
    hasTutor &&
    !newChat.busy;
  const send = useEffectEvent(() => {
    setFinished(null);
    if (!isBack && !isWaiting) goBack();
  });
  useEffect(() => {
    if (goesBackNow) send();
  }, [goesBackNow]);

  const onFinished = ({ run: submitted, history, threadId: chat }: AssessmentRunResult) => {
    // Taking it again, or only what was missed, is practice.
    const isFirst = history.length === 0 && submitted?.itemIds === null;
    if (!submitted || !isFirst || !chat || !goesBackToChat(payload)) return;
    const { id: runId } = submitted;
    setFinished({ runId, isTakenIn: false });
    void countTakenQuizzes(queryClient, { quizId: artifactId }).then(() =>
      setFinished({ runId, isTakenIn: true }),
    );
  };

  const busy = newChat.busy || isReplying || isWaiting || (finished !== null && hasTutor);
  let next: QuizNext | null = null;
  if (made) {
    next = {
      label: t({
        message: `Open “${ph({ title: isolate(made.title) })}”`,
        comment: 'Button after a quiz: what the tutor made with its result, such as a study plan',
      }),
      busy: false,
      onClick: () => tabActions.open({ kind: made.kind, id: made.id }),
    };
  } else if (run && !isBack && (start || (threadId && threadDetail))) {
    next = {
      label: t({
        message: 'Continue in the chat',
        comment: 'Button after a quiz: takes the result back to the chat the quiz was made in',
      }),
      busy,
      onClick: goBack,
    };
  }
  const isAwaited = run?.itemIds === null && result?.history.length === 0;
  return { next, isAwaited, isStart: start !== null, onFinished };
}

type Saved = NonNullable<ReturnType<typeof afterQuiz>['made']>;

/** With its name. Null once it is gone. */
function useNamed(projectId: string | undefined, of: Saved | null) {
  const { artifact } = useArtifactDetailData(of?.kind === 'artifact' ? of.id : undefined);
  const { items } = useOpenItemsData(projectId);
  if (!of) return null;
  const named = of.kind === 'artifact' ? artifact : items.find(({ id }) => id === of.id);
  return named ? { ...of, title: named.title } : null;
}
