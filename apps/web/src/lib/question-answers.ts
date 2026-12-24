import {
  type AnswerRef,
  type LearnerQuestion,
  type MessageStep,
  optionsOf,
  WEEKDAYS,
  type Weekday,
  questionsAsked,
  readAnswer,
  type ThreadMessage,
} from '@fairuz/contracts';

type Answers = AnswerRef['answers'];

/** What the learner picked and typed for one question, before it is sent. */
export interface AnswerDraft {
  picked: string[];
  typed: string;
  day: string | null;
  minutes: number | null;
  weekdays: readonly Weekday[];
}

export const EMPTY_DRAFT: AnswerDraft = {
  picked: [],
  typed: '',
  day: null,
  minutes: null,
  weekdays: WEEKDAYS,
};

/** Learner messages that answer a reply's questions, by that reply's id. */
export function answersByReply(messages: readonly ThreadMessage[]): Map<string, ThreadMessage> {
  const replies = new Set(messages.filter((m) => m.role === 'assistant').map((m) => m.id));
  return new Map(
    messages.flatMap((m) =>
      m.role === 'user' && m.answerRef && replies.has(m.answerRef.messageId)
        ? [[m.answerRef.messageId, m] as const]
        : [],
    ),
  );
}

/**
 * The question of a reply that asks one thing: part of the conversation, with an answer that is a
 * message like any other. Several at once are a card, and stay one once answered.
 */
export function onlyQuestion(steps: readonly MessageStep[]): LearnerQuestion | null {
  const questions = questionsAsked(steps);
  return questions.length === 1 ? (questions[0] ?? null) : null;
}

/** The same, unless answering it takes the card: only that has a control for study time. */
export function inlineQuestion(steps: readonly MessageStep[]): LearnerQuestion | null {
  const question = onlyQuestion(steps);
  return question?.kind === 'study_time' ? null : question;
}

/** Answers to several questions that brought nothing else along show in their card. */
export function isShownInCard(
  message: ThreadMessage,
  answers: ReadonlyMap<string, ThreadMessage>,
): boolean {
  return (
    message.answerRef !== null &&
    message.answerRef.answers.length > 1 &&
    answers.get(message.answerRef.messageId)?.id === message.id &&
    message.captureIds.length === 0 &&
    message.drawingIds.length === 0
  );
}

/** Words of the learner's own go beside what they picked, instead of replacing it. */
export const takesMoreWords = ({ kind, multiple }: LearnerQuestion) =>
  multiple || kind === 'study_time';

export function pickOption(
  draft: AnswerDraft,
  option: string,
  question: LearnerQuestion,
): AnswerDraft {
  if (!question.multiple) {
    // A day belongs to the option it was picked under.
    const day = option === question.dateOption ? draft.day : null;
    return { ...draft, picked: [option], typed: '', day };
  }
  const picked = draft.picked.includes(option)
    ? draft.picked.filter((o) => o !== option)
    : [...draft.picked, option];
  return { ...draft, picked };
}

/** Whether the learner picked the answer that has a day, which is what is asked for next. */
export const isAskingDay = ({ dateOption }: LearnerQuestion, { picked }: AnswerDraft): boolean =>
  dateOption !== null && picked.includes(dateOption);

export function pickDay(draft: AnswerDraft, day: string, question: LearnerQuestion): AnswerDraft {
  // Words that go with an exam still do once it has its day.
  const isAsked = question.kind === 'date' || isAskingDay(question, draft);
  const typed = isAsked ? draft.typed : '';
  return { ...draft, day, typed, picked: question.dateOption ? [question.dateOption] : [] };
}

/** At least one weekday stays on. */
export function toggleWeekday(draft: AnswerDraft, weekday: Weekday): AnswerDraft {
  const weekdays = WEEKDAYS.filter((d) => draft.weekdays.includes(d) !== (d === weekday));
  return weekdays.length > 0 ? { ...draft, weekdays } : draft;
}

export function typeAnswer(
  draft: AnswerDraft,
  typed: string,
  question: LearnerQuestion,
): AnswerDraft {
  // Beside an exam they say more about it, “in March” or “only the first half”.
  if (takesMoreWords(question) || isAskingDay(question, draft) || !typed.trim()) {
    return { ...draft, typed };
  }
  // Words that stand beside a day already stay there. The first ones take its place.
  const day = question.kind === 'date' && draft.typed.trim() ? draft.day : null;
  return { ...draft, picked: [], day, typed };
}

export function draftToAnswer(question: LearnerQuestion, draft: AnswerDraft): string[] {
  const { picked, typed, day, minutes, weekdays } = draft;
  const everyDay = weekdays.length === WEEKDAYS.length;
  const time =
    question.kind !== 'study_time' || (minutes === null && everyDay)
      ? []
      : [...(minutes === null ? [] : [String(minutes)]), ...weekdays];
  return [
    // In the order they were offered, whatever order they were clicked in.
    ...optionsOf(question).filter((o) => picked.includes(o)),
    ...(day ? [day] : []),
    ...time,
    typed.trim(),
  ].filter(Boolean);
}

export function draftsToAnswers(
  questions: readonly LearnerQuestion[],
  drafts: readonly AnswerDraft[],
): Answers {
  return questions.map((question, i) => draftToAnswer(question, drafts[i] ?? EMPTY_DRAFT));
}

export function answersToDrafts(
  questions: readonly LearnerQuestion[],
  answers: Answers | null,
): AnswerDraft[] {
  return questions.map((question, i) => {
    const { day, minutes, weekdays, words } = readAnswer(question, answers?.[i] ?? []);
    const options = optionsOf(question);
    return {
      picked: words.filter((word) => options.includes(word)),
      typed: words.filter((word) => !options.includes(word)).join(', '),
      day,
      minutes,
      weekdays: weekdays.length > 0 ? weekdays : WEEKDAYS,
    };
  });
}

/** The next question without an answer after one, starting over at the top; null when all have one. */
export function nextUnanswered(answers: Answers, after: number): number | null {
  const order = answers.map((_, i) => (after + 1 + i) % answers.length);
  return order.find((i) => answers[i]?.length === 0) ?? null;
}
