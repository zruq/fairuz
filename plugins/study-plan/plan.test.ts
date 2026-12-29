import { describe, expect, it } from 'vite-plus/test';
import { addDays, type Now } from './days';
import { editPlan, planNow } from './edit-plan';
import { partOfItem, type Plan, type PlanEdit, PlanSchema, viewPlan, whyNoDay } from './plan';
import { daysAhead } from './ahead';
import { schedulePlan } from './schedule';

const MON = '2026-12-21';
const day = (offset: number) => addDays(MON, offset);
/** Monday, with these days kept free. */
const at = (...freeDays: string[]): Now => ({ today: MON, freeDays });

function plan(input: Record<string, unknown>): Plan {
  return PlanSchema.parse({ minutes: 60, ...input });
}
const topic = (id: string, more: Record<string, unknown> = {}) => ({ id, title: id, ...more });
const item = (id: string, minutes = 30, more: Record<string, unknown> = {}) => ({
  id,
  kind: 'read',
  title: id,
  minutes,
  ...more,
});
/** Item ids by day offset from Monday; `null` for those without a day. */
function daysOf(p: Plan): Record<string, number | null> {
  return Object.fromEntries(
    p.items.map((i) => [
      i.id,
      i.date ? Math.round((Date.parse(i.date) - Date.parse(MON)) / 86_400_000) : null,
    ]),
  );
}
const edit = (p: Plan, ...edits: PlanEdit[]) => editPlan(p, edits, at(), 'learner');
/** With a day kept free that was not. */
const free = (p: Plan, day: string) => planNow(p, at(day));
describe('putting a plan on days', () => {
  it('says why work has no day', () => {
    const why = (input: Record<string, unknown>, ...ids: string[]) => {
      const p = schedulePlan(plan({ topics: [topic('t'), topic('u')], ...input }), at());
      const missing = p.items.filter((i) => ids.includes(i.id));
      expect(missing.map((i) => i.date)).toEqual(ids.map(() => null));
      return whyNoDay(p, missing, at());
    };
    const three = { exam: day(4), weekdays: [1, 2, 3] };
    const items = [
      item('a', 40),
      item('b', 40, { topicId: 't' }),
      item('c', 45, { topicId: 't' }),
      item('d', 30, { topicId: 'u' }),
    ];
    // 20, 20 and 15 minutes are free, less than the one part it has.
    expect(why({ ...three, items }, 'd')).toEqual({ kind: 'too_long', longest: 30, most: 20 });
    const long = [...items.slice(0, 3), item('d', 60, { topicId: 'u' })];
    expect(why({ ...three, items: long }, 'd')).toEqual({ kind: 'too_little', free: 55 });

    const full = { exam: day(1), items: [item('a', 60), item('b')] };
    expect(why(full, 'b')).toEqual({ kind: 'full' });
    const none = { exam: day(2), weekdays: [6], items: [item('a')] };
    expect(why(none, 'a')).toEqual({ kind: 'no_days_left' });

    // Two free days, but none of them two days after the reading.
    const read = item('read', 30, { topicId: 't' });
    const again = item('again', 10, { topicId: 't', again: true });
    expect(why({ exam: day(2), items: [read, again] }, 'again')).toEqual({ kind: 'repeat' });
    // The days before that have no room for it either, which is not what keeps it out.
    const first = item('read', 55, { topicId: 't' });
    expect(why({ exam: day(2), items: [first, again] }, 'again')).toEqual({ kind: 'repeat' });
    // The reading was put on the last day, which leaves no room after it.
    const late = item('read', 60, { topicId: 't', date: day(2), pinned: true });
    const after = item('after', 30, { topicId: 't' });
    expect(why({ exam: day(3), items: [late, after] }, 'after')).toEqual({ kind: 'order' });

    const year = { minutes: 10, items: Array.from({ length: 400 }, (_, i) => item(`i${i}`, 10)) };
    expect(why(year, 'i399')).toEqual({ kind: 'too_far' });
  });

  it('fills each day in order, on study days only', () => {
    const p = schedulePlan(
      plan({
        weekdays: [1, 3],
        items: [item('a'), item('b'), item('c'), item('d', 60)],
      }),
      at(day(2)),
    );
    // Monday, not Wednesday (kept free), then the Monday and Wednesday after.
    expect(daysOf(p)).toEqual({ a: 0, b: 0, c: 7, d: 9 });
  });

  it('gives something longer than a day a day of its own', () => {
    const p = schedulePlan(plan({ items: [item('a'), item('long', 90), item('b')] }), at());
    expect(daysOf(p)).toEqual({ a: 0, long: 1, b: 2 });
  });

  const chapters = {
    topics: [topic('one'), topic('two'), topic('three')],
    items: [
      item('read 1', 40, { topicId: 'one' }),
      item('read 2', 50, { topicId: 'two' }),
      item('practice 1', 15, { topicId: 'one', kind: 'practice' }),
      item('practice 2', 15, { topicId: 'two', kind: 'practice' }),
      item('read 3', 20, { topicId: 'three' }),
    ],
  };

  it('never reads ahead to fill a day, but practises what was begun', () => {
    const p = schedulePlan(plan(chapters), at());
    expect(daysOf(p)).toEqual({
      'read 1': 0,
      'practice 1': 0,
      'read 2': 1,
      'practice 2': 2,
      'read 3': 2,
    });
  });

  it('goes on with the other topics while one waits for the day the learner chose', () => {
    const [first, ...rest] = chapters.items;
    const later = { ...first!, date: day(3), pinned: true };
    const p = schedulePlan(plan({ ...chapters, items: [later, ...rest] }), at());
    expect(daysOf(p)).toEqual({
      'read 1': 3,
      'practice 1': 3,
      'read 2': 0,
      'practice 2': 1,
      'read 3': 1,
    });
  });

  it('reads ahead before an exam when something would be left out otherwise', () => {
    const p = schedulePlan(
      plan({
        exam: day(2),
        topics: chapters.topics,
        items: [
          item('read 1', 40, { topicId: 'one' }),
          item('read 2', 50, { topicId: 'two' }),
          item('read 3', 20, { topicId: 'three' }),
        ],
      }),
      at(),
    );
    expect(daysOf(p)).toEqual({ 'read 1': 0, 'read 2': 1, 'read 3': 0 });
  });

  it('brings a topic back at least two days later, and keeps its steps in order', () => {
    const p = schedulePlan(
      plan({
        topics: [topic('t'), topic('u')],
        items: [
          item('read', 30, { topicId: 't' }),
          item('again', 10, { topicId: 't', again: true, kind: 'quiz' }),
          item('after', 10, { topicId: 't' }),
          item('other', 20, { topicId: 'u' }),
        ],
      }),
      at(),
    );
    expect(daysOf(p)).toEqual({ read: 0, other: 0, again: 2, after: 2 });
  });

  it('keeps the final review for the last days before the exam', () => {
    const p = schedulePlan(
      plan({ exam: day(6), items: [item('a'), item('review', 60, { atEnd: true })] }),
      at(),
    );
    expect(daysOf(p)).toEqual({ a: 0, review: 5 });
  });

  it('leaves out whole topics, extras first, when it does not fit', () => {
    const p = schedulePlan(
      plan({
        exam: day(2),
        topics: [
          topic('core'),
          topic('extra', { priority: 'extra' }),
          topic('useful', { priority: 'useful' }),
        ],
        items: [
          item('c1', 60, { topicId: 'core' }),
          item('e1', 30, { topicId: 'extra' }),
          item('e2', 30, { topicId: 'extra' }),
          item('u1', 60, { topicId: 'useful' }),
        ],
      }),
      at(),
    );
    expect(daysOf(p)).toEqual({ c1: 0, e1: null, e2: null, u1: 1 });
    expect(viewPlan(p, at()).unplaced.map((g) => [g.topic?.id, g.minutes])).toEqual([
      ['extra', 60],
    ]);
  });

  it('places nothing on or after the exam day', () => {
    const p = schedulePlan(plan({ exam: day(1), items: [item('a', 60), item('b', 60)] }), at());
    expect(daysOf(p)).toEqual({ a: 0, b: null });
  });
});

