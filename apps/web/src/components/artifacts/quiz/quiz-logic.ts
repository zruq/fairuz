import type { MessageDescriptor } from '@lingui/core';
import { msg, plural, t } from '@lingui/core/macro';
import {
  type AnswerConfidence,
  type AssessmentItem,
  type AssessmentPayload,
  type AssessmentRunResult,
  type Attempt,
  CORRECT_SCORE_THRESHOLD,
  isAnswered,
  isPartlyRight,
  markChoices,
  PARTIAL_SCORE_THRESHOLD,
  type RunAnswer,
  picturesIn,
  replacePictures,
} from '@fairuz/contracts';

/** Where one question stands once the quiz is submitted. */
export type ItemOutcome =
  | 'correct'
  | 'partial'
  | 'incorrect'
  | 'unanswered'
  | 'grading'
  | 'grading_failed'
  | 'unmarked';

/** The learner's answers to "How sure?" under a question. */
export const CONFIDENCE_LABELS = {
  sure: msg({ message: 'Sure', context: 'quiz confidence' }),
  unsure: msg({ message: 'Unsure', context: 'quiz confidence' }),
  guess: msg({ message: 'Guessing', context: 'quiz confidence' }),
} satisfies Record<AnswerConfidence, MessageDescriptor>;

export function outcomeOf(attempt: Attempt | undefined): ItemOutcome {
  if (!attempt) return 'unanswered';
  if (attempt.grading?.status === 'pending') return 'grading';
  if (attempt.grading?.status === 'failed') return 'grading_failed';
  if (!attempt.responseText.trim() && !attempt.drawingId) return 'unanswered';
  return markedOutcome(attempt);
}

const markedOutcome = (marks: Pick<Attempt, 'isCorrect' | 'score'>) =>
  marks.isCorrect === null
    ? 'unmarked'
    : marks.isCorrect
      ? 'correct'
      : isPartlyRight(marks)
        ? 'partial'
        : 'incorrect';

/** Practice mode: how the tutor's check of a written answer came out, once it is done. */
export function writtenCheckOutcome(
  check: RunAnswer['writtenCheck'],
): 'correct' | 'partial' | 'incorrect' | null {
  if (check?.status !== 'done' || check.score === null) return null;
  if (check.score >= CORRECT_SCORE_THRESHOLD) return 'correct';
  return check.score >= PARTIAL_SCORE_THRESHOLD ? 'partial' : 'incorrect';
}

/** Practice mode: the outcome of a choice checked before submitting, if it can be known. */
export function checkedOutcome(item: AssessmentItem, answer: RunAnswer) {
  const marks = answer.checked ? markChoices(item, answer.response) : null;
  return marks && markedOutcome(marks);
}

export interface RunTally {
  total: number;
  correct: number;
  partial: number;
  missed: number;
  grading: number;
  /** Wrong answers the learner was sure about: the misconceptions worth a conversation. */
  confidentMisses: number;
  /** Right answers that were guesses: not yet known. */
  luckyGuesses: number;
}

export function tallyRun(items: AssessmentItem[], attempts: Attempt[]): RunTally {
  const byItem = new Map(attempts.map((a) => [a.itemId, a]));
  const tally: RunTally = {
    total: items.length,
    correct: 0,
    partial: 0,
    missed: 0,
    grading: 0,
    confidentMisses: 0,
    luckyGuesses: 0,
  };
  for (const item of items) {
    const attempt = byItem.get(item.id);
    const outcome = outcomeOf(attempt);
    if (outcome === 'correct') {
      tally.correct++;
      if (attempt?.confidence === 'guess') tally.luckyGuesses++;
    } else if (outcome === 'partial') {
      tally.partial++;
    } else if (outcome === 'grading') {
      tally.grading++;
    } else if (outcome === 'incorrect' || outcome === 'unanswered') {
      tally.missed++;
      if (outcome === 'incorrect' && attempt?.confidence === 'sure') tally.confidentMisses++;
    }
  }
  return tally;
}

