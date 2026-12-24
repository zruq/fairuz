import type { WorkPart, WorkProgress, WorkStep } from 'fairuz/next';
import { z } from 'zod';
import { addDays, DaySchema, type Now, weekdayOf } from './days';

/**
 * Study plans: topics tied to pages, and things to do on them. The tutor says what to do, in
 * what order and how long it takes, and this puts it on days. Days are `YYYY-MM-DD` in the learner's
 * own time zone.
 */

/** 0 Sunday to 6 Saturday, by the names the tutor uses. */
export const PLAN_WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export const PlanDaySchema = DaySchema;

/** Pages of a file, first and last. */
export const PlanPagesSchema = z.object({
  resourceId: z.string().min(1),
  from: z.number().int().positive(),
  to: z.number().int().positive(),
});
export type PlanPages = z.infer<typeof PlanPagesSchema>;

/** `unchecked` is read, but never asked about. Shown, never blocking. */
export const TOPIC_STATES = ['new', 'unchecked', 'shaky', 'solid'] as const;
export const PlanTopicStateSchema = z.enum(TOPIC_STATES);
export type PlanTopicState = z.infer<typeof PlanTopicStateSchema>;

/** What goes first when there is not enough time: extras, then useful topics. */
export const PlanPrioritySchema = z.enum(['core', 'useful', 'extra']);

export const PlanTopicSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  /** What the learner can do once it is learned. */
  outcome: z.string().default(''),
  /** A real question they can answer by the end. */
  question: z.string().default(''),
  pages: PlanPagesSchema.nullable().default(null),
  priority: PlanPrioritySchema.default('core'),
  state: PlanTopicStateSchema.default('new'),
  /** The last quiz on it. */
  check: z
    .object({ right: z.number().int().min(0), total: z.number().int().min(1), day: PlanDaySchema })
    .nullable()
    .default(null),
  /** Why the tutor gave it its state, in the learner's language. */
  note: z.string().default(''),
  /**
   * What the learner said of it themselves, such as that they know it from before, or want to keep all
   * of it. It outlasts every quiz, and the tutor hears it at each part of the topic.
   */
  said: z.string().default(''),
});
export type PlanTopic = z.infer<typeof PlanTopicSchema>;

/** Days before a topic comes back, at the least. */
export const REPEAT_AFTER_DAYS = 2;

export const PLAN_ITEM_KINDS = ['read', 'quiz', 'practice'] as const;
export const PlanItemKindSchema = z.enum(PLAN_ITEM_KINDS);
export type PlanItemKind = z.infer<typeof PlanItemKindSchema>;

/** What a step is done with. `away` is off the screen: aloud, from memory, by listening. */
export const PLAN_STEP_KINDS = ['read', 'note', 'board', 'talk', 'quiz', 'search', 'away'] as const;
export const PlanStepKindSchema = z.enum(PLAN_STEP_KINDS);
export type PlanStepKind = z.infer<typeof PlanStepKindSchema>;

