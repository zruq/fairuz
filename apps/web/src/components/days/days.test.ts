import type { Days } from 'fairuz/next';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { type FoundSource, hueOf, isOver, readEntries, together } from './day-sources.ts';
import { replacePlugins } from '../../plugins/plugins.ts';
import { savedPlan, STUDY_PLAN } from '../../plugins/testing/plans.tsx';
import { readDay, roomAfter } from './days.ts';
import { itemSource } from './item-source.tsx';

let putBack = () => {};
beforeEach(() => {
  putBack = replacePlugins([STUDY_PLAN]);
});
afterEach(() => putBack());

const TODAY = '2026-12-22';
const TOMORROW = '2026-12-23';
const at = (...freeDays: string[]) => ({ today: TODAY, freeDays });

/** A study plan, as its plugin says it. */
function plan(id: string, place: number, payload: object = {}): FoundSource {
  const about = { id, projectId: `project-${place}`, title: `Plan ${id}` };
  const saved = savedPlan(about, { items: [item('one', TODAY)], ...payload });
  return itemSource(saved, { name: `Project ${place}`, place }, at())!;
}
const item = (id: string, date: string | null, more: object = {}) => ({
  id,
  kind: 'read',
  title: id,
  minutes: 45,
  date,
  ...more,
});
const shown = (...plans: FoundSource[]) => together(plans);
const names = (...plans: FoundSource[]) =>
  shown(...plans).map(({ name }) => name.replaceAll(/[\u2068\u2069]/g, ''));

describe('a study plan', () => {
  const entries = (payload: object) => plan('a', 0, payload).entries;

  it('says when its work was done or is planned, and by when it has to be', () => {
    const items = [
      item('done', '2026-12-20', { doneOn: '2026-12-21' }),
      item('left from yesterday', '2026-12-21'),
      item('planned', TOMORROW, { topicId: 't' }),
      item('left out', TODAY, { leftOut: true }),
    ];
    const topics = [{ id: 't', title: 'Groups', question: 'What is a group?' }];
    const [exam, ...work] = entries({ exam: '2026-12-29', items, topics });
    expect(exam).toMatchObject({ title: 'Exam', day: '2026-12-29', isDeadline: true });
    expect(work.map((e) => [e.id, e.day, e.isDone, e.until])).toEqual([
      ['done', '2026-12-21', true, '2026-12-28'],
      // Nobody has to save that it is for today now.
      ['left from yesterday', TODAY, false, '2026-12-28'],
      ['planned', TOMORROW, false, '2026-12-28'],
    ]);
    expect(work[2]).toMatchObject({ group: 'Groups', about: 'What is a group?' });
  });

  it('is over with its exam, and what was not done has no day then', () => {
    const over = plan('a', 0, { exam: '2026-12-21', items: [item('x', TODAY)] });
    expect(over).toMatchObject({ isOver: true, entries: [{}, { day: null }] });
    expect(plan('a', 0, { exam: TODAY }).isOver).toBe(false);
  });
});

describe('all that has days', () => {
  it('has a colour for each project by its place', () => {
    expect(new Set(Array.from({ length: 16 }, (_, place) => hueOf(place))).size).toBe(16);
    expect(shown(plan('a', 2), plan('b', 9)).map((s) => s.hue)).toEqual([hueOf(2), hueOf(9)]);
  });

  it('is called by its project, with its own name where that has several', () => {
    expect(names(plan('a', 0), plan('b', 0), plan('c', 1))).toEqual([
      'Project 0 · Plan a',
      'Project 0 · Plan b',
      'Project 1',
    ]);
    // In parts as well, for where there is little room.
    expect(shown(plan('a', 0), plan('b', 0), plan('c', 1))).toMatchObject([
      { projectName: 'Project 0', ownName: 'Plan a' },
      { projectName: 'Project 0', ownName: 'Plan b' },
      { projectName: 'Project 1', ownName: null },
    ]);
    // One that is over does not count for the others, and goes last.
    const over = plan('a', 0, { exam: '2026-12-01' });
    expect(names(over, plan('b', 0))).toEqual(['Project 0', 'Project 0 · Plan a']);
  });

  it('leaves out what has nothing on any day, unless that could not be read', () => {
    const found = (id: string, more: Partial<FoundSource>): FoundSource => ({
      ...plan(id, 0, { items: [] }),
      ...more,
    });
    const all = together([found('a', {}), found('b', { hasStopped: true })]);
    expect(all.map(({ id, name }) => [id, name])).toEqual([['b', 'Project 0']]);
  });
});