/** How far the learner is with a quiz, in the sitting its page would show. */
export type QuizProgress = { total: number } & (
  | { stage: 'new' }
  | { stage: 'started'; answered: number }
  /** Handed in, and the tutor has yet to grade a written answer. */
  | { stage: 'grading' }
  | { stage: 'done'; correct: number }
);

export function quizProgress(
  payload: AssessmentPayload,
  result: Pick<AssessmentRunResult, 'run' | 'attempts'> | null,
): QuizProgress {
  const run = result?.run;
  const items = run?.items ?? payload.items;
  const total = items.length;
  if (!run) return { stage: 'new', total };
  if (run.status === 'in_progress') {
    const answered = items.filter((item) => isAnswered(run.answers[item.id])).length;
    return { stage: 'started', total, answered };
  }
  const tally = tallyRun(items, result.attempts);
  return tally.grading > 0
    ? { stage: 'grading', total }
    : { stage: 'done', total, correct: tally.correct };
}

/** One plain sentence on what the result means and where to look first. */
export function resultHeadline(tally: RunTally): string {
  if (tally.grading > 0) {
    return t({
      message: plural(
        { gradingCount: tally.grading },
        {
          one: 'Grading your written answer…',
          other: 'Grading # written answers…',
        },
      ),
    });
  }
  if (tally.confidentMisses > 0) {
    return t({
      message: plural(
        { confidentMisses: tally.confidentMisses },
        {
          one: '# confident miss. Start there: it may point to a misconception.',
          other: '# confident misses. Start there: they may point to misconceptions.',
        },
      ),
      comment: 'A confident miss is a wrong answer the learner said they were sure about',
    });
  }
  if (tally.correct === tally.total && tally.total > 0) {
    return tally.luckyGuesses > 0
      ? t`All correct, though some were guesses. Make sure you can explain them.`
      : t`All correct.`;
  }
  if (tally.luckyGuesses > 0) {
    return t`Some correct answers were guesses. Treat them as not yet learned.`;
  }
  if (tally.partial > 0) {
    return t`Some answers were partially correct. Look at what was missing.`;
  }
  return t`Review missed questions, then retry them.`;
}

/** Question ids to retry: everything not fully correct. */
export function retryItemIds(items: AssessmentItem[], attempts: Attempt[]): string[] {
  const byItem = new Map(attempts.map((a) => [a.itemId, a]));
  return items
    .filter((item) => {
      const outcome = outcomeOf(byItem.get(item.id));
      return outcome !== 'correct' && outcome !== 'grading';
    })
    .map((item) => item.id);
}

/**
 * The keyboard on a question being answered (when no text field has focus): a letter or digit
 * picks that choice.
 */
export function quizKeyAction(
  key: string,
  choiceCount: number,
): { kind: 'choose'; index: number } | null {
  if (/^[1-9]$/.test(key)) {
    const index = Number(key) - 1;
    return index < choiceCount ? { kind: 'choose', index } : null;
  }
  if (/^[a-z]$/i.test(key)) {
    const index = key.toUpperCase().charCodeAt(0) - 65;
    return index < choiceCount ? { kind: 'choose', index } : null;
  }
  return null;
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** Whether one is to be seen with the question before it is answered. */
export const hasPictures = ({ prompt, choices }: AssessmentItem): boolean =>
  [prompt, ...choices.map(({ text }) => text)].some((text) => picturesIn(text).length > 0);

/** Each begins with a picture, if only below its letter. */
export const areChoicesPictures = ({ choices }: AssessmentItem): boolean =>
  choices.length > 0 && choices.every(({ text }) => /^\s*!\[/.test(text));

/** What a question asks, without what it is about: a picture, a table, a piece of code, a passage. */
export function askedIn(prompt: string): string {
  const words = replacePictures(prompt, () => ' ')
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))/gm, '')
    .replace(/^[ \t]*[|>].*$/gm, '')
    .trim();
  // One that is all about it is called by that.
  return words || replacePictures(prompt, (picture) => picture.words).trim();
}

