import { changeItem, type Item } from 'fairuz';
import { getNow, getWork, keepDayFree } from 'fairuz/next';
import type { Now } from './days';
import { daysToUndo, editPlan, isOnlyWorkedOut, planNow } from './edit-plan';
import type { Plan, PlanEdit } from './plan';

/** What the learner does on the page of a plan. Each rejects when it could not be saved. */

type OfPlan = Pick<Item, 'id' | 'kind'>;

const change = (
  { id: itemId, kind }: OfPlan,
  how: (data: Plan, begun: ReadonlySet<string>) => Plan,
) =>
  getWork(itemId).then((work) =>
    changeItem<Plan>({ kind, itemId }, (data) => {
      if (!data) throw new Error('There is nothing in this plan.');
      return how(data, new Set(work.keys()));
    }),
  );

export async function edit(plan: OfPlan, what: PlanEdit): Promise<void> {
  const now = await getNow();
  await change(plan, (data, begun) => editPlan(planNow(data, now), [what], now, 'learner', begun));
}

/**
 * Takes back the last change, as `shown` with the plan. What it did to the days they keep free is in no
 * plan, and of what comes of those days alone there is nothing to undo in the plan either.
 */
export async function undo(plan: OfPlan, shown: Plan['change']): Promise<void> {
  if (!shown) return;
  const now = await getNow();
  const isAhead = (day: string) => day >= now.today;
  const days = daysToUndo(shown);
  const [use, free] = [days.use.filter(isAhead), days.free.filter(isAhead)];
  const isOfPlan = !isOnlyWorkedOut(shown);
  if (isOfPlan) {
    const after = withDays(now, { use, free });
    await change(plan, (data, begun) =>
      editPlan(data, [{ kind: 'undo' }], after, 'learner', begun),
    );
  }
  // What came with the plan goes only as far as nothing else wants it.
  if (use.length > 0) await keepDayFree(use, false, isOfPlan ? plan.id : undefined);
  // Whoever it was of, it is the learner who wants it back.
  if (free.length > 0) await keepDayFree(free, true);
}

/** As it is once these days are used again and kept free. */
const withDays = (
  { today, freeDays }: Now,
  { use, free }: { use: readonly string[]; free: readonly string[] },
): Now => ({
  today,
  freeDays: [...new Set([...freeDays, ...free])].filter((day) => !use.includes(day)).toSorted(),
});
