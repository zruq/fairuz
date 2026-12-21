import { z } from 'zod';
import { DaySchema } from './days.ts';
import { parseIfJson } from './lenient.ts';

/**
 * Working on something with the tutor, step by step, in a chat of its own. Where the
 * learner is with it is kept here, beside that chat, and not in what it is a part of: so Undo there
 * never touches it, and nobody has to carry it along.
 */

/** The bundled Skill for working on a part of an item of a plugin, whose own recipe comes with it. */
export const WORK_SKILL_ID = 'work-step-by-step';

/** What the work is a part of: an item of a plugin. As a tab names it. */
export const WorkSourceSchema = z.object({
  kind: z.literal('plugin_item'),
  id: z.string().min(1),
});
export type WorkSource = z.infer<typeof WorkSourceSchema>;

/** What the tutor marked in a note, by the words of the line: a changed line loses its mark. */
export const WorkMarkSchema = z.object({ line: z.string().min(1), ok: z.boolean() });
export type WorkMark = z.infer<typeof WorkMarkSchema>;

/** A line of a note without its Markdown and spacing, to find it again by its words. */
export const lineKey = (line: string): string =>
  line
    .normalize('NFKC')
    // A task in a list, or a list in a quote, begins with more than one.
    .replace(/^(?:\s*(?:[-*+]|\d+[.)]|#{1,6}|>|\[[ xX]\])\s+)+/u, '')
    .replace(/[*_`~$\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();

/** What the tutor says of work that was handed in. */
export const REVIEW_WORK_TOOL = 'review_work';
export const ReviewWorkToolInputSchema = z.object({
  right: z.boolean(),
  marks: z
    .preprocess(
      parseIfJson,
      z.array(z.object({ line: z.string().trim().min(1).max(600), ok: z.boolean() })).max(100),
    )
    .default([]),
});
export type ReviewWorkToolInput = z.infer<typeof ReviewWorkToolInputSchema>;

/** `asked` until the tutor has said whether the work is right. */
export const WORK_REVIEWS = ['asked', 'open', 'right'] as const;

// --- What there is to do ---

export const WORK_MAX_PARTS = 500;
export const WORK_MAX_STEPS = 12;
/** It goes out with every message of the chat. */
export const WORK_ABOUT_MAX_CHARS = 2_000;
export const WORK_TITLE_MAX_CHARS = 160;
export const WORK_TEXT_MAX_CHARS = 400;
export const WORK_START_MAX_CHARS = 2_000;
export const WORK_SEARCH_MAX_CHARS = 200;
export const WORK_ID_MAX_CHARS = 200;
export const WORK_MAX_MINUTES = 24 * 60;

const WorkIdSchema = z.string().min(1).max(WORK_ID_MAX_CHARS);

export const WorkPagesSchema = z.object({
  resourceId: z.string().min(1),
  /** Pages of the file, first and last. */
  from: z.number().int().positive(),
  to: z.number().int().positive(),
});
export type WorkPages = z.infer<typeof WorkPagesSchema>;

/** What a step is done in, which core brings to the screen, and makes where it is not there yet. */
export const DoneInSchema = z.union([
  /** The note of the part. `start` is what it begins with, in Markdown. */
  z.object({ note: z.object({ start: z.string().max(WORK_START_MAX_CHARS).default('') }) }),
  /** What the learner draws in, of whichever plugin has that. */
  z.object({ drawing: z.literal(true) }),
  /** An item of a plugin that is there already. */
  z.object({ itemId: z.string().min(1).max(200) }),
  /**
   * The item that the part is of. It has no id yet when it is made, and a copy has another one, so
   * the server puts that in: nobody else ever sees this.
   */
  z.object({ thisItem: z.literal(true) }),
  /** The quiz that the tutor makes for the part. */
  z.object({ quiz: z.literal(true) }),
]);
export type DoneIn = z.infer<typeof DoneInSchema>;

/**
 * One thing to do. It has no kind: what it is done in, what is open beside it and whose turn it is say
 * all that core has to know.
 */
export const WorkStepSchema = z.object({
  id: WorkIdSchema,
  /** One instruction, in the learner's language. */
  text: z.string().min(1).max(WORK_TEXT_MAX_CHARS),
  /** Null for what is done in the chat or off the screen. */
  doneIn: DoneInSchema.nullable().default(null),
  /** Open beside it, or what there is to read. */
  pages: WorkPagesSchema.nullable().default(null),
  /**
   * Whether they read, for a step that is done in none of the above. Null goes by `pages`. True is also
   * for what is in none of their files, and false for what they do off the screen with the book open,
   * such as saying a dialogue aloud.
   */
  isReading: z.boolean().nullable().default(null),
  /** Done without looking: the files of the part, and of its other steps, go out of sight. */
  isFromMemory: z.boolean().default(false),
  /** They look something up: the words to search for, or empty when those are for them to find. */
  searchFor: z.string().max(WORK_SEARCH_MAX_CHARS).nullable().default(null),
  /** The tutor speaks first at it: a conversation, or something it has to make. */
  tutorBegins: z.boolean().default(false),
  /** The tutor looks at the work before the learner goes on. */
  isHandedIn: z.boolean().default(false),
  /** Only there to put right the work of the step before it: skipped when that was right. */
  isToCorrect: z.boolean().default(false),
  /** What the tutor should know of it that `text` does not say, such as “aloud”. */
  forTutor: z.string().max(WORK_TEXT_MAX_CHARS).default(''),
  /** What it is done in was deleted, or is out of sight, so that `doneIn` is null now. Not saved. */
  isMissing: z.boolean().default(false),
});
export type WorkStep = z.infer<typeof WorkStepSchema>;

/** What is worked on in one chat, made from what it is a part of. */
export const WorkPartSchema = z.object({
  id: WorkIdSchema,
  /** The chat and the note are called this too. */
  title: z.string().min(1).max(WORK_TITLE_MAX_CHARS),
  /** What the tutor should know of it. */
  about: z.string().max(WORK_ABOUT_MAX_CHARS).default(''),
  /** Where it is in their files, if it is about a place there. */
  pages: WorkPagesSchema.nullable().default(null),
  steps: z.array(WorkStepSchema).min(1).max(WORK_MAX_STEPS),
  /** Not until the tutor has said how to go about it: then `steps` has the one that stands in. */
  isLaidOut: z.boolean().default(true),
  isDone: z.boolean().default(false),
  /** Those with the same one belong together: the tutor hears of their chats. */
  group: z.string().max(WORK_ID_MAX_CHARS).nullable().default(null),
  /** Its quiz, where that is kept with the part and not with the place. */
  quizId: z.string().min(1).nullable().default(null),
  /** How long it should take, where that is known. The tutor hears it next to how long it took. */
  minutes: z.number().positive().max(WORK_MAX_MINUTES).nullable().default(null),
});
export type WorkPart = z.infer<typeof WorkPartSchema>;

/**
 * All that can be worked on in an item of a plugin, as it is saved with it. Whoever saves them says all
 * of it: the defaults are for what was saved by an earlier version.
 */
export const WorkPartsSchema = z.array(WorkPartSchema).max(WORK_MAX_PARTS) as unknown as z.ZodType<
  WorkPart[],
  WorkPart[]
>;

/** What stands in for the steps of a part until the tutor has laid them out: it begins with that. */
export const STAND_IN_STEP_ID = 'to-lay-out';

/** Which part of what. */
export const WorkRefSchema = z.object({ source: WorkSourceSchema, partId: z.string().min(1) });
export type WorkRef = z.infer<typeof WorkRefSchema>;

export const isSameSource = (a: WorkSource, b: WorkSource): boolean =>
  a.kind === b.kind && a.id === b.id;
export const isSamePart = (a: WorkRef, b: WorkRef): boolean =>
  a.partId === b.partId && isSameSource(a.source, b.source);

/** What a step is, by what there is to it. Null for one that says it all in its text. */
export type WorkStepKind =
  | 'read'
  | 'note'
  | 'drawing'
  | 'item'
  | 'quiz'
  | 'talk'
  | 'search'
  | 'away';
export function kindOfStep(step: WorkStep): WorkStepKind | null {
  const { doneIn } = step;
  if (doneIn) {
    if ('note' in doneIn) return 'note';
    if ('drawing' in doneIn) return 'drawing';
    return 'quiz' in doneIn ? 'quiz' : 'item';
  }
  if (step.tutorBegins) return 'talk';
  if (step.searchFor !== null) return 'search';
  if (step.isReading ?? step.pages !== null) return 'read';
  return step.isFromMemory || step.pages ? 'away' : null;
}

// --- Where the learner is ---

/** Where the learner is with a part, and what it is done in. It changes while they are at it. */
export const WorkStateSchema = z.object({
  /** The step they are at, from 0, and its id: by that it is found when the steps are others now. */
  at: z.number().int().min(0).default(0),
  stepId: z.string().min(1).nullable().default(null),
  noteId: z.string().min(1).nullable().default(null),
  /** What they draw in: an item of a plugin. */
  boardId: z.string().min(1).nullable().default(null),
  /** The quiz that the tutor made for it, where the part does not say so itself. */
  quizId: z.string().min(1).nullable().default(null),
  /** The sitting of its quiz that its item took in last, in this try. */
  countedRunId: z.string().min(1).nullable().default(null),
  /** Being done once more. It stays done where it is a part of. */
  again: z.boolean().default(false),
  /** Which try this is, from 0: what belongs to one is not taken for another. */
  round: z.number().int().min(0).default(0),
  /** The steps the tutor has spoken at in this try, by their ids. */
  begun: z.array(z.string()).default([]),
  /** The steps that what they are done in said were finished, in this try. */
  finished: z.array(z.string()).default([]),
  /** How the work of this step stands, once it was handed in. */
  review: z.enum(WORK_REVIEWS).nullable().default(null),
  marks: z.array(WorkMarkSchema).default([]),
  /** When this try began, and when they were done with it. Null for what is not known. */
  startedAt: z.string().min(1).nullable().default(null),
  doneAt: z.string().min(1).nullable().default(null),
  /** How long they were at it in the app in this try: not on paper, and not while nobody was there. */
  seconds: z.number().int().min(0).default(0),
  /**
   * In this try: how often they handed work in, how often the tutor said whether it was right, and how
   * often it said that something was not. Work that it never spoke of is not right for that.
   */
  handIns: z.number().int().min(0).default(0),
  reviews: z.number().int().min(0).default(0),
  notRight: z.number().int().min(0).default(0),
});
export type WorkState = z.infer<typeof WorkStateSchema>;

export const PartWorkSchema = WorkStateSchema.extend({
  /** The chat the tutor works on it in with them. Null once that is deleted. */
  threadId: z.string().min(1).nullable().default(null),
});
export type PartWork = z.infer<typeof PartWorkSchema>;

export const WorkPlaceSchema = PartWorkSchema.extend({
  source: WorkSourceSchema,
  partId: z.string().min(1),
  projectId: z.string().min(1),
});
export type WorkPlace = z.infer<typeof WorkPlaceSchema>;

type At = Pick<PartWork, 'at' | 'stepId'>;

/** The step they are at. Without that one, the one in its place, or the last when there are fewer. */
export function stepIndexOf({ steps }: Pick<WorkPart, 'steps'>, place: At | null): number {
  const same = place?.stepId ? steps.findIndex(({ id }) => id === place.stepId) : -1;
  return same >= 0 ? same : Math.min(place?.at ?? 0, steps.length - 1);
}
export const stepOfPart = (part: Pick<WorkPart, 'steps'>, place: At | null): WorkStep =>
  part.steps[stepIndexOf(part, place)]!;

/** Begun, and not done yet, or being done once more. */
export const isPartUnderWay = (
  { isDone }: Pick<WorkPart, 'isDone'>,
  place: Pick<PartWork, 'again'> | null,
): boolean => place !== null && (!isDone || place.again);

export const quizOfPart = (
  part: Pick<WorkPart, 'quizId'>,
  place: Pick<PartWork, 'quizId'> | null,
): string | null => part.quizId ?? place?.quizId ?? null;

/** The step is the tutor's to begin: a conversation, or a quiz that is not there yet. */
export const beginsWithTutor = (step: WorkStep, quizId: string | null): boolean =>
  step.tutorBegins || (kindOfStep(step) === 'quiz' && quizId === null);

/** A place as the window gets it. */
export const WorkPlaceInWindowSchema = WorkPlaceSchema.extend({
  /**
   * What is worked on there: null while there is no such part, or its plugin is off.
   */
  part: WorkPartSchema.nullable().default(null),
});
export type WorkPlaceInWindow = z.infer<typeof WorkPlaceInWindowSchema>;

export const WorkListResultSchema = z.object({ places: z.array(WorkPlaceInWindowSchema) });
export const WorkPlaceResultSchema = z.object({ place: WorkPlaceInWindowSchema });
/** How many were right, of those that were marked. */
export const QuizScoreSchema = z.object({
  right: z.number().int().min(0),
  total: z.number().int().positive(),
});
export type QuizScore = z.infer<typeof QuizScoreSchema>;

/** A quiz of a part of an item, taken in one sitting with all of its questions, and marked. */
export const TakenQuizSchema = z.object({
  itemId: z.string().min(1),
  partId: z.string().min(1),
  quizId: z.string().min(1),
  /** The sitting. */
  runId: z.string().min(1),
  /** When it was handed in. */
  day: DaySchema,
  /** Null when it says nothing, as when some of it could not be marked. */
  score: QuizScoreSchema.nullable(),
  /** What the item was given of this sitting last, when its marks are others now. Null for a new one. */
  before: z.object({ score: QuizScoreSchema.nullable() }).nullable(),
});
export type TakenQuiz = z.infer<typeof TakenQuizSchema>;
export const TakenQuizzesResultSchema = z.object({ quizzes: z.array(TakenQuizSchema) });

/** Null for what they never began. */
export const WorkFinishResultSchema = z.object({ place: WorkPlaceInWindowSchema.nullable() });
