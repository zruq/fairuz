import {
  type AssessmentRunResult,
  extractMentionRefs,
  type ThreadMessage,
} from '@fairuz/contracts';
import { baseToolName } from '../../lib/tool-labels.ts';
import { useQuizRunsData, useSkillsData } from '../../state/use-workbench-data.ts';

/** The items a chat made, was asked about or was told of. Some of them can be quizzes. */
export const itemsIn = (messages: readonly ThreadMessage[]): string[] =>
  messages.flatMap(({ artifactIds, quizRef, content }) => [
    ...artifactIds,
    ...(quizRef ? [quizRef.artifactId] : []),
    ...extractMentionRefs(content).flatMap(({ kind, id }) => (kind === 'artifact' ? [id] : [])),
  ]);

/** These give the tutor a quiz with its answers. Opening one for the learner doesn't. */
const GIVE_ANSWERS: ReadonlySet<string> = new Set(['get_artifact', 'get_quiz_results']);

/** The items whose content the tutor got. From then on, a calculation can print it. */
export const itemsLookedAtIn = (messages: readonly ThreadMessage[]): string[] =>
  messages.flatMap(({ steps }) =>
    steps.flatMap(({ toolName, target }) =>
      target?.kind === 'artifact' && GIVE_ANSWERS.has(baseToolName(toolName)) ? [target.id] : [],
    ),
  );

/** Whether a quiz was handed in as a whole after `savedAt`. */
function isTakenSince(quiz: AssessmentRunResult | null, savedAt: string): boolean {
  const isAfter = (submittedAt?: string | null) => (submittedAt ?? '') > savedAt;
  return Boolean(
    (quiz?.run?.itemIds === null && isAfter(quiz.run.submittedAt)) ||
    quiz?.history.some((past) => !past.isRetry && isAfter(past.submittedAt)),
  );
}

/**
 * Whether the quizzes a reply saved were taken after it, so that the topics it merged for them can
 * be shown: a topic gives answers away. False while it is not known.
 */
export function useQuizzesTaken(
  projectId: string,
  {
    quizIds,
    savedAt,
  }: {
    /** Null while it is not known which of its items are quizzes. */
    quizIds: readonly string[] | null;
    savedAt: string;
  },
): boolean {
  const quizzes = useQuizRunsData(projectId, quizIds ?? []);
  return quizIds !== null && quizzes.every((quiz) => isTakenSince(quiz, savedAt));
}

/**
 * Whether a reply's calculations can be opened. They can hold the answers of its own quizzes,
 * and of any other its chat is about: those have to be handed in, with no new sitting under way.
 */
export function useShowsWork(
  projectId: string,
  {
    ownQuizIds,
    quizIds,
    savedAt,
  }: {
    /** Null while it is not known which items are quizzes. */
    ownQuizIds: readonly string[] | null;
    quizIds: readonly string[] | null;
    savedAt: string;
  },
): boolean {
  const areOwnTaken = useQuizzesTaken(projectId, { quizIds: ownQuizIds, savedAt });
  const quizzes = useQuizRunsData(projectId, quizIds ?? []);
  return (
    areOwnTaken && quizIds !== null && quizzes.every((quiz) => quiz?.run?.status === 'submitted')
  );
}

/** Whether one of these quizzes is still to be handed in. Also while that is not known. */
export function useIsQuizOpen(projectId: string, quizIds: readonly string[] | null): boolean {
  const quizzes = useQuizRunsData(projectId, quizIds ?? []);
  return quizIds === null || quizzes.some((quiz) => quiz?.run?.status !== 'submitted');
}

/** The quiz that was asked about last, up to this message: what comes after is about it as well. */
export const askedQuizIn = (messages: readonly ThreadMessage[]): string[] => {
  const asked = messages.findLast(({ quizRef }) => quizRef);
  return asked?.quizRef ? [asked.quizRef.artifactId] : [];
};

/** Whether a study aid makes quizzes, by its id. */
export function useIsQuizAid(): (id: string | null | undefined) => boolean {
  const { skills } = useSkillsData();
  return (id) =>
    skills.some(
      ({ frontmatter }) => frontmatter.id === id && frontmatter.primitive === 'assessment',
    );
}