export const PlanStepSchema = z.object({
  /** Its own within the item: by it they stay at it when others are laid out. */
  id: z.string().min(1),
  kind: PlanStepKindSchema,
  /** One instruction, in the learner's language. */
  text: z.string().min(1),
  /** What to read, or what stays open beside the work. Without pages the book is put away. */
  pages: PlanPagesSchema.nullable().default(null),
  /** What the note begins with (Markdown), or what to search for. */
  start: z.string().default(''),
  /** The tutor looks at the work before the learner goes on. */
  check: z.boolean().default(false),
  /** Only there to correct the work of the step before it: skipped when that was right. */
  corrects: z.boolean().default(false),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;

export const PlanItemSchema = z.object({
  id: z.string().min(1),
  /** Null for work on everything at once. */
  topicId: z.string().min(1).nullable().default(null),
  kind: PlanItemKindSchema,
  title: z.string().min(1),
  minutes: z.number().int().min(5).max(480).default(30),
  pages: PlanPagesSchema.nullable().default(null),
  /** Why the tutor chose it for this learner, one sentence. */
  why: z.string().default(''),
  /** How to go about it. Empty until the tutor laid it out, which can wait until it is started. */
  steps: z.array(PlanStepSchema).default([]),
  /** Comes back to its topic, or to all that stands before it when it has none. */
  again: z.boolean().default(false),
  /** How many days after the last work on that, if more than the least. Fewer where time is short. */
  waitDays: z.number().int().min(REPEAT_AFTER_DAYS).optional(),
  /** The day it was planned to come back: with no work before it, it waits from then. */
  addedOn: PlanDaySchema.optional(),
  /** Kept for the last study days before the exam. */
  atEnd: z.boolean().default(false),
  /** Not sooner than so many days before the exam, as for a practice exam. */
  daysBeforeExam: z.number().int().positive().optional(),
  /** The quiz made for it. */
  quizId: z.string().min(1).nullable().default(null),
  /** Null when there is no room for it. */
  date: PlanDaySchema.nullable().default(null),
  /** The learner chose the day, so nothing else moves it. */
  pinned: z.boolean().default(false),
  /** They chose it although they keep that day free, so it stays there also then. */
  onFreeDay: z.boolean().default(false),
  leftOut: z.boolean().default(false),
  doneOn: PlanDaySchema.nullable().default(null),
  /** The day it had before somebody moved it to a sooner one: done there, it is done early. */
  plannedFor: PlanDaySchema.nullable().default(null),
  /** Where the last change moved it from. */
  movedFrom: PlanDaySchema.nullable().default(null),
});
export type PlanItem = z.infer<typeof PlanItemSchema>;

export const PLAN_MINUTES_MIN = 10;
export const PLAN_MINUTES_MAX = 600;

export const PlanSettingsSchema = z.object({
  goal: z.string().default(''),
  /** What the plan covers, in a few words. */
  scope: z.string().default(''),
  exam: PlanDaySchema.nullable().default(null),
  minutes: z.number().int().min(PLAN_MINUTES_MIN).max(PLAN_MINUTES_MAX).default(45),
  /** Weekdays to study on, 0 Sunday to 6 Saturday. */
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).default([0, 1, 2, 3, 4, 5, 6]),
});
export type PlanSettings = z.infer<typeof PlanSettingsSchema>;

/** One thing a change did, shown in the learner's language. */
export const PlanActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('exam'), day: PlanDaySchema.nullable() }),
  z.object({ kind: z.literal('minutes'), minutes: z.number() }),
  z.object({ kind: z.literal('weekdays'), weekdays: z.array(z.number()) }),
  /** The learner keeps a day free, or uses it again: in every project, so Undo of it is for all. */
  z.object({
    kind: z.literal('day_off'),
    day: PlanDaySchema,
    /** It was free before, and only lost what they had put there: Undo leaves it free. */
    wasFree: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('day_on'), day: PlanDaySchema }),
  z.object({
    kind: z.literal('moved'),
    name: z.string(),
    /** Other things moved with it. */
    more: z.number().int().min(0).default(0),
    day: PlanDaySchema,
    /** Later steps of the topic got new days, to stay after it. */
    later: z.boolean().default(false),
  }),
  z.object({ kind: z.literal('left_out'), name: z.string() }),
  z.object({ kind: z.literal('put_back'), name: z.string() }),
  z.object({
    kind: z.literal('topic_state'),
    topicId: z.string(),
    name: z.string(),
    state: PlanTopicStateSchema,
  }),
  z.object({ kind: z.literal('added'), name: z.string() }),
  /** What to do was changed, or how long it takes. */
  z.object({ kind: z.literal('changed'), name: z.string() }),
  /** Work was left on days that have passed; `moved` when some of it found new ones. */
  z.object({
    kind: z.literal('caught_up'),
    moved: z.boolean().default(true),
    /** It was left on so many days that they are asked whether the plan still suits them. */
    isLong: z.literal(true).optional(),
  }),
  /** Work was done early, and what comes after it has moved up. */
  z.object({ kind: z.literal('moved_up') }),
  /** The tutor made the whole plan again. */
  z.object({ kind: z.literal('redone') }),
]);
export type PlanAction = z.infer<typeof PlanActionSchema>;