describe('keeping a topic’s steps in order', () => {
  const steps = (more: Record<string, unknown> = {}) =>
    schedulePlan(
      plan({
        topics: [topic('t'), topic('u')],
        items: [
          item('read', 30, { topicId: 't' }),
          item('quiz', 30, { topicId: 't', kind: 'quiz' }),
          item('other', 60, { topicId: 'u' }),
          item('again', 15, { topicId: 't', kind: 'quiz', again: true }),
        ],
        ...more,
      }),
      at(),
    );

  it('moves the later steps of a topic along with one put after them, and nothing else', () => {
    expect(daysOf(steps())).toEqual({ read: 0, quiz: 0, other: 1, again: 2 });
    const p = edit(steps(), { kind: 'move', itemIds: ['read'], day: day(4) });
    expect(daysOf(p)).toEqual({ read: 4, quiz: 4, other: 1, again: 6 });
    expect(p.items.map((i) => i.movedFrom)).toEqual([null, MON, null, day(2)]);
    expect(p.change?.actions).toEqual([
      { kind: 'moved', name: 'read', more: 0, day: day(4), later: true },
    ]);
    expect(daysOf(edit(p, { kind: 'undo' }))).toEqual({ read: 0, quiz: 0, other: 1, again: 2 });

    const near = edit(steps(), { kind: 'move', itemIds: ['read'], day: MON });
    expect(near.change?.actions).toMatchObject([{ later: false }]);
  });

  it('puts no more on a day than fits when several steps move', () => {
    const p = schedulePlan(
      plan({
        topics: [topic('t')],
        items: [20, 40, 40].map((minutes, i) => item(`s${i}`, minutes, { topicId: 't' })),
      }),
      at(),
    );
    expect(daysOf(p)).toEqual({ s0: 0, s1: 0, s2: 1 });
    const moved = edit(p, { kind: 'move', itemIds: ['s0'], day: day(1) });
    expect(daysOf(moved)).toEqual({ s0: 1, s1: 2, s2: 3 });
  });

  it('leaves the days the learner chose for later steps', () => {
    const chosen = edit(steps(), { kind: 'move', itemIds: ['again'], day: day(3) });
    const p = edit(chosen, { kind: 'move', itemIds: ['read'], day: day(4) });
    expect(daysOf(p)).toEqual({ read: 4, quiz: 4, other: 1, again: 3 });
  });

  it('lists the later steps that no longer fit before the exam', () => {
    const p = edit(steps({ exam: day(5) }), { kind: 'move', itemIds: ['read'], day: day(4) });
    expect(daysOf(p)).toEqual({ read: 4, quiz: 4, other: 1, again: null });
    expect(p.change).toMatchObject({ nowOut: ['again'], nowIn: [] });
  });

  it('keeps the order when the days are worked out again', () => {
    const moved = edit(steps(), { kind: 'move', itemIds: ['read'], day: day(4) });
    const p = edit(moved, { kind: 'settings', minutes: 90 });
    expect(daysOf(p)).toEqual({ read: 4, quiz: 4, other: 0, again: 6 });
    // A day chosen for a step does not hold up the ones before it.
    const last = edit(steps(), { kind: 'move', itemIds: ['again'], day: day(9) });
    expect(daysOf(edit(last, { kind: 'settings', minutes: 90 }))).toMatchObject({
      read: 0,
      quiz: 0,
      again: 9,
    });
  });

  it('fills the days before a topic that waits, however many steps it has', () => {
    const p = schedulePlan(
      plan({
        topics: [topic('t')],
        items: [
          item('first', 60, { topicId: 't', date: day(5), pinned: true }),
          ...Array.from({ length: 10 }, (_, i) => item(`t${i}`, 10, { topicId: 't' })),
          item('other', 60),
        ],
      }),
      at(),
    );
    expect(daysOf(p).other).toBe(0);
    expect(daysOf(p).t0).toBe(6);
  });

  it('finds a day for work that is not done after all', () => {
    const old = plan({
      topics: [topic('t')],
      items: [
        item('read', 30, { topicId: 't', date: day(-4), doneOn: day(-4) }),
        item('quiz', 45, { topicId: 't', kind: 'quiz', date: MON }),
        item('left', 30, { date: null, leftOut: true, doneOn: day(-3) }),
      ],
    });
    const p = edit(old, { kind: 'done', itemId: 'read', done: false });
    // Today has no room, and the quiz comes after the reading.
    expect(daysOf(p)).toMatchObject({ read: 1, quiz: 2 });
    expect(p.change).toBeNull();
    // What was left out stays out, and a day still to come is kept.
    expect(daysOf(edit(old, { kind: 'done', itemId: 'left', done: false })).left).toBeNull();
    const early = edit(steps(), { kind: 'done', itemId: 'other', done: true });
    expect(daysOf(edit(early, { kind: 'done', itemId: 'other', done: false })).other).toBe(1);
    // Once the exam is behind, nothing gets a day.
    const over = edit({ ...old, exam: day(-1) }, { kind: 'done', itemId: 'read', done: false });
    expect(over.items[0]).toMatchObject({ doneOn: null, date: day(-4) });
  });
});

