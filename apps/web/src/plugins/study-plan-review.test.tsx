// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { addDays } from '../../../../plugins/study-plan/days.ts';
import {
  isExamNew,
  lacksFinalReview,
  useFinalReview,
} from '../../../../plugins/study-plan/final-review.ts';
import {
  type Plan,
  type PlanAction,
  type PlanChange,
  PlanSchema,
} from '../../../../plugins/study-plan/plan.ts';

/** The offer to add a final review to a study plan that has an exam now. */

const today = '2027-01-06';
const now = { today, freeDays: [] };
const in20Days = addDays(today, 20);

function planWith(
  exam: string | null,
  {
    by = 'learner',
    actions = [{ kind: 'exam', day: exam }],
    review,
    was = null,
    ...more
  }: {
    by?: PlanChange['by'];
    actions?: PlanAction[];
    review?: { doneOn?: string; leftOut?: boolean };
    weekdays?: number[];
    /** The exam before this change. */
    was?: string | null;
  } = {},
): Plan {
  const { change: _, ...before } = PlanSchema.parse({ exam: was, items: [] });
  return PlanSchema.parse({
    exam,
    items: review
      ? [{ id: 'r', kind: 'quiz', title: 'All of it', minutes: 60, atEnd: true, ...review }]
      : [],
    change: { by, actions, before },
    ...more,
  });
}
const isNew = (...plan: Parameters<typeof planWith>) => isExamNew(planWith(...plan), today);
const lacks = (...plan: Parameters<typeof planWith>) => lacksFinalReview(planWith(...plan), now);

it('goes with an exam the learner adds, and not with one they move', () => {
  expect(isNew(in20Days)).toBe(true);
  expect(isNew(in20Days, { was: addDays(today, 10) })).toBe(false);
  expect(isNew(in20Days, { was: addDays(today, -3) })).toBe(true);
  expect(isNew(in20Days, { actions: [{ kind: 'minutes', minutes: 30 }] })).toBe(false);
  // The tutor adds one itself.
  expect(isNew(in20Days, { by: 'tutor' })).toBe(false);
  expect(isNew(null, { was: in20Days })).toBe(false);
});

it('is not lacking when there is one, or was one that was not wanted', () => {
  expect(lacks(in20Days, { review: {} })).toBe(false);
  expect(lacks(in20Days, { review: { leftOut: true } })).toBe(false);
  // One for an exam that is over is no review for the next.
  expect(lacks(in20Days, { review: { doneOn: '2027-01-02' } })).toBe(true);
});

it('is not lacking when no days would be kept for it', () => {
  expect(lacks(null)).toBe(false);
  expect(lacks(today)).toBe(false);
  expect(lacks(addDays(today, 3))).toBe(false);
  expect(lacks(addDays(today, 4))).toBe(true);
  // January 10 and 17 are the only Sundays before it.
  expect(lacks('2027-01-20', { weekdays: [0] })).toBe(false);
});

describe('the offer', () => {
  let close = () => {};
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });
  afterEach(() => {
    close();
    vi.unstubAllGlobals();
  });

  /** The page of a plan of its own. */
  function page(id: string) {
    let offer: ReturnType<typeof useFinalReview> = null;
    const Page = ({ plan }: { plan: Plan }) => {
      offer = useFinalReview(id, plan, now);
      return null;
    };
    const root = createRoot(document.createElement('div'));
    close = () => act(() => root.unmount());
    return {
      show: (plan: Plan) => act(() => root.render(createElement(Page, { plan }))),
      offer: () => offer,
    };
  }
  const added = planWith(in20Days);
  const moreTime = planWith(in20Days, {
    was: in20Days,
    actions: [{ kind: 'minutes', minutes: 90 }],
  });

  it('stays with the changes an exam makes for, until it is dismissed', () => {
    const t = page('a');
    t.show(moreTime);
    expect(t.offer()).toBeNull();
    t.show(added);
    expect(t.offer()).not.toBeNull();
    t.show(moreTime);
    expect(t.offer()).not.toBeNull();
    t.show({ ...moreTime, change: null });
    expect(t.offer()).toBeNull();
    t.show(moreTime);
    expect(t.offer()).toBeNull();
  });

  it('stays when the exam was on the wrong day, and on a page opened anew', () => {
    const t = page('c');
    t.show(added);
    const moved = planWith(addDays(in20Days, 1), { was: in20Days });
    t.show(moved);
    expect(t.offer()).not.toBeNull();
    close();
    const again = page('c');
    again.show(moved);
    expect(again.offer()).not.toBeNull();
    // Another plan has nothing to do with it.
    const other = page('d');
    other.show(moved);
    expect(other.offer()).toBeNull();
  });

  it('is there until it was asked for, and then not again, also on a page opened anew', () => {
    const t = page('b');
    t.show(added);
    act(() => t.offer()?.());
    expect(t.offer()).toBeNull();
    close();
    const again = page('b');
    again.show(added);
    expect(again.offer()).toBeNull();
    again.show(planWith(addDays(in20Days, 1), { was: in20Days }));
    expect(again.offer()).toBeNull();
    // Taken away and added once more, it is a new one.
    again.show(planWith(null, { was: in20Days }));
    again.show(added);
    expect(again.offer()).not.toBeNull();
  });
});
