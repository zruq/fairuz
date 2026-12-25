// @vitest-environment jsdom
import { kindOfStep, type Resource, WORK_TEXT_MAX_CHARS } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { addDays } from '../../../../plugins/study-plan/days.ts';
import type { Plan, PlanEdit } from '../../../../plugins/study-plan/plan.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { Plans, showPlans, STUDY_PLAN } from './testing/plans.tsx';
import { layNothingOut, setUpWindow } from './testing/window.tsx';

/** What the tutor does with study plans, and what comes back to it. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async () => undefined,
  useRouter: () => ({ state: { location: { search: {} } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));
setUpWindow([STUDY_PLAN]);

const MON = '2026-12-21';
const day = (offset: number) => addDays(MON, offset);

beforeEach(() => {
  layNothingOut();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 9) });
});
afterEach(() => {
  vi.useRealTimers();
});

const BOOK = { id: 'book', projectId: 'p', title: 'Artin', kind: 'pdf', pageCount: 100 };
const MAKE = {
  title: 'Artin',
  minutesPerDay: 45,
  weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
  exam: day(14),
  topics: [
    { id: 'groups', title: 'Groups', pageFrom: 10, pageTo: 14 },
    { id: 'cosets', title: 'Cosets', pageFrom: 15 },
  ],
  parts: [
    { topicId: 'groups', kind: 'read', title: 'Read groups', minutes: 30 },
    { topicId: 'groups', kind: 'quiz', title: 'Quiz on groups', minutes: 15 },
    { topicId: 'cosets', kind: 'read', title: 'Read cosets', minutes: 30 },
  ],
};

/** `inOther` has plans in other projects than the tutor's. */
async function setUp(inOther?: (plans: Plans) => unknown) {
  const plans = new Plans();
  inOther?.(plans);
  const more = { listResources: async () => [BOOK as Resource], getPageLabels: async () => [] };
  const t = await showPlans(plans, null, { more });
  /** Each in a reply of its own. */
  const call = async (name: 'make' | 'change' | 'read', input: object = {}) => {
    t.startNextReply();
    return t.tool(`study_plan_${name}`, input);
  };
  const make = async (more: object = {}) => {
    const { output, error } = await call('make', { ...MAKE, ...more });
    if (error) throw new Error(error);
    return { id: output.itemId as string };
  };
  const learner = async (plan: { id: string }, edit: PlanEdit) => {
    const err = await t.change(plan, edit);
    if (err) throw err;
  };
  return { ...t, call, make, learner };
}

const titles = ({ items }: Pick<Plan, 'items'>) => items.map(({ title }) => title);