const PlanCoreSchema = PlanSettingsSchema.extend({
  topics: z.array(PlanTopicSchema).default([]),
  items: z.array(PlanItemSchema),
  /**
   * The days that were kept free when its work was last put on days, which a tick or another goal is
   * not. Those are no part of a plan, so what differs since is worked out when it is looked at
   * (`planNow`).
   */
  plannedAround: z.array(PlanDaySchema).default([]),
  /**
   * Days whose work was done early and that they want to be left empty. They hold in this plan
   * alone, until it is told to move up or has no room without them. Not there while there are none.
   */
  leftEmpty: z.array(PlanDaySchema).optional(),
  /**
   * How the tutor last made it: when, with which study time, and how its topics stood.
   * What differs now was changed since, and making the plan again keeps that.
   */
  made: PlanSettingsSchema.pick({ exam: true, minutes: true, weekdays: true })
    .extend({
      /** The days to keep free that were sent with it. They hold for every project. */
      daysOff: z.array(PlanDaySchema).default([]),
      /** Of those, the ones that were not free before it was made: only they can go with it again. */
      daysBrought: z.array(PlanDaySchema).default([]),
      /** The reply that did. */
      replyId: z.string().nullable().default(null),
      /** By topic id. */
      states: z.record(z.string(), PlanTopicStateSchema),
    })
    .nullable()
    .default(null),
});
export type PlanCore = z.infer<typeof PlanCoreSchema>;

/** The last change, kept so it can be explained and undone. */
export const PlanChangeSchema = z.object({
  by: z.enum(['learner', 'tutor', 'app']),
  actions: z.array(PlanActionSchema),
  /** Topics that lost their place, and those that found one. */
  nowOut: z.array(z.string()).default([]),
  nowIn: z.array(z.string()).default([]),
  before: PlanCoreSchema,
});
export type PlanChange = z.infer<typeof PlanChangeSchema>;

export const PlanSchema = PlanCoreSchema.extend({
  change: PlanChangeSchema.nullable().default(null),
});
export type Plan = z.infer<typeof PlanSchema>;

// --- Changing a plan ---

export const PlanEditSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('settings'),
    goal: z.string().trim().max(400).optional(),
    scope: z.string().trim().max(200).optional(),
    exam: PlanDaySchema.nullable().optional(),
    minutes: z.number().int().min(PLAN_MINUTES_MIN).max(PLAN_MINUTES_MAX).optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  }),
  z.object({
    kind: z.literal('move'),
    itemIds: z.array(z.string().min(1)).min(1),
    day: PlanDaySchema,
  }),
  z.object({ kind: z.literal('leave_out'), itemIds: z.array(z.string().min(1)).min(1) }),
  z.object({ kind: z.literal('put_back'), itemIds: z.array(z.string().min(1)).min(1) }),
  z.object({ kind: z.literal('done'), itemId: z.string().min(1), done: z.boolean() }),
  z.object({
    kind: z.literal('topic_state'),
    topicId: z.string().min(1),
    state: PlanTopicStateSchema,
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    kind: z.literal('link_quiz'),
    itemId: z.string().min(1),
    quizId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('add'),
    items: z.array(PlanItemSchema).min(1),
    topics: z.array(PlanTopicSchema).default([]),
    /** The item they come after; at the end when it is left out. */
    after: z.string().min(1).optional(),
  }),
  z.object({
    kind: z.literal('change'),
    itemId: z.string().min(1),
    to: z.object({
      title: z.string().min(1).optional(),
      minutes: z.number().int().min(5).max(480).optional(),
      pages: PlanPagesSchema.nullable().optional(),
      why: z.string().optional(),
      steps: z.array(PlanStepSchema).optional(),
      again: z.boolean().optional(),
      waitDays: z.number().int().min(REPEAT_AFTER_DAYS).optional(),
      addedOn: PlanDaySchema.optional(),
    }),
  }),
  z.object({
    kind: z.literal('said'),
    topicId: z.string().min(1),
    said: z.string().trim().max(300),
  }),
  /** Work was done early: what comes after moves up, or stays where it is. */
  z.object({ kind: z.literal('move_up') }),
  z.object({ kind: z.literal('stay') }),
  z.object({ kind: z.literal('catch_up') }),
  z.object({ kind: z.literal('undo') }),
  z.object({ kind: z.literal('dismiss') }),
]);
export type PlanEdit = z.infer<typeof PlanEditSchema>;

// --- Working on an item ---

/** What is done where an item names no steps: its title says it all. */
const DEFAULT_STEP = { read: 'read', quiz: 'quiz', practice: 'talk' } as const satisfies Record<
  PlanItemKind,
  PlanStepKind
>;

/** The steps of an item. One the tutor has not laid out is a single step. */
export function stepsOf(item: PlanItem): PlanStep[] {
  if (item.steps.length > 0) return item.steps;
  const { title: text, pages } = item;
  const only = { id: 'only', kind: DEFAULT_STEP[item.kind], text, pages };
  return [{ ...only, start: '', check: false, corrects: false }];
}

