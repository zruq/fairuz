import { createHash } from 'node:crypto';
import {
  type AssessmentChoice,
  type AssessmentItem,
  AssessmentItemKindSchema,
  AssessmentModeSchema,
  type AssessmentPayload,
  choiceLetter,
  isChoiceItem,
  isWithHelp,
  SAVE_QUIZ_TOOL,
  type ToolJsonDefinition,
} from '@fairuz/contracts';
import { CITATION, said, SAVED_ITEM } from './saved-item.ts';

export const QUIZ_TOOLS: ToolJsonDefinition[] = [
  {
    name: SAVE_QUIZ_TOOL,
    description:
      'Save a quiz for the learner. They open it from a card under your reply and answer it there, so do not repeat its questions in the chat. Work out every answer before you save it, with run_python_sandbox where that takes a calculation. Write all math as LaTeX in $...$, in every field, never as plain Unicode like GL_n(R).',
    jsonSchema: {
      type: 'object',
      properties: {
        ...SAVED_ITEM('a quiz'),
        mode: {
          type: 'string',
          enum: AssessmentModeSchema.options,
          description:
            'practice: to practise, when nothing else fits. timed: like an exam, against the clock. diagnostic: what they know without help. Its result decides what you do next, and comes back to this chat by itself.',
        },
        timeLimitSeconds: {
          type: 'integer',
          description: 'Always for timed, and only there: without it they have 15 minutes',
        },
        instructions: said(
          'Only what the questions leave open. How to answer and that answers are saved is on the page already, and so is an “I don’t know yet” button in a diagnostic one: never ask them to write that they do not know.',
        ),
        nextStep: said(
          'For diagnostic, for one with a `mistakeId`, for a step of their plan, and when you told them what follows it: one sentence on what you will do with the result, which then comes back here and has you reply at once. Leave it out of any other practice quiz or exam. The learner does not see it.',
        ),
        mistakeId: said('Only for a quiz about one of their mistakes'),
        items: {
          type: 'array',
          minItems: 1,
          description: 'The questions, in order',
          items: {
            type: 'object',
            properties: {
              id: said('Another one for each question, such as q1'),
              kind: {
                type: 'string',
                enum: AssessmentItemKindSchema.options,
                description:
                  'mcq: they choose. short_answer and free_response: they write, and it is graded by `rubric`. Let them write what they have to produce, such as a proof, a translation or a reading of a passage.',
              },
              prompt: said('The question, clear on its own'),
              choices: {
                type: 'array',
                description:
                  'Only for mcq, two or more, all about as long and as exact as the right one, the wrong ones from mistakes that people really make. The page mixes them: never refer to one by its letter or place.',
                items: {
                  type: 'object',
                  properties: {
                    text: said('What they can choose'),
                    right: {
                      type: 'boolean',
                      description:
                        'Whether it is right. With several, which are harder to guess, the page asks for all that apply.',
                    },
                    why: said(
                      'Why it is right, or the misconception that makes it tempting, in a short sentence. Shown once they have answered.',
                    ),
                  },
                  required: ['text', 'right', 'why'],
                },
              },
              expectedAnswer: said('For a written answer: a model answer'),
              explanation: said('How to get to the answer. Shown once they have answered.'),
              rubric: said(
                'For a written answer: 2 to 4 criteria that can be checked, one on each line',
              ),
              hints: {
                type: 'array',
                items: { type: 'string' },
                description: 'Only for practice: from a nudge to a strong hint',
              },
              topic: said(
                'The one idea it tests, in a few plain words, as the book calls it: “Quotient groups”, not “Chapter 3” or “Group theory”. The same words for the same idea in every quiz, which is how the learner sees across quizzes what they know.',
              ),
              citation: {
                ...CITATION,
                description: 'The page it is about, when it is from a file',
              },
            },
            required: ['id', 'kind', 'prompt', 'explanation', 'topic'],
          },
        },
      },
      required: ['title', 'mode', 'items'],
    },
  },
];