describe('study plan tools', () => {
  it('make a plan with days and pages, and describe it for the tutor', async () => {
    const { call, saved, data, toolSaves } = await setUp();
    const { output, error } = await call('make', MAKE);
    expect(error).toBe('');
    expect(output).toMatchObject({
      title: 'Artin',
      today: MON,
      weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      days: [
        { day: MON, weekday: 'mon', minutes: 45, parts: [{ kind: 'read' }, { kind: 'quiz' }] },
        { day: day(1), parts: [{ title: 'Read cosets' }] },
      ],
      doesNotFitBeforeExam: [],
    });
    const id = output.itemId as string;
    // Reading takes its topic's pages; a quiz has none.
    expect(saved({ id }).items.map(({ pages }) => pages)).toEqual([
      { resourceId: 'book', from: 10, to: 14 },
      null,
      { resourceId: 'book', from: 15, to: 15 },
    ]);
    expect(toolSaves).toHaveLength(1);
    // Core hears of its parts, in words that every plugin has.
    expect(data.store.partsOf(id).map((part) => part.steps.map(kindOfStep))).toEqual([
      ['read'],
      ['quiz'],
      ['read'],
    ]);
  });

  it('make one part for each time that something comes back', async () => {
    const { call, of } = await setUp();
    const steps = [{ kind: 'note', text: 'Write down what a group is.' }];
    const back = { topicId: 'groups', kind: 'quiz', title: 'Groups from memory', minutes: 10 };
    const parts = [...MAKE.parts, { ...back, steps, daysLater: [7, 20] }];
    const { output, error } = await call('make', { ...MAKE, exam: day(60), parts });
    expect(error).toBe('');
    const plan = { id: output.itemId as string };
    const backs = of(plan).items.filter(({ again }) => again);
    expect(backs).toMatchObject([
      { title: back.title, waitDays: 7, date: day(7), addedOn: MON },
      { title: back.title, waitDays: 20, date: day(28), addedOn: MON },
    ]);
    // The second is laid out when they start it, by how the first one went.
    expect(backs.map((item) => item.steps.length)).toEqual([1, 0]);
    // It can tell them from the rest.
    const read = JSON.stringify((await call('read')).output);
    expect(read.match(/"daysLater":\d+/g)).toEqual(['"daysLater":7', '"daysLater":20']);
  });

  it('take an instruction as long as Fairuz lets that of a step be', async () => {
    const { call, of } = await setUp();
    const text = 'x'.repeat(WORK_TEXT_MAX_CHARS);
    const parts = [{ ...MAKE.parts[0], steps: [{ kind: 'note', text }] }];
    const { output, error } = await call('make', { ...MAKE, parts });
    expect(error).toBe('');
    expect(of({ id: output.itemId as string }).items[0]!.steps[0]!.text).toBe(text);
  });

  it('take the days after which something comes back as models write them', async () => {
    const { call, make, of } = await setUp();
    const plan = await make({ exam: day(60) });
    const back = { topicId: 'groups', kind: 'quiz', minutes: 10 };
    const sent = [6, '[1, 9]', [], [0, 5]].map((daysLater, i) => ({
      ...back,
      title: `${i}`,
      daysLater,
    }));
    // What is there for the last days comes once, whatever it says.
    const review = { kind: 'quiz', title: 'Review', minutes: 20, atEnd: true, daysLater: [5, 9] };
    // Only the first time is on a day that was asked for.
    const onFriday = { ...back, title: 'Friday', daysLater: [3, 5], day: day(4) };
    const { error } = await call('change', { addParts: [...sent, review, onFriday] });
    expect(error).toBe('');
    const added = of(plan).items.slice(MAKE.parts.length);
    const waits = (title: string) =>
      added.flatMap((one) => (one.title === title ? [one.again && one.waitDays] : []));
    expect(waits('0')).toEqual([6]);
    expect(waits('1')).toEqual([2, 9]);
    expect(waits('2')).toEqual([false]);
    // In its place in the plan, and once later.
    expect(waits('3')).toEqual([false, 5]);
    expect(waits('Review')).toEqual([false]);
    expect(waits('Friday')).toEqual([3, 5]);
    expect(added.filter(({ pinned }) => pinned)).toMatchObject([{ title: 'Friday', date: day(4) }]);

    const many = Array.from({ length: 40 }, () => ({
      ...back,
      title: 'Once more',
      daysLater: Array.from({ length: 12 }, () => 5),
    }));
    expect((await call('change', { addParts: many })).error).toContain('400 is the most');
    expect(of(plan).items).toHaveLength(MAKE.parts.length + added.length);
  });

  it('keep the rest of a topic from waiting for all the times that something comes back', async () => {
    const { call, make, of } = await setUp();
    const quiz = { topicId: 'groups', kind: 'quiz', title: 'Quiz', minutes: 10 };
    const [read, , other] = MAKE.parts;
    const practice = { topicId: 'groups', kind: 'practice', title: 'Practice', minutes: 20 };
    const parts = [read, { ...quiz, daysLater: [3, 14, 40] }, practice, other];
    const plan = await make({ exam: day(120), weekdays: undefined, parts });
    const days = () => of(plan).items.map(({ title, date }) => [title, date]);
    expect(days()).toEqual([
      ['Read groups', MON],
      ['Quiz', day(3)],
      ['Practice', day(3)],
      ['Quiz', day(17)],
      ['Quiz', day(57)],
      ['Read cosets', day(1)],
    ]);

    // The starting quiz showed that they don't know cosets after all, or that something is missing.
    const back = { topicId: 'cosets', kind: 'quiz', title: 'Cosets again', minutes: 10 };
    const known = await make({
      title: 'Known',
      exam: day(120),
      weekdays: undefined,
      parts: [{ ...back, daysLater: [10, 30] }],
    });
    const { error } = await call('change', { itemId: known.id, addParts: [other] });
    expect(error).toBe('');
    const knownDays = () => of(known).items.map(({ title, date }) => [title, date]);
    expect(knownDays()).toEqual([
      ['Read cosets', MON],
      ['Cosets again', day(10)],
      ['Cosets again', day(40)],
    ]);

    // More work goes behind the work that there is, also where that waits for the first quiz.
    const harder = { ...practice, title: 'Harder practice' };
    expect((await call('change', { itemId: plan.id, addParts: [harder] })).error).toBe('');
    expect(titles(of(plan)).slice(1, 5)).toEqual(['Quiz', 'Practice', 'Harder practice', 'Quiz']);
  });

  it('add topics after one part in the order they were sent', async () => {
    const { call, make, of } = await setUp();
    const plan = await make({ exam: day(90) });
    const [first] = of(plan).items;
    const gaps = ['fractions', 'equations'];
    const { error } = await call('change', {
      addTopics: gaps.map((id) => ({ id, title: id })),
      addParts: gaps.flatMap((topicId) => [
        { topicId, kind: 'practice', title: `Do ${topicId}`, minutes: 20, after: first!.id },
        { topicId, kind: 'quiz', title: `${topicId} again`, minutes: 10, daysLater: [3, 9] },
      ]),
    });
    expect(error).toBe('');
    expect(titles(of(plan)).slice(0, 3)).toEqual(['Read groups', 'Do fractions', 'Do equations']);
    // Each of them twice.
    expect(titles(of(plan)).slice(-3)).toEqual([
      'fractions again',
      'equations again',
      'equations again',
    ]);
  });

  it('change how long something waits, and say why only of what comes soon', async () => {
    const { call, make, of, undo } = await setUp();
    const why = 'You mixed them up in the quiz.';
    const back = { topicId: 'groups', kind: 'quiz', title: 'Again', minutes: 10, why };
    const parts = [...MAKE.parts, { ...back, daysLater: [5, 30] }];
    const plan = await make({ exam: undefined, weekdays: undefined, parts });
    const items = () => of(plan).items;
    const waits = () => items().map(({ again, waitDays }) => again && waitDays);
    const [read, quiz, , first, second] = items();
    expect([first!.date, second!.date]).toEqual([day(5), day(35)]);
    const { output, error } = await call('read');
    expect(error).toBe('');
    expect(JSON.stringify(output).match(/You mixed them up/g)).toHaveLength(1);

    const change = [
      { partId: second!.id, daysLater: 12 },
      { partId: quiz!.id, daysLater: [3] },
    ];
    expect((await call('change', { change })).error).toBe('');
    expect(waits()).toEqual([false, 3, false, 5, 12]);
    expect(items().map(({ date }) => date)).toEqual([MON, day(3), day(1), day(8), day(20)]);
    // They can take it back like anything else.
    expect(of(plan).change?.actions.map((a) => a.kind)).toEqual(['changed', 'changed']);
    await undo(plan);
    expect(waits()).toEqual([false, false, false, 5, 30]);
    const several = [{ partId: read!.id, daysLater: [3, 9] }];
    expect((await call('change', { change: several })).error).toContain('daysLater');

    // With no work before it a part waits from the day it was planned, whenever its wait is changed.
    const known = await make({
      title: 'Known',
      exam: undefined,
      weekdays: undefined,
      parts: [{ ...back, daysLater: 30 }],
    });
    vi.setSystemTime(new Date(2026, 11, 31, 9));
    const [one] = of(known).items;
    const sooner = { itemId: known.id, change: [{ partId: one!.id, daysLater: 25 }] };
    expect((await call('change', sooner)).error).toBe('');
    expect(of(known).items[0]!.date).toBe(day(25));
  });

  it('turn down pages, topics and dates that cannot be right', async () => {
    const { call, toolSaves } = await setUp();
    const error = async (more: object) => (await call('make', { ...MAKE, ...more })).error;
    expect(await error({ exam: MON })).toContain('not in the future');
    expect(await error({ topics: [{ id: 'groups', title: 'G', pageFrom: 101 }] })).toContain(
      'has 100 pages',
    );
    expect(await error({ topics: [MAKE.topics[0]] })).toContain('unknown topic: cosets');
    expect(await error({ parts: [] })).toContain('at least one part');
    expect(toolSaves).toEqual([]);
  });

  it('change the only plan as one change, and making it again keeps what was done', async () => {
    const { call, make, of, undo } = await setUp();
    const plan = await make();
    const items = () => of(plan).items;
    const { output, error } = await call('change', {
      daysOff: [MON],
      done: [items()[0]!.id],
      move: [{ partId: items()[2]!.id, day: day(3) }],
      addParts: [{ kind: 'practice', title: 'Mixed problems', minutes: 30 }],
    });
    expect(error).toBe('');
    // Only what is different: it can read the whole plan when it needs that.
    expect(output).toEqual({
      itemId: plan.id,
      title: 'Artin',
      today: MON,
      parts: [
        { partId: items()[3]!.id, title: 'Mixed problems', day: day(1), isNew: true },
        { partId: items()[0]!.id, title: 'Read groups', doneOn: MON },
        { partId: items()[1]!.id, title: 'Quiz on groups', day: day(1), wasOn: MON },
        { partId: items()[2]!.id, title: 'Read cosets', day: day(3), wasOn: day(1) },
      ],
      // They have read it.
      topics: [{ topicId: 'groups', title: 'Groups', state: 'unchecked' }],
      workToday: [],
      noLongerFits: [],
      fitsAgain: [],
      daysOff: [MON],
      daysOffNote: expect.stringContaining('every project') as string,
      note: expect.stringContaining('study_plan_read') as string,
    });
    expect(items().map((i) => [i.title, i.doneOn ?? i.date])).toEqual([
      ['Read groups', MON],
      ['Quiz on groups', day(1)],
      ['Read cosets', day(3)],
      ['Mixed problems', day(1)],
    ]);
    const { change } = of(plan);
    expect(change).toMatchObject({ by: 'tutor' });
    expect(change?.actions.map((a) => a.kind)).toEqual(['day_off', 'added', 'moved']);
    await undo(plan);
    expect(items()).toHaveLength(3);

    await make({ itemId: plan.id });
    // What is done is not planned a second time.
    expect(titles(of(plan))).toEqual(['Read groups', 'Quiz on groups', 'Read cosets']);
    expect(items()[0]?.doneOn).toBe(MON);
  });

  it('tell of a change what no longer fits because of it, and of many moves the first', async () => {
    const { call, make, of } = await setUp();
    const parts = Array.from({ length: 40 }, (_, i) => ({
      kind: 'practice',
      title: `Set ${i}`,
      minutes: 45,
      why: 'You asked for it.',
      steps: [{ kind: 'note', text: 'Solve it.' }],
    }));
    const { output: made } = await call('make', { ...MAKE, exam: day(80), parts });
    // It has just written them.
    expect(JSON.stringify(made)).not.toContain('Solve it.');
    expect(made).not.toHaveProperty('topics');
    const plan = { id: made.itemId as string };
    const change = async (input: object) =>
      (await call('change', input)).output as unknown as {
        parts: unknown[];
        andMore?: number;
        noLongerFits: string[];
        topics?: unknown[];
      };
    const moved = await change({ daysOff: [MON] });
    expect([moved.parts.length, moved.andMore]).toEqual([30, 10]);
    expect(moved.parts[0]).toMatchObject({ title: 'Set 0', day: day(1), wasOn: MON });
    // Where they were before is no longer told to the learner, which is no change to tell of.
    expect((await change({ topicStates: [{ topicId: 'groups', state: 'solid' }] })).parts).toEqual(
      [],
    );
    // One that is new is among them wherever it goes: nothing else has its id.
    const late = { kind: 'practice', title: 'Mock exam', minutes: 45 };
    const added = await change({ daysOff: [day(1)], addParts: [late] });
    expect(added.andMore).toBeGreaterThan(0);
    expect(added.parts[0]).toMatchObject({ title: 'Mock exam', isNew: true });
    const sooner = await change({ exam: day(7) });
    expect(sooner.noLongerFits.length).toBeGreaterThan(0);
    // The same is no news with the next change.
    expect(of(plan).change?.nowOut.length).toBeGreaterThan(0);
    expect(await change({ topicStates: [{ topicId: 'groups', state: 'shaky' }] })).toMatchObject({
      parts: [],
      noLongerFits: [],
      topics: [{ topicId: 'groups', title: 'Groups', state: 'shaky' }],
    });

    // It reads all of it, whatever it was told before.
    const read = await call('read');
    expect(read.output).toMatchObject({ topics: [{ topicId: 'groups' }, { topicId: 'cosets' }] });
    expect(JSON.stringify(read.output)).toContain('Solve it.');
    await make({ itemId: plan.id });
  });

  it('keep the last days for a final review that comes with an exam added later', async () => {
    const { call, make, learner, of } = await setUp();
    const plan = await make({ exam: undefined });
    await learner(plan, { kind: 'settings', exam: day(20) });
    const planned = of(plan).items.map((i) => i.date);
    const { error } = await call('change', {
      itemId: plan.id,
      addParts: [{ kind: 'quiz', title: 'All of it', minutes: 30, atEnd: true }],
    });
    expect(error).toBe('');
    const { items, change } = of(plan);
    expect(items.at(-1)).toMatchObject({ title: 'All of it', date: day(18) });
    expect(items.slice(0, -1).map((i) => i.date)).toEqual(planned);
    expect(change).toMatchObject({ by: 'tutor', actions: [{ kind: 'added', name: 'All of it' }] });
    // The tutor can tell that there is one.
    const read = JSON.stringify((await call('read')).output);
    expect(read.match(/"atEnd":true/g)).toHaveLength(1);
  });

  it('can take back a plan made again, without losing what was done since', async () => {
    const { make, learner, of, undo } = await setUp();
    const plan = await make();
    const first = of(plan);
    const parts = [
      { topicId: 'groups', kind: 'practice', title: 'Work on groups', minutes: 30 },
      MAKE.parts[1],
    ];
    await make({ parts, minutesPerDay: 20, itemId: plan.id });
    expect(of(plan)).toMatchObject({
      minutes: 20,
      change: { by: 'tutor', actions: [{ kind: 'redone' }] },
    });
    expect(of(plan).items).toHaveLength(2);
    for (const { id: itemId } of of(plan).items) {
      await learner(plan, { kind: 'done', itemId, done: true });
    }
    await undo(plan);
    expect(of(plan).minutes).toBe(45);
    expect(of(plan).items.map((i) => [i.title, i.doneOn, i.topicId])).toEqual([
      ['Read groups', null, 'groups'],
      ['Quiz on groups', MON, 'groups'],
      ['Read cosets', null, 'cosets'],
      ['Work on groups', MON, 'groups'],
    ]);
    expect(
      of(plan)
        .items.slice(0, 3)
        .map((i) => i.id),
    ).toEqual(first.items.map((i) => i.id));
  });

  it('do not say a plan was made again when the tutor corrects it in the same reply', async () => {
    const { tool, startNextReply, of } = await setUp();
    const { output } = await tool('study_plan_make', MAKE);
    const plan = { id: output.itemId as string };
    const again = () => tool('study_plan_make', { ...MAKE, itemId: plan.id });
    await again();
    expect(of(plan).change).toBeNull();
    startNextReply();
    await again();
    expect(of(plan).change?.actions).toEqual([{ kind: 'redone' }]);
  });

  it('show the tutor a part that begins before its topic, which it puts right unseen', async () => {
    const { tool, startNextReply, of } = await setUp();
    const parts = [
      ...MAKE.parts,
      { topicId: 'cosets', kind: 'practice', title: 'Use cosets', minutes: 20, pageFrom: 5 },
      // The exercises of a chapter come after what they are on.
      { topicId: 'groups', kind: 'practice', title: 'Use groups', minutes: 20, pageFrom: 19 },
    ];
    const { output } = await tool('study_plan_make', { ...MAKE, parts });
    const plan = { id: output.itemId as string };
    const [use] = of(plan).items.filter(({ title }) => title === 'Use cosets');
    expect(output.pagesToCheck).toMatchObject({
      parts: [{ partId: use!.id, title: 'Use cosets', pages: { from: 5 } }],
    });
    const change = (partId: string, more: object) =>
      tool('study_plan_change', { change: [{ partId, ...more }] });
    // It takes so much longer that something has to move.
    const { error } = await change(use!.id, { pageFrom: 15, pageTo: 16, minutes: 45 });
    expect(error).toBe('');
    const now = of(plan);
    expect(now.items.find(({ id }) => id === use!.id)).toMatchObject({
      pages: { from: 15, to: 16 },
      minutes: 45,
    });
    // They have seen no plan before this one, so nothing in it was changed or moved.
    expect(now.change).toBeNull();
    expect(now.items.every(({ movedFrom }) => movedFrom === null)).toBe(true);
    startNextReply();
    await change(use!.id, { minutes: 20 });
    expect(of(plan).change?.actions).toMatchObject([{ kind: 'changed', name: 'Use cosets' }]);
  });

  it('say nothing of pages when all are where their topic is', async () => {
    const { call } = await setUp();
    expect((await call('make', MAKE)).output).not.toHaveProperty('pagesToCheck');
  });

  it('leave the days as they are when the plan can’t be saved', async () => {
    const { make, call, plans } = await setUp();
    const client = workbenchStore.getState().rpcClient!;
    plans.keepFree(day(3));
    const { id: itemId } = await make({ daysOff: [day(1)] });
    const before = plans.keptFree.now().freeDays;
    expect(before).toEqual([day(1), day(3)]);
    vi.spyOn(client, 'savePluginTool').mockRejectedValue(new Error('offline'));
    for (const [name, input] of [
      ['change', { itemId, daysOff: [day(2)], daysOn: [day(3)] }],
      // This one uses a day again that it had brought, and before anything else.
      ['make', { ...MAKE, itemId, daysOff: [day(2)] }],
      ['make', { ...MAKE, title: 'Another', daysOff: [day(2)] }],
    ] as const) {
      expect((await call(name, input)).error).toContain('offline');
      expect(plans.freeDays).toEqual(before);
    }
    // Still as what came with the plan, which goes when the plan does without it.
    vi.restoreAllMocks();
    await make({ itemId, daysOff: [] });
    expect(plans.freeDays).toEqual([day(3)]);
  });

  it('say so when the plan is changed and the days could not be', async () => {
    const { make, call, of } = await setUp();
    const client = workbenchStore.getState().rpcClient!;
    const plan = await make();
    vi.spyOn(client, 'keepDaysFree').mockRejectedValue(new Error('offline'));
    const { output, error } = await call('change', { daysOff: [day(1)], minutesPerDay: 30 });
    expect([error, of(plan).minutes]).toEqual(['', 30]);
    expect(output.daysOffNote).toContain('could not be saved');
    vi.restoreAllMocks();
  });

  it('ask which plan is meant when a project has several, and take the one that is not over', async () => {
    const { call, make, learner } = await setUp();
    const first = await make();
    expect((await call('change', { goal: 'Pass' })).error).toBe('');
    // Nothing would tell two with one name apart.
    expect((await call('make', MAKE)).error).toContain(first.id);
    const second = await make({ title: 'Lang' });
    const { error } = await call('change', { goal: 'Pass' });
    expect(error).toContain('several study plans');
    expect(error).toContain(first.id);
    expect(error).toContain(second.id);
    expect((await call('change', { itemId: first.id, goal: 'Pass' })).error).toBe('');

    // The exam of the first is behind them.
    await learner(second, { kind: 'settings', exam: null });
    vi.setSystemTime(new Date(2027, 0, 5, 9));
    expect((await call('read')).output).toMatchObject({ title: 'Lang' });
  });

  it('never reach a plan in another project', async () => {
    const { call, plans } = await setUp((p) => p.add('Theirs', [{ kind: 'read', title: 'One' }]));
    const [theirs] = plans.items;
    const { error } = await call('change', { itemId: theirs!.id, exam: null });
    expect(error).toContain('no such study plan in this project');
    expect((await call('change', { exam: null })).error).toContain('no study plan yet');
    expect((await call('make', { ...MAKE, itemId: theirs!.id })).error).toContain('no such');
  });

  it('never show the tutor work on days that have passed', async () => {
    const { call, make, saved, write } = await setUp();
    const plan = await make();
    const late = async () => {
      const { items, ...rest } = saved(plan);
      const moved = items.map((i, n) => (n === 0 ? { ...i, date: day(-3) } : i));
      await write(plan, { ...rest, items: moved });
      return items[0]!.id;
    };
    const id = await late();
    const read = JSON.stringify((await call('read')).output);
    expect(read).toContain(id);
    expect(read).not.toContain(day(-3));

    await late();
    const { output } = await call('change', { goal: 'Pass' });
    // Moved here just now, though the tutor changed something else.
    expect(output.parts).toMatchObject([{ partId: id, day: MON, wasOn: day(-3) }]);
    expect(output.workToday).toMatchObject([{ partId: id }, { title: 'Quiz on groups' }]);
  });

  it('say so when they name what is not there, and change nothing', async () => {
    const { call, make, saved } = await setUp();
    const plan = await make();
    const before = saved(plan);
    for (const input of [
      { done: ['gone'] },
      { change: [{ partId: 'gone', minutes: 10 }] },
      { move: [{ partId: before.items[0]!.id, day: day(-1) }] },
      { addTopics: [{ id: 'new', title: 'New' }] },
    ]) {
      expect((await call('change', input)).error, JSON.stringify(input)).not.toBe('');
      expect(saved(plan)).toEqual(before);
    }
  });
});

