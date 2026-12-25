// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { addDays } from '../../../../plugins/study-plan/days.ts';
import { planNow } from '../../../../plugins/study-plan/edit-plan.ts';
import type { PlanEdit } from '../../../../plugins/study-plan/plan.ts';
import { DaysService } from '../../../server/src/days/days-service.ts';
import { type PlanOfTest, Plans, showPlans, STUDY_PLAN } from './testing/plans.tsx';
import { layNothingOut, setUpWindow } from './testing/window.tsx';

/**
 * Days that the learner keeps free, and study plans: with the tools of the tutor, what the
 * learner does on the page of a plan, and the server's own days.
 */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async () => undefined,
  useRouter: () => ({ state: { location: { search: {} } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));
setUpWindow([STUDY_PLAN]);

const MON = '2026-12-21';
const day = (offset: number) => addDays(MON, offset);
const offsetOf = (date: string | null) =>
  date && Math.round((Date.parse(date) - Date.parse(MON)) / 86_400_000);

beforeEach(() => {
  layNothingOut();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 9) });
});
afterEach(() => {
  vi.useRealTimers();
});

const read = (title: string) => ({ kind: 'read', title, minutes: 30 });
const TWO = [read('One'), read('Two')];
/** A plan of a course, in the project that the tutor is in. */
const COURSE = {
  title: 'Artin',
  minutesPerDay: 45,
  weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
  exam: day(14),
  topics: [
    { id: 'groups', title: 'Groups' },
    { id: 'cosets', title: 'Cosets' },
  ],
  parts: [
    { topicId: 'groups', kind: 'read', title: 'Read groups', minutes: 30 },
    { topicId: 'groups', kind: 'quiz', title: 'Quiz on groups', minutes: 15 },
    { topicId: 'cosets', kind: 'read', title: 'Read cosets', minutes: 30 },
  ],
};

/** Plans of half an hour a day, each in a project of its own, with work on Monday and the days after. */
async function setUp() {
  const plans = new Plans();
  const t = await showPlans(plans, null);
  const { of } = t;
  const use = async (name: string, input: object, projectId: string, isSameReply = false) => {
    if (!isSameReply) t.startNextReply();
    const { output, error } = await t.tool(name, input, projectId);
    if (error) throw new Error(error);
    return output;
  };
  const ONE = { minutesPerDay: 30, topics: [], parts: TWO };
  const make = async (title: string, more: object = {}, isSameReply = false) => {
    const input = { title, ...ONE, ...more };
    const { itemId } = await use('study_plan_make', input, title, isSameReply);
    return { id: itemId as string, projectId: title };
  };
  const edit = async (plan: Pick<PlanOfTest, 'id'>, what: PlanEdit) => {
    const err = await t.change(plan, what);
    if (err) throw err;
  };
  return {
    ...t,
    make,
    /** The tutor makes a plan once more. */
    again: ({ id: itemId, projectId }: PlanOfTest, more: object = {}, isSameReply = false) =>
      make(projectId, { itemId, ...more }, isSameReply),
    /** The tutor changes a plan. */
    tell: ({ id: itemId, projectId }: PlanOfTest, input: object, isSameReply = false) =>
      use('study_plan_change', { itemId, ...input }, projectId, isSameReply),
    course: async (more: object = {}, itemId?: string) => {
      const input = { ...COURSE, ...more, ...(itemId ? { itemId } : {}) };
      const made = await use('study_plan_make', input, 'Course');
      return { id: made.itemId as string, projectId: 'Course' };
    },
    readPlan: ({ id: itemId, projectId }: PlanOfTest) =>
      use('study_plan_read', { itemId }, projectId),
    change: edit,
    move: (plan: PlanOfTest, at: number, to: string) =>
      edit(plan, { kind: 'move', itemIds: [of(plan).items[at]!.id], day: to }),
    tick: (plan: PlanOfTest, at: number, done = true) =>
      edit(plan, { kind: 'done', itemId: of(plan).items[at]!.id, done }),
    offsets: (plan: PlanOfTest) => of(plan).items.map(({ date }) => offsetOf(date)),
    actions: (plan: PlanOfTest) => of(plan).change?.actions ?? null,
    list: () => plans.freeDays,
  };
}

