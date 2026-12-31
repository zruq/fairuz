import { z } from 'zod';
import { parseIfJson } from './lenient.ts';
import { ErrorTypeSchema, PassageSchema, TopicNameSchema } from './primitives.ts';
import { ServerMessageSchema } from './server-messages.ts';

/**
 * A mistake the tutor flagged, and its page, which is saved work of this kind. It is about one idea,
 * and holds each thing that is wrong about it as a point of its own: what was misunderstood is
 * explained in the learner's own words, and what is to be known by heart is tried again.
 */

export const LOG_MISTAKE_TOOL = 'log_mistake';
export const UPDATE_MISTAKE_TOOL = 'update_mistake';
/** Makes the quiz about a mistake. */
export const MISTAKE_QUIZ_SKILL_ID = 'practice-drill';

/** One sentence that says one thing, with room for its formulas. */
export const MISTAKE_RIGHT_MAX_CHARS = 240;
export const MISTAKE_SAID_MAX_CHARS = 300;
export const MISTAKE_WORDS_MAX_CHARS = 2000;
export const MISTAKE_MAX_POINTS = 12;
export const MISTAKE_MAX_TO_DO = 5;
/** Of one point, the last of them. */
const MAX_SAID = 5;
const MAX_TRIES = 30;

const text = (maxChars: number) => z.string().trim().min(1).max(maxChars);
/** Models leave out what does not apply, or send it empty. */
const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);
const page = z.coerce.number().int().positive();
const time = z.string().min(1);
const listOf = <T extends z.ZodType>(schema: T, max: number) =>
  z.preprocess((value) => parseIfJson(value) ?? [], z.array(schema).max(max));

/** Something to know by heart: a word, a date, a rule. */
const RecallSchema = z.object({
  ask: text(300),
  answer: text(300),
  /** Other ways to write it that are just as right. */
  also: listOf(text(300), 8).catch([]).default([]),
  /** Where the book has it. These words are covered there until the learner has tried. */
  place: optional(
    z.object({ resourceId: z.string().min(1), pageNum: page, words: text(200) }).nullable(),
  ),
});
export type MistakeRecall = z.infer<typeof RecallSchema>;

const TrySchema = z.object({
  at: time,
  answer: z.string(),
  isRight: z.boolean(),
  /** It showed that they know it now. */
  isOver: z.boolean().default(false),
});
export type MistakeTry = z.infer<typeof TrySchema>;

/** One thing that is wrong about the idea. */
export const MistakePointSchema = z.object({
  id: z.string().min(1),
  /** What the learner said that showed it, in their words, the last at the end. */
  said: z.array(z.object({ words: z.string().min(1), at: time })).default([]),
  /** What holds instead. For something to know by heart: what helps to keep it. */
  right: z.string().min(1),
  addedAt: time,
  /** They said it right since, or knew it on a later day. That does not put the mistake away. */
  clearedAt: time.nullable().default(null),
  /** Null for something to understand. */
  recall: RecallSchema.nullable().default(null),
  /** Of what is to know by heart, the last one at the end. */
  tries: z.array(TrySchema).default([]),
});
export type MistakePoint = z.infer<typeof MistakePointSchema>;
export type MistakeRecallPoint = MistakePoint & { recall: MistakeRecall };

export const isByHeart = (point: MistakePoint): point is MistakeRecallPoint =>
  point.recall !== null;

const what = text(160);

/** What the tutor recommends to do about it. The quiz is always there, so it is not among these. */
export const MistakeToDoSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('read'),
    what,
    resourceId: z.string().min(1),
    pageNum: page,
    firstWords: optional(PassageSchema.shape.firstWords),
    lastWords: optional(PassageSchema.shape.lastWords),
  }),
  /** A study aid, which is made once they ask for it. */
  z.object({ kind: z.literal('aid'), what, skillId: z.string().min(1) }),
  /** Something that is there already, such as an activity that was made for it. */
  z.object({
    kind: z.literal('item'),
    what,
    item: z.object({ kind: z.enum(['artifact', 'plugin_item']), id: z.string().min(1) }),
  }),
]);
export type MistakeToDo = z.infer<typeof MistakeToDoSchema>;
export type MistakeReading = Extract<MistakeToDo, { kind: 'read' }>;

