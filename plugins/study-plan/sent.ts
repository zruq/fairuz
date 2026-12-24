import { z } from 'zod';
import {
  PLAN_MINUTES_MAX,
  PLAN_MINUTES_MIN,
  PLAN_WEEKDAYS,
  PlanDaySchema,
  PlanItemKindSchema,
  PlanPrioritySchema,
  PlanStepKindSchema,
  PlanTopicStateSchema,
  REPEAT_AFTER_DAYS,
} from './plan';

/**
 * What the tutor sends to `study_plan_make` and `study_plan_change`, as `plugin.json` describes it. To
 * the tutor a plan is an item and each thing to do in it a part, as in what Fairuz tells it of the work.
 */

export const MAX_TOPICS = 40;
export const MAX_PARTS = 150;
/** With one for each time that something comes back. */
export const MAX_ITEMS = 400;

/** Models sometimes send nested lists as JSON text. */
function listOf<T extends z.ZodType>(item: T, max: number) {
  return z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }, z.array(item).max(max));
}

const SentPagesShape = {
  resourceId: z.string().min(1).optional(),
  pageFrom: z.number().int().positive().optional(),
  pageTo: z.number().int().positive().optional(),
};

export const SentTopicSchema = z.object({
  id: z.string().trim().min(1).max(60),
  title: z.string().trim().min(1).max(120),
  outcome: z.string().trim().max(300).default(''),
  question: z.string().trim().max(600).default(''),
  ...SentPagesShape,
  priority: PlanPrioritySchema.default('core'),
  state: PlanTopicStateSchema.default('new'),
  note: z.string().trim().max(300).default(''),
});
export type SentTopic = z.infer<typeof SentTopicSchema>;

export const MAX_STEPS = 6;

export const SentStepSchema = z.object({
  kind: PlanStepKindSchema,
  /** As long as Fairuz lets the text of a step be. For one that is longer the whole plan is sent again. */
  text: z.string().trim().min(1).max(400),
  ...SentPagesShape,
  start: z.string().max(1500).default(''),
  check: z.boolean().default(false),
  corrects: z.boolean().default(false),
});
export type SentStep = z.infer<typeof SentStepSchema>;

const WhySchema = z.string().trim().max(300);

/** None at all is no wait: null, for its place in the plan. */
const waitFrom = (days: number) =>
  days < 1 ? null : Math.min(365, Math.max(REPEAT_AFTER_DAYS, Math.round(days)));
const WaitSchema = z.number().transform(waitFrom);
/** One number for each time that it comes back. Models send a single one without a list, and with one. */
const DaysLaterSchema = z.preprocess(
  (value) => (typeof value === 'number' ? [value] : value),
  listOf(WaitSchema, 12),
);
const OneWaitSchema = z.preprocess(
  (value) => (Array.isArray(value) && value.length === 1 ? (value[0] as unknown) : value),
  WaitSchema,
);

export const SentPartSchema = z.object({
  topicId: z.string().trim().min(1).nullable().optional(),
  kind: PlanItemKindSchema,
  title: z.string().trim().min(1).max(160),
  minutes: z.number().min(5).max(480).transform(Math.round),
  ...SentPagesShape,
  why: WhySchema.default(''),
  steps: listOf(SentStepSchema, MAX_STEPS).default([]),
  daysLater: DaysLaterSchema.default([]),
  atEnd: z.boolean().default(false),
  daysBeforeExam: z
    .number()
    .transform((days) => (days > 0 ? Math.ceil(days) : undefined))
    .optional(),
});
export type SentPart = z.infer<typeof SentPartSchema>;

const WeekdaysSchema = listOf(z.enum(PLAN_WEEKDAYS), 7).pipe(z.array(z.enum(PLAN_WEEKDAYS)).min(1));
const MinutesSchema = z.number().min(PLAN_MINUTES_MIN).max(PLAN_MINUTES_MAX);

export const MakeInputSchema = z.object({
  itemId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(160),
  goal: z.string().trim().max(400).default(''),
  scope: z.string().trim().max(200).default(''),
  exam: PlanDaySchema.nullable().default(null),
  minutesPerDay: MinutesSchema.transform(Math.round),
  weekdays: WeekdaysSchema.optional(),
  daysOff: listOf(PlanDaySchema, 200).default([]),
  topics: listOf(SentTopicSchema, MAX_TOPICS),
  parts: listOf(SentPartSchema, MAX_PARTS),
});
export type MakeInput = z.infer<typeof MakeInputSchema>;

const IdListSchema = listOf(z.string().min(1), MAX_PARTS).default([]);

export const ChangeInputSchema = z.object({
  /** The plan. The project's only one when not given. */
  itemId: z.string().min(1).optional(),
  goal: z.string().trim().max(400).optional(),
  scope: z.string().trim().max(200).optional(),
  exam: PlanDaySchema.nullable().optional(),
  minutesPerDay: MinutesSchema.transform(Math.round).optional(),
  weekdays: WeekdaysSchema.optional(),
  daysOff: listOf(PlanDaySchema, 200).default([]),
  daysOn: listOf(PlanDaySchema, 200).default([]),
  moveUp: z.boolean().default(false),
  move: listOf(z.object({ partId: z.string().min(1), day: PlanDaySchema }), 50).default([]),
  leaveOut: IdListSchema,
  putBack: IdListSchema,
  done: IdListSchema,
  topicStates: listOf(
    z.object({
      topicId: z.string().min(1),
      state: PlanTopicStateSchema.optional(),
      note: z.string().trim().max(300).optional(),
      said: z.string().trim().max(300).optional(),
    }),
    MAX_TOPICS,
  ).default([]),
  linkQuizzes: listOf(
    z.object({ partId: z.string().min(1), quizId: z.string().min(1) }),
    50,
  ).default([]),
  addTopics: listOf(SentTopicSchema, MAX_TOPICS).default([]),
  addParts: listOf(
    SentPartSchema.extend({
      /** The part it comes right after. */
      after: z.string().min(1).optional(),
      day: PlanDaySchema.optional(),
    }),
    MAX_PARTS,
  ).default([]),
  change: listOf(
    z.object({
      partId: z.string().min(1),
      title: z.string().trim().min(1).max(160).optional(),
      minutes: z.number().min(5).max(480).transform(Math.round).optional(),
      ...SentPagesShape,
      why: WhySchema.optional(),
      steps: listOf(SentStepSchema, MAX_STEPS).optional(),
      daysLater: OneWaitSchema.optional(),
    }),
    MAX_PARTS,
  ).default([]),
});
export type ChangeInput = z.infer<typeof ChangeInputSchema>;