describe('a plan that they are in the middle of', () => {
  const NUMBERS = {
    kind: 'practice',
    title: 'Write numbers up to 99',
    minutes: 25,
    why: 'You mixed up 70 and 90.',
    steps: [
      { kind: 'read', text: 'See how 70 is built', pageFrom: 1 },
      { kind: 'note', text: 'Write them in words', start: '70:', check: true },
      { kind: 'talk', text: 'Say your phone number to the tutor' },
    ],
  };
  const FRENCH = { title: 'French A1', minutesPerDay: 60, exam: undefined, topics: [] };

  /** One of these parts was begun, the first. */
  async function begun(...parts: object[]) {
    const t = await setUp();
    const sent = { ...FRENCH, parts: parts.length > 0 ? parts : [NUMBERS] };
    const plan = await t.make(sent);
    const items = () => t.of(plan).items;
    const [first] = items();
    await t.begin(plan, first!.id, { at: 1, stepId: first!.steps[1]?.id ?? null });
    const change = async (input: object) => {
      const { output, error } = await t.call('change', input);
      if (error) throw new Error(error);
      return output;
    };
    return { ...t, plan, items, first: first!, change, sent };
  }

  it('gets a short day of today’s work, which one Undo takes back', async () => {
    const t = await begun(NUMBERS, { kind: 'read', title: 'After', minutes: 20 });
    const { plan, items, first, change, of, undo } = t;
    await change({
      change: [{ partId: first.id, minutes: 10, steps: [{ kind: 'note', text: 'Only 70' }] }],
      addParts: [
        { kind: 'practice', title: 'The rest', minutes: 15, after: first.id, day: day(1) },
      ],
    });
    expect(items().map((i) => [i.title, i.minutes, i.date])).toEqual([
      [NUMBERS.title, 10, MON],
      ['The rest', 15, day(1)],
      ['After', 20, expect.any(String)],
    ]);
    expect(of(plan).change?.actions).toEqual([
      { kind: 'changed', name: NUMBERS.title },
      { kind: 'added', name: 'The rest' },
    ]);
    await undo(plan);
    expect(items()).toHaveLength(2);
    expect(items()[0]).toMatchObject({ minutes: 25, steps: first.steps });
  });

  it('says nothing about laying out how to do a part, and keeps that when a change is undone', async () => {
    const { plan, items, first, change, of, learner, undo } = await begun({
      kind: 'read',
      title: 'Read',
      minutes: 20,
    });
    await learner(plan, { kind: 'move', itemIds: [first.id], day: day(2) });
    const { change: moved } = of(plan);
    const steps = [{ kind: 'read', text: 'Look' }];
    await change({ change: [{ partId: first.id, why: 'Because.', steps }] });
    expect(of(plan).change).toEqual(moved);
    await undo(plan);
    expect(items()[0]).toMatchObject({ date: MON, why: 'Because.', steps: [{ text: 'Look' }] });
  });

  it('keeps the ids of steps that are sent again, by which they stay at one', async () => {
    const { plan, items, first, change, of } = await begun();
    const { steps } = NUMBERS;
    await change({ change: [{ partId: first.id, steps }] });
    expect(items()[0]!.steps).toEqual(first.steps);
    expect(of(plan).change).toBeNull();
    // In another order, and one said in other words.
    const said = { ...steps[1]!, text: 'Write them out' };
    await change({ change: [{ partId: first.id, steps: [steps[2], said, steps[0]] }] });
    const [a, b, c] = first.steps.map(({ id }) => id);
    expect(items()[0]!.steps.map(({ id }) => id)).toEqual([c, b, a]);
  });

  it('goes on as it was laid out when the plan is made again', async () => {
    const { plan, items, first, make } = await begun();
    const other = {
      ...NUMBERS,
      minutes: 10,
      why: 'New.',
      steps: [{ kind: 'talk', text: 'Say it' }],
    };
    await make({ ...FRENCH, itemId: plan.id, parts: [other] });
    expect(items()).toHaveLength(1);
    const { id, minutes, why, steps } = first;
    expect(items()[0]).toMatchObject({ id, minutes, why, steps });
    // Another task does not take its place.
    await make({ ...FRENCH, itemId: plan.id, parts: [{ ...other, title: 'Say your number' }] });
    expect(items().map((i) => i.title)).toEqual([NUMBERS.title, 'Say your number']);
    expect(items()[0]).toMatchObject({ id, steps });
  });

  it('keeps what they began of what a change had added, when that is undone', async () => {
    const { plan, items, change, begin, undo, plans } = await begun();
    const added = ['Begun', 'Not begun'].map((title) => ({ kind: 'practice', title, minutes: 10 }));
    await change({ daysOff: [day(1)], addParts: added });
    await begin(plan, items().find(({ title }) => title === 'Begun')!.id);
    await undo(plan);
    expect(items().map(({ title }) => title)).toEqual([NUMBERS.title, 'Begun']);
    expect(plans.freeDays).toEqual([]);
  });

  it('tells the tutor what it ticked off, also when they had only done it once more', async () => {
    const { plan, first, change, begin, isAgain } = await begun();
    const done = { done: [first.id] };
    expect(await change(done)).toMatchObject({ parts: [{ partId: first.id, doneOn: MON }] });
    expect(await change(done)).toMatchObject({ parts: [] });
    await begin(plan, first.id, { again: true });
    expect(await change(done)).toMatchObject({ parts: [{ partId: first.id }] });
    expect(isAgain(first.id)).toBe(false);
    // It is ticked already, whoever did that.
    expect(await change(done)).toMatchObject({ parts: [] });
  });

  it('says how long a part took once they are done, and which days they are ahead', async () => {
    const parts = ['One', 'Two', 'Three', 'Four'].map((title) => ({
      ...NUMBERS,
      title,
      minutes: 60,
    }));
    const { plan, first, items, call, change, begin, learner } = await begun(...parts);
    const read = async () => {
      const { output } = await call('read');
      const days = output.days as { parts: { partId: string; tookMinutes?: number }[] }[];
      const took = days.flatMap((d) => d.parts).find(({ partId }) => partId === first.id);
      return { took: took?.tookMinutes, empty: output.emptyAsDoneEarly };
    };
    await begin(plan, first.id, { seconds: 610 });
    // Not while they are at it.
    expect(await read()).toEqual({ took: undefined, empty: undefined });
    for (const { id: itemId } of items().slice(0, 2)) {
      await learner(plan, { kind: 'done', itemId, done: true });
    }
    await begin(plan, first.id, { seconds: 610 });
    expect(await read()).toEqual({ took: 10, empty: [day(1)] });
    expect(items()[2]!.date).toBe(day(2));
    expect(await change({ moveUp: true })).toMatchObject({
      parts: [
        { title: 'Three', day: day(1), wasOn: day(2) },
        { title: 'Four', day: day(2), wasOn: day(3) },
      ],
    });
    expect((await read()).empty).toBeUndefined();
    // Into the day of what it ticks off in the same call as well.
    const three = items().find(({ title }) => title === 'Three')!;
    expect(await change({ done: [three.id], moveUp: true })).not.toHaveProperty('moveUpNote');
    expect(items().find(({ title }) => title === 'Four')!.date).toBe(day(1));
    // It would tell them that it did, or try again.
    const nothing = { parts: [], moveUpNote: expect.stringContaining('Nothing moved up') };
    expect(await change({ moveUp: true })).toMatchObject(nothing);
  });

  it('gives it another day when theirs is now kept free', async () => {
    const { plan, items, first, learner, make } = await begun();
    await learner(plan, { kind: 'move', itemIds: [first.id], day: day(2) });
    expect(items()[0]).toMatchObject({ date: day(2), pinned: true });
    const parts = [{ kind: 'practice', title: 'Say it', minutes: 10 }];
    await make({ ...FRENCH, itemId: plan.id, daysOff: [day(2)], parts });
    expect(items()[0]).toMatchObject({ id: first.id, pinned: false });
    expect(items()[0]!.date).not.toBeNull();
    expect(items()[0]!.date).not.toBe(day(2));
  });

  it('refuses pages that are not in the file', async () => {
    const { first, call } = await begun();
    const steps = [{ kind: 'read', text: 'Look', pageFrom: 900 }];
    const { error } = await call('change', { change: [{ partId: first.id, steps }] });
    expect(error).toContain('are not in "Artin"');
  });
});