const WordsCheckSchema = z.object({
  /** Which one it is, so that a late answer never lands on other words. */
  id: z.string().min(1),
  status: z.enum(['pending', 'done', 'failed']),
  /** Nothing is left that they get wrong. */
  isUnderstood: z.boolean().default(false),
  reply: z.string().default(''),
  /** The AI that read it. No other is told of it later. */
  readBy: z.string().nullable().default(null),
  error: ServerMessageSchema.nullable().default(null),
});
export type MistakeWordsCheck = z.infer<typeof WordsCheckSchema>;

export const MistakePayloadSchema = z.object({
  points: z.array(MistakePointSchema).default([]),
  toDo: z.array(MistakeToDoSchema).default([]),
  /** The idea in the learner's own words, and what the tutor said to them. */
  words: z.string().max(MISTAKE_WORDS_MAX_CHARS).default(''),
  check: WordsCheckSchema.nullable().default(null),
  /** The chat that goes on from what the tutor said to them. It can be gone. */
  chatId: z.string().min(1).nullable().default(null),
});
export type MistakePayload = z.infer<typeof MistakePayloadSchema>;

/**
 * Whether what holds instead is for them to find: something is still missing in their own words, or these
 * are being looked at. Its page covers it then, and nothing else may show it.
 */
export const isLeftToFind = (
  { clearedAt }: Pick<MistakePoint, 'clearedAt'>,
  { check }: Pick<MistakePayload, 'check'>,
): boolean => {
  if (check === null) return false;
  if (check.status === 'pending') return true;
  return clearedAt === null && !(check.status === 'done' && check.isUnderstood);
};

/** Where the learner is with a mistake. What it is about is in its page. */
export const MistakeSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  /** Its page. */
  artifactId: z.string().min(1),
  /** The chat it came up in. */
  threadId: z.string().min(1).nullable().default(null),
  errorType: ErrorTypeSchema,
  topic: z.string().min(1),
  resolved: z.boolean().default(false),
  resolvedAt: z.string().min(1).nullable().default(null),
  resolvedBy: z.enum(['learner', 'tutor']).nullable().default(null),
  /** How often it came back after it was put away. */
  timesReopened: z.number().int().min(0).default(0),
  /** The last quiz about it that was handed in. */
  lastQuiz: z
    .object({
      artifactId: z.string().min(1),
      correct: z.number().int().min(0),
      total: z.number().int().min(0),
      submittedAt: z.string().min(1),
    })
    .nullable()
    .default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type Mistake = z.infer<typeof MistakeSchema>;

export const UpdateMistakeInputSchema = z.object({
  mistakeId: z.string().min(1),
  resolved: z.boolean(),
});
export type UpdateMistakeInput = z.infer<typeof UpdateMistakeInputSchema>;

const said = z.string().trim().max(MISTAKE_SAID_MAX_CHARS);
const right = text(MISTAKE_RIGHT_MAX_CHARS);
const recall = z.preprocess((value) => parseIfJson(value) ?? null, RecallSchema.nullable());

/** What the tutor sends of something to do: a place to read, a study aid, or an item. */
const SentToDoSchema = z.object({
  what,
  resourceId: optional(z.string().min(1)),
  pageNum: optional(page),
  firstWords: optional(PassageSchema.shape.firstWords),
  lastWords: optional(PassageSchema.shape.lastWords),
  recipe: optional(z.string().trim().min(1)),
  itemId: optional(z.string().trim().min(1)),
});
export type SentMistakeToDo = z.infer<typeof SentToDoSchema>;
const sentToDo = listOf(SentToDoSchema, MISTAKE_MAX_TO_DO);