describe('days kept free', () => {
  it('are the learner’s, and move the work of every plan at once', async () => {
    const { make, keepFree, offsets, actions, list, data } = await setUp();
    const [algebra, history] = [await make('Algebra'), await make('History')];
    // Over, or with its exam before that day: nothing in them changes.
    const soon = await make('Soon', { exam: day(1) });
    const before = [algebra, history].map(({ id }) => data.get(id));
    await keepFree(day(1), true);
    expect([algebra, history].map(offsets)).toEqual([
      [0, 2],
      [0, 2],
    ]);
    expect(actions(soon)).toBeNull();
    // No plan is changed for it.
    expect([algebra, history].map(({ id }) => data.get(id))).toEqual(before);
    await keepFree(day(1), false);
    expect([algebra, history].map(offsets)).toEqual([
      [0, 1],
      [0, 1],
    ]);
    expect(list()).toEqual([]);
  });

  it('go back in every plan with Undo in one, and are used again where it was changed since', async () => {
    const t = await setUp();
    const { make, keepFree, offsets, actions, list, change, move, undo } = t;
    const [algebra, history, music] = [
      await make('Algebra'),
      await make('History'),
      await make('Music'),
    ];
    await keepFree(day(1), true);
    await move(music, 0, day(5));
    expect(offsets(music)).toEqual([5, 2]);
    await undo(algebra);
    expect(list()).toEqual([]);
    expect([algebra, history].map(offsets)).toEqual([
      [0, 1],
      [0, 1],
    ]);
    expect([algebra, history].map(actions)).toEqual([null, null]);
    // There is a day more for it now, and what they moved stays where it is.
    expect(offsets(music)).toEqual([5, 0]);
    expect(actions(music)).toEqual([{ kind: 'day_on', day: day(1) }]);

    // Undo of using one again: what was put there meanwhile goes.
    await change(music, { kind: 'settings', minutes: 35 });
    await change(algebra, { kind: 'settings', minutes: 35 });
    await keepFree(day(1), true);
    expect(offsets(algebra)).toEqual([0, 2]);
    expect(offsets(history)).toEqual([0, 2]);
    await undo(history);
    expect(offsets(algebra)).toEqual([0, 1]);
    expect(actions(algebra)).toEqual([{ kind: 'minutes', minutes: 35 }]);
  });

  it('goes back to where it was with a tick since, and stays put for good once dismissed', async () => {
    const { make, keepFree, offsets, actions, of, change, tick, undo } = await setUp();
    const parts = ['One', 'Two', 'Three'].map(read);
    const [algebra, history] = [await make('Algebra', { parts }), await make('History', { parts })];
    await keepFree(day(1), true);
    expect(offsets(algebra)).toEqual([0, 2, 3]);
    await tick(algebra, 0);
    await change(history, { kind: 'dismiss' });
    expect(actions(history)).toBeNull();
    await undo(algebra);
    expect(offsets(algebra)).toEqual([0, 1, 2]);
    expect(of(algebra).items[0]!.doneOn).toBe(MON);
    expect(actions(algebra)).toBeNull();
    // This one is planned around that day, so its work is put on days again.
    expect(offsets(history)).toEqual([0, 1, 2]);
    expect(actions(history)).toEqual([{ kind: 'day_on', day: day(1) }]);
  });

  it('move nothing when they are used again, where nothing had to go for them', async () => {
    const { make, keepFree, offsets, actions, tick } = await setUp();
    const algebra = await make('Algebra', {
      parts: ['a', 'b', 'c', 'd'].map(read),
      minutesPerDay: 60,
    });
    expect(offsets(algebra)).toEqual([0, 0, 1, 1]);
    await keepFree(day(5), true);
    // Ahead: with the work of today that is more than an hour.
    await tick(algebra, 3);
    await keepFree(day(5), false);
    expect(offsets(algebra)).toEqual([0, 0, 1, 1]);
    expect(actions(algebra)).toBeNull();
  });

  it('never make anything later when they are used again', async () => {
    const { make, keepFree, offsets, actions, change, tick } = await setUp();
    const algebra = await make('Algebra', {
      parts: ['a', 'b', 'c', 'd'].map(read),
      minutesPerDay: 60,
    });
    await keepFree(day(5), true);
    // Now it was put on days with that one free.
    await change(algebra, { kind: 'settings', minutes: 65 });
    await tick(algebra, 3);
    await keepFree(day(5), false);
    expect(offsets(algebra)).toEqual([0, 0, 1, 1]);
    expect(actions(algebra)).toEqual([{ kind: 'minutes', minutes: 65 }]);
  });

  it('stay free with Undo of a change that only took away what was on one', async () => {
    const { make, tell, offsets, move, undo, list } = await setUp();
    const algebra = await make('Algebra');
    await tell(algebra, { daysOff: [day(1)] });
    await move(algebra, 1, day(1));
    expect(offsets(algebra)).toEqual([0, 1]);
    await tell(algebra, { daysOff: [day(1)] });
    expect(offsets(algebra)).toEqual([0, 2]);
    await undo(algebra);
    expect(list()).toEqual([day(1)]);
    expect(offsets(algebra)).toEqual([0, 1]);
  });

  it('are not spoken of once they have passed, whether that was undone before or not', async () => {
    const { make, keepFree, of, tick, plans } = await setUp();
    const parts = ['One', 'Two', 'Three'].map(read);
    const [algebra, history] = [await make('Algebra', { parts }), await make('History', { parts })];
    const on = (plan: PlanOfTest, today: string) => {
      const { freeDays } = new DaysService({ db: plans.db }).now();
      return of(plan, { today, freeDays });
    };
    // Free, saved with a tick in one of them, and nobody did anything since.
    await keepFree(day(1), true);
    await tick(algebra, 0);
    const offsetsOn = (plan: PlanOfTest) => on(plan, day(2)).items.map((i) => offsetOf(i.date));
    expect(offsetsOn(algebra)).toEqual([0, 2, 3]);
    // What was not done on Monday goes on Wednesday.
    expect(offsetsOn(history)).toEqual([2, 3, 4]);
    expect(on(algebra, day(2)).change).toBeNull();
    expect(on(history, day(2)).change?.actions).toEqual([{ kind: 'caught_up', moved: true }]);

    // Taken back before that, and nothing done since: the work of that day is for this one.
    await keepFree(day(1), false);
    expect([algebra, history].map(offsetsOn)).toEqual([
      [0, 2, 3],
      [2, 3, 4],
    ]);
    expect(on(algebra, day(2)).change).toBeNull();
  });

  it('leave what the learner put somewhere by hand there, also the day after they are taken back', async () => {
    const { make, keepFree, saved, move, tick } = await setUp();
    const algebra = await make('Algebra', {
      parts: ['a', 'b', 'c', 'f'].map(read),
      minutesPerDay: 60,
    });
    await move(algebra, 3, day(5));
    // By mistake.
    await keepFree(day(5), true);
    await tick(algebra, 0);
    await keepFree(day(5), false);
    const f = (today: string) => planNow(saved(algebra), { today, freeDays: [] }).items[3];
    expect(f(MON)).toMatchObject({ date: day(5), pinned: true });
    // b was left on Monday, so not everything can go back to where it was.
    expect(f(day(1))).toMatchObject({ date: day(5), pinned: true });
  });

  it('stay empty when another of them is used again', async () => {
    const { make, tell, keepFree, of, move } = await setUp();
    const algebra = await make('Algebra', { minutesPerDay: 60 });
    await keepFree(day(3), true);
    await move(algebra, 1, day(3));
    // “Really not Thursday, and not Saturday either.”
    await tell(algebra, { daysOff: [day(3), day(5)] });
    const { date } = of(algebra).items[1]!;
    expect(date).not.toBe(day(3));
    await keepFree(day(5), false);
    expect(of(algebra).items[1]).toMatchObject({ date, pinned: false });
  });

  it('are left alone where nobody studies on them anyway', async () => {
    const { make, keepFree, actions, change } = await setUp();
    const algebra = await make('Algebra', { weekdays: ['mon', 'tue', 'wed'] });
    await keepFree(day(3), true);
    expect(actions(algebra)).toBeNull();
    await change(algebra, { kind: 'settings', goal: 'Pass' });
    await keepFree(day(3), false);
    expect(actions(algebra)).toBeNull();
  });

  it('stay free when something is put there, until they want it free once more', async () => {
    const { make, tell, keepFree, offsets, change, move, undo, list } = await setUp();
    const [algebra, history] = [await make('Algebra'), await make('History')];
    await keepFree(day(1), true);
    await move(algebra, 1, day(1));
    expect(list()).toEqual([day(1)]);
    expect(offsets(algebra)).toEqual([0, 1]);
    // It stays with every change to the plan, and to other days.
    await change(algebra, { kind: 'settings', minutes: 60 });
    await keepFree(day(3), true);
    expect(offsets(algebra)).toEqual([0, 1]);

    // They tell the tutor so.
    await tell(algebra, { daysOff: [day(1)] });
    expect(offsets(algebra)).toEqual([0, 0]);
    expect(offsets(history)).toEqual([0, 2]);
    await undo(algebra);
    expect(offsets(algebra)).toEqual([0, 1]);
    expect(list()).toEqual([day(1), day(3)]);

    // Used meanwhile, with or without a change to the plan: they put it there with the day free.
    await keepFree(day(1), false);
    await keepFree(day(1), true);
    expect(offsets(algebra)).toEqual([0, 1]);
    await keepFree(day(1), false);
    await change(algebra, { kind: 'settings', minutes: 45 });
    await keepFree(day(1), true);
    expect(offsets(algebra)).toEqual([0, 1]);
  });

  it('are used again on the very day', async () => {
    const { make, keepFree, of, tick } = await setUp();
    const algebra = await make('Algebra', { parts: ['One', 'Two', 'Three'].map(read) });
    await keepFree(day(1), true);
    await tick(algebra, 0);
    await keepFree(day(1), false);
    const { items, change } = of(algebra, { today: day(1), freeDays: [] });
    expect(items.map(({ date }) => offsetOf(date))).toEqual([0, 1, 2]);
    expect(change).toBeNull();
  });
});

