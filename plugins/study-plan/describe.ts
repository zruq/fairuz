import type { Item } from 'fairuz';
import { daysEmptied } from './ahead';
import { addDays, type Now, weekdayOf } from './days';
import { placeChanges } from './edit-plan';
import {
  isPlanOver,
  isUnderWay,
  minutesOf,
  namesWithoutDay,
  pagesOfStep,
  type Plan,
  type PlanAtWork,
  type PlanItem,
  type PlanItemAtWork,
  type PlanStep,
  PLAN_WEEKDAYS,
  stepAt,
  viewPlan,
  waitOf,
} from './plan';

/** What the tutor is told of a plan: with ids, and with what does not fit. */

/** How far ahead it is shown why, and the steps themselves, and not only that there are some. */
const STEPS_SHOWN_DAYS = 14;
/** Of the parts that a change moved, those that come first. One day off can move all of them. */
const CHANGES_SHOWN = 30;

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `isJustMade`: without what it has just written, which are the topics and how to go about each part. */
export function describe(
  { id, title }: Pick<Item, 'id' | 'title'>,
  plan: PlanAtWork,
  now: Now,
  { isJustMade = false } = {},
) {
  const { today, freeDays } = now;
  const view = viewPlan(plan, now);
  const over = isPlanOver(plan, today);
  const soon = addDays(today, STEPS_SHOWN_DAYS);
  const ahead = daysEmptied(plan, now);
  const asTheyWant = plan.leftEmpty?.filter((day) => day >= today);
  const line = (item: PlanItemAtWork) => ({
    partId: item.id,
    kind: item.kind,
    title: item.title,
    minutes: item.minutes,
    ...(item.why && !isJustMade && item.date && item.date <= soon ? { why: item.why } : {}),
    ...(item.steps.length === 0
      ? {}
      : !isJustMade && (isUnderWay(item) || (!item.doneOn && item.date && item.date <= soon))
        ? { steps: item.steps.map((step) => describeStep(item, step)) }
        : { stepCount: item.steps.length }),
    ...(isUnderWay(item) ? { atStep: stepAt(item) + 1 } : {}),
    ...(item.topicId ? { topicId: item.topicId } : {}),
    ...(item.pages ? { pages: item.pages } : {}),
    ...(item.quizId ? { quizId: item.quizId } : {}),
    ...(item.again ? { daysLater: waitOf(item) } : {}),
    ...(item.atEnd ? { atEnd: true } : {}),
    ...(item.daysBeforeExam ? { daysBeforeExam: item.daysBeforeExam } : {}),
    ...(item.doneOn ? { done: true } : {}),
    ...(item.work?.tookMinutes ? { tookMinutes: item.work.tookMinutes } : {}),
    ...(item.pinned ? { dayChosenByLearner: true } : {}),
  });
  return {
    itemId: id,
    title,
    today,
    goal: plan.goal,
    scope: plan.scope,
    exam: plan.exam,
    minutesPerDay: plan.minutes,
    weekdays: plan.weekdays.map((d) => PLAN_WEEKDAYS[d]),
    daysOff: freeDays.filter((day) => day >= today && (!plan.exam || day < plan.exam)),
    ...(isJustMade
      ? {}
      : {
          topics: plan.topics.map((topic) => ({
            topicId: topic.id,
            title: topic.title,
            state: topic.state,
            priority: topic.priority,
            ...(topic.pages ? { pages: topic.pages } : {}),
            ...(topic.check ? { lastQuiz: topic.check } : {}),
            ...(topic.note ? { note: topic.note } : {}),
            ...(topic.said ? { said: topic.said } : {}),
          })),
        }),
    days: view.days
      .filter((d) => d.items.length > 0)
      .map((d) => ({
        day: d.day,
        weekday: PLAN_WEEKDAYS[weekdayOf(d.day)],
        minutes: d.minutes,
        parts: d.items.map(line),
      })),
    ...(ahead.length > 0 ? { emptyAsDoneEarly: ahead } : {}),
    ...(asTheyWant?.length ? { emptyAsTheyWant: asTheyWant } : {}),
    [over ? 'examHasPassedNotDone' : 'doesNotFitBeforeExam']: view.unplaced.map((g) => ({
      names: namesWithoutDay(plan, g.items),
      minutes: g.minutes,
      partIds: g.items.map((i) => i.id),
    })),
    leftOut: view.leftOut.map(line),
    ...(isJustMade ? pagesToCheck(plan) : {}),
    doneSoFar: {
      parts: plan.items.filter((i) => i.doneOn).length,
      of: plan.items.length,
      minutesLeft: minutesOf(plan.items.filter((i) => !i.doneOn && !i.leftOut && i.date)),
    },
  };
}

