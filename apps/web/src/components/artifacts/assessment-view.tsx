import { Trans, useLingui } from '@lingui/react/macro';
import { ph } from '@lingui/core/macro';
import {
  type AssessmentPayload,
  attachmentLink,
  isWithHelp,
  quizAttachment,
} from '@fairuz/contracts';
import type { ReactNode } from 'react';
import { useAiFor } from '../../state/chat-ai.ts';
import {
  useDrawingImageUrlBuilder,
  useQuizRunData,
  useQuizRunMutations,
  useSaveDrawingMutation,
} from '../../state/use-workbench-data.ts';
import { useChatPlacement } from '../../state/use-workbench-tabs.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { Button } from '../ui/button.tsx';
import { quizRefLabel } from './quiz/quiz-logic.ts';
import { QuizResults } from './quiz/quiz-results.tsx';
import { QuizTaking } from './quiz/quiz-taking.tsx';
import { useAskChat } from './quiz/use-ask-chat.ts';
import { useQuizReturn } from './quiz/use-quiz-return.ts';
import { ItemCover } from './item/item-cover.tsx';
import { QuizWords } from './quiz/worksheet-frame.tsx';

interface AssessmentViewProps {
  projectId: string;
  artifactId: string;
  title: string;
  /** The study aid it was made for. */
  skillId?: string | null;
  payload: AssessmentPayload;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  /** The item's options (pin, delete), shown at the end of the top row. */
  menu?: ReactNode;
}

/**
 * A quiz: one worksheet of questions, answered in any order and submitted at the end. Answers
 * autosave to the server as a run, so a reload resumes where the learner was and the tutor can
 * read the result (`get_quiz_results`). Choices are marked at once; written answers are graded
 * by the tutor. The tutor can be asked about any question before submitting (in practice it helps
 * without giving the answer, and the result shows it was asked; elsewhere it says what the question
 * means) or after.
 */
export function AssessmentView({
  projectId,
  artifactId,
  title,
  skillId = null,
  payload,
  onJumpToPage,
  menu,
}: AssessmentViewProps) {
  const { t } = useLingui();
  const errorMessage = (err: unknown): string =>
    err instanceof Error ? err.message : t`Something went wrong. Try again.`;
  const { result, query } = useQuizRunData(projectId, artifactId);
  const { start, save, submit, regrade, check } = useQuizRunMutations(projectId, artifactId);
  const saveDrawing = useSaveDrawingMutation();
  const drawingUrl = useDrawingImageUrlBuilder();
  const aiFor = useAiFor();
  /** The AI of the chat that made it marks it. When that chat is gone, the one in Settings does. */
  const marker = () => aiFor(result?.threadId);
  const setComposerDraft = useWorkbenchStore((s) => s.setComposerDraft);
  const { chatKey } = useChatPlacement();
  const showAskChat = useAskChat(projectId, artifactId);
  const { next, isAwaited, isStart, onFinished } = useQuizReturn({
    artifactId,
    title,
    skillId,
    payload,
    result,
  });

  if (!result) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <p className="text-xs text-stone-600">
          {query.isError
            ? errorMessage(query.error)
            : t({ message: 'Opening…', context: 'loading' })}
        </p>
        {query.isError ? (
          <Button variant="secondary" onClick={() => void query.refetch()}>
            <Trans>Try again</Trans>
          </Button>
        ) : null}
      </div>
    );
  }

  if (payload.items.length === 0) {
    return (
      <div>
        <ItemCover
          title={title}
          about={<QuizWords instructions={payload.instructions} />}
          menu={menu}
        />
        <p className="item-sheet item-line text-sm text-stone-600">
          <Trans>This quiz has no questions.</Trans>
        </p>
      </div>
    );
  }

  const run = result.run;
  // A sitting keeps its questions as they were asked, whatever the quiz says now.
  const items = run?.items ?? payload.items;

  // The message carries the run (and question), so the tutor reads exactly these answers
  // whichever tab is in front when it is sent. Before submitting, the server only accepts a
  // reference to one question and tells the tutor not to give its answer away.
  function attachToChat(text: string, runId: string, itemId?: string) {
    setComposerDraft(text, itemId ? showAskChat() : chatKey, {
      ref: { artifactId, runId, ...(itemId ? { itemId } : {}) },
      label: quizRefLabel(title, items, itemId),
    });
  }

  if (run?.status === 'submitted') {
    return (
      <div className="space-y-3">
        {start.error ? (
          <p className="text-xs text-red-700" role="alert">
            {errorMessage(start.error)}
          </p>
        ) : null}
        <QuizResults
          key={run.id}
          title={title}
          instructions={payload.instructions}
          items={items}
          run={run}
          attempts={result.attempts}
          history={result.history}
          totalQuestions={Math.max(items.length, payload.items.length)}
          busy={start.isPending}
          next={next}
          isAwaited={isAwaited}
          isJustIn={submit.variables?.runId === run.id}
          isStart={isStart}
          onDiscuss={(text, itemId) => attachToChat(text, run.id, itemId)}
          onRetry={(itemIds) => start.mutate(itemIds)}
          onRetake={() => start.mutate(undefined)}
          onRegrade={(attemptId) => regrade.mutate({ attemptId, ...marker() })}
          onJumpToPage={onJumpToPage}
          drawingUrl={drawingUrl}
          menu={menu}
        />
      </div>
    );
  }

  return (
    <QuizTaking
      artifactId={artifactId}
      title={title}
      payload={payload}
      items={items}
      run={run}
      totalQuestions={Math.max(items.length, payload.items.length)}
      // Read when it is first shown: by then a new quiz has no sitting, and a retake has its own.
      isJustStarted={run !== null && (start.isPending || start.data?.id === run?.id)}
      startRun={() => start.mutateAsync(undefined)}
      saveAnswers={(input) => save.mutateAsync(input)}
      submitRun={async (input) => {
        onFinished(await submit.mutateAsync({ ...input, ...marker() }));
      }}
      checkWritten={(input) => check.mutateAsync({ ...input, ...marker() })}
      submitting={submit.isPending}
      submitError={submit.error ? errorMessage(submit.error) : null}
      menu={menu}
      onAskTutor={({ runId, itemId }) => {
        // The question itself, as an attachment in the sentence.
        const question = attachmentLink(
          quizAttachment({ artifactId, itemId }),
          quizRefLabel(title, items, itemId),
        );
        const words = isWithHelp(payload)
          ? t({
              message: `Can you help me understand ${ph({ question })}?`,
              comment:
                'Drafted in the chat box; the learner sends it to the tutor as their own message. {question} is the question itself',
            })
          : t({
              message: `What does ${ph({ question })} mean?`,
              comment:
                'Drafted in the chat box of a learner who takes an exam, and finds the wording of a question unclear. They send it to the tutor as their own message. {question} is the question itself',
            });
        attachToChat(words, runId, itemId);
      }}
      onJumpToPage={onJumpToPage}
      onSaveDrawing={async (res, kind) => {
        const saved = await saveDrawing.mutateAsync({
          projectId,
          kind,
          mimeType: res.mimeType,
          fileBase64: res.fileBase64,
          width: res.width,
          height: res.height,
        });
        return saved.id;
      }}
      drawingUrl={drawingUrl}
    />
  );
}
