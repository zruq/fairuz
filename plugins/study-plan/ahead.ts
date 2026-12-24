import type { Now } from './days';
import { isPlanOver, isWorse, type PlanCore, type PlanItem, studyDaysOf } from './plan';
import { schedulePlan } from './schedule';

/** The day that something was planned for, where it was done earlier than that. Null for all else. */
function dayDoneBefore({ doneOn, date, plannedFor }: PlanItem): string | null {
  const planned = plannedFor ?? date;
  return doneOn !== null && planned !== null && doneOn < planned ? planned : null;
}

/** For what has no day: later than any there is. */
const NO_DAY = '9999';
const openItems = ({ items }: PlanCore) => items.filter((i) => !i.doneOn && !i.leftOut);

/**
 * Study days with nothing left on them, as their work was done early, when what comes after could move
 * up. Never one that they want to be left like that.
 */
export function daysEmptied(plan: PlanCore, now: Now): string[] {
  if (isPlanOver(plan, now.today)) return [];
  const open = openItems(plan);
  const taken = new Set(open.map(({ date }) => date));
  const early = new Set(plan.items.map(dayDoneBefore));
  const last = [...early].reduce((a, b) => ((a ?? '') > (b ?? '') ? a : b), null);
  if (last === null) return [];
  const days = studyDaysOf(plan, now, last).filter((day) => early.has(day) && !taken.has(day));
  if (days.length === 0) return [];
  const after = new Map(schedulePlan(plan, now).items.map(({ id, date }) => [id, date]));
  const dayOf = ({ id }: PlanItem) => after.get(id) ?? null;
  // What comes back is to wait, so it is no reason to ask that it would be sooner.
  const isBetter = open.some(
    (item) => !(item.again && item.date) && (dayOf(item) ?? NO_DAY) < (item.date ?? NO_DAY),
  );
  // More time is no reason to do anything later.
  return isBetter && !open.some((item) => isWorse(item, item.date, dayOf(item))) ? days : [];
}

/** The same, for asking them about it: nobody is ahead before today's work is done. */
export function daysAhead(plan: PlanCore, now: Now): string[] {
  const isLeft = openItems(plan).some(({ date }) => date !== null && date <= now.today);
  return isLeft ? [] : daysEmptied(plan, now);
}

/**
 * The rest was put on days since, so what was done early was simply done. The day of it is kept where
 * that is to be left empty: they can want it filled after all.
 */
export const withEarlySettled = <T extends PlanCore>(plan: T): T => ({
  ...plan,
  items: plan.items.map((item) => {
    const day = dayDoneBefore(item);
    const isSettled = day !== null && !plan.leftEmpty?.includes(day);
    return isSettled ? { ...item, date: item.doneOn, plannedFor: null } : item;
  }),
});