export const LogMistakeToolInputSchema = z.object({
  errorType: ErrorTypeSchema,
  topic: TopicNameSchema,
  points: listOf(
    z.object({ said: said.default(''), right, recall: recall.default(null) }),
    MISTAKE_MAX_POINTS,
  ).refine((points) => points.length > 0, 'Name at least one thing that is wrong.'),
  toDo: sentToDo.default([]),
});
export type LogMistakeToolInput = z.infer<typeof LogMistakeToolInputSchema>;

/** Of a point that is there, only what changes. One without an `id` is new. */
const SentPointSchema = z
  .object({
    id: optional(z.string().trim().min(1)),
    said: said.optional(),
    right: right.optional(),
    cleared: z.boolean().optional(),
    /** Sent empty, it does not mean that there is nothing to know by heart any more. */
    recall: recall.optional(),
  })
  .refine(({ id, right }) => id || right, 'A new point needs `right`.');
export type SentMistakePoint = z.infer<typeof SentPointSchema>;

/** `update_mistake`: one they no longer make, one that came back, or what is on its page. */
export const UpdateMistakeToolInputSchema = z.object({
  mistakeId: z.string().min(1),
  resolved: z.boolean().optional(),
  topic: TopicNameSchema.optional(),
  points: listOf(SentPointSchema, MISTAKE_MAX_POINTS).optional(),
  toDo: sentToDo.optional(),
});
export type UpdateMistakeToolInput = z.infer<typeof UpdateMistakeToolInputSchema>;

/** Vowel marks of Arabic and Hebrew, which are mostly left out, and the line that stretches a word. */
const LEFT_OUT = /[\u064B-\u065F]|\u0670|\u0640|[\u0591-\u05C7]/gu;

/** What can stand around an answer. Not a sign that is part of it, as in −1, 50 % or C#. */
const AROUND = /^[\s.,;:!?،؛؟。“”"«»‹›„']+|[\s.,;:!?،؛؟。“”"«»‹›„']+$/gu;

/** How an answer is compared: without capitals, vowel marks, and what stands around it. */
const answerKey = (answer: string): string =>
  answer
    .normalize('NFKC')
    .replace(LEFT_OUT, '')
    .toLocaleLowerCase()
    .replace(/[’‘ʼ]/gu, "'")
    .replace(/[−–]/gu, '-')
    .replace(AROUND, '')
    .replace(/\s+/gu, ' ');

/** Whether the learner wrote what is to be known, in one of its ways. */
export function isRecalled({ answer, also }: Pick<MistakeRecall, 'answer' | 'also'>, said: string) {
  const key = answerKey(said);
  return key !== '' && [answer, ...also].some((right) => answerKey(right) === key);
}

export const withTry = (point: MistakePoint, made: MistakeTry): MistakePoint => ({
  ...point,
  tries: [...point.tries, made].slice(-MAX_TRIES),
});

/** The same thing went wrong once more. What was said already is not said again. */
export const withSaid = (point: MistakePoint, words: string, at: string): MistakePoint => ({
  ...point,
  said: [...point.said.filter((said) => said.words !== words), { words, at }].slice(-MAX_SAID),
});

/** A mistake as a text, for an export, a note and a preview. */
export function mistakeMarkdown(
  { points, toDo, words }: Pick<MistakePayload, 'points' | 'toDo' | 'words'>,
  cite: (place: { resourceId: string; pageNum: number }) => string,
  /** Where what is to be known by heart must not be given away. */
  { hidesAnswers = false }: { hidesAnswers?: boolean } = {},
): string {
  const parts = points.map((point) => {
    const { said, right, recall } = point;
    if (recall && hidesAnswers) return `**${recall.ask}**`;
    const quoted = said.map((one) => one.words.replace(/^/gm, '> ')).join('\n>\n');
    const asked = recall && `**${recall.ask}** ${recall.answer}`;
    return [quoted, asked, right].filter(Boolean).join('\n\n');
  });
  const toRead = toDo
    .flatMap((thing) =>
      thing.kind === 'read' ? [[`- ${thing.what}`, cite(thing)].filter(Boolean).join(' ')] : [],
    )
    .join('\n');
  return [...parts, toRead, words].filter(Boolean).join('\n\n');
}
