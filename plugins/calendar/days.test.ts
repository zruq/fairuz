import type { DaySource, Now, ShownDayEntry } from 'fairuz/next';
import { describe, expect, it } from 'vite-plus/test';
import {
  beyondOf,
  canGoTo,
  dayFrom,
  deadlineOf,
  inGroups,
  monthAfter,
  monthBefore,
  namesWithoutDay,
  readDays,
  roomAfter,
  weeksFrom,
} from './days';

const TODAY = '2026-12-22';
/** Today, with these days kept free. */
const at = (...freeDays: string[]): Now => ({ today: TODAY, freeDays });

const entry = (id: string, more: Partial<ShownDayEntry> = {}): ShownDayEntry => ({
  id,
  title: id,
  day: TODAY,
  minutes: 45,
  isDone: false,
  isDeadline: false,
  until: null,
  group: null,
  about: null,
  canMove: true,
  canTick: true,
  ...more,
});
const due = (day: string) => entry(`due ${day}`, { day, minutes: 0, isDeadline: true });
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
/** With an hour on every day of the week. */
const source = (id: string, more: Partial<DaySource> = {}): DaySource => ({
  id,
  projectId: `project-${id}`,
  name: id,
  projectName: id,
  ownName: null,
  hue: 0,
  time: { minutes: 60, weekdays: EVERY_DAY },
  entries: [],
  isOver: false,
  hasStopped: false,
  ...more,
});

