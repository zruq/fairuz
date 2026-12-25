import { type Artifact, type AssessmentItem, EMPTY_ANSWER } from '@fairuz/contracts';
import { useQuizRunData } from '../../../state/use-workbench-data.ts';
import {
  checkedOutcome,
  type ItemOutcome,
  outcomeOf,
  writtenCheckOutcome,
} from '../../artifacts/quiz/quiz-logic.ts';

type Quiz = Extract<Artifact, { primitive: 'assessment' }>;

export interface QuestionState {
  response: string;
  drawingId: string | null;
  /** Null until the answer has been checked: nothing may hint at the right one before that. */
  outcome: ItemOutcome | null;
}

export interface QuizState {
  /** Handed in, so its answers can be shown. */
  submitted: boolean;
  /** Undefined while loading. */
  questions: Map<string, QuestionState> | undefined;
  /** What this sitting asked; what the quiz asks now while that is not known. */
  items: readonly AssessmentItem[];
}

/** How the learner did in one sitting of a quiz: `runId`, or the latest. */
export function useQuizState(quiz: Quiz | null, runId: string | null): QuizState {
  const { result: latest } = useQuizRunData(quiz?.projectId, quiz?.id);
  const isEarlier = Boolean(latest && runId && latest.run?.id !== runId);
  const earlier = useQuizRunData(
    isEarlier ? quiz?.projectId : undefined,
    quiz?.id,
    runId ?? undefined,
  ).result;
  const items = quiz?.payload.items ?? [];
  const result = isEarlier ? earlier : latest;
  if (!result) return { submitted: false, questions: undefined, items };
  const { run } = result;
  // It was dropped when the learner started over.
  if (isEarlier && run?.id !== runId) return { submitted: false, questions: undefined, items };
  if (!run) return { submitted: false, questions: new Map(), items };
  if (run.status === 'submitted') {
    return {
      submitted: true,
      items: run.items,
      questions: new Map(
        result.attempts.map((a) => [
          a.itemId,
          { response: a.responseText, drawingId: a.drawingId, outcome: outcomeOf(a) },
        ]),
      ),
    };
  }
  return {
    submitted: false,
    items: run.items,
    questions: new Map(
      run.items.map((item) => {
        const answer = run.answers[item.id] ?? EMPTY_ANSWER;
        return [
          item.id,
          {
            response: answer.response,
            drawingId: answer.drawingId,
            outcome: checkedOutcome(item, answer) ?? writtenCheckOutcome(answer.writtenCheck),
          },
        ];
      }),
    ),
  };
}