/** A slip in a page number shows where a part begins before all that its topic is about. */
function pagesToCheck({ topics, items }: PlanAtWork) {
  const parts = items.flatMap(({ id: partId, title, topicId, pages }) => {
    const topicPages = topics.find((topic) => topic.id === topicId)?.pages;
    const isEarly =
      topicPages && pages?.resourceId === topicPages.resourceId && pages.from < topicPages.from;
    return isEarly ? [{ partId, title, pages, topicPages }] : [];
  });
  if (parts.length === 0) return {};
  const note =
    'These parts begin before the first page of their topic. Where that is a slip, put it right with study_plan_change before you reply.';
  return { pagesToCheck: { note, parts } };
}

/** A step without what it leaves at its default. */
function describeStep(item: PlanItem, step: PlanStep) {
  const pages = pagesOfStep(item, step);
  return {
    kind: step.kind,
    text: step.text,
    ...(pages ? { pages } : {}),
    ...(step.start ? { start: step.start } : {}),
    ...(step.check ? { check: true } : {}),
    ...(step.corrects ? { corrects: true } : {}),
  };
}

/** Where a part stands now. */
function placeOf({ date, doneOn, leftOut }: PlanItem) {
  if (doneOn) return { doneOn };
  if (leftOut) return { leftOut: true };
  return date ? { day: date } : { doesNotFit: true };
}

/**
 * What is different in a plan, for the tutor that changed it: the whole of it is long, and it has read
 * that or can. `endedAgain` are the parts that they were doing once more and are done with now: nothing
 * in the plan is different for those.
 */
export function describeChange(
  { id, title }: Pick<Item, 'id' | 'title'>,
  before: Plan,
  plan: Plan,
  now: Now,
  endedAgain: readonly string[] = [],
) {
  const { today } = now;
  const was = new Map(before.items.map((item) => [item.id, item]));
  // Where it was before is only for the learner to see, until the next change.
  // The day that something done was planned for is of no use to anybody any more.
  const bare = (item: PlanItem | undefined) =>
    item && { ...item, movedFrom: null, ...(item.doneOn ? { date: null } : {}) };
  // Those that are new come first: nothing else has their ids.
  const place = ({ id: partId, date }: PlanItem) => `${was.has(partId) ? 1 : 0} ${date ?? '9'}`;
  const changed = plan.items
    .filter((item) => endedAgain.includes(item.id) || !isSame(bare(item), bare(was.get(item.id))))
    .toSorted((a, b) => place(a).localeCompare(place(b)));
  const topicWas = new Map(before.topics.map((topic) => [topic.id, topic]));
  const topics = plan.topics.filter((topic) => !isSame(topic, topicWas.get(topic.id)));
  const { nowOut, nowIn } = placeChanges(before, plan);
  const isAboutDays =
    !isSame(plan.change, before.change) &&
    ['day_off', 'day_on'].some((kind) => plan.change?.actions.some((a) => a.kind === kind));
  return {
    itemId: id,
    title,
    today,
    parts: changed.slice(0, CHANGES_SHOWN).map((item) => {
      const old = was.get(item.id);
      return {
        partId: item.id,
        title: item.title,
        ...(old ? {} : { isNew: true }),
        ...placeOf(item),
        ...(old?.date && item.date && old.date !== item.date ? { wasOn: old.date } : {}),
      };
    }),
    ...(changed.length > CHANGES_SHOWN ? { andMore: changed.length - CHANGES_SHOWN } : {}),
    ...(topics.length > 0
      ? { topics: topics.map((t) => ({ topicId: t.id, title: t.title, state: t.state })) }
      : {}),
    workToday: plan.items
      .filter((item) => item.date === today && !item.doneOn && !item.leftOut)
      .map((item) => ({ partId: item.id, title: item.title, minutes: item.minutes })),
    noLongerFits: nowOut,
    fitsAgain: nowIn,
    ...(isAboutDays
      ? {
          daysOff: now.freeDays.filter((day) => day >= today),
          daysOffNote: 'They hold in every project of the learner’s, and work there moved too.',
        }
      : {}),
    note: 'The rest of the plan is as it was. study_plan_read gives you all of it.',
  };
}
