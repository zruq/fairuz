import {
  type AssessmentItem,
  isChoiceItem,
  type Mistake,
  picksIn,
  picturesInAnswer,
  takesSeveral,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { answerInWords } from '../workflows/quiz-results.ts';
import { mistakeOf, pageForTutor } from '../mistakes/mistake-service.ts';

/** Enough to see that a mistake came back. */
const MAX_RESOLVED_SHOWN = 5;
const MAX_TOPICS_SHOWN = 15;

/** What the learner still gets wrong, for the tutor: in words, not by the ids of a quiz. */
export function weakSpots(db: FairuzDatabase, projectId: string, limit: number) {
  const open = db.listMistakes({ projectId, resolved: false });
  const resolved = db.listMistakes({ projectId, resolved: true });
  const countsByErrorType: Record<string, number> = {};
  for (const { errorType } of open) {
    countsByErrorType[errorType] = (countsByErrorType[errorType] ?? 0) + 1;
  }
  return {
    openMistakes: open.slice(0, limit).map((mistake) => describeMistake(db, mistake)),
    countsByErrorType,
    resolvedLately: resolved
      .slice(0, MAX_RESOLVED_SHOWN)
      .map((mistake) => describeMistake(db, mistake)),
    stillWrong: db.listStillWrong(projectId, limit).map((attempt) => {
      const question = db.questions.get(attempt.questionId);
      const timesWrong = db.timesWrong(attempt);
      return {
        artifactId: attempt.artifactId,
        itemId: attempt.itemId,
        answeredAt: attempt.createdAt,
        question: question?.prompt,
        topic: question?.topic,
        page: question?.citation,
        ...(question && isChoiceItem(question)
          ? describePicks(question, attempt.responseText)
          : { answer: answerInWords(attempt.responseText) }),
        hasPictures: picturesInAnswer(attempt.responseText).length > 0 ? true : undefined,
        feedback: attempt.feedback || undefined,
        errorType: attempt.errorType ?? undefined,
        confidence: attempt.confidence,
        hintsUsed: attempt.hintsUsed,
        askedTutor: attempt.askedTutor,
        // Once is a slip.
        ...(timesWrong > 1 ? { timesWrong } : {}),
      };
    }),
    topics: db.topics.standing(projectId, MAX_TOPICS_SHOWN),
  };
}

/** What they picked, why that tempts, and what they did not find where several are right. */
function describePicks(question: AssessmentItem, response: string) {
  const picks = picksIn(question, response);
  const inWords = (texts: (string | undefined)[]) => texts.filter(Boolean).join('; ');
  const missed = question.choices.filter((choice) => choice.right && !picks.includes(choice));
  return {
    answer: inWords(picks.map(({ text }) => text)),
    whyItTempts: inWords(picks.map(({ right, why }) => (right ? undefined : why))) || undefined,
    ...(takesSeveral(question) ? { missed: missed.map(({ text }) => text) } : {}),
  };
}

/** What the tutor goes by when it practises with them: what is behind it, and how it went since. */
function describeMistake(db: FairuzDatabase, mistake: Mistake) {
  const { id, artifactId, topic, errorType, createdAt, resolvedAt, resolvedBy } = mistake;
  const page = mistakeOf(db.getArtifact(artifactId));
  return {
    id,
    artifactId,
    topic,
    errorType,
    ...(page && pageForTutor(page)),
    flaggedAt: createdAt,
    ...(mistake.resolved ? { putAwayAt: resolvedAt, putAwayBy: resolvedBy } : {}),
    ...(mistake.timesReopened > 0 ? { cameBack: mistake.timesReopened } : {}),
  };
}
