import { definePlugin } from 'fairuz';
import type { TakenQuiz } from 'fairuz/next';
import { DayView } from './day-view';
import type { Now } from './days';
import { editPlan, planNow } from './edit-plan';
import { PlanLook } from './look';
import { planMarkdown } from './markdown';
import { daysOf, standingOf, withDay } from './on-days';
import { partOfItem, type Plan } from './plan';
import { PlanView } from './plan-view';
import { changePlan, makePlan, readPlan } from './tools';

/**
 * Study plans: what to do each day, up to an exam or at the learner's own pace. The tutor
 * makes them with the learner, and this puts the work on days.
 */
export default definePlugin({
  items: {
    plan: {
      version: 1,
      View: PlanView,
      hasCover: true,
      scrolls: true,
      toMarkdown: planMarkdown,
      topicsOf: ({ topics }: Plan) => topics.map(({ title }) => title),
      next: {
        days: daysOf,
        changeDay: withDay,
        DayView,
        standing: standingOf,
        Look: PlanLook,
        work: {
          // What is left out of a plan is no work of theirs, until it is put back.
          parts: (plan: Plan) =>
            plan.items
              .filter(({ leftOut, doneOn }) => !leftOut || doneOn)
              .map((item) => partOfItem(plan, item)),
          finish: (plan: Plan, itemId, now) =>
            withDay(plan, { kind: 'tick', id: itemId, isDone: true }, now),
          quizTaken: withQuiz,
        },
      },
    },
  },
  tools: {
    study_plan_make: makePlan,
    study_plan_change: changePlan,
    study_plan_read: readPlan,
  },
});

/** From here on a topic counts as well known. */
const PASSED = 0.8;

/** A quiz ticks off what it is the end of, and says how its topic stands. */
function withQuiz(
  saved: Plan,
  itemId: string,
  { quizId, day, score, before }: TakenQuiz,
  now: Now,
): Plan {
  const check = score && { ...score, day };
  const passed = score !== null && score.right / score.total >= PASSED;
  // One with other marks than before says how the topic stands, and leaves the tick alone.
  const isCounted = before !== null;
  const taken = { kind: 'quiz_result', itemId, quizId, day, check, passed, isCounted } as const;
  return editPlan(planNow(saved, now), [taken], now, 'app');
}