describe('what a plugin says of an item', () => {
  const read = (entries: unknown, canChange = true) =>
    readEntries({ entries } as Days, at(), canChange);
  const one = (more: object, canChange = true) =>
    read([{ id: 'a', title: 'A', day: TODAY, ...more }], canChange).entries[0];

  it('is there today when it was to be done before, and never late', () => {
    expect(one({ day: '2026-12-19' })?.day).toBe(TODAY);
    expect(one({ day: '2026-12-19', isDone: true })?.day).toBe('2026-12-19');
    expect(one({ day: '2026-12-19', isDeadline: true })?.day).toBe('2026-12-19');
    expect(one({ day: null })?.day).toBeNull();
  });

  it('can be changed as far as it says, and never without a function for that', () => {
    const can = (more: object, canChange?: boolean) => {
      const { canMove, canTick } = one(more, canChange)!;
      return [canMove, canTick];
    };
    expect(can({})).toEqual([true, true]);
    expect(can({ can: ['tick'] })).toEqual([false, true]);
    expect(can({}, false)).toEqual([false, false]);
    expect(can({ isDeadline: true })).toEqual([false, false]);
    // What is done stays on the day it was done.
    expect(can({ isDone: true })).toEqual([false, true]);
  });

  it('takes a day at most, so that it can’t hide all else in a week', () => {
    expect(one({ minutes: 90.4 })?.minutes).toBe(90);
    expect(one({ minutes: 1e9 })?.minutes).toBe(1440);
    const time = { minutes: 1e9, weekdays: [1] };
    expect(readEntries({ entries: [], time }, at(), true).time?.minutes).toBe(1440);
  });

  it('never has what is in it in an error', () => {
    expect(String(read(['Letter to Ada']).problem)).toBe(
      'TypeError: days: an entry is an object, and not string.',
    );
  });

  it('loses only the entries that can’t be used', () => {
    const good = { id: 'good', title: 'Good', day: TOMORROW };
    const bad = [
      null,
      'text',
      { title: 'No id', day: TODAY },
      { id: 'b', title: ' ', day: TODAY },
      { id: 'c', title: 'C', day: '24/12' },
      { id: 'd', title: 'D', day: TODAY, until: 'soon' },
      { id: 'e', title: 'E', day: TODAY, minutes: Number.NaN },
      { ...good, title: 'The same id' },
    ];
    for (const one of bad) {
      const { entries, problem } = read([good, one]);
      expect(entries.map(({ title }) => title)).toEqual(['Good']);
      expect(problem).toBeInstanceOf(Error);
    }
    const many = Array.from({ length: 501 }, (_, i) => ({ ...good, id: `${i}` }));
    expect(read(many).entries).toHaveLength(500);
    for (const nothing of [undefined, 'text', new Promise(() => {})]) {
      expect(() => read(nothing)).toThrow('entries');
    }
  });

  it('is over once its last deadline has passed and nothing is left', () => {
    const over = (entries: object[]) => isOver(read(entries).entries, TODAY);
    const due = { id: 'due', title: 'Due', day: '2026-12-21', isDeadline: true };
    expect(over([due])).toBe(true);
    expect(over([due, { ...due, id: 'next', day: TOMORROW }])).toBe(false);
    // It is on today now.
    expect(over([due, { id: 'a', title: 'A', day: '2026-12-20' }])).toBe(false);
    expect(over([{ id: 'a', title: 'A', day: '2026-12-20', isDone: true }])).toBe(false);
  });
});

describe('a day', () => {
  it('adds up the work of everything on it', () => {
    const sources = shown(
      plan('a', 0, { items: [item('x', TOMORROW), item('y', TOMORROW)] }),
      plan('b', 1, { exam: TOMORROW, weekdays: [1, 2] }),
    );
    const day = readDay(sources, TOMORROW, at());
    expect(day).toMatchObject({ minutes: 90, free: false });
    expect(day.deadlines.map(({ source }) => source.id)).toEqual(['b']);
    expect(readDay(sources, TOMORROW, at(TOMORROW))).toMatchObject({ minutes: 90, free: true });
  });

  it('has the room that something itself has left, however much others set aside', () => {
    const sources = shown(
      plan('a', 0, { items: [item('x', TOMORROW)] }),
      plan('b', 1, { minutes: 120 }),
      plan('c', 2, { weekdays: [1] }),
    );
    const room = (...freeDays: string[]) =>
      sources.map((s) => roomAfter(s, readDay(sources, TOMORROW, at(...freeDays)), 30));
    expect(room()).toEqual([-15, 90, 'day_off']);
    expect(room(TOMORROW)).toEqual(['kept_free', 'kept_free', 'kept_free']);
    const noTime = { ...sources[0]!, time: null };
    expect(roomAfter(noTime, readDay([noTime], TOMORROW, at()), 300)).toBeNull();
  });
});
