import { getWords } from 'fairuz';
import type { DayChange, DayEntry, Days, Standing } from 'fairuz/next';
import { addDays, type Now } from './days';
import { editPlan, planNow } from './edit-plan';
import { isPlanOver, type Plan, type PlanTopicState } from './plan';
import { createFormat, isolate } from './format';
import * as words from './words';

/** What a plan has on days, for the calendar, for today's work and for Projects Home. */

export function daysOf(saved: Plan, now: Now): Days {
  const plan = planNow(saved, now);
  const { exam } = plan;
  const isBehind = isPlanOver(plan, now.today);
  const items = plan.items.filter(({ leftOut, doneOn }) => !leftOut || doneOn);
  const deadline: DayEntry[] = exam
    ? [{ id: 'exam', title: getWords().say(words.exam), day: exam, isDeadline: true }]
    : [];
  return {
    time: { minutes: plan.minutes, weekdays: plan.weekdays },
    entries: [
      ...deadline,
      ...items.map(({ id, title, minutes, date, doneOn, topicId, why }): DayEntry => {
        const topic = plan.topics.find((t) => t.id === topicId);
        // Once the exam is behind, work that was left has no day any more.
        const planned = isBehind || (date ?? '') < now.today ? null : date;
        return {
          id,
          title,
          minutes,
          day: doneOn ?? planned,
          isDone: doneOn !== null,
          ...(exam && { until: addDays(exam, -1) }),
          ...(topic && { group: topic.title }),
          about: why || topic?.question || '',
        };
      }),
    ],
  };
}

/** They moved or ticked something there. */
export const withDay = (saved: Plan, change: DayChange, now: Now): Plan =>
  editPlan(
    planNow(saved, now),
    [
      change.kind === 'move'
        ? { kind: 'move', itemIds: [...change.ids], day: change.day }
        : { kind: 'done', itemId: change.id, done: change.isDone },
    ],
    now,
    'learner',
  );

const FILLS: Record<PlanTopicState, 'full' | 'some' | 'none'> = {
  solid: 'full',
  shaky: 'some',
  unchecked: 'some',
  new: 'none',
};

/** The topics of a plan, until its exam has passed. */
export function standingOf(saved: Plan, now: Now): Standing | null {
  const { topics } = saved;
  if (topics.length === 0 || isPlanOver(saved, now.today)) return null;
  const all = getWords();
  const { facts } = createFormat(all);
  const solid = topics.filter(({ state }) => state === 'solid').length;
  return {
    of: all.say(words.topics),
    text: all.say(words.solidOf, { solid, total: topics.length }),
    dots: topics.map(({ title, state }) => ({
      title: facts([isolate(title), all.say(words.states[state])]),
      fill: FILLS[state],
    })),
  };
}