describe('a day', () => {
  const day = '2026-12-23';

  it('has the work of everything, and what is due', () => {
    const sources = [
      source('a', {
        entries: [entry('x', { day }), entry('y', { day }), entry('z', { day: null })],
      }),
      // Nothing on Wednesdays, and an exam that day.
      source('b', { entries: [due(day)], time: { minutes: 60, weekdays: [1, 2] } }),
    ];
    const days = readDays(sources, at());
    expect(days.on(day)).toMatchObject({ minutes: 90, studied: true, free: false });
    expect(days.on(day).sheets.map((s) => s.source.id)).toEqual(['a']);
    expect(days.on(day).deadlines.map((d) => d.source.id)).toEqual(['b']);
    expect(days.fullest).toBe(90);
    // No time is set aside for the second one on its own days once its exam is there.
    const second = readDays(sources.slice(1), at());
    expect([TODAY, day, '2026-12-29'].map((d) => second.on(d).studied)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('stays free with what the learner put there, which is never too much', () => {
    const on = (entries: ShownDayEntry[]) =>
      readDays([source('a', { entries })], at(TODAY)).on(TODAY);
    expect(on([])).toMatchObject({ free: true, studied: false });
    const moved = on([entry('x'), entry('y')]);
    expect(moved).toMatchObject({ free: true, minutes: 90 });
    expect(beyondOf(moved, TODAY)).toBe(0);
    expect(roomAfter(source('a'), moved, 30)).toBe('kept_free');
    expect(readDays([source('a')], at(TODAY)).on('2026-12-23').free).toBe(false);
  });

  it('has the room that something itself has left, and no end of it without a time', () => {
    const sources = [
      source('a', { entries: [entry('x', { day })] }),
      source('b', { time: { minutes: 120, weekdays: EVERY_DAY } }),
      source('c', { entries: [entry('y', { day, minutes: 300 })], time: null }),
    ];
    const info = readDays(sources, at()).on(day);
    expect(sources.map((s) => roomAfter(s, info, 30))).toEqual([-15, 90, null]);
    const notThen = source('a', { time: { minutes: 60, weekdays: [1] } });
    expect(roomAfter(notThen, readDays([notThen], at()).on(day), 30)).toBe('day_off');
    expect(beyondOf(info, TODAY)).toBe(0);
  });

  it('has too much on it when something still has to do more than its own time', () => {
    const beyond = (sources: DaySource[]) => beyondOf(readDays(sources, at()).on(TODAY), TODAY);
    const ahead = ['x', 'y'].map((id) => entry(id, { isDone: true }));
    expect(beyond([source('a', { entries: [...ahead, entry('z')] })])).toBe(0);
    const tooMuch = { entries: [entry('x'), entry('y')] };
    expect(beyond([source('a', tooMuch), source('b')])).toBe(30);
    expect(beyond([source('a', tooMuch), source('b', tooMuch)])).toBe(60);
  });

  it('takes work from today on, up to the last day for any of it, if it can be moved', () => {
    const last = entry('a', { until: '2026-12-23' });
    const takes = ['2026-12-21', TODAY, '2026-12-23', '2026-12-24'].map((d) =>
      canGoTo([entry('b'), last], d, TODAY),
    );
    expect(takes).toEqual([false, true, true, false]);
    expect(canGoTo([entry('b'), entry('c', { canMove: false })], TODAY, TODAY)).toBe(false);
  });
});

it('goes by the next deadline, and by the last one only when all is over', () => {
  const several = { entries: [due('2027-01-08'), due('2026-12-20'), due('2026-12-24')] };
  expect(deadlineOf(source('a', several), TODAY)?.day).toBe('2026-12-24');
  const past = { entries: [due('2026-12-01'), due('2026-12-20')] };
  expect(deadlineOf(source('a', past), TODAY)).toBeNull();
  expect(deadlineOf(source('a', { ...past, isOver: true }), TODAY)?.day).toBe('2026-12-20');
});

it('puts together what belongs to the same thing, and names that when none of it has a day', () => {
  const entries = [
    entry('look back', { day: null }),
    entry('read about rivers', { group: 'Rivers', day: null }),
    entry('read about lakes', { group: 'Lakes' }),
    entry('quiz on lakes', { group: 'Lakes', day: null }),
    entry('look ahead'),
  ];
  expect(inGroups(entries).map((g) => [g.name, g.entries.length])).toEqual([
    ['Rivers', 1],
    ['Lakes', 2],
    [null, 1],
    [null, 1],
  ]);
  const without = entries.filter(({ day }) => day === null);
  expect(namesWithoutDay(source('a', { entries }), without)).toEqual([
    'Rivers',
    'quiz on lakes',
    'look back',
  ]);
});

describe('months', () => {
  it('go on and back over the year’s end, from any day', () => {
    expect(monthAfter('2026-12-31')).toBe('2027-01-01');
    expect(monthAfter('2027-01-31')).toBe('2027-02-01');
    expect(monthBefore('2027-01-31')).toBe('2026-12-01');
    expect(monthBefore('2027-03-01')).toBe('2027-02-01');
  });

  it('are gone through with the keys, in the reading direction', () => {
    // Weeks from Monday.
    const weekStart = () => '2026-12-21';
    const go = (key: string, rtl = false) => dayFrom('2026-12-24', key, { rtl, weekStart });
    expect([go('ArrowRight'), go('ArrowLeft')]).toEqual(['2026-12-25', '2026-12-23']);
    expect([go('ArrowRight', true), go('ArrowLeft', true)]).toEqual(['2026-12-23', '2026-12-25']);
    expect([go('ArrowDown'), go('ArrowUp')]).toEqual(['2026-12-31', '2026-12-17']);
    expect([go('Home'), go('End')]).toEqual(['2026-12-21', '2026-12-27']);
    expect(go('Enter')).toBeNull();
  });
});

describe('the weeks below a week or a month', () => {
  const FIRST = '2026-12-27';
  const weeks = (...days: string[]) => {
    const planned = source('a', { entries: days.map((day) => entry(day, { day })) });
    return weeksFrom(FIRST, readDays([planned], at()));
  };

  it('go on up to the last one with something on it', () => {
    const all = weeks('2027-01-06', '2027-03-06');
    expect(all.slice(0, 2)).toEqual([FIRST, '2027-01-03']);
    // Its Saturday is the last day.
    expect(all.at(-1)).toBe('2027-02-28');
    expect(weeks('2027-03-07').at(-1)).toBe('2027-03-07');
  });

  it('are a few also where nothing is planned, and never more than half a year', () => {
    expect(weeks()).toHaveLength(6);
    // All of it is before them.
    expect(weeks('2026-12-01')).toHaveLength(6);
    expect(weeks('2029-01-01')).toHaveLength(26);
  });

  it('count what is due as well', () => {
    const exam = source('b', { entries: [due('2027-02-25')] });
    expect(weeksFrom(FIRST, readDays([exam], at())).at(-1)).toBe('2027-02-21');
  });
});