/** First line of a Markdown prompt, flattened, for short references ("Question 3: …"). */
export function promptSnippet(prompt: string, max = 60): string {
  // Plain text for one line: drop emphasis, code and math markers (the LaTeX itself stays).
  const flat = askedIn(prompt)
    .replace(/[*`$#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** What a quiz result is called in a message about it: the question, or the quiz for all of it. */
export function quizRefLabel(
  title: string,
  items: AssessmentItem[],
  itemId: string | undefined,
): string {
  const item = itemId ? items.find((i) => i.id === itemId) : undefined;
  return item ? promptSnippet(item.prompt, 70) : title;
}

/**
 * How sure the learner said they were and the help they took on one question, for its marked
 * result: e.g. "Sure · 1 hint · Asked tutor". Empty when there is nothing to say.
 * One whole phrase per case, so each language can order and inflect it freely.
 */
export function helpSummary(
  attempt: Pick<Attempt, 'confidence' | 'hintsUsed' | 'askedTutor'> | undefined,
): string {
  if (!attempt) return '';
  const hints = attempt.hintsUsed;
  const help =
    hints > 0 ? (attempt.askedTutor ? 'both' : 'hints') : attempt.askedTutor ? 'tutor' : 'none';
  switch (attempt.confidence) {
    case 'sure':
      switch (help) {
        case 'none':
          return t({ message: 'Sure', context: 'quiz confidence' });
        case 'hints':
          return t({
            message: plural(hints, {
              one: 'Sure · # hint',
              other: 'Sure · # hints',
            }),
          });
        case 'tutor':
          return t`Sure · Asked Fairuz`;
        case 'both':
          return t({
            message: plural(hints, {
              one: 'Sure · # hint · Asked Fairuz',
              other: 'Sure · # hints · Asked Fairuz',
            }),
          });
      }
      break;
    case 'unsure':
      switch (help) {
        case 'none':
          return t({ message: 'Unsure', context: 'quiz confidence' });
        case 'hints':
          return t({
            message: plural(hints, {
              one: 'Unsure · # hint',
              other: 'Unsure · # hints',
            }),
          });
        case 'tutor':
          return t`Unsure · Asked Fairuz`;
        case 'both':
          return t({
            message: plural(hints, {
              one: 'Unsure · # hint · Asked Fairuz',
              other: 'Unsure · # hints · Asked Fairuz',
            }),
          });
      }
      break;
    case 'guess':
      switch (help) {
        case 'none':
          return t({ message: 'Guessing', context: 'quiz confidence' });
        case 'hints':
          return t({
            message: plural(hints, {
              one: 'Guessing · # hint',
              other: 'Guessing · # hints',
            }),
          });
        case 'tutor':
          return t`Guessing · Asked Fairuz`;
        case 'both':
          return t({
            message: plural(hints, {
              one: 'Guessing · # hint · Asked Fairuz',
              other: 'Guessing · # hints · Asked Fairuz',
            }),
          });
      }
      break;
    default:
      switch (help) {
        case 'none':
          return '';
        case 'hints':
          return t({
            message: plural(hints, { one: '# hint', other: '# hints' }),
          });
        case 'tutor':
          return t`Asked Fairuz`;
        case 'both':
          return t({
            message: plural(hints, {
              one: '# hint · Asked Fairuz',
              other: '# hints · Asked Fairuz',
            }),
          });
      }
  }
  return '';
}

/** Marks are drawn in only right after submitting; a result opened later shows them as they are. */
export function inkTiming(submittedAt: string | null, now = Date.now()) {
  const fresh = submittedAt !== null && now - Date.parse(submittedAt) < 60_000;
  return { draw: fresh };
}