const sizeOf = ({ text }: AssessmentChoice) => Number(text.replaceAll('$', ''));
const hashOf = ({ text }: AssessmentChoice) => createHash('sha256').update(text).digest('hex');

/**
 * Models put the right choice in the same few places, also when they are told not to, so it stands where
 * its words put it. That is no order anybody can see, but “True” and “False” have the same one at every
 * question. Numbers go by size. Since the tool says that the page mixes them, Claude writes the right one
 * first in four of five questions, which nobody may see: one does not go without the other.
 */
function mixed(choices: readonly AssessmentChoice[]): AssessmentChoice[] {
  const areNumbers = choices.every((choice) => Number.isFinite(sizeOf(choice)));
  return choices
    .toSorted((a, b) => (areNumbers ? sizeOf(a) - sizeOf(b) : hashOf(a).localeCompare(hashOf(b))))
    .map((choice, i) => ({ ...choice, id: choiceLetter(i).toLowerCase() }));
}

/**
 * A question that was there before keeps its places and its ids, however it is sent: somebody can be
 * answering it, and the tutor often has only the order it wrote it in. So a choice is known by its words. One in
 * other words goes where a place is free now, and one more to the end.
 */
function inPlace(
  sent: readonly AssessmentChoice[],
  saved: readonly AssessmentChoice[],
): AssessmentChoice[] {
  const left = [...sent];
  const known = saved.map(({ id, text }) => {
    const at = left.findIndex((choice) => choice.text === text);
    return { id, choice: at < 0 ? undefined : left.splice(at, 1)[0] };
  });
  const places = known.map(({ id, choice }) => ({ id, choice: choice ?? left.shift() }));
  const ids = [...saved, ...left].map((_, i) => choiceLetter(i).toLowerCase());
  const free = ids.filter((letter) => !saved.some(({ id }) => id === letter));
  return [...places, ...left.map((choice) => ({ id: free.shift()!, choice }))].flatMap(
    ({ id, choice }) => (choice ? [{ ...choice, id }] : []),
  );
}

/** Without a word in common it is another question, whatever its id. */
function placed(item: AssessmentItem, was: AssessmentPayload | undefined): AssessmentChoice[] {
  const saved = was?.items.find(({ id }) => id === item.id)?.choices ?? [];
  const isKnown = saved.some(({ text }) => item.choices.some((choice) => choice.text === text));
  return isKnown ? inPlace(item.choices, saved) : mixed(item.choices);
}

/**
 * As it is saved. A quiz without help has no hints, since nobody ever sees them. What shows what they know
 * has only questions that can be marked, since what comes next goes by the result. How many it has and
 * of which kind is the tutor's call. `was` is the quiz that it takes the place of.
 */
export function quizToSave(sent: AssessmentPayload, was?: AssessmentPayload): AssessmentPayload {
  const { mode } = sent;
  const items = sent.items.map((item) => ({ ...item, choices: placed(item, was) }));
  const quiz = { ...sent, items };
  if (isWithHelp(quiz)) return quiz;
  const unmarkable = items.filter(
    ({ kind, expectedAnswer, rubric }) =>
      mode === 'diagnostic' && kind !== 'mcq' && !rubric?.trim() && !expectedAnswer?.trim(),
  );
  if (unmarkable.length > 0) {
    const ids = unmarkable.map(({ id }) => id).join(', ');
    throw new Error(
      `In a diagnostic quiz every written question needs a rubric or an expectedAnswer. These have none: ${ids}.`,
    );
  }
  return { ...quiz, items: items.map((item) => ({ ...item, hints: [] })) };
}

/** What the tutor is told once it is saved: not all of it again, which it has just written. */
export const describeQuiz = (id: string, { mode, items }: AssessmentPayload) => ({
  artifactId: id,
  mode,
  questions: items.length,
  ...(items.some(isChoiceItem)
    ? { choices: 'Mixed. Read them with get_artifact before you speak of one by its letter.' }
    : {}),
});
