import { useEffect, useState } from 'react';
import type { Now } from './days';
import { isPlanOver, MIN_DAYS_FOR_REVIEW, type Plan, studyDaysOf } from './plan';

/** The learner just gave the plan an exam, where there was none ahead. The tutor adds a review itself. */
export const isExamNew = ({ change, exam }: Plan, today: string): boolean =>
  exam !== null &&
  change?.by === 'learner' &&
  change.actions.some(({ kind }) => kind === 'exam') &&
  (change.before.exam === null || isPlanOver(change.before, today));

/** Nothing is kept for the last days before the exam, and there are days for it. One that was left out was not wanted. */
export const lacksFinalReview = (plan: Plan, now: Now): boolean =>
  plan.exam !== null &&
  !plan.items.some((item) => item.atEnd && !item.doneOn) &&
  studyDaysOf(plan, now, plan.exam).length >= MIN_DAYS_FOR_REVIEW;

type Offer = 'open' | 'asked';
/** By plan, as its page can be left meanwhile: what is offered, and what the tutor was asked for. */
const offers = new Map<string, Offer>();

/**
 * Whether to offer that the tutor adds a final review, in a chat of its own: then what to call once it
 * is asked for. An exam makes for other changes, such as more time for what no longer fits, or another
 * day when it was the wrong one: it is offered with those too, until they dismiss it.
 */
export function useFinalReview(planId: string, plan: Plan, now: Now): (() => void) | null {
  const [, draw] = useState(0);
  const offer = offers.get(planId);
  const hasExam = plan.exam !== null;
  const hasChange = plan.change !== null;
  const isNew = isExamNew(plan, now.today);
  useEffect(() => {
    // Without the exam it can all begin again.
    if (!hasExam) offers.delete(planId);
    else if (offer !== 'asked') {
      if (isNew || (offer && hasChange)) offers.set(planId, 'open');
      else offers.delete(planId);
    }
  }, [planId, hasExam, hasChange, isNew, offer]);
  const isOpen = offer !== 'asked' && hasChange && (isNew || offer === 'open');
  if (!isOpen || !lacksFinalReview(plan, now)) return null;
  return () => {
    offers.set(planId, 'asked');
    draw((n) => n + 1);
  };
}