describe('what comes back after a wait', () => {
  /** Topics with a reading, practice, and one part for each time that they come back. */
  const course = (
    count: number,
    waits: number[],
    more: Record<string, unknown> = {},
    read = 40,
  ) => {
    const ids = Array.from({ length: count }, (_, i) => `t${i}`);
    return schedulePlan(
      plan({
        topics: ids.map((id) => topic(id)),
        items: ids.flatMap((topicId) => [
          item(`${topicId} read`, read, { topicId }),
          item(`${topicId} practice`, 60 - read, { topicId, kind: 'practice' }),
          ...waits.map((waitDays, i) =>
            item(`${topicId} back ${i}`, 15, { topicId, kind: 'quiz', again: true, waitDays }),
          ),
        ]),
        ...more,
      }),
      at(),
    );
  };
  /** Days between the parts of a topic, for each time that it comes back. */
  const waitsOf = (p: Plan, topicId: string) => {
    const days = p.items.flatMap((i) => (i.topicId === topicId ? [daysOf(p)[i.id]!] : []));
    return days.slice(2).map((day, i) => day - days[i + 1]!);
  };

  it('fills the time before an exam that is far off', () => {
    const p = course(20, [5, 20, 60], { exam: day(120) });
    const days = daysOf(p);
    for (const { id } of p.topics) {
      const [first, second, third] = waitsOf(p, id);
      expect(first).toBeGreaterThanOrEqual(5);
      expect(second).toBeGreaterThanOrEqual(20);
      expect(third).toBeGreaterThanOrEqual(60);
    }
    expect(Math.max(...Object.values(days).map(Number))).toBeGreaterThan(100);
    // No day is left empty while there is something new, however much of the plan waits.
    const lastNew = days['t19 practice']!;
    const busy = new Set(Object.values(days));
    expect(Array.from({ length: lastNew }, (_, i) => i).filter((i) => !busy.has(i))).toEqual([]);
  });

  it('comes back sooner where there is no time for so long a wait', () => {
    const p = course(6, [4, 30], { exam: day(20) });
    expect(Object.values(daysOf(p))).not.toContain(null);
    for (const { id } of p.topics) {
      const [first, second] = waitsOf(p, id);
      expect(first).toBeGreaterThanOrEqual(2);
      expect(second).toBeGreaterThan(first!);
    }
    // Only the days are others, so with a later exam it is as it was meant, but where that is too
    // near even so.
    const later = edit(p, { kind: 'settings', exam: day(38) });
    expect(waitsOf(later, 't0')).toEqual([4, 30]);
    expect(waitsOf(later, 't5')[1]).toBeLessThan(30);
    expect(Object.values(daysOf(later))).not.toContain(null);
  });

  it('comes back sooner where something else would have no day, and no sooner than that takes', () => {
    const minutes = [60, 50, 60, 60, 60, 50, 60, 60, 60];
    const p = schedulePlan(
      plan({
        exam: day(10),
        topics: [topic('t'), topic('u')],
        items: [
          item('t', 60, { topicId: 't' }),
          item('back', 10, { topicId: 't', again: true, waitDays: 8 }),
          ...minutes.map((length, i) => item(`u${i + 1}`, length, { topicId: 'u' })),
        ],
      }),
      at(),
    );
    // After eight days it would push out the last one, and after two or six it does not.
    expect(daysOf(p)).toMatchObject({ t: 0, back: 6, u6: 6, u9: 9 });
    const { back } = daysOf(edit(p, { kind: 'settings', exam: null }));
    expect(back).toBeGreaterThanOrEqual(8);
  });

  it('waits from the day it came into the plan when nothing was before it', () => {
    const known = item('back', 15, { topicId: 't', again: true, waitDays: 6, addedOn: day(-1) });
    const topics = [topic('t'), topic('u')];
    const items = [known, item('read', 60, { topicId: 'u' }), item('more', 60, { topicId: 'u' })];
    expect(daysOf(schedulePlan(plan({ topics, items }), at()))).toEqual({
      back: 5,
      read: 0,
      more: 1,
    });
  });

  it('comes back to all that is new before it when it has no topic', () => {
    const mixed = { kind: 'quiz', title: 'Mixed', again: true };
    const p = schedulePlan(
      plan({
        topics: [topic('t'), topic('u'), topic('v')],
        items: [
          item('t', 60, { topicId: 't' }),
          item('t back', 10, { topicId: 't', again: true, waitDays: 9 }),
          item('u', 60, { topicId: 'u' }),
          item('mixed 1', 30, { ...mixed, waitDays: 4 }),
          item('mixed 2', 30, { ...mixed, waitDays: 7 }),
          item('v', 60, { topicId: 'v' }),
        ],
      }),
      at(),
    );
    expect(daysOf(p)).toEqual({ t: 0, 't back': 9, u: 1, v: 2, 'mixed 1': 5, 'mixed 2': 12 });
  });

  it('has new work on its topic go before it, and waits from then', () => {
    const back = (id: string, waitDays: number) =>
      item(id, 10, { topicId: 't', kind: 'quiz', again: true, waitDays, addedOn: MON });
    const p = schedulePlan(
      plan({
        topics: [topic('t'), topic('u')],
        items: [back('b1', 10), back('b2', 30), item('u', 60, { topicId: 'u' })],
      }),
      at(),
    );
    expect(daysOf(p)).toEqual({ u: 0, b1: 10, b2: 40 });
    const add = (after?: string) => {
      const items = [
        item('read', 40, { topicId: 't' }),
        item('practice', 20, { topicId: 't', kind: 'practice' }),
        back('b3', 50),
      ];
      return daysOf(edit(p, { kind: 'add', items: plan({ items }).items, topics: [], after }));
    };
    expect(add()).toEqual({ u: 1, read: 0, practice: 0, b1: 10, b2: 40, b3: 90 });
    // Where the tutor says so, it does come after that.
    expect(add('b1')).toEqual({ u: 0, b1: 10, read: 10, practice: 11, b3: 61, b2: 91 });

    // One that is to come back soon is not kept for after the others.
    const items = [item('practice', 20, { topicId: 't', kind: 'practice' }), back('soon', 3)];
    const soon = edit(p, { kind: 'add', items: plan({ items }).items, topics: [] });
    expect(daysOf(soon)).toEqual({ u: 1, practice: 0, soon: 3, b1: 13, b2: 43 });
  });

  it('does not hold up new work that goes after something of another topic', () => {
    const back = (id: string, waitDays: number) =>
      item(id, 10, { topicId: 't', kind: 'quiz', again: true, waitDays });
    const later = Array.from({ length: 24 }, (_, i) => item(`u${i}`, 60, { topicId: 'u' }));
    const p = schedulePlan(
      plan({
        topics: [topic('t'), topic('u')],
        items: [item('t', 60, { topicId: 't' }), back('b1', 14), back('b2', 40), ...later],
      }),
      at(),
    );
    expect(daysOf(p)).toMatchObject({ b1: 15, b2: 55, u1: 2, u20: 22 });
    const practice = item('more', 20, { topicId: 't', kind: 'practice' });
    const add = (after: string, one = practice) => {
      const { items } = plan({ items: [one] });
      return daysOf(edit(p, { kind: 'add', items, topics: [], after }));
    };
    const soon = add('u1');
    expect(soon.more).toBeLessThan(5);
    expect(soon.b1! - soon.more!).toBeGreaterThanOrEqual(14);
    // What comes back before that day is left where it is.
    const far = add('u20');
    expect(far).toMatchObject({ b1: 15, u20: 22 });
    expect(far.more).toBeLessThan(25);
    expect(far.b2! - far.more!).toBeGreaterThanOrEqual(40);
    // Nor does one that is to come back soon wait for them.
    const short = add('u1', back('more', 3));
    expect(short.more).toBe(4);
    expect(short.b1! - short.more!).toBeGreaterThanOrEqual(14);
  });

  it('has new work go before it when only work that is done stands behind it', () => {
    const quiz = (id: string, waitDays: number) =>
      item(id, 10, { topicId: 't', kind: 'quiz', again: true, waitDays });
    const done = (id: string) => item(id, 20, { topicId: 't', kind: 'practice', doneOn: MON });
    const items = [done('a'), quiz('q1', 14), done('b'), quiz('q2', 30)];
    const p = schedulePlan(plan({ topics: [topic('t')], items }), at());
    const more = plan({ items: [item('more', 60, { topicId: 't', kind: 'practice' })] }).items;
    const added = edit(p, { kind: 'add', items: more, topics: [] });
    expect(daysOf(added)).toMatchObject({ more: 1, q1: 15, q2: 45 });
  });

  it('never comes before something new that it comes back to', () => {
    const busy = [1, 2, 3].map((i) => item(`p${i}`, 30, { date: day(i), pinned: true }));
    const items = [
      item('a', 60),
      item('b', 60),
      item('mixed', 10, { kind: 'quiz', again: true, waitDays: 2 }),
      ...busy,
    ];
    // There is room for it on Wednesday, and none for `b` before Friday.
    expect(daysOf(schedulePlan(plan({ items }), at()))).toMatchObject({ a: 0, b: 4, mixed: 6 });
    // What comes back to a topic of its own does not wait for `b`.
    const known = { kind: 'quiz', topicId: 't', again: true, addedOn: MON };
    const p = plan({ topics: [topic('t')], items: [...items, item('t back', 10, known)] });
    expect(daysOf(schedulePlan(p, at()))).toMatchObject({ b: 4, 't back': 2 });
  });

  it('takes turns with the long readings, which have no room beside it', () => {
    const p = course(6, [2, 2, 2, 2], {}, 50);
    const days = daysOf(p);
    // One after the other, the last ones would come after three weeks.
    expect(p.topics.map(({ id }) => days[`${id} read`])).toEqual([0, 1, 2, 4, 6, 8]);
    for (const { id } of p.topics) expect(Math.max(...waitsOf(p, id))).toBeLessThanOrEqual(3);
  });

  it('keeps a practice exam for the last weeks, and the work on it behind that', () => {
    const mock = [
      item('mock', 90, { topicId: 'mock', kind: 'quiz', daysBeforeExam: 14 }),
      item('work', 45, { topicId: 'mock', kind: 'practice' }),
    ];
    const items = [item('read', 60, { topicId: 't' }), ...mock];
    const topics = [topic('t'), topic('mock')];
    const p = schedulePlan(plan({ exam: day(60), topics, items }), at());
    expect(daysOf(p)).toEqual({ read: 0, mock: 46, work: 47 });
    // It goes with the exam, and is held back by none.
    expect(daysOf(edit(p, { kind: 'settings', exam: day(40) }))).toMatchObject({ mock: 26 });
    for (const exam of [day(10), null]) {
      expect(daysOf(edit(p, { kind: 'settings', exam }))).toEqual({ read: 0, mock: 1, work: 2 });
    }
    // It comes sooner where the last days have no room for it.
    const full = edit(
      p,
      { kind: 'settings', exam: day(17) },
      ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((to): PlanEdit => ({
        kind: 'add',
        items: [plan({ items: [item(`p${to}`, 60, { date: day(to), pinned: true })] }).items[0]!],
        topics: [],
      })),
    );
    expect(daysOf(full)).toMatchObject({ read: 0, mock: 1, work: 2 });
  });

  it('is left where it is when a move costs it little, and never gets nearer for one', () => {
    const p = course(1, [4, 20]);
    expect(daysOf(p)).toMatchObject({ 't0 read': 0, 't0 back 0': 4, 't0 back 1': 24 });
    const move = (to: number, from = p) =>
      daysOf(edit(from, { kind: 'move', itemIds: ['t0 practice'], day: day(to) }));
    expect(move(2)).toMatchObject({ 't0 back 0': 4, 't0 back 1': 24 });
    // The first has lost most of its wait, and the second not yet; then both.
    expect(move(3)).toMatchObject({ 't0 back 0': 7, 't0 back 1': 24 });
    expect(move(12)).toMatchObject({ 't0 back 0': 16, 't0 back 1': 36 });
    // The exam leaves it much less than it was to have, which is still the most there is.
    const soon = course(1, [4, 30], { exam: day(13) });
    expect(daysOf(soon)).toMatchObject({ 't0 back 0': 2, 't0 back 1': 11 });
    const first: PlanEdit = { kind: 'move', itemIds: ['t0 back 0'], day: day(4) };
    expect(daysOf(edit(soon, first))).toMatchObject({ 't0 back 0': 4, 't0 back 1': 11 });
  });

  it('has a day each time also when what it comes back to moves by weeks', () => {
    const p = course(1, [14, 30], { exam: day(60) });
    expect(daysOf(p)).toMatchObject({ 't0 back 0': 14, 't0 back 1': 44 });
    const moved = edit(p, { kind: 'move', itemIds: ['t0 practice'], day: day(30) });
    const { 't0 back 0': first, 't0 back 1': second } = daysOf(moved);
    expect(first).toBeGreaterThan(34);
    expect(second! - first!).toBeGreaterThan(first! - 30);
    expect(moved.change).toMatchObject({ nowOut: [] });
  });

  it('never costs anything its day, nor the order of a topic', () => {
    let seed = 5;
    const random = (from: number, to: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return from + (seed % (to - from + 1));
    };
    let shorter = 0;
    for (let round = 0; round < 300; round++) {
      const ids = Array.from({ length: random(2, 12) }, (_, i) => `t${i}`);
      const priorities = ['core', 'core', 'useful', 'extra'];
      const topics = [...ids, 'mock'].map((id) =>
        topic(id, { priority: priorities[random(0, 3)] }),
      );
      const items = ids.flatMap((topicId) => [
        item(`${topicId} read`, random(2, 12) * 5, { topicId }),
        ...Array.from({ length: random(0, 4) }, (_, i) => {
          const back = { topicId, kind: 'quiz', again: true, waitDays: random(2, 40) };
          return item(`${topicId} back ${i}`, random(1, 4) * 5, back);
        }),
      ]);
      items.push(
        item('mock', 60, { topicId: 'mock', kind: 'quiz', daysBeforeExam: random(3, 20) }),
        item('work', 30, { topicId: 'mock', kind: 'practice' }),
        item('review', 30, { kind: 'quiz', atEnd: true }),
      );
      const input = { minutes: random(4, 18) * 5, exam: day(random(4, 60)), topics };
      const without = (p: Plan) => p.items.filter((i) => i.date === null).length;
      const p = schedulePlan(plan({ ...input, items }), at());
      const least = items.map((i) => ({ ...i, waitDays: 2, daysBeforeExam: undefined }));
      expect(without(p), `round ${round}`).toBeLessThanOrEqual(
        without(schedulePlan(plan({ ...input, items: least }), at())),
      );
      const last = new Map<string, number>();
      for (const { id, topicId, again, waitDays = 0 } of p.items) {
        const on = daysOf(p)[id];
        const before = topicId && last.get(topicId);
        if (on === null || on === undefined || !topicId) continue;
        if (typeof before === 'number') {
          expect(on - before, `round ${round}, ${id}`).toBeGreaterThanOrEqual(again ? 2 : 0);
          if (again && on - before < waitDays) shorter++;
        }
        last.set(topicId, on);
      }
    }
    expect(shorter).toBeGreaterThan(50);
  });
});