/** The pages a step opens: a reading without its own is of the item's. */
export const pagesOfStep = (item: PlanItem, step: PlanStep): PlanPages | null =>
  step.pages ?? (step.kind === 'read' ? item.pages : null);

const workPages = ({ resourceId: fileId, from, to }: PlanPages) => ({ fileId, from, to });

function workStepOf(item: PlanItem, step: PlanStep): WorkStep {
  const { id, kind, text, start } = step;
  const pages = pagesOfStep(item, step);
  // There is one quiz for an item. What was planned as another before it is asked in the chat.
  const isQuiz = kind === 'quiz' && id === stepsOf(item).findLast((s) => s.kind === 'quiz')?.id;
  return {
    id,
    text,
    ...(kind === 'note' ? { doneIn: { note: { start } } } : {}),
    ...(kind === 'board' ? { doneIn: { drawing: true } } : {}),
    ...(isQuiz ? { doneIn: { quiz: true } } : {}),
    ...(pages ? { pages: workPages(pages) } : {}),
    // Without pages the book is put away, but for a reading of something that is not in their files.
    isFromMemory: pages === null && kind !== 'read',
    ...(kind === 'search' ? { searchFor: start } : {}),
    tutorBegins: kind === 'talk' || (kind === 'quiz' && !isQuiz),
    isHandedIn: step.check,
    isToCorrect: step.corrects,
    isReading: kind === 'read',
  };
}

/** What the tutor hears of an item with every message of its chat. */
function aboutItem({ topics }: Pick<PlanCore, 'topics'>, item: PlanItem): string {
  const topic = topics.find(({ id }) => id === item.topicId);
  return [
    `A part of the study plan, for ${item.minutes} minutes.`,
    ...(item.again ? ['It comes back to earlier work, to see what stayed.'] : []),
    ...(topic ? [`Topic: ${topic.title} (topicId=${topic.id}, state ${topic.state}).`] : []),
    ...(topic?.said ? [`What they said about this topic: ${topic.said}`] : []),
    ...(item.why ? [`Why it is in the plan: ${item.why}`] : []),
  ].join('\n');
}

/** An item as something to work on with the tutor. */
export const partOfItem = (plan: Pick<PlanCore, 'topics'>, item: PlanItem): WorkPart => ({
  id: item.id,
  title: item.title,
  about: aboutItem(plan, item),
  steps: stepsOf(item).map((step) => workStepOf(item, step)),
  isLaidOut: item.steps.length > 0,
  isDone: item.doneOn !== null,
  minutes: item.minutes,
  ...(item.pages ? { pages: workPages(item.pages) } : {}),
  ...(item.topicId ? { group: item.topicId } : {}),
  ...(item.quizId ? { quizId: item.quizId } : {}),
});

/** An item with where the learner is with it, null until it is started. That is in no plan. */
export type PlanItemAtWork = PlanItem & { work: WorkProgress | null };

/** The step the learner is at. Changed work can have fewer of them than before. */
export const stepAt = (item: PlanItemAtWork): number =>
  Math.max(
    0,
    stepsOf(item).findIndex(({ id }) => id === item.work?.stepId),
  );

/** Started, and not done yet, or being done once more. */
export const isUnderWay = ({ work }: Pick<PlanItemAtWork, 'work'>): boolean =>
  work?.isUnderWay === true;

/** A plan, with items as they are saved or with the work on each. */
export type PlanOf<Item extends PlanItem> = Omit<PlanCore, 'items'> & { items: Item[] };
export type PlanAtWork = Omit<Plan, 'items'> & { items: PlanItemAtWork[] };

export function planAtWork(
  plan: Plan,
  progress: ReadonlyMap<string, WorkProgress> = new Map(),
): PlanAtWork {
  const items = plan.items.map((item) => ({ ...item, work: progress.get(item.id) ?? null }));
  return { ...plan, items };
}

// --- Reading a plan ---

export interface PlanDayView<Item extends PlanItem = PlanItem> {
  day: string;
  items: Item[];
  minutes: number;
  /** Kept free on request. */
  off: boolean;
}

export interface PlanTopicGroup<Item extends PlanItem = PlanItem> {
  topic: PlanTopic | null;
  items: Item[];
  minutes: number;
}

