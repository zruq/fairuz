import {
  type AnswerRef,
  ANSWER_OPTION_MAX_CHARS,
  ASK_LEARNER_TOOL,
  type LearnerQuestion,
  MAX_ANSWER_OPTIONS,
  MAX_QUESTIONS_PER_ASK,
  QUESTION_KINDS,
  QUESTION_MAX_CHARS,
  questionsAsked,
  readAnswer,
  type ThreadMessage,
  type ToolJsonDefinition,
} from '@fairuz/contracts';

/**
 * `ask_learner` never waits for the answer: providers give up on slow tool calls at
 * different times, and the learner may answer tomorrow. The questions are shown under the reply
 * and the answer starts the next turn.
 */
export const QUESTION_TOOLS: ToolJsonDefinition[] = [
  {
    name: ASK_LEARNER_TOOL,
    description: `Ask the learner up to ${MAX_QUESTIONS_PER_ASK} short questions, shown as a card under your reply with answers to click and room to type. Use it when you need something only they can tell you (what they study for, how much time they have, what an exam covers, which of several things they mean, at which step of something hard they got lost) and guessing wrong would waste their time. First look for the answer in their files, chats and saved items, and ask only what those leave open. Not for quizzing them, and not for “shall I go on?”. Call this first, and write your reply after it: it stands above the questions. One or two sentences are enough, or your whole explanation when the question is where they got lost, or your whole answer when the question only offers them something more, such as an activity to try. Do not repeat the questions there. This returns at once without the answers, so your turn ends with that reply. Their answers arrive as their next message. Once per reply, so put everything you need in one call.`,
    jsonSchema: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_QUESTIONS_PER_ASK,
          items: {
            type: 'object',
            properties: {
              question: {
                type: 'string',
                maxLength: QUESTION_MAX_CHARS,
                description:
                  'One question about one thing, in the language the learner writes in. It stands on its own: there is no room for an explanation.',
              },
              kind: {
                type: 'string',
                enum: QUESTION_KINDS,
                description:
                  'choice (default): the options. date: a calendar; options are other answers, e.g. “I don’t know yet”. study_time: minutes a day and weekdays in one control the app fills in, so give no options; for what they do on several days, such as a course or a study plan.',
              },
              options: {
                type: 'array',
                maxItems: MAX_ANSWER_OPTIONS,
                items: { type: 'string', maxLength: ANSWER_OPTION_MAX_CHARS },
                description:
                  'Likely answers, a few words of plain text each. Do not add “Other”: they can always type their own. For an open question, where their own words say more than a choice, give none, or only a way to skip it.',
              },
              dateOption: {
                type: 'string',
                maxLength: ANSWER_OPTION_MAX_CHARS,
                description:
                  'For a choice: one more option, shown first, that has a date, e.g. “An exam or a test”. Picking it opens a calendar, so never ask for that date separately.',
              },
              multiple: {
                type: 'boolean',
                description:
                  'True whenever more than one option can be true at once: chapters, goals, what they find hard (default false)',
              },
            },
            required: ['question'],
          },
        },
      },
      required: ['questions'],
    },
  },
];

/**
 * The reply comes after the questions: recent Claude models send what they write before a tool call
 * as a note of their own work, cut down to a sentence or two, and the learner never sees the rest
 * (https://platform.claude.com/docs/en/build-with-claude/thinking/progress-updates, as of 2026-12).
 */
export const ASKED_NOTE =
  'The questions are shown under your reply. Write that reply now, with everything the learner should read: one or two sentences, or your explanation in full when you ask where they got lost, or your whole answer when the question only offers something more. What you wrote before this call may not have reached them: do not point back to it. You do not have the answers yet: do not guess them or act on them, and do not mention the questions or how to answer them. Then end your turn; the answers arrive as the learner’s next message.';

function exactly(question: LearnerQuestion, answer: readonly string[]): string {
  if (answer.length === 0) return 'left blank';
  const { day, minutes, weekdays, words } = readAnswer(question, answer);
  // Unless they said it in words: “in March”.
  const noDay =
    question.dateOption !== null && answer[0] === question.dateOption && !day && !words[1];
  return [
    ...words.map((word) => JSON.stringify(word)),
    ...(day ? [`date ${day}`] : noDay ? ['date not known yet'] : []),
    ...(minutes === null ? [] : [`minutesPerDay ${minutes}`]),
    ...(weekdays.length > 0 ? [`weekdays ${weekdays.join(', ')}`] : []),
  ].join('; ');
}

/** The questions a message answers, a line each. Null when it answers none. */
function answerLines(
  asked: Pick<ThreadMessage, 'steps'> | undefined,
  ref: AnswerRef | null,
): string[] | null {
  if (!ref || !asked) return null;
  const questions = questionsAsked(asked.steps);
  if (questions.length !== ref.answers.length) return null;
  return questions.map(
    (question, i) =>
      `- ${JSON.stringify(question.question)}: ${exactly(question, ref.answers[i] ?? [])}`,
  );
}

/**
 * What a message answers, with the exact dates, minutes and weekdays: its own text says them the
 * way the learner reads them, in their language. Null when it answers no questions.
 */
export function describeAnswers(
  asked: Pick<ThreadMessage, 'steps'> | undefined,
  ref: AnswerRef | null,
): string | null {
  const lines = answerLines(asked, ref);
  if (!ref || !lines) return null;
  const blank = ref.answers.some((answer) => answer.length === 0)
    ? '\nFor what was left blank, take a sensible default, say in your reply what you assumed, and carry on.'
    : '';
  return `[This message answers the questions you asked with ask_learner:\n${lines.join('\n')}${blank}]`;
}
