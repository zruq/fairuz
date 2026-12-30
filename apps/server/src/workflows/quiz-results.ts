import {
  type Artifact,
  type AssessmentPayload,
  type AssessmentRun,
  type AssessmentRunSummary,
  type Attempt,
  isChoiceItem,
  isWithHelp,
  picksIn,
  asHandedIn,
  picturesInAnswer,
  withPicturesAs,
} from '@fairuz/contracts';

/** What they wrote, for the tutor: it can't look at the pictures here, and is told where they are. */
export const answerInWords = (answer: string): string =>
  withPicturesAs(asHandedIn(answer), ({ isSketch }) => (isSketch ? '[a sketch]' : '[a picture]'));

export function summarizeRun(run: AssessmentRun, attempts: Attempt[]): AssessmentRunSummary | null {
  if (run.status !== 'submitted' || !run.submittedAt) return null;
  return {
    id: run.id,
    submittedAt: run.submittedAt,
    total: run.items.length,
    correct: attempts.filter((a) => a.isCorrect === true).length,
    isRetry: run.itemIds !== null,
  };
}

function describeResult(attempt: Attempt | undefined) {
  if (!attempt) return { outcome: 'not_submitted' as const };
  const grading = attempt.grading;
  const outcome =
    grading?.status === 'pending'
      ? ('grading' as const)
      : grading?.status === 'failed'
        ? ('grading_failed' as const)
        : !attempt.responseText.trim()
          ? ('unanswered' as const)
          : attempt.isCorrect === true
            ? ('correct' as const)
            : attempt.isCorrect === false
              ? ('incorrect' as const)
              : ('not_marked' as const);
  return {
    outcome,
    markedBy:
      grading?.method === 'tutor'
        ? 'tutor (AI judgement against the rubric; not verified)'
        : grading?.method === 'choice_match'
          ? "matched against the quiz's answer"
          : 'not marked',
    ...(attempt.score !== null ? { score: attempt.score } : {}),
    ...(attempt.feedback ? { feedback: attempt.feedback } : {}),
    ...(grading && grading.criteria.length > 0 ? { rubric: grading.criteria } : {}),
    ...(attempt.errorType ? { errorType: attempt.errorType } : {}),
  };
}

/**
 * What the tutor sees of one quiz run: each question with the learner's answer, how sure they
 * were, the help they took (hints, questions to the tutor), about how long it took them, and how it
 * was marked. What was picked is said at the choices, so that the tutor never has to look up an id.
 * `askedAbout` are those they wrote about while they took it: in a
 * quiz without help that is no help, and still says something about the question.
 */
export function buildQuizResultsForTutor(
  artifact: Artifact,
  payload: AssessmentPayload,
  run: AssessmentRun,
  attempts: Attempt[],
  askedAbout: ReadonlySet<string>,
) {
  const byItem = new Map(attempts.map((a) => [a.itemId, a]));
  const summary = summarizeRun(run, attempts);
  return {
    quiz: { artifactId: artifact.id, title: artifact.title, mode: payload.mode },
    run: {
      runId: run.id,
      status: run.status,
      submittedAt: run.submittedAt,
      elapsedSeconds: run.elapsedSeconds,
      ...(run.itemIds ? { retryOfSomeQuestions: true } : {}),
      ...(summary ? { correct: summary.correct, total: summary.total } : {}),
    },
    questions: run.items.map((item, index) => {
      const answer = run.answers[item.id];
      const attempt = byItem.get(item.id);
      const response = attempt?.responseText ?? answer?.response ?? '';
      const isChoice = isChoiceItem(item);
      const picks = picksIn(item, response);
      return {
        number: index + 1,
        itemId: item.id,
        kind: item.kind,
        prompt: item.prompt,
        ...(isChoice
          ? {
              choices: item.choices.map((c) => ({
                text: c.text,
                right: c.right,
                ...(picks.includes(c) ? { picked: true } : {}),
                ...(c.why ? { why: c.why } : {}),
              })),
            }
          : {}),
        ...(item.expectedAnswer ? { expectedAnswer: item.expectedAnswer } : {}),
        ...(item.rubric ? { rubric: item.rubric } : {}),
        ...(item.explanation ? { explanation: item.explanation } : {}),
        learner: {
          ...(isChoice ? {} : { answer: answerInWords(response) }),
          ...(picturesInAnswer(response).length > 0 ? { hasPictures: true } : {}),
          ...((attempt?.saidUnknown ?? answer?.unknown) ? { saidIDontKnowYet: true } : {}),
          confidence: attempt?.confidence ?? answer?.confidence ?? null,
          hintsUsed: attempt?.hintsUsed ?? answer?.hintsUsed ?? 0,
          ...((attempt?.askedTutor ?? answer?.askedTutor)
            ? { askedTutorBeforeSubmitting: true }
            : {}),
          ...(!isWithHelp(payload) && askedAbout.has(item.id) ? { askedWhatItMeans: true } : {}),
          ...((attempt?.seconds ?? answer?.seconds)
            ? { aboutSeconds: attempt?.seconds ?? answer?.seconds }
            : {}),
        },
        result: describeResult(attempt),
      };
    }),
  };
}