export interface PlanView<Item extends PlanItem = PlanItem> {
  /** Today, then every later day with something on it or kept free. */
  days: PlanDayView<Item>[];
  /** What was done before today, oldest first. */
  past: PlanDayView<Item>[];
  /** Work with no day, as there is no room for it; once the exam is behind, all that is not done. */
  unplaced: PlanTopicGroup<Item>[];
  leftOut: Item[];
}

export const minutesOf = (items: readonly PlanItem[]) =>
  items.reduce((sum, item) => sum + item.minutes, 0);

/** The exam is behind: the plan stays as it was. */
export const isPlanOver = (plan: Pick<PlanCore, 'exam'>, today: string) =>
  plan.exam !== null && plan.exam < today;

const isOpen = ({ doneOn, leftOut }: PlanItem) => !doneOn && !leftOut;

/**
 * Work still to do on a day that is none for it: one that has passed, or that is kept free since. It is
 * moved on, and never shown as late. What the learner put on a free day themselves stays there.
 */
export function missedItems<Item extends PlanItem>(
  plan: PlanOf<Item>,
  { today, freeDays }: Now,
): Item[] {
  if (isPlanOver(plan, today)) return [];
  return plan.items.filter((item) => {
    const { date, pinned, onFreeDay } = item;
    if (!isOpen(item) || date === null) return false;
    return date < today || (freeDays.includes(date) && !(pinned && onFreeDay));
  });
}

/** Days ahead that the plan goes around although they are no longer kept free. */
export function daysUsedAgain(plan: PlanCore, { today, freeDays }: Now): string[] {
  if (isPlanOver(plan, today) || !plan.items.some(isOpen)) return [];
  return plan.plannedAround.filter(
    (day) =>
      day >= today &&
      !freeDays.includes(day) &&
      plan.weekdays.includes(weekdayOf(day)) &&
      (!plan.exam || day < plan.exam),
  );
}

/** After how many days something comes back. */
export const waitOf = ({ waitDays = REPEAT_AFTER_DAYS }: PlanItem): number => waitDays;

/**
 * Whether a day is worse for something than the one it had: a later one, or none any more. What comes
 * back can wait longer.
 */
export const isWorse = ({ again }: PlanItem, was: string | null, day: string | null): boolean =>
  was !== null && (day === null || (day > was && !again));

/** Nothing is on a day, as when there was room for none of it before the exam. */
export function hasNoDays(plan: PlanCore): boolean {
  const open = plan.items.filter((i) => !i.doneOn && !i.leftOut);
  return open.length > 0 && plan.items.every((i) => i.date === null);
}

/** The next thing to do, whatever day it is on. */
export function nextItem<Item extends PlanItem>(plan: PlanOf<Item>, after?: string): Item | null {
  const open = plan.items.filter((i) => i.date && !i.doneOn && !i.leftOut && i.id !== after);
  return open.toSorted((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))[0] ?? null;
}

export function groupByTopic<Item extends PlanItem>(
  plan: Pick<PlanCore, 'topics'>,
  items: readonly Item[],
): PlanTopicGroup<Item>[] {
  const groups: PlanTopicGroup<Item>[] = plan.topics.map((topic) => ({
    topic,
    items: [],
    minutes: 0,
  }));
  const rest: PlanTopicGroup<Item> = { topic: null, items: [], minutes: 0 };
  for (const item of items) {
    const group = groups.find((g) => g.topic?.id === item.topicId) ?? rest;
    group.items.push(item);
    group.minutes += item.minutes;
  }
  return [...groups, rest].filter((g) => g.items.length > 0);
}

/** What to call work without a day: its topic when none of it has one, else each item by title. */
export function namesWithoutDay(plan: PlanCore, items: readonly PlanItem[]): string[] {
  return groupByTopic(plan, items).flatMap(({ topic, items: missing }) => {
    const partly = plan.items.some((i) => i.topicId === topic?.id && (i.date || i.doneOn));
    return topic && !partly ? [topic.title] : missing.map((i) => i.title);
  });
}