describe('changing a plan', () => {
  const base = () =>
    schedulePlan(plan({ items: [item('a', 60), item('b', 60), item('c', 60)] }), at());

  it('moves the work of a day kept free, says from where, and can be undone', () => {
    const p = free(base(), day(1));
    expect(daysOf(p)).toEqual({ a: 0, b: 2, c: 3 });
    expect(p.items.map((i) => i.movedFrom)).toEqual([null, day(1), null]);
    expect(p.change).toMatchObject({ actions: [{ kind: 'day_off', day: day(1) }] });
    const back = planNow(p, at());
    expect(daysOf(back)).toEqual({ a: 0, b: 1, c: 2 });
    expect(back.change).toBeNull();
  });

  it('leaves what the learner put on a free day there, and puts nothing else on it', () => {
    const now = at(day(1));
    const change = (p: Plan, ...edits: PlanEdit[]) => editPlan(p, edits, now, 'learner');
    const moved = change(free(base(), day(1)), { kind: 'move', itemIds: ['c'], day: day(1) });
    expect(daysOf(moved)).toEqual({ a: 0, b: 2, c: 1 });
    // Neither when all days are worked out again, nor for more room on each.
    expect(daysOf(change(moved, { kind: 'settings', minutes: 120 }))).toEqual({ a: 0, b: 0, c: 1 });
    expect(daysOf(change(moved, { kind: 'catch_up' }))).toEqual(daysOf(moved));
    // It was not done after all: it goes back to where they had put it.
    const tick = (done: boolean): PlanEdit => ({ kind: 'done', itemId: 'c', done });
    expect(daysOf(change(change(moved, tick(true)), tick(false)))).toEqual(daysOf(moved));
    // They tell the tutor that they want it free once more.
    const clear = { kind: 'free_days', off: [], cleared: [day(1)], on: [] } as const;
    const cleared = editPlan(moved, [clear], now, 'tutor');
    expect(daysOf(cleared)).toEqual({ a: 0, b: 2, c: 3 });
  });

  it('moves work off a day that is kept free since, without a word of being late', () => {
    const now = at(day(1));
    const caught = editPlan(base(), [{ kind: 'catch_up' }], now, 'app');
    expect(daysOf(caught)).toEqual({ a: 0, b: 2, c: 3 });
    expect(caught.items[1]?.movedFrom).toBe(day(1));
    expect(caught.change?.actions).toEqual([{ kind: 'day_off', day: day(1) }]);
    // Both at once, where only what was late finds a day.
    const both = plan({
      exam: day(2),
      items: [item('late', 60, { date: day(-1) }), item('free', 60, { date: day(1) })],
    });
    expect(editPlan(both, [{ kind: 'catch_up' }], now, 'app').change).toMatchObject({
      actions: [
        { kind: 'caught_up', moved: true },
        { kind: 'day_off', day: day(1) },
      ],
      nowOut: ['free'],
    });
  });

  it('says once what a change did, however often the plan is looked at', () => {
    // Friday, with study days until Thursday and the exam on Sunday: nothing has a day.
    const friday: Now = { today: day(4), freeDays: [] };
    const was = plan({ weekdays: [1, 2, 3, 4], items: [item('a'), item('b'), item('c')] });
    let p = editPlan(was, [{ kind: 'settings', exam: day(6) }], friday, 'learner');
    for (const itemId of ['a', 'b']) {
      p = editPlan(planNow(p, friday), [{ kind: 'done', itemId, done: true }], friday, 'learner');
    }
    expect(planNow(p, friday).change?.actions).toEqual([{ kind: 'exam', day: day(6) }]);

    // Work had made room for a free day that has passed, which nobody is told of.
    const moved = edit(base(), { kind: 'move', itemIds: ['c'], day: day(4) });
    const now = { today: day(2), freeDays: [day(1), day(3)] };
    const ticked = editPlan(moved, [{ kind: 'done', itemId: 'a', done: true }], at(), 'learner');
    const { change } = planNow(ticked, now);
    expect(change).toBe(ticked.change);
    const other = planNow(ticked, { ...now, freeDays: [day(1), day(2)] });
    expect(other.change?.actions).toEqual([{ kind: 'day_off', day: day(2) }]);
  });

  it('leaves what was left from yesterday on its new day when a free day is taken back', () => {
    const was = plan({
      items: [
        item('late', 60, { date: day(-1) }),
        item('next', 60, { date: MON }),
        item('ahead', 30, { date: day(3) }),
      ],
    });
    const seen = planNow(was, at());
    expect(daysOf(seen)).toEqual({ late: 0, next: 1, ahead: 2 });
    const without = planNow(was, at(day(1)));
    expect(daysOf(without)).toEqual({ late: 0, next: 2, ahead: 3 });
    expect(without.change?.actions).toEqual([
      { kind: 'caught_up', moved: true },
      { kind: 'day_off', day: day(1) },
    ]);
    expect(without.items.map((i) => i.movedFrom)).toEqual([day(-1), day(1), null]);
    // Something done ahead makes today no fuller than it was.
    const tick = { kind: 'done', itemId: 'ahead', done: true } as const;
    const back = planNow(editPlan(without, [tick], at(day(1)), 'learner'), at());
    expect(daysOf(back)).toEqual({ late: 0, next: 1, ahead: 2 });
  });

  it('keeps work done since when a change is undone', () => {
    const p = free(base(), day(1));
    const done = edit(p, { kind: 'done', itemId: 'a', done: true });
    expect(done.change).toEqual(p.change);
    expect(edit(done, { kind: 'undo' }).items[0]?.doneOn).toBe(MON);
  });

  it('moves one item and nothing else, and keeps it there', () => {
    const p = edit(base(), { kind: 'move', itemIds: ['a'], day: day(2) });
    expect(daysOf(p)).toEqual({ a: 2, b: 1, c: 2 });
    // Later changes work around it.
    expect(daysOf(edit(p, { kind: 'settings', minutes: 120 }))).toEqual({ a: 2, b: 0, c: 0 });
  });

  it('says how many more things moved with the first', () => {
    const topics = [topic('t', { title: 'Cosets' }), topic('u')];
    const items = [item('a', 30, { topicId: 't' }), item('b', 30, { topicId: 't' }), item('c')];
    const moved = (itemIds: string[]) =>
      edit(plan({ topics, items }), { kind: 'move', itemIds, day: day(2) }).change?.actions[0];
    expect(moved(['a'])).toMatchObject({ name: 'a', more: 0 });
    expect(moved(['a', 'b'])).toMatchObject({ name: 'Cosets', more: 0 });
    expect(moved(['a', 'b', 'c'])).toMatchObject({ name: 'a', more: 2 });
  });

  it('refuses days that have passed', () => {
    expect(() => edit(base(), { kind: 'move', itemIds: ['a'], day: day(-1) })).toThrow('passed');
    expect(() => edit(base(), { kind: 'settings', exam: MON })).toThrow('not after today');
  });

  it('says what no longer fits with an earlier exam, and what fits again', () => {
    const p = edit(base(), { kind: 'settings', exam: day(2) });
    expect(daysOf(p)).toEqual({ a: 0, b: 1, c: null });
    expect(p.change).toMatchObject({ nowOut: ['c'], nowIn: [] });
    expect(edit(p, { kind: 'settings', exam: null }).change).toMatchObject({ nowIn: ['c'] });
  });

  it('puts missed work on new days, without calling it late', () => {
    const missed = plan({
      items: [item('a', 60, { date: day(-3), pinned: true }), item('b', 60, { date: MON })],
    });
    const p = edit(missed, { kind: 'catch_up' });
    expect(daysOf(p)).toEqual({ a: 0, b: 1 });
    expect(p.items[0]?.movedFrom).toBe(day(-3));
    expect(p.change?.actions).toEqual([{ kind: 'caught_up', moved: true }]);
    // Nothing left to do about it.
    expect(edit(p, { kind: 'catch_up' })).toEqual(p);
    const over = { ...missed, exam: day(-1) };
    expect(edit(over, { kind: 'catch_up' })).toEqual(over);
  });

  it('says so when missed work finds no day', () => {
    const missed = plan({ exam: MON, items: [item('a', 60, { date: day(-3) })] });
    const p = edit(missed, { kind: 'catch_up' });
    expect(p.change).toMatchObject({
      actions: [{ kind: 'caught_up', moved: false }],
      nowOut: ['a'],
    });
  });

  it('lists what was not done once the exam is behind', () => {
    const over = plan({
      exam: day(-1),
      topics: [topic('t')],
      items: [
        item('done', 60, { topicId: 't', date: day(-3), doneOn: day(-3) }),
        item('missed', 60, { topicId: 't', date: day(-2) }),
        item('never', 60, { date: null }),
      ],
    });
    const view = viewPlan(over, at());
    expect(view.past.map((d) => [d.day, d.items.map((i) => i.id)])).toEqual([[day(-3), ['done']]]);
    expect(view.unplaced.flatMap((g) => g.items.map((i) => i.id))).toEqual(['missed', 'never']);
  });

  it('changes nothing when work done is ticked off again', () => {
    const p = plan({ topics: [topic('t')], items: [item('a', 30, { topicId: 't', date: MON })] });
    const done = editPlan(
      p,
      [{ kind: 'done', itemId: 'a', done: true }],
      { ...at(), today: day(-1) },
      'learner',
    );
    expect(edit(done, { kind: 'done', itemId: 'a', done: true })).toEqual(done);
  });

  it('keeps added work that was done when adding it is undone', () => {
    const added = edit(base(), {
      kind: 'add',
      topics: [plan({ topics: [topic('n')], items: [] }).topics[0]!],
      items: plan({ items: [item('new', 30, { topicId: 'n' }), item('open', 30)] }).items,
    });
    const done = edit(added, { kind: 'done', itemId: 'new', done: true });
    const p = edit(done, { kind: 'undo' });
    expect(p.items.map((i) => [i.id, i.doneOn])).toEqual([
      ['a', null],
      ['b', null],
      ['c', null],
      ['new', MON],
    ]);
    expect(p.items.at(-1)?.topicId).toBeNull();
  });

  it('leaves out the rest of a topic marked solid, and brings it back', () => {
    const p = schedulePlan(
      plan({ topics: [topic('t')], items: [item('a', 60, { topicId: 't' }), item('b', 60)] }),
      at(),
    );
    const solid = edit(p, { kind: 'topic_state', topicId: 't', state: 'solid' });
    expect(daysOf(solid)).toEqual({ a: null, b: 0 });
    expect(viewPlan(solid, at()).leftOut.map((i) => i.id)).toEqual(['a']);
    const shaky = edit(solid, { kind: 'topic_state', topicId: 't', state: 'shaky' });
    expect(daysOf(shaky)).toEqual({ a: 0, b: 1 });
  });

  it('gives work on or after the exam a new day, and refuses to put any there', () => {
    const moved = edit(base(), { kind: 'move', itemIds: ['a'], day: day(20) });
    const p = edit(moved, { kind: 'settings', exam: day(10) });
    expect(p.items[0]).toMatchObject({ date: MON, pinned: false, movedFrom: day(20) });
    for (const late of [day(10), day(11)]) {
      expect(() => edit(p, { kind: 'move', itemIds: ['a'], day: late })).toThrow('before the exam');
    }
    // No study day left before it: it is listed, not kept after the exam.
    const last = edit(base(), { kind: 'move', itemIds: ['c'], day: day(20) });
    const full = edit(last, { kind: 'settings', exam: day(1) });
    expect(daysOf(full)).toEqual({ a: 0, b: null, c: null });
    expect(full.change?.nowOut).toEqual(['b', 'c']);
  });

  it('never puts work back on days that have passed', () => {
    const missed = plan({ items: [item('a', 60, { date: day(-2) }), item('b', 60)] });
    const caught = edit(missed, { kind: 'catch_up' });
    expect(daysOf(edit(caught, { kind: 'undo' }))).toEqual({ a: 0, b: 1 });
    // A change made yesterday, taken back today.
    const yesterday = editPlan(
      plan({ items: [item('a', 60, { date: day(-1) }), item('b', 60, { date: MON })] }),
      [{ kind: 'settings', minutes: 120 }],
      { ...at(), today: day(-1) },
      'learner',
    );
    const undone = edit(yesterday, { kind: 'undo' });
    expect(undone.minutes).toBe(60);
    expect(daysOf(undone)).toEqual({ a: 0, b: 1 });
    expect(undone.change?.actions).toEqual([{ kind: 'caught_up', moved: true }]);
  });

  it('takes back only the topic state that was changed, and not one a quiz has set since', () => {
    const p = plan({ topics: [topic('t'), topic('u')], items: [item('a', 30, { topicId: 't' })] });
    const solid = edit(p, { kind: 'topic_state', topicId: 't', state: 'solid' });
    const check = { right: 1, total: 3, day: MON };
    const after = (id: string): Plan => ({
      ...solid,
      topics: solid.topics.map((t) => (t.id === id ? { ...t, state: 'shaky', check } : t)),
    });
    const states = (x: Plan) => x.topics.map((t) => [t.state, t.check]);
    expect(states(edit(after('u'), { kind: 'undo' }))).toEqual([
      ['new', null],
      ['shaky', check],
    ]);
    expect(states(edit(after('t'), { kind: 'undo' }))).toEqual([
      ['shaky', check],
      ['new', null],
    ]);
  });

  it('works a quiz result into the plan', () => {
    const p = schedulePlan(
      plan({
        topics: [topic('t')],
        items: [
          item('quiz', 30, { kind: 'quiz', topicId: 't', quizId: 'q' }),
          item('again', 30, { kind: 'quiz', topicId: 't', again: true }),
        ],
      }),
      at(),
    );
    const take = (x: Plan, right: number, isCounted = false) =>
      editPlan(
        x,
        [
          {
            kind: 'quiz_result',
            itemId: 'quiz',
            quizId: 'q',
            isCounted,
            day: MON,
            check: { right, total: 5, day: MON },
            passed: right > 3,
          },
        ],
        at(),
        'app',
      );
    // Passing keeps the repeat; the learner can still call the topic done with.
    const passed = take(p, 5);
    expect(passed.topics[0]?.state).toBe('solid');
    expect(passed.items.map((i) => [i.doneOn, i.date, i.leftOut])).toEqual([
      [MON, MON, false],
      [null, day(2), false],
    ]);
    expect(passed.change).toBeNull();
    const enough = edit(passed, { kind: 'topic_state', topicId: 't', state: 'solid' });
    expect(enough.items[1]).toMatchObject({ leftOut: true, date: null });
    // Once more changes nothing, so it can still be taken back.
    const again = edit(enough, { kind: 'topic_state', topicId: 't', state: 'solid' });
    expect(again).toEqual(enough);
    expect(edit(again, { kind: 'undo' }).items[1]).toMatchObject({ leftOut: false, date: day(2) });

    // Marked anew after they took the tick off, it says how the topic stands and leaves that alone.
    const unticked = edit(passed, { kind: 'done', itemId: 'quiz', done: false });
    const marked = take(unticked, 4, true);
    expect(marked.items[0]?.doneOn).toBeNull();
    expect(marked.topics[0]).toMatchObject({ state: 'solid', check: { right: 4 } });

    // Failing on a topic marked solid brings its work back, and says so.
    const failed = take(edit(p, { kind: 'topic_state', topicId: 't', state: 'solid' }), 1);
    expect(failed.topics[0]?.state).toBe('shaky');
    expect(failed.items[1]).toMatchObject({ leftOut: false, date: day(2) });
    expect(failed.change?.actions).toEqual([{ kind: 'put_back', name: 't' }]);
    const undone = edit(failed, { kind: 'undo' });
    expect(undone.items[1]?.leftOut).toBe(true);
    expect(undone.topics[0]).toMatchObject({ state: 'shaky', check: { right: 1 } });
  });

  it('gives what was unticked since a day before the exam when a free day is used again', () => {
    const p = schedulePlan(plan({ items: [item('a'), item('b', 60), item('c', 60)] }), at());
    // Ticked off on Monday, though its day was to come; the exam is that day.
    const ticked = edit(p, { kind: 'done', itemId: 'c', done: true });
    const exam = edit(edit(ticked, { kind: 'settings', exam: day(2) }), { kind: 'dismiss' });
    const freed = free(exam, day(1));
    const unticked = editPlan(
      freed,
      [{ kind: 'done', itemId: 'c', done: false }],
      at(day(1)),
      'learner',
    );
    const back = planNow(unticked, at());
    for (const { date } of back.items) expect((date ?? MON) < day(2)).toBe(true);
  });

  it('gives what was unticked since a day before the exam that Undo puts back', () => {
    const p = schedulePlan(plan({ exam: day(3), items: [item('a', 60), item('b', 60)] }), at());
    const late = edit(p, { kind: 'settings', exam: null });
    const done = edit(
      schedulePlan(plan({ items: [item('a', 60), item('b', 60), item('c', 60)] }), at()),
      { kind: 'done', itemId: 'c', done: true },
    );
    const early = edit(done, { kind: 'settings', exam: day(2) });
    const none = edit(early, { kind: 'settings', exam: null });
    const unticked = edit(none, { kind: 'done', itemId: 'c', done: false });
    const back = edit(unticked, { kind: 'undo' });
    expect(back.exam).toBe(day(2));
    for (const { date } of back.items) expect((date ?? MON) < day(2)).toBe(true);
    expect(edit(late, { kind: 'undo' }).exam).toBe(day(3));
  });

  it('says nothing of a free day once the exam has passed', () => {
    const p = schedulePlan(plan({ exam: day(4), items: [item('a', 60), item('b', 60)] }), at());
    const off = edit(free(p, day(1)), { kind: 'done', itemId: 'a', done: true });
    expect(off.change?.actions).toMatchObject([{ kind: 'day_off' }]);
    expect(planNow(off, { today: day(5), freeDays: [day(1)] }).change).toBeNull();
  });

  it('forgets a topic was read when its reading is unticked', () => {
    let p = plan({
      topics: [topic('t')],
      items: [item('a', 30, { topicId: 't' }), item('b', 30, { topicId: 't' })],
    });
    const tick = (itemId: string, done: boolean) => {
      p = edit(p, { kind: 'done', itemId, done });
      return p.topics[0]?.state;
    };
    expect([tick('a', true), tick('b', true)]).toEqual(['unchecked', 'unchecked']);
    // Some of it is still read.
    expect([tick('a', false), tick('b', false)]).toEqual(['unchecked', 'new']);
  });

  it('gives work that was not done after all a new day once its own has passed', () => {
    const yesterday = { doneOn: day(-1), date: day(-3) };
    const p = plan({
      items: [item('a', 30, yesterday), item('b', 30, { ...yesterday, kind: 'quiz' })],
    });
    const untick = (itemId: string): PlanEdit => ({ kind: 'done', itemId, done: false });
    expect(daysOf(edit(p, untick('a'), untick('b')))).toEqual({ a: 0, b: 0 });
    // The change before it can still be undone.
    const moved = edit(p, { kind: 'settings', minutes: 90 });
    const undone = edit(edit(moved, untick('a')), { kind: 'undo' });
    expect(undone.minutes).toBe(60);
    expect(undone.items[0]).toMatchObject({ doneOn: null, date: MON });
    // Work whose day is still ahead stays on it.
    const ahead = plan({ items: [item('a'), item('c', 30, { doneOn: MON, date: day(4) })] });
    expect(daysOf(edit(ahead, untick('c')))).toEqual({ a: null, c: 4 });
  });

  it('leaves the days of a plan alone once its exam has passed', () => {
    const over = plan({
      exam: day(-1),
      topics: [topic('t', { state: 'solid' })],
      items: [item('a', 60, { topicId: 't', date: day(-2) }), item('b', 60, { date: day(-3) })],
    });
    const p = edit(over, { kind: 'leave_out', itemIds: ['a'] });
    expect(p.items[1]?.date).toBe(day(-3));
  });
});

