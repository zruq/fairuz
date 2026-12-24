import { describe, expect, it } from 'vite-plus/test';
import { addDays } from './days';
import { editPlan } from './edit-plan';
import { type Plan, type PlanCore, type PlanEdit, PlanSchema } from './plan';
import { redoPlan } from './redo-plan';
import { schedulePlan } from './schedule';

const MON = '2026-12-21';
const day = (offset: number) => addDays(MON, offset);
const NOW = { today: MON, freeDays: [] };

/** What the tutor sends, as the plan keeps it. */
function sent(input: Record<string, unknown> = {}): PlanCore {
  const { change: _change, ...plan } = PlanSchema.parse({
    minutes: 60,
    exam: day(30),
    topics: [
      { id: 't1', title: 'Groups' },
      { id: 't2', title: 'Cosets' },
    ],
    items: [
      { id: 'g-read', topicId: 't1', kind: 'read', title: 'Read groups' },
      { id: 'g-quiz', topicId: 't1', kind: 'quiz', title: 'Quiz on groups' },
      { id: 'c-read', topicId: 't2', kind: 'read', title: 'Read cosets' },
    ],
    ...input,
  });
  const { exam, minutes, weekdays, topics } = plan;
  const states = Object.fromEntries(topics.map((t) => [t.id, t.state]));
  const sent = { exam, minutes, weekdays, daysOff: [], freeDays: null };
  const made = { ...sent, daysBrought: [], states, replyId: '' };
  return { ...plan, made };
}
/** The same plan sent again, whose items always have new ids. */
const again = (input: Record<string, unknown> = {}) => {
  const plan = sent(input);
  return { ...plan, items: plan.items.map((i) => ({ ...i, id: `new-${i.id}` })) };
};
const made = (input?: Record<string, unknown>): Plan => ({
  ...schedulePlan(sent(input), NOW),
  change: null,
});
const edit = (plan: Plan, ...edits: PlanEdit[]) =>
  edits.reduce((p, e) => editPlan(p, [e], NOW, 'learner'), plan);