export function viewPlan<Item extends PlanItem>(
  plan: PlanOf<Item>,
  { today, freeDays }: Now,
): PlanView<Item> {
  const over = isPlanOver(plan, today);
  const byDay = new Map<string, Item[]>();
  for (const item of plan.items) {
    // Work still to do is never shown on a day that has passed.
    const planned = item.leftOut || (item.date ?? '') < today ? null : item.date;
    const day = item.doneOn ?? planned;
    if (day) byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  const dayView = (day: string): PlanDayView<Item> => {
    const items = byDay.get(day) ?? [];
    return { day, items, minutes: minutesOf(items), off: freeDays.includes(day) };
  };
  // After the exam there is nothing to keep a day free of.
  const free = freeDays.filter((day) => !plan.exam || day < plan.exam);
  const shown = [...new Set([today, ...byDay.keys(), ...free])].toSorted();
  const days = shown.filter((d) => d >= today).map(dayView);
  return {
    days,
    past: shown.filter((d) => d < today && byDay.has(d)).map(dayView),
    unplaced: groupByTopic(
      plan,
      plan.items.filter((i) => (over || !i.date) && !i.doneOn && !i.leftOut),
    ),
    leftOut: plan.items.filter((i) => i.leftOut && !i.doneOn),
  };
}

/** Fewer study days than this before an exam leave no room to keep the last ones for review. */
export const MIN_DAYS_FOR_REVIEW = 4;

/** Study days from today up to the exam, or up to `last` without one. */
export function studyDaysOf(plan: PlanCore, { today, freeDays }: Now, last: string): string[] {
  const end = plan.exam ? addDays(plan.exam, -1) : last;
  const off = new Set([...freeDays, ...(plan.leftEmpty ?? [])]);
  const days: string[] = [];
  for (let day = today; day <= end; day = addDays(day, 1)) {
    if (plan.weekdays.includes(weekdayOf(day)) && !off.has(day)) days.push(day);
  }
  return days;
}

/** Why work has no day; times are minutes. */
export type NoDayReason =
  /** Without an exam: days are only given a year ahead. */
  | { kind: 'too_far' }
  | { kind: 'no_days_left' }
  | { kind: 'full' }
  | { kind: 'too_little'; free: number }
  /** Its longest part is longer than what is free on any one day. */
  | { kind: 'too_long'; longest: number; most: number }
  /** It comes back to a topic, and there is no room once enough days have gone by. */
  | { kind: 'repeat' }
  /** There is time, but not where its steps can stay in order. */
  | { kind: 'order' };

/** Why `items`, some or all of one topic's work (or one without a topic), found no day. */
export function whyNoDay(plan: PlanCore, items: readonly PlanItem[], now: Now): NoDayReason {
  if (!plan.exam) return { kind: 'too_far' };
  const used = new Map<string, number>();
  for (const item of plan.items) {
    const day = item.doneOn ?? (item.leftOut ? null : item.date);
    if (day) used.set(day, (used.get(day) ?? 0) + item.minutes);
  }
  const days = studyDaysOf(plan, now, now.today).map((day) => {
    const taken = used.get(day) ?? 0;
    // Something longer than a whole day's time still gets a day to itself.
    const room = taken === 0 ? Infinity : plan.minutes - taken;
    return { day, free: Math.max(0, plan.minutes - taken), room };
  });
  if (days.length === 0) return { kind: 'no_days_left' };
  if (days.every((d) => d.free === 0)) return { kind: 'full' };

  // Its steps stay in order, so only days from the step before it on count.
  const [first] = items;
  const place = plan.items.findIndex((i) => i.id === first?.id);
  const before = plan.items.slice(0, Math.max(0, place)).flatMap((i) => {
    if (!first?.topicId || i.topicId !== first.topicId) return [];
    return i.doneOn ?? (i.leftOut ? null : i.date) ?? [];
  });
  const last = before.toSorted().at(-1);
  const earliest = last && first?.again ? addDays(last, REPEAT_AFTER_DAYS) : last;
  const open = days.filter((d) => !earliest || d.day >= earliest);
  const fits = (day: (typeof days)[number]) => day.room >= (first?.minutes ?? 0);
  if (last && first?.again && !open.some(fits)) return { kind: 'repeat' };
  const free = open.reduce((sum, d) => sum + d.free, 0);
  if (free === 0) return { kind: 'order' };
  if (free < minutesOf(items)) return { kind: 'too_little', free };
  const longest = Math.max(...items.map((i) => i.minutes));
  return open.some((d) => d.room >= longest)
    ? { kind: 'order' }
    : { kind: 'too_long', longest, most: Math.max(...open.map((d) => d.free)) };
}