describe('working ahead', () => {
  const FOUR = { items: ['a', 'b', 'c', 'd'].map((id) => item(id, 60, { topicId: id })) };
  const four = () =>
    schedulePlan(plan({ ...FOUR, topics: ['a', 'b', 'c', 'd'].map((id) => topic(id)) }), at());
  const done = (...ids: string[]): PlanEdit[] =>
    ids.map((itemId) => ({ kind: 'done', itemId, done: true }));

  it('moves nothing by itself, and all of the rest once they want that', () => {
    const p = edit(four(), ...done('a', 'b', 'c'));
    expect(daysOf(p)).toMatchObject({ d: 3 });
    expect(daysAhead(p, at())).toEqual([day(1), day(2)]);
    const up = edit(p, { kind: 'move_up' });
    expect(daysOf(up)).toMatchObject({ d: 1 });
    expect(up.change).toMatchObject({ by: 'learner', actions: [{ kind: 'moved_up' }] });
    expect(daysAhead(up, at())).toEqual([]);
    const back = edit(up, { kind: 'undo' });
    expect(daysOf(back)).toMatchObject({ d: 3 });
    expect(back.items.filter(({ doneOn }) => doneOn)).toHaveLength(3);
  });

  it('asks once, and leaves those days empty when they want that', () => {
    const p = edit(four(), ...done('a', 'b'));
    expect(daysAhead(p, at())).toEqual([day(1)]);
    // Also the next morning.
    expect(daysAhead(p, { today: day(1), freeDays: [] })).toEqual([day(1)]);
    const stays = edit(p, { kind: 'stay' });
    expect(daysAhead(stays, at())).toEqual([]);
    expect(daysOf(stays)).toMatchObject({ c: 2, d: 3 });
    expect(stays.change).toBeNull();
    // Whatever else puts the rest on days again, or takes back what was changed before that.
    const longer = edit(stays, { kind: 'change', itemId: 'd', to: { minutes: 45 } });
    expect(daysOf(longer)).toMatchObject({ c: 2, d: 3 });
    const before = edit(four(), { kind: 'change', itemId: 'd', to: { minutes: 45 } });
    const then = edit(edit(before, ...done('a', 'b')), { kind: 'stay' });
    const undone = edit(then, { kind: 'undo' });
    expect(undone.items[3]?.minutes).toBe(60);
    expect(daysAhead(undone, at())).toEqual([]);
    // Until they want it after all, or there is no room without that day.
    expect(daysOf(edit(stays, { kind: 'move_up' }))).toMatchObject({ c: 1, d: 2 });
    const soon = edit(stays, { kind: 'settings', exam: day(3) });
    expect(daysOf(soon)).toMatchObject({ c: 1, d: 2 });
  });

  it('never takes a day from work for the sake of an empty one', () => {
    const useful = plan({
      exam: day(5),
      topics: ['a', 'b', 'c', 'd'].map((id) =>
        topic(id, { priority: id === 'd' ? 'useful' : 'core' }),
      ),
      items: ['a', 'b', 'c', 'd'].map((id) => item(id, 60, { topicId: id })),
    });
    const stays = edit(edit(schedulePlan(useful, at()), ...done('a', 'b')), { kind: 'stay' });
    expect(daysOf(stays)).toMatchObject({ c: 2, d: 3 });
    // Two of the three days that are left are free by now: there is no room without the empty one.
    const less = planNow(stays, at(day(2), day(4)));
    expect(daysOf(less)).toMatchObject({ c: 1, d: 3 });
    // Nor from what is not done after all, once its day has passed.
    const full = edit(
      edit(schedulePlan(plan({ ...FOUR, exam: day(4) }), at()), ...done('a', 'b')),
      { kind: 'stay' },
    );
    const tomorrow: Now = { today: day(1), freeDays: [] };
    const undone: PlanEdit = { kind: 'done', itemId: 'a', done: false };
    expect(daysOf(editPlan(full, [undone], tomorrow, 'learner'))).toMatchObject({ a: 1 });
  });

  it('can still move up what was to be left, and keeps to what they said with Undo', () => {
    const stays = edit(edit(four(), ...done('a', 'b')), { kind: 'stay' });
    const changed = edit(stays, { kind: 'change', itemId: 'd', to: { minutes: 45 } });
    expect(daysOf(edit(changed, { kind: 'move_up' }))).toMatchObject({ c: 1, d: 2 });
    // A change that needed the day, taken back.
    const soon = edit(stays, { kind: 'settings', exam: day(3) });
    expect(soon.leftEmpty).toBeUndefined();
    const back = edit(soon, { kind: 'undo' });
    expect(daysAhead(back, at())).toEqual([]);
    expect(daysOf(back)).toMatchObject({ c: 2, d: 3 });
    // What they did counts as time of today, so moving up would push out what is still to do.
    const open = edit(four(), ...done('b'));
    expect(edit(open, { kind: 'move_up' })).toEqual(open);
    // One day is filled, and the other stays as they wanted it.
    const five = schedulePlan(
      plan({ items: ['a', 'b', 'c', 'd', 'e'].map((id) => item(id, 60)) }),
      at(),
    );
    const one = edit(edit(five, ...done('a', 'b')), { kind: 'stay' });
    const two = edit(one, ...done('c'));
    expect(daysAhead(two, at())).toEqual([day(2)]);
    expect(daysOf(edit(two, { kind: 'move_up' }))).toMatchObject({ d: 2, e: 3 });
  });

  it('moves up what is new, also where something else then waits longer to come back', () => {
    const back = { topicId: 't', kind: 'quiz', again: true, waitDays: 10 };
    const p = schedulePlan(
      plan({
        topics: [topic('t'), topic('u')],
        items: [
          item('t', 30, { topicId: 't' }),
          ...['a', 'b', 'c'].map((id) => item(id, 60, { topicId: 'u' })),
          item('back', 15, back),
        ],
      }),
      at(),
    );
    // Two days later, which is no reason for it to move as well.
    const moved = edit(p, { kind: 'move', itemIds: ['t'], day: day(2) });
    expect(daysOf(moved)).toEqual({ t: 2, a: 1, b: 2, c: 3, back: 10 });
    const early = edit(moved, ...done('a'));
    expect(daysAhead(early, at())).toEqual([day(1)]);
    expect(daysOf(edit(early, { kind: 'move_up' }))).toMatchObject({ b: 1, c: 3, back: 12 });
  });

  it('knows the day that something was planned for, however often it was moved', () => {
    const move = (itemId: string, to: number): PlanEdit => ({
      kind: 'move',
      itemIds: [itemId],
      day: day(to),
    });
    const p = edit(four(), ...done('a'), move('c', 0));
    const partly = edit(p, move('c', 1));
    expect(partly.items[2]).toMatchObject({ date: day(1), plannedFor: day(2) });
    expect(edit(partly, move('c', 3)).items[2]).toMatchObject({ plannedFor: null });
  });

  it('asks also when something had no day, and when the work was first moved to today', () => {
    const exam = schedulePlan(plan({ ...FOUR, exam: day(3) }), at());
    expect(daysOf(exam)).toMatchObject({ d: null });
    const p = edit(exam, ...done('a', 'b', 'c'));
    expect(daysAhead(p, at())).toEqual([day(1), day(2)]);
    expect(daysOf(edit(p, { kind: 'move_up' }))).toMatchObject({ d: 1 });

    const sooner = edit(four(), ...done('a'), { kind: 'move', itemIds: ['b'], day: MON });
    // Not before it is done.
    expect(daysAhead(sooner, at())).toEqual([]);
    const finished = edit(sooner, ...done('b'));
    expect(daysAhead(finished, at())).toEqual([day(1)]);
    // On the day it was planned for in the first place, nobody is ahead.
    const late = editPlan(sooner, done('b'), { today: day(1), freeDays: [] }, 'learner');
    expect(daysAhead(late, { today: day(1), freeDays: [] })).toEqual([]);
  });

  it('does not ask before today is done, nor again about a day that was filled', () => {
    expect(daysAhead(edit(four(), ...done('b')), at())).toEqual([]);
    const filled = edit(edit(four(), ...done('a', 'b')), {
      kind: 'change',
      itemId: 'd',
      to: { minutes: 45 },
    });
    expect(daysOf(filled)).toMatchObject({ c: 1 });
    const away = edit(filled, { kind: 'move', itemIds: ['c'], day: day(4) });
    expect(daysAhead(away, at())).toEqual([]);
  });

  it('says nothing where nothing could move up', () => {
    expect(daysAhead(four(), at())).toEqual([]);
    // Only what there was today.
    expect(daysAhead(edit(four(), ...done('a')), at())).toEqual([]);
    expect(daysAhead(edit(four(), ...done('a', 'b', 'c', 'd')), at())).toEqual([]);
    // That day has work left, is free by now, or all that comes after it only waits to come back.
    const short = { items: ['a', 'b', 'c', 'd'].map((id) => item(id)), topics: [] };
    expect(daysAhead(edit(schedulePlan(plan(short), at()), ...done('c')), at())).toEqual([]);
    expect(daysAhead(edit(four(), ...done('a', 'b')), at(day(1)))).toEqual([]);
    const waits = {
      topics: [topic('t')],
      items: ['x', 'y'].map((id) => item(id, 60, { topicId: 't' })),
    };
    waits.items.push(item('z', 60, { topicId: 't', kind: 'quiz', again: true }));
    expect(daysAhead(edit(schedulePlan(plan(waits), at()), ...done('x', 'y')), at())).toEqual([]);
    const pinned = edit(
      four(),
      { kind: 'move', itemIds: ['c'], day: day(2) },
      { kind: 'move', itemIds: ['d'], day: day(3) },
      ...done('a', 'b'),
    );
    expect(daysAhead(pinned, at())).toEqual([]);
  });
});

