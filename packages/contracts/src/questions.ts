import { z } from 'zod';
import type { AnswerRef, MessageStep, ThreadMessage } from './domain.ts';
import { parseIfJson } from './lenient.ts';
import { proposalText, setupProposed } from './project-setup.ts';

/** The tutor's questions to the learner (`ask_learner`) and how their answers are written. */

export const ASK_LEARNER_TOOL = 'ask_learner';
export const MAX_QUESTIONS_PER_ASK = 4;
export const QUESTION_MAX_CHARS = 300;
export const MAX_ANSWER_OPTIONS = 6;
export const ANSWER_OPTION_MAX_CHARS = 80;

/**
 * What the answer is, which decides the control: one or more of the options, a calendar date, or
 * the minutes a day and the weekdays someone can study.
 */
export const QUESTION_KINDS = ['choice', 'date', 'study_time'] as const;

/** Models sometimes send an option as an object with its text in it. */
function optionText(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const { label, text, value: named } = value as Record<string, unknown>;
  return label ?? text ?? named;
}

const OptionSchema = z.preprocess(
  optionText,
  z.string().trim().min(1).max(ANSWER_OPTION_MAX_CHARS),
);

export const LearnerQuestionSchema = z
  .object({
    question: z.string().trim().min(1).max(QUESTION_MAX_CHARS),
    kind: z.enum(QUESTION_KINDS).optional().catch(undefined),
    /** Quick answers. The learner can always write their own instead. */
    options: z
      .preprocess(
        (value) => parseIfJson(value) ?? [],
        z.array(OptionSchema).max(MAX_ANSWER_OPTIONS),
      )
      .default([]),
    /** One more option, shown first, that has a date: picking it opens a calendar. */
    dateOption: OptionSchema.nullish(),
    /** More than one of the options can be true. */
    multiple: z.boolean().nullish(),
  })
  .transform(({ question, ...q }) => {
    const kind = q.kind ?? 'choice';
    const multiple = kind === 'choice' && q.multiple === true;
    const dateOption = (kind === 'choice' && q.dateOption) || null;
    const options = [...new Set(q.options)].filter((option) => option !== dateOption);
    return {
      question,
      kind,
      // The minutes and the weekdays are the app's own to offer.
      options:
        kind === 'study_time' ? [] : dateOption && multiple ? [dateOption, ...options] : options,
      multiple,
      dateOption: multiple ? null : dateOption,
    };
  });
export type LearnerQuestion = z.infer<typeof LearnerQuestionSchema>;

export const AskLearnerToolInputSchema = z.object({
  questions: z.preprocess(
    parseIfJson,
    z.array(LearnerQuestionSchema).min(1).max(MAX_QUESTIONS_PER_ASK),
  ),
});
export type AskLearnerToolInput = z.infer<typeof AskLearnerToolInputSchema>;

const NO_QUESTIONS: LearnerQuestion[] = [];

/**
 * The questions a reply ends with. They are read from its `ask_learner` step, which is saved with
 * the reply, so nothing else has to be stored to show them again.
 */
export function questionsAsked(steps: readonly MessageStep[]): LearnerQuestion[] {
  for (const step of steps) {
    if (step.isError || step.toolName !== ASK_LEARNER_TOOL) continue;
    const input = AskLearnerToolInputSchema.safeParse(step.input);
    if (input.success) return input.data.questions;
  }
  return NO_QUESTIONS;
}

/** The answers offered, in the order they are shown. */
export function optionsOf({ dateOption, options }: LearnerQuestion): string[] {
  return dateOption ? [dateOption, ...options] : options;
}

/** A message as text, with the questions or the setup under it, for places that show no card. */
export function messageText(message: Pick<ThreadMessage, 'content' | 'steps'>): string {
  const questions = questionsAsked(message.steps).map((question) => {
    const options = optionsOf(question);
    return options.length > 0 ? `${question.question} (${options.join(' / ')})` : question.question;
  });
  const setup = setupProposed(message.steps);
  return [message.content.trim(), ...questions, setup && proposalText(setup)]
    .filter(Boolean)
    .join('\n\n');
}

export function hasAnswer(answers: AnswerRef['answers']): boolean {
  return answers.some((answer) => answer.length > 0);
}

// --- Answers with exact values: a day as `YYYY-MM-DD`, minutes as a number, weekdays by name ---

/** In `Date.getDay()` order. */
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const isWeekday = (value: string): value is Weekday =>
  (WEEKDAYS as readonly string[]).includes(value);

const isDay = (value: string) => z.iso.date().safeParse(value).success;

export interface AnswerValues {
  day: string | null;
  minutes: number | null;
  weekdays: Weekday[];
  /** What was picked or written, without the values above. */
  words: string[];
}

/** Takes an answer apart into the values its kind of question asks for and the learner's words. */
export function readAnswer(
  { kind, dateOption }: Pick<LearnerQuestion, 'kind' | 'dateOption'>,
  answer: readonly string[],
): AnswerValues {
  const values: AnswerValues = { day: null, minutes: null, weekdays: [], words: [] };
  const hasDay = kind === 'date' || (dateOption !== null && answer[0] === dateOption);
  answer.forEach((part, i) => {
    if (hasDay && isDay(part)) values.day = part;
    else if (kind === 'study_time' && i === 0 && /^\d{1,3}$/.test(part)) {
      values.minutes = Number(part);
    } else if (kind === 'study_time' && isWeekday(part)) values.weekdays.push(part);
    else values.words.push(part);
  });
  return values;
}

/** An answer in words. The window has its own, in the interface language. */
export type AnswerText = (question: LearnerQuestion, answer: readonly string[]) => string;

/**
 * The learner's answers as an ordinary message: the answer alone for a single question, else each
 * answered question with its answer. Questions left blank are not in it.
 */
export function answersToMessage(
  questions: readonly LearnerQuestion[],
  answers: AnswerRef['answers'],
  say: AnswerText = (_question, answer) => answer.join(', '),
): string {
  const [only] = questions;
  if (only && questions.length === 1) return say(only, answers[0] ?? []);
  return questions
    .flatMap((question, i) => {
      const answer = answers[i] ?? [];
      return answer.length > 0 ? [`${question.question}\n${say(question, answer)}`] : [];
    })
    .join('\n\n');
}
