import {
  type AssessmentRun,
  type Attempt,
  attachmentsAsLabels,
  isAnswered,
  isPartlyRight,
  markdownToPlainLine,
  messageText,
  type ProjectOverview,
  questionsAsked,
  type QuizMark,
  type ThreadMessage,
} from '@fairuz/contracts';
import type { FairuzDatabase, PageOnDay } from './db.ts';

/** What the project's own page shows that its lists do not say. */

const LAST_WORDS_MAX_CHARS = 240;
/** Pages this close together were read on, rather than jumped to. */
const SAME_STRETCH_PAGES = 3;
/** On fewer seconds than this in a day, a file was only looked into. */
const READ_FOR_S = 60;

export function projectOverview(db: FairuzDatabase, projectId: string): ProjectOverview {
  return {
    chats: db.lastMessages(projectId).map((message) => ({
      threadId: message.threadId,
      lastWords: plain(message),
      question: openQuestion(message),
    })),
    quizzes: db.listArtifacts({ projectId }).flatMap((artifact) => {
      if (artifact.primitive !== 'assessment') return [];
      // The one its page shows: what is being taken, else what was handed in last.
      const [last] = db.listAssessmentRuns(artifact.id);
      const run = db.listAssessmentRuns(artifact.id, 'in_progress')[0] ?? last;
      if (!run) return [];
      const isSubmitted = run.status === 'submitted';
      const attempts = isSubmitted ? db.listAttempts({ projectId, runId: run.id }) : [];
      return [{ artifactId: artifact.id, marks: marksOf(run, attempts), isSubmitted }];
    }),
    reading: readingByDay(db.readingDays(projectId)),
  };
}

function plain(message: ThreadMessage): string {
  const words = attachmentsAsLabels(messageText(message))
    .split(/\r?\n/)
    .map(markdownToPlainLine)
    .filter(Boolean)
    .join(' ');
  return words.length > LAST_WORDS_MAX_CHARS
    ? `${words.slice(0, LAST_WORDS_MAX_CHARS).trimEnd()}…`
    : words;
}

/** Whatever they write next is an answer to it, so only the last message can still wait for one. */
function openQuestion({ role, steps }: ThreadMessage): string | null {
  const [first] = role === 'assistant' ? questionsAsked(steps) : [];
  return (first && markdownToPlainLine(first.question)) || null;
}

export function marksOf(
  { status, items, answers }: Pick<AssessmentRun, 'status' | 'items' | 'answers'>,
  attempts: readonly Attempt[],
): QuizMark[] {
  return items.map(({ id }) => {
    if (status !== 'submitted') return isAnswered(answers[id]) ? 'answered' : 'open';
    const attempt = attempts.find((one) => one.itemId === id);
    if (!attempt) return 'missed';
    if (attempt.isCorrect) return 'right';
    if (isPartlyRight(attempt)) return 'partly';
    // Still being graded, or something that nobody marks.
    return attempt.isCorrect === null ? 'answered' : 'missed';
  });
}

/**
 * For each file and day the stretch of pages that was open longest. The first and the last page of a
 * day would not do: one look at the index would make it the whole book. `pages` are in order.
 */
export function readingByDay(pages: readonly PageOnDay[]): ProjectOverview['reading'] {
  const days = new Map<string, PageOnDay[]>();
  for (const page of pages) {
    const key = `${page.resourceId} ${page.day}`;
    days.set(key, [...(days.get(key) ?? []), page]);
  }
  return [...days.values()].flatMap((open) => {
    const total = open.reduce((sum, { seconds }) => sum + seconds, 0);
    const [first] = open;
    if (!first || total < READ_FOR_S) return [];
    let best = { from: first.pageNum, to: first.pageNum, seconds: 0 };
    let current = best;
    for (const { pageNum, seconds } of open) {
      current =
        pageNum - current.to <= SAME_STRETCH_PAGES
          ? { from: current.from, to: pageNum, seconds: current.seconds + seconds }
          : { from: pageNum, to: pageNum, seconds };
      if (current.seconds > best.seconds) best = current;
    }
    const { resourceId, day } = first;
    return [{ resourceId, day, from: best.from, to: best.to }];
  });
}