it('asks about the new days of missed work only after more than two days', () => {
  const p = schedulePlan(plan({ items: ['a', 'b', 'c', 'd'].map((id) => item(id, 60)) }), at());
  const seenOn = (offset: number) =>
    planNow(p, { today: day(offset), freeDays: [] }).change?.actions;
  expect(seenOn(2)).toEqual([{ kind: 'caught_up', moved: true }]);
  expect(seenOn(3)).toEqual([{ kind: 'caught_up', moved: true, isLong: true }]);
});

it('keeps what they said about a topic, whatever becomes of its state', () => {
  const quiz = { kind: 'quiz', topicId: 't' };
  const p = schedulePlan(
    plan({ topics: [topic('t')], items: [item('a'), item('q', 15, quiz)] }),
    at(),
  );
  const said = edit(p, { kind: 'said', topicId: 't', said: 'I had it at school.' });
  expect(said.change).toBeNull();
  const taken = editPlan(
    said,
    [
      {
        kind: 'quiz_result',
        itemId: 'q',
        quizId: 'quiz',
        day: MON,
        check: { right: 1, total: 3, day: MON },
        passed: false,
        isCounted: false,
      },
    ],
    at(),
    'app',
  );
  expect(taken.topics[0]).toMatchObject({ state: 'shaky', note: '', said: 'I had it at school.' });
  // The tutor hears it with each part of the topic, and which of them come back to earlier work.
  expect(partOfItem(taken, taken.items[1]!)).toMatchObject({
    about: expect.stringContaining('What they said about this topic: I had it at school.'),
    minutes: 15,
  });
  const isBack = (again: boolean) =>
    partOfItem(taken, { ...taken.items[1]!, again }).about.includes('comes back to earlier work');
  expect([true, false].map(isBack)).toEqual([true, false]);
  const out = edit(p, { kind: 'leave_out', itemIds: ['a'] });
  const later = edit(out, { kind: 'said', topicId: 't', said: 'Keep all of it.' });
  expect(edit(later, { kind: 'undo' }).topics[0]?.said).toBe('Keep all of it.');
  expect(() => edit(p, { kind: 'said', topicId: 'u', said: 'x' })).toThrow('No topic u');
});