describe('days kept free that the tutor sends', () => {
  it('hold for a plan made later, and what comes with one holds for all', async () => {
    const { make, again, keepFree, offsets, saved, of, list, undo } = await setUp();
    const algebra = await make('Algebra', { exam: day(9) });
    await keepFree(MON, true);
    const biology = await make('Biology', { daysOff: [MON, day(2), day(-3)] });
    expect(offsets(biology)).toEqual([1, 3]);
    expect(saved(biology).change).toBeNull();
    expect(list()).toEqual([MON, day(2)]);
    expect(offsets(algebra)).toEqual([1, 3]);
    // It had nothing on the other day.
    expect(of(algebra).change).toMatchObject({ by: 'app', actions: [{ day: MON }] });

    // The answer was changed: the day that came with it goes, and no other does.
    await again(biology, { daysOff: [day(4)] });
    expect(list()).toEqual([MON, day(4)]);
    expect(offsets(algebra)).toEqual([1, 2]);
    await undo(biology);
    expect(list()).toEqual([MON, day(2)]);
    expect(offsets(algebra)).toEqual([1, 3]);

    // The learner uses it again since, so the same answer does not bring it back.
    await keepFree(day(2), false);
    await again(biology, { daysOff: [day(2)] });
    expect(list()).toEqual([MON]);
  });

  it('go back from another plan without what the tutor changed with them there', async () => {
    const t = await setUp();
    const { make, tell, course, offsets, actions, list, of, keepFree, undo } = t;
    const history = await make('History');
    const algebra = await course({ exam: null });
    const names = () => of(algebra).items.map(({ title }) => title);
    const kinds = () => actions(algebra)?.map(({ kind }) => kind);
    await tell(algebra, {
      exam: day(20),
      minutesPerDay: 90,
      goal: 'Pass it',
      addParts: [{ kind: 'practice', title: 'Mock exam', minutes: 30 }],
      daysOff: [day(1)],
    });
    expect(kinds()).toEqual(['exam', 'minutes', 'day_off', 'added']);
    await undo(history);
    expect(list()).toEqual([]);
    expect(offsets(history)).toEqual([0, 1]);
    expect(of(algebra)).toMatchObject({ exam: day(20), minutes: 90, goal: 'Pass it' });
    expect(names()).toContain('Mock exam');
    // It still says what is left of the change, and Undo there is for that alone.
    expect(of(algebra).change).toMatchObject({ by: 'tutor' });
    expect(kinds()).toEqual(['exam', 'minutes', 'added']);
    await keepFree(day(1), true);
    await undo(history);
    expect(list()).toEqual([]);

    // Pressed where the tutor changed all of it, all of it goes.
    await tell(algebra, { exam: day(30), daysOff: [day(1)] });
    await undo(algebra);
    expect(of(algebra).exam).toBe(day(20));
    expect(list()).toEqual([]);
    expect(offsets(history)).toEqual([0, 1]);

    // A plan that was made again with a day off is not the old one again.
    const parts = [{ topicId: 'groups', kind: 'read', title: 'All of it', minutes: 30 }];
    await course({ daysOff: [day(1)], parts }, algebra.id);
    await undo(history);
    expect(list()).toEqual([]);
    expect(names()).toEqual(['All of it']);
    expect(actions(algebra)).toEqual([{ kind: 'redone' }]);
    await undo(algebra);
    expect(names()).toContain('Mock exam');
  });

  it.each(['move', 'leaveOut', 'done', 'nothing'] as const)(
    'go back from another plan without the day that the tutor gave the work from there: %s',
    async (what) => {
      const { make, tell, course, of, move, undo } = await setUp();
      const history = await make('History');
      const algebra = await course({ exam: null });
      const part = () => of(algebra).items[2]!;
      await move(algebra, 2, day(1));
      await tell(algebra, {
        daysOff: [day(1)],
        minutesPerDay: 60,
        ...(what === 'move' && { move: [{ partId: part().id, day: day(4) }] }),
        ...(what === 'leaveOut' && { leaveOut: [part().id] }),
        ...(what === 'done' && { done: [part().id] }),
      });
      await undo(history);
      const { date, pinned, leftOut, doneOn, movedFrom } = part();
      expect({ date, pinned, leftOut, doneOn }).toEqual(
        {
          move: { date: day(4), pinned: true, leftOut: false, doneOn: null },
          leaveOut: { date: null, pinned: false, leftOut: true, doneOn: null },
          done: {
            date: expect.any(String) as string,
            pinned: false,
            leftOut: false,
            doneOn: MON,
          },
          // It goes back to where they had put it, and was not moved then.
          nothing: { date: day(1), pinned: true, leftOut: false, doneOn: null },
        }[what],
      );
      expect(movedFrom).toBeNull();
    },
  );

  it('keep the work of a plan that is corrected where the learner had put it', async () => {
    const { make, again, move, of, list } = await setUp();
    const algebra = await make('Algebra');
    await move(algebra, 1, day(1));
    await again(algebra, { daysOff: [day(1)] });
    expect(of(algebra).items[1]).toMatchObject({ pinned: false });
    await again(algebra, {}, true);
    expect(list()).toEqual([]);
    expect(of(algebra).items[1]).toMatchObject({ date: day(1), pinned: true });
  });

  it('can still be undone when a plan was changed and made again in the same reply', async () => {
    const { make, again, tell, undo, list } = await setUp();
    const algebra = await make('Algebra');
    await again(algebra);
    await tell(algebra, { daysOff: [day(1)] }, true);
    await again(algebra, {}, true);
    expect(list()).toEqual([day(1)]);
    await undo(algebra);
    expect(list()).toEqual([]);
  });

  it('go back without a goal or a tick that was set since', async () => {
    const { make, tell, course, keepFree, of, undo } = await setUp();
    const history = await make('History');
    const algebra = await course();
    await keepFree(MON, true);
    await tell(algebra, { goal: 'Pass it', done: [of(algebra).items[0]!.id] });
    await undo(history);
    expect(of(algebra)).toMatchObject({ goal: 'Pass it', change: null });
    expect(of(algebra).items.map(({ doneOn, date }) => doneOn ?? date)).toEqual([MON, MON, day(1)]);
    expect(of(algebra).topics[0]?.state).toBe('unchecked');
  });

  it('stay when a plan is made again without them, once they are the learner’s own', async () => {
    const { make, again, keepFree, list } = await setUp();
    const exam = day(30);
    const algebra = await make('Algebra', { exam, daysOff: [day(1)] });
    // It only came with the plan.
    await again(algebra, { exam });
    expect(list()).toEqual([]);

    // They kept it free themselves since.
    await again(algebra, { exam, daysOff: [day(1), day(2)] });
    await keepFree(day(2), false);
    await keepFree(day(2), true);
    await again(algebra, { exam });
    expect(list()).toEqual([day(2)]);

    // It was said in another project as well, when that was made or later.
    await again(algebra, { exam, daysOff: [day(4)] });
    await make('History', { daysOff: [day(4)] });
    await again(algebra, { exam });
    expect(list()).toEqual([day(2), day(4)]);
  });

  it('stay when a plan is made again without them, if it had not brought them', async () => {
    const { make, again, tell, keepFree, undo, list } = await setUp();
    const algebra = await make('Algebra');
    // They told the tutor of it, in another change.
    await tell(algebra, { daysOff: [day(1)] });
    await again(algebra, { daysOff: [day(1)] });
    await again(algebra);
    expect(list()).toEqual([day(1)]);

    // They kept it free themselves, the tutor used it again, and they took that back.
    await keepFree(day(2), true);
    await tell(algebra, { daysOn: [day(2)] });
    await undo(algebra);
    await again(algebra, { daysOff: [day(1), day(2)] });
    await again(algebra);
    expect(list()).toEqual([day(1), day(2)]);
  });

  it('stay when the tutor could not know of them, as they are after the exam', async () => {
    const { course, change, readPlan, list } = await setUp();
    const algebra = await course({ exam: day(20), daysOff: [day(10)] });
    await change(algebra, { kind: 'settings', exam: day(8) });
    expect(JSON.stringify(await readPlan(algebra))).not.toContain(`"${day(10)}"`);
    await course({ exam: day(8) }, algebra.id);
    expect(list()).toEqual([day(10)]);
  });

  it('keep what the learner put on one when a plan sends the same days again', async () => {
    const { make, again, move, offsets } = await setUp();
    const algebra = await make('Algebra', { daysOff: [day(1)] });
    const history = await make('History');
    await move(history, 1, day(1));
    await again(algebra, { daysOff: [day(1)] });
    expect(offsets(history)).toEqual([0, 1]);
  });

  it.each([true, false])(
    'are one change in every plan when the tutor corrects a plan in the same reply: new %s',
    async (isNew) => {
      const { make, again, list, offsets, actions, undo } = await setUp();
      const history = await make('History');
      const other = await make('Algebra', isNew ? { daysOff: [day(1)] } : {});
      if (!isNew) await again(other, { daysOff: [day(1)] });
      await again(other, { daysOff: [MON] }, true);
      expect(list()).toEqual([MON]);
      expect(offsets(history)).toEqual([1, 2]);
      // Of the day in between they never hear.
      expect(actions(history)).toEqual([{ kind: 'day_off', day: MON }]);
      await undo(isNew ? history : other);
      expect(list()).toEqual([]);
      expect(offsets(history)).toEqual([0, 1]);
      expect(actions(history)).toBeNull();
    },
  );

  it('stay when the learner kept one free again after the change that is undone', async () => {
    const { make, again, keepFree, undo, actions, list } = await setUp();
    const soon = await make('Soon', { exam: day(3) });
    const algebra = await make('Algebra');
    await again(algebra, { daysOff: [day(1), day(5)] });
    // One is after its exam: it says nothing of that.
    expect(actions(soon)).toEqual([{ kind: 'day_off', day: day(1) }]);
    await keepFree(day(5), false);
    await keepFree(day(5), true);
    // Also where the tutor's change had it in it.
    await undo(algebra);
    expect(list()).toEqual([day(5)]);
    expect(actions(soon)).toBeNull();
  });

  it('stay empty when an exam goes back to after them', async () => {
    const { make, change, move, keepFree, undo, offsets, list } = await setUp();
    const algebra = await make('Algebra', { exam: day(20) });
    await move(algebra, 1, day(10));
    await change(algebra, { kind: 'settings', exam: day(8) });
    await keepFree(day(10), true);
    await undo(algebra);
    expect(list()).toEqual([day(10)]);
    expect(offsets(algebra)).toEqual([0, 1]);
  });

  it('take in what a plan corrected in the same reply made of them, for one Undo', async () => {
    const { make, again, undo, actions, list } = await setUp();
    const biology = await make('Biology');
    await again(biology, { daysOff: [day(1), day(2)] });
    await again(biology, { daysOff: [day(2), day(3)] }, true);
    expect(list()).toEqual([day(2), day(3)]);
    expect(actions(biology)).toEqual([
      { kind: 'redone' },
      { kind: 'day_off', day: day(2) },
      { kind: 'day_off', day: day(3) },
    ]);
    await undo(biology);
    expect(list()).toEqual([]);
  });

  it('are changed by the tutor for every project, and it hears so', async () => {
    const { make, tell, course, readPlan, offsets, of, undo, list } = await setUp();
    const algebra = await make('Algebra');
    const mine = await course();
    const told = await tell(mine, { daysOff: [day(1)] });
    expect(told).toMatchObject({
      daysOff: [day(1)],
      daysOffNote: expect.stringContaining('every project') as string,
    });
    // It is told nothing of the others.
    expect(JSON.stringify(told)).not.toContain('Algebra');
    expect(offsets(algebra)).toEqual([0, 2]);
    expect(await tell(mine, { minutesPerDay: 60 })).not.toHaveProperty('daysOff');
    expect(await readPlan(mine)).toMatchObject({ daysOff: [day(1)] });
    await expect(tell(mine, { daysOff: [day(-1)] })).rejects.toThrow('has passed');

    await undo(algebra);
    expect(list()).toEqual([]);
    // The tutor's plan was changed since, and keeps that.
    expect(of(mine)).toMatchObject({ minutes: 60 });
  });
});