/**
 * The page of a plan says that it takes care of the tutor's last change, so Fairuz shows no Undo
 * there. What the plan says of a change is the only way back then.
 */
describe('a change of the tutor’s after another that they were fine with', () => {
  const part = (items: Plan['items'], at: number) => items[at]!.id;
  type Input = (items: Plan['items']) => object;
  const WITH_UNDO: [string, Input][] = [
    ['an exam', () => ({ exam: day(30) })],
    ['the time for a day', () => ({ minutesPerDay: 30 })],
    ['the days of the week', () => ({ weekdays: ['mon'] })],
    ['a day kept free', () => ({ daysOff: [day(2)] })],
    ['a day used again', () => ({ daysOn: [day(1)] })],
    ['another day for a part', (all) => ({ move: [{ partId: part(all, 2), day: day(4) }] })],
    ['a part left out', (all) => ({ leaveOut: [part(all, 2)] })],
    ['one put back', (all) => ({ putBack: [part(all, 3)] })],
    ['a new part', () => ({ addParts: [{ kind: 'read', title: 'More', minutes: 10 }] })],
    [
      'a new topic',
      () => ({
        addTopics: [{ id: 'n', title: 'New' }],
        addParts: [{ topicId: 'n', kind: 'read', title: 'More', minutes: 10 }],
      }),
    ],
    ['another title', (all) => ({ change: [{ partId: part(all, 2), title: 'Cosets, slowly' }] })],
    ['a topic known well', () => ({ topicStates: [{ topicId: 'cosets', state: 'solid' }] })],
  ];
  /** They see these at the part itself, and change them there or in a message. */
  const WITHOUT: [string, Input][] = [
    ['a tick', (all) => ({ done: [part(all, 0)] })],
    ['the goal', () => ({ goal: 'Pass it' })],
    ['a quiz for a part', (all) => ({ linkQuizzes: [{ partId: part(all, 1), quizId: 'art_1' }] })],
    [
      'how to go about a part',
      (all) => ({ change: [{ partId: part(all, 0), steps: [{ kind: 'read', text: 'Look' }] }] }),
    ],
  ];

  async function changed(input: Input) {
    const t = await setUp();
    const more = { kind: 'practice', title: 'Extra', minutes: 20 };
    const plan = await t.make({ parts: [...MAKE.parts, more] });
    const items = () => t.of(plan).items;
    await t.keepFree(day(1));
    await t.learner(plan, { kind: 'leave_out', itemIds: [items()[3]!.id] });
    await t.call('change', { minutesPerDay: 50 });
    expect(t.of(plan).change).toMatchObject({ by: 'tutor' });
    await t.learner(plan, { kind: 'dismiss' });
    expect(t.of(plan).change).toBeNull();
    const before = t.of(plan);
    const { error } = await t.call('change', input(items()));
    expect(error).toBe('');
    expect(t.of(plan)).not.toEqual(before);
    return { ...t, plan, before };
  }

  it.each(WITH_UNDO)('can be taken back: %s', async (_name, input) => {
    const { plan, before, of, undo, plans } = await changed(input);
    expect(of(plan).change).toMatchObject({ by: 'tutor' });
    expect(of(plan).change!.actions.length).toBeGreaterThan(0);
    await undo(plan);
    expect(of(plan)).toEqual({ ...before, plannedAround: expect.anything() });
    expect(plans.freeDays).toEqual([day(1)]);
  });

  it.each(WITHOUT)('says nothing, as it always was: %s', async (_name, input) => {
    const { plan, of } = await changed(input);
    expect(of(plan).change).toBeNull();
  });
});