it('never asks in vain, however a plan came to be', () => {
  let seed = 7;
  const random = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  let asked = 0;
  for (let round = 0; round < 600; round++) {
    const topics = ['t', 'u', 'v'].map((id) => topic(id));
    const items = Array.from({ length: 3 + random(7) }, (_, i) =>
      item(`${i}`, [15, 30, 60][random(3)], {
        topicId: [null, 't', 'u', 'v'][random(4)],
        kind: ['read', 'quiz', 'practice'][random(3)],
        again: random(5) === 0,
        waitDays: 2 + random(6),
      }),
    );
    const now: Now = { today: MON, freeDays: random(3) === 0 ? [day(1 + random(4))] : [] };
    const exam = random(2) === 0 ? day(3 + random(8)) : null;
    let p = schedulePlan(plan({ topics, items, exam }), now);
    for (let step = 0; step < 6; step++) {
      const itemId = `${random(items.length)}`;
      const edits: PlanEdit[] = [
        { kind: 'done', itemId, done: random(5) > 0 },
        { kind: 'done', itemId, done: true },
        { kind: 'move', itemIds: [itemId], day: day(random(3)) },
        { kind: 'leave_out', itemIds: [itemId] },
        { kind: 'undo' },
      ];
      p = editPlan(p, [edits[random(edits.length)]!], now, 'learner');
      if (daysAhead(p, now).length === 0) continue;
      asked++;
      const which = `round ${round}, step ${step}`;
      const dayOf = (one: Plan) => new Map(one.items.map(({ id, date }) => [id, date ?? '9']));
      const [was, up] = [dayOf(p), dayOf(editPlan(p, [{ kind: 'move_up' }], now, 'learner'))];
      const open = p.items.filter((i) => !i.doneOn && !i.leftOut);
      expect(
        open.some(({ id }) => up.get(id)! < was.get(id)!),
        which,
      ).toBe(true);
      // What comes back can be later, as its wait may have been cut short, and never without a day.
      const isNoWorse = ({ id, again }: (typeof open)[number]) =>
        up.get(id)! <= (again && was.get(id) !== '9' ? '8' : was.get(id)!);
      expect(open.every(isNoWorse), which).toBe(true);
      const stays = editPlan(p, [{ kind: 'stay' }], now, 'learner');
      expect(daysAhead(stays, now), which).toEqual([]);
      expect(dayOf(stays), which).toEqual(was);
    }
  }
  expect(asked).toBeGreaterThan(50);
});