describe('making a plan again', () => {
  it('keeps what the learner changed in its study time, and takes what is new', () => {
    const old = edit(made(), { kind: 'settings', minutes: 90, exam: day(20) });
    // The same answers again.
    expect(redoPlan(old, again(), MON)).toMatchObject({ minutes: 90, exam: day(20) });
    // Another study time was given: that goes first.
    expect(redoPlan(old, again({ minutes: 30 }), MON)).toMatchObject({
      minutes: 30,
      exam: day(20),
    });
  });

  it('keeps an exam date only while it is ahead', () => {
    const old = edit(made(), { kind: 'settings', exam: day(2) });
    expect(redoPlan(old, again(), day(2)).exam).toBe(day(30));
    const none = edit(made(), { kind: 'settings', exam: null });
    expect(redoPlan(none, again(), MON).exam).toBeNull();
  });

  it('does not plan finished work again, and keeps what it was', () => {
    const old = edit(made(), { kind: 'done', itemId: 'g-read', done: true });
    const plan = redoPlan(old, again(), MON);
    expect(plan.items.map((i) => [i.id, i.title, i.doneOn])).toEqual([
      ['g-read', 'Read groups', MON],
      ['g-quiz', 'Quiz on groups', null],
      ['c-read', 'Read cosets', null],
    ]);
    // Read, so not new any more.
    expect(plan.topics.map((t) => t.state)).toEqual(['unchecked', 'new']);
    // No longer in the plan, but still done.
    const other = redoPlan(old, again({ items: [{ id: 'x', kind: 'practice', title: 'X' }] }), MON);
    expect(other.items.map((i) => i.id)).toEqual(['g-read', 'new-x']);
  });

  it('keeps quizzes, chosen days and work left out, also under a new name', () => {
    const old = edit(
      made(),
      { kind: 'link_quiz', itemId: 'g-quiz', quizId: 'quiz_1' },
      { kind: 'move', itemIds: ['g-quiz'], day: day(8) },
      { kind: 'leave_out', itemIds: ['c-read'] },
    );
    const items = [
      { id: 'g-read', topicId: 'groups', kind: 'read', title: 'Read about groups' },
      { id: 'g-quiz', topicId: 'groups', kind: 'quiz', title: 'Check groups' },
      { id: 'c-read', topicId: 'cosets', kind: 'read', title: 'Read cosets' },
    ];
    const topics = [
      { id: 'groups', title: 'groups ' },
      { id: 'cosets', title: 'Cosets' },
    ];
    const plan = redoPlan(old, again({ items, topics }), MON);
    expect(plan.items).toMatchObject([
      { id: 'g-read', title: 'Read about groups' },
      { id: 'g-quiz', title: 'Check groups', quizId: 'quiz_1', date: day(8), pinned: true },
      { id: 'c-read', leftOut: true },
    ]);
    // Kept free from now on, so the chosen day no longer holds.
    const off = redoPlan(old, again({ items, topics }), MON, [day(8)]);
    expect(off.items[1]).toMatchObject({ quizId: 'quiz_1', date: null, pinned: false });
  });

  it('keeps how a topic stands, unless the tutor says something new', () => {
    const solid = edit(made(), { kind: 'topic_state', topicId: 't1', state: 'solid' });
    const kept = redoPlan(solid, again(), MON);
    expect(kept.topics[0]?.state).toBe('solid');
    expect(kept.items.map((i) => i.leftOut)).toEqual([true, true, false]);

    const topics = [
      { id: 't1', title: 'Groups', state: 'shaky' },
      { id: 't2', title: 'Cosets' },
    ];
    const now = redoPlan(solid, again({ topics }), MON);
    expect(now.topics[0]?.state).toBe('shaky');
    expect(now.items.map((i) => i.leftOut)).toEqual([false, false, false]);

    // “I studied this before” became “it is new to me”, but a quiz has shown more since.
    const before = made({ topics: [{ id: 't1', title: 'Groups', state: 'unchecked' }], items: [] });
    const sentNew = again({ topics: [{ id: 't1', title: 'Groups' }], items: [] });
    expect(redoPlan(before, sentNew, MON).topics[0]?.state).toBe('new');
    const check = { right: 1, total: 4, day: MON };
    const quizzed = {
      ...before,
      topics: before.topics.map((t) => ({ ...t, check, state: 'shaky' as const })),
    };
    expect(redoPlan(quizzed, sentNew, MON).topics[0]).toMatchObject({ check, state: 'shaky' });

    // What they said themselves stays, whatever the tutor thinks of the topic now.
    const said = edit(solid, { kind: 'said', topicId: 't1', said: 'I had it at school.' });
    for (const sent of [again(), again({ topics })]) {
      expect(redoPlan(said, sent, MON).topics[0]?.said).toBe('I had it at school.');
    }
  });

  it('knows which times are left of what comes back several times under one name', () => {
    const often = { topicId: 't1', kind: 'quiz', title: 'From memory', again: true };
    const back = (id: string, waitDays: number, more = {}) => ({ id, waitDays, ...often, ...more });
    const read = { id: 'read', topicId: 't1', kind: 'read', title: 'Read groups' };
    const first = [read, back('a', 3), back('b', 10, { addedOn: day(-9) }), back('c', 30)];
    const old = edit(
      made({ items: first, exam: day(90) }),
      { kind: 'done', itemId: 'read', done: true },
      { kind: 'done', itemId: 'a', done: true },
    );
    const redone = (...waits: number[]) => {
      const items = [read, ...waits.map((days, i) => back(`x${i}`, days))];
      const plan = redoPlan(old, again({ items, exam: day(90) }), MON);
      return plan.items.map(({ id, waitDays = 0, doneOn }) => [id, waitDays, doneOn]);
    };
    const isDone = [
      ['read', 0, MON],
      ['a', 3, MON],
    ];
    const isLeft = [
      ['b', 10, null],
      ['c', 30, null],
    ];
    // Only those that are left are sent, or all of them once more: the one that is done stays so.
    expect(redone(10, 30)).toEqual([isDone[1], isDone[0], ...isLeft]);
    expect(redone(3, 10, 30)).toEqual([...isDone, ...isLeft]);
    // With other waits than before, and once less.
    expect(redone(14, 40)).toEqual([isDone[1], isDone[0], ['b', 14, null], ['c', 40, null]]);
    expect(redone(30)).toEqual([isDone[1], isDone[0], ['c', 30, null]]);
    // Once more than was left, and after all of it was done: none of those is what was done before.
    expect(redone(14, 45)).toEqual([isDone[1], isDone[0], ['b', 14, null], ['c', 45, null]]);
    expect(redone(14, 45, 60).slice(2)).toEqual([
      ['b', 14, null],
      ['c', 45, null],
      ['new-x2', 60, null],
    ]);
    const both = ['b', 'c'].map((itemId) => ({ kind: 'done' as const, itemId, done: true }));
    const more = again({ items: [read, back('x', 40)], exam: day(90) });
    expect(redoPlan(edit(old, ...both), more, MON).items.at(-1)).toMatchObject({
      id: 'new-x',
      doneOn: null,
    });
    // One that they left out is not wanted, and says nothing about a new one.
    const out = edit(old, { kind: 'leave_out', itemIds: ['b'] });
    const sentTwo = (...waits: number[]) =>
      redoPlan(out, again({ items: waits.map((days, i) => back(`x${i}`, days)) }), MON).items.map(
        ({ id, waitDays, leftOut }) => [id, waitDays, leftOut],
      );
    expect(sentTwo(10, 30).slice(-2)).toEqual([
      ['b', 10, true],
      ['c', 30, false],
    ]);
    expect(sentTwo(14, 45).slice(-2)).toEqual([
      ['c', 14, false],
      ['new-x1', 45, false],
    ]);
    // One that they are in the middle of is no other for having another wait now.
    const sentOne = again({ items: [read, back('x', 14)], exam: day(90) });
    const begun = redoPlan(old, sentOne, MON, [], new Set(['b']));
    expect(begun.items.map(({ id }) => id)).toEqual(['a', 'read', 'b']);
    // What waits from the day that it came into the plan goes on waiting from then.
    const items = [read, back('x', 10, { addedOn: MON })];
    const plan = redoPlan(old, again({ items, exam: day(90) }), MON);
    expect(plan.items.find(({ id }) => id === 'b')?.addedOn).toBe(day(-9));
  });

  it('does not mistake one topic for another that took its id', () => {
    const old = edit(
      made(),
      { kind: 'done', itemId: 'g-read', done: true },
      { kind: 'topic_state', topicId: 't1', state: 'solid' },
    );
    const plan = redoPlan(
      old,
      again({
        topics: [
          { id: 't1', title: 'Cosets' },
          { id: 't2', title: 'Groups' },
        ],
        items: [{ id: 'a', topicId: 't1', kind: 'read', title: 'Read cosets' }],
      }),
      MON,
    );
    expect(plan.topics.map((t) => t.state)).toEqual(['new', 'solid']);
    expect(plan.items.map((i) => [i.id, i.topicId])).toEqual([
      ['g-read', 't2'],
      ['c-read', 't1'],
    ]);
  });
});
