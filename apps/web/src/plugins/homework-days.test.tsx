// @vitest-environment jsdom
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { dayOf, PluginJsonSchema } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useCalendarLook } from '../../../../plugins/calendar/calendar-view.ts';
// It is loaded with the page, so that React has it at once.
import '../../../../plugins/calendar/calendar-page.tsx';
import calendarCode from '../../../../plugins/calendar/plugin.tsx';
import { lastChange, NO_CHANGE } from '../components/days/change-days.ts';
import { useDaySources } from '../components/days/use-day-sources.ts';
import { ProjectsHome } from '../components/projects/projects-home.tsx';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { itemsOfPluginChanged } from '../state/plugin-items.ts';
import { queryKeys } from '../state/query-keys.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { joined, mismatchOf } from './added/join.tsx';
import type { ItemData, ItemKind } from './plugin.ts';
import { PluginPageView } from './plugin-page.tsx';
import type { Homework, Task } from './testing/homework/homework.ts';
import homeworkJson from './testing/homework/plugin.json' with { type: 'json' };
import homeworkCode from './testing/homework/plugin.tsx';
import { Plans, showPlans, STUDY_PLAN } from './testing/plans.tsx';
import { PluginSwitches } from './testing/switches.tsx';
import { deckItem, layNothingOut, setUpWindow, settle } from './testing/window.tsx';

/**
 * Days with more than study plans: two plans, and a list of homework that a plugin has. The
 * plans and the items are those of the server.
 */

const navigate = vi.hoisted(() => vi.fn(async (_to: unknown) => undefined));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useRouter: () => ({ state: { location: { search: {} } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({}),
}));

const json = PluginJsonSchema.parse(homeworkJson);
const calendar = joined(
  { json: OUR_PLUGINS.find(({ id }) => id === 'calendar')!, icons: {} },
  calendarCode,
);
const homework = joined({ json, icons: {} }, homeworkCode);
const list = homework.items!.list as ItemKind;
const itsOwn = { ...list.next! };

setUpWindow([calendar, homework, STUDY_PLAN]);

const [MON, TUE, WED, THU, FRI] = [
  '2026-12-21',
  '2026-12-22',
  '2026-12-23',
  '2026-12-24',
  '2026-12-25',
] as const;
const DAY: Record<string, string> = {
  [MON]: 'Monday, December 21',
  [TUE]: 'Tuesday, December 22',
  [WED]: 'Wednesday, December 23',
  [THU]: 'Thursday, December 24',
  [FRI]: 'Friday, December 25',
};

/** What a day is called on the page now. */
const nameOf = (day: string) => (day === dayOf(new Date()) ? 'Today' : DAY[day]);

const goTo = (date: Date) =>
  settle(() => {
    vi.setSystemTime(date);
    document.dispatchEvent(new Event('visibilitychange'));
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 9) });
  useCalendarLook.setState({ view: 'agenda', hidden: new Set() });
  lastChange.setState(NO_CHANGE, true);
  workbenchStore.getState().setGlobalError(null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const name of Object.keys(list.next!)) delete list.next![name as keyof typeof itsOwn];
  Object.assign(list.next!, itsOwn);
});

const LIST = 'pi_homework0001';
const OTHER = 'pi_homework0002';
const task = (title: string, more: Partial<Task> = {}): Task => ({
  id: title,
  title,
  minutes: 30,
  due: null,
  on: null,
  doneOn: null,
  ...more,
});
const read = (title: string) => ({ kind: 'read', title, minutes: 60 });

/** Two plans, and homework in the project of the first. */
async function open(
  tasks: Task[],
  {
    page = <PluginPageView pluginId="calendar" />,
    more = {} as Partial<FairuzRpcClient>,
    /** In a second list, of the other project. */
    others = null as Task[] | null,
    /** The first list again under these names, in the same project. */
    copies = [] as string[],
  } = {},
) {
  layNothingOut();
  const server = new Plans();
  const algebra = server.add('Algebra', [read('Groups'), read('Rings')]);
  const history = server.add('History', [read('Rome')]);
  const kind = { pluginId: 'homework', kind: 'list' };
  const lists = [deckItem({ ...kind, id: LIST, projectId: algebra.projectId, title: 'Sheets' })];
  const data = { [LIST]: JSON.stringify({ tasks }) };
  if (others) {
    const { projectId } = history;
    lists.push(deckItem({ ...kind, id: OTHER, projectId, title: 'Essays' }));
    Object.assign(data, { [OTHER]: JSON.stringify({ tasks: others }) });
  }
  for (const [i, title] of copies.entries()) {
    const id = `pi_homework001${i}`;
    lists.push(deckItem({ ...kind, id, projectId: algebra.projectId, title }));
    Object.assign(data, { [id]: data[LIST] });
  }
  const t = await showPlans(
    server,
    <>
      <PluginSwitches />
      {page}
    </>,
    { items: lists, data, more },
  );
  await settle();
  const day = (date: string) =>
    [...t.host.querySelectorAll<HTMLElement>('section')].find(
      (s) => s.getAttribute('aria-label') === nameOf(date),
    );
  return {
    ...t,
    server,
    algebra,
    history,
    on: (date: string) => day(date)?.textContent ?? null,
    /** What can be done with a whole day. */
    openDay: async (date: string) => {
      await settle(() => day(date)!.querySelector<HTMLElement>('button[data-day]')!.click());
      await settle();
    },
    tasks: () => (JSON.parse(t.data.get(LIST)!) as Homework).tasks,
    /** What is in it was changed somewhere else, such as by the tutor. */
    changeData: (change: (data: Homework) => Homework) =>
      settle(() => {
        t.data.set(LIST, JSON.stringify(change(JSON.parse(t.data.get(LIST)!) as Homework)));
        itemsOfPluginChanged(t.cache, 'homework');
      }),
    undo: () =>
      [...t.host.querySelectorAll<HTMLElement>('[role="status"] button')].find(
        ({ textContent }) => textContent === 'Undo',
      ),
    says: () => t.host.querySelector('[role="status"]')?.textContent ?? '',
    error: () => workbenchStore.getState().globalError,
    change: async (change: Parameters<typeof changeFromCalendar>[1]) => {
      const done = changeFromCalendar(LIST, change);
      const failed = await done.then(
        () => null,
        (err: unknown) => err,
      );
      await settle();
      return failed;
    },
  };
}
const { fairuzNextFor } = await import('./api/next.ts');
const { changeDays: changeFromCalendar } = fairuzNextFor('calendar');

it('is a plugin like any other, and none that comes with Fairuz', () => {
  expect(mismatchOf(json, homeworkCode)).toBeNull();
  expect(OUR_PLUGINS.map(({ id }) => id)).not.toContain('homework');
});

it('is told what is wrong with days before anything runs', () => {
  const problem = (next: object) =>
    mismatchOf(json, { items: { list: { ...homeworkCode.items!.list, next } } });
  expect(problem({ days: 'Friday' })).toContain('`days` of The item “list” has to be a function.');
  expect(problem({ days: () => [], DayView: 'x' })).toContain('has to be a component');
  expect(problem({ changeDay: () => ({}) })).toContain('there is nothing to change');
  expect(problem({ DayView: () => null })).toContain('there is nothing to draw');
  expect(problem({ Look: 'x' })).toContain('has to be a component');
});

describe('homework among study plans', () => {
  it('is on its days in the calendar, with when it is due, beside the work of plans', async () => {
    const t = await open([
      task('Sheet 4', { due: THU }),
      task('Essay', { on: TUE }),
      task('Sheet 3', { due: MON, doneOn: MON }),
    ]);
    // In the project of a plan, so each is called by its own name too, and they are together.
    expect(t.on(MON)?.replaceAll(/[\u2068\u2069]/g, '')).toMatch(
      /Groups.*Algebra · Algebra.*Sheet 3.*Algebra · Sheets.*Rome.*History/,
    );
    expect(t.on(TUE)).toMatch(/Rings.*Essay/);
    expect(t.on(WED)).toContain('Sheet 4');
    // What was handed in is not due any more.
    expect(t.on(THU)).toMatch(/Due: Sheet 4/);
    expect(t.host.textContent).not.toContain('Due: Sheet 3');
  });

  it('is in today’s work, and is ticked there and taken back', async () => {
    const t = await open([task('Essay')], { page: <ProjectsHome /> });
    const box = () => t.host.querySelector<HTMLInputElement>('input[aria-label="Done: Essay"]')!;
    expect(box().checked).toBe(false);
    await settle(() => box().click());
    await settle();
    expect(t.tasks()[0]?.doneOn).toBe(MON);
    expect(box().checked).toBe(true);
    // Nothing is said about a tick, and nothing else changed.
    expect(t.says()).toBe('');
    expect(t.days(t.algebra)).toEqual({ Groups: MON, Rings: TUE });
    await settle(() => box().click());
    await settle();
    expect(t.tasks()[0]?.doneOn).toBeNull();
    expect(box().checked).toBe(false);
  });

  it('goes to another day as the plugin says, with one Undo', async () => {
    const t = await open([task('Sheet 4', { due: FRI }), task('Essay', { on: TUE })]);
    // What it is due goes with a tick, and comes back by hand.
    expect(await t.change({ kind: 'tick', id: 'Sheet 4', isDone: true })).toBeNull();
    expect(t.says()).toBe('');
    expect(await t.change({ kind: 'tick', id: 'Sheet 4', isDone: false })).toBeNull();
    expect(await t.change({ kind: 'move', ids: ['Sheet 4'], day: TUE })).toBeNull();
    expect(t.tasks().map(({ on }) => on)).toEqual([TUE, TUE]);
    expect(t.on(TUE)).toMatch(/Sheet 4.*Essay/);
    expect(t.says()).toMatch(/Sheet 4.* is now on Tuesday, December 22\./);
    await t.press('Undo');
    expect(t.tasks()[0]?.on).toBeNull();
    expect(t.on(THU)).toContain('Sheet 4');
    expect(t.says()).toBe('');
  });

  it('refuses what can’t be, changes nothing then, and says so', async () => {
    const t = await open([task('Sheet 4', { due: THU }), task('Essay', { doneOn: MON })]);
    const before = t.data.get(LIST);
    for (const change of [
      { kind: 'move', ids: ['Sheet 4'], day: FRI },
      { kind: 'move', ids: ['Sheet 4'], day: '2026-12-20' },
      { kind: 'move', ids: ['Sheet 4', 'gone'], day: TUE },
      { kind: 'move', ids: ['Essay'], day: TUE },
      { kind: 'move', ids: ['due Sheet 4'], day: TUE },
      { kind: 'move', ids: [], day: TUE },
      { kind: 'tick', id: 'gone', isDone: true },
    ] as const) {
      workbenchStore.getState().setGlobalError(null);
      expect(await t.change(change)).toBeInstanceOf(Error);
      expect(t.error()).toContain('This could not be changed');
    }
    expect(t.data.get(LIST)).toBe(before);
    expect(t.updates).toEqual([]);
  });

  it('can’t be taken back once somebody changed it since, and keeps that', async () => {
    const t = await open([task('Essay')]);
    await t.change({ kind: 'move', ids: ['Essay'], day: WED });
    expect(t.undo()).toBeDefined();
    await t.changeData(({ tasks }) => ({ tasks: [...tasks, task('From the tutor')] }));
    await vi.waitFor(() => expect(t.undo()).toBeUndefined());
    // The next change is made of what is there now.
    await t.change({ kind: 'tick', id: 'Essay', isDone: true });
    expect(t.tasks()).toMatchObject([
      { title: 'Essay', on: WED, doneOn: MON },
      { title: 'From the tutor' },
    ]);
  });

  it('has one Undo with the plans: the last thing that was moved', async () => {
    const t = await open([task('Essay')]);
    await t.change({ kind: 'move', ids: ['Essay'], day: WED });
    const ids = [t.of(t.history).items[0]!.id];
    await settle(() => void changeFromCalendar(t.history.id, { kind: 'move', ids, day: THU }));
    await settle();
    expect(t.says()).toContain('Rome');
    expect(t.says()).not.toContain('Essay');
    await t.press('Undo');
    expect(t.days(t.history)).toEqual({ Rome: MON });
    expect(t.tasks()[0]?.on).toBe(WED);
    expect(t.says()).toBe('');
  });

  it('is not mixed up with a list that uses the same ids', async () => {
    const both = (what: string) =>
      // A space in an id is no trouble.
      ['A', 'B'].map((name, i) => ({ ...task(`${what} ${name}`), id: `no. ${i + 1}` }));
    const t = await open(both('Sheet'), { others: both('Essay') });
    expect(t.on(MON)).toMatch(/Sheet A.*Sheet B.*Essay A.*Essay B/);
    const times = (title: string) => t.on(MON)!.split(title).length - 1;
    await t.change({ kind: 'move', ids: ['no. 1'], day: TUE });
    expect(['Sheet A', 'Sheet B', 'Essay A', 'Essay B'].map(times)).toEqual([0, 1, 1, 1]);
    // With the keyboard, the focus goes along.
    const work = (title: string) =>
      [...t.host.querySelectorAll<HTMLElement>('button[data-items]')].find(
        ({ textContent }) => textContent === title,
      )!;
    work('Essay A').focus();
    vi.spyOn(work('Essay A'), 'matches').mockReturnValue(true);
    await settle(() => void changeFromCalendar(OTHER, { kind: 'move', ids: ['no. 1'], day: WED }));
    await settle();
    expect(['Sheet B', 'Essay A', 'Essay B'].map(times)).toEqual([1, 0, 1]);
    expect(t.on(WED)).toContain('Essay A');
    await vi.waitFor(() => {
      const { items, source } = (document.activeElement as HTMLElement).dataset;
      expect([source, items]).toEqual([OTHER, 'no. 1']);
    });
  });

  it('has a line for each thing in a month, where plans have one for a topic', async () => {
    useCalendarLook.setState({ view: 'month' });
    const t = await open([task('Sheet 4', { on: WED }), task('Essay', { on: WED })]);
    const lines = [...t.host.querySelectorAll('.calendar-body button[data-items]')];
    expect(lines.map(({ textContent }) => textContent)).toEqual(
      expect.arrayContaining(['Sheet 4', 'Essay']),
    );
  });

  it('is changed as well while nothing on screen shows days', async () => {
    const t = await open([task('Sheet 4', { due: THU }), task('Essay')], { page: <></> });
    t.server.keepFree(WED);
    const seen: unknown[] = [];
    list.next!.changeDay = (data, change, now) => {
      seen.push(now.freeDays);
      return itsOwn.changeDay!(data, change, now);
    };
    expect(await t.change({ kind: 'tick', id: 'Essay', isDone: true })).toBeNull();
    expect(t.tasks()[1]?.doneOn).toBe(MON);
    expect(seen).toEqual([[WED]]);
    const { id } = t.of(t.history).items[0]!;
    await settle(
      () => void changeFromCalendar(t.history.id, { kind: 'move', ids: [id], day: THU }),
    );
    await settle();
    expect(t.days(t.history)).toEqual({ Rome: THU });
    expect(t.error()).toBeNull();
    const gone = changeFromCalendar('pi_gone', { kind: 'tick', id: 'Essay', isDone: true });
    await expect(gone).rejects.toThrow('This could not be changed');
    expect(t.error()).toContain('This could not be changed');
  });

  it('goes back once when Undo is pressed twice', async () => {
    const t = await open([task('Essay')]);
    await t.change({ kind: 'move', ids: ['Essay'], day: WED });
    const undo = t.undo()!;
    await settle(() => {
      undo.click();
      undo.click();
    });
    await settle();
    expect(t.tasks()[0]?.on).toBeNull();
    expect(t.error()).toBeNull();
    // The move and the way back, each without its picture.
    expect(t.updates.filter(({ data }) => data)).toHaveLength(2);
  });

  it('is asked for its days once for what changed, however much of it is on screen', async () => {
    const tasks = Array.from({ length: 20 }, (_, i) => task(`Sheet ${i}`));
    const shown: unknown[] = [];
    const Shows = ({ at }: { at: number }) => {
      shown[at] = useDaySources().sources;
      return null;
    };
    const page = (
      <>
        <PluginPageView pluginId="calendar" />
        <Shows at={0} />
        <Shows at={1} />
      </>
    );
    const t = await open(tasks, { page });
    const days = vi.fn(list.next!.days!);
    list.next!.days = days;
    await t.change({ kind: 'tick', id: 'Sheet 3', isDone: true });
    expect(t.tasks()[3]?.doneOn).toBe(MON);
    // Before and after the change that is saved, and then for all who show it.
    expect(days.mock.calls.length).toBeLessThanOrEqual(3);
    // And everything is put together once for all of them.
    expect(shown[0]).toHaveLength(3);
    expect(shown[0]).toBe(shown[1]);
  });

  it('can go to another day when it is overdue', async () => {
    const t = await open([task('Sheet 4', { due: MON })]);
    await goTo(new Date(2026, 11, 23, 9));
    expect(t.on(WED)).toContain('Sheet 4');
    expect(await t.change({ kind: 'move', ids: ['Sheet 4'], day: THU })).toBeNull();
    expect(t.on(THU)).toContain('Sheet 4');
  });

  it('is still to do the next morning, and stays ticked', async () => {
    const t = await open([task('Essay', { on: MON }), task('Sheet 4', { on: MON })]);
    await t.change({ kind: 'tick', id: 'Sheet 4', isDone: true });
    const saved = t.data.get(LIST);
    await goTo(new Date(2026, 11, 22, 0, 1));
    expect(t.on(TUE)).toContain('Essay');
    expect(t.on(TUE)).not.toContain('Sheet 4');
    // Nobody changed anything for that.
    expect(t.data.get(LIST)).toBe(saved);
    // It is ticked off on the day it is, and there it stays.
    await t.change({ kind: 'tick', id: 'Essay', isDone: true });
    expect(t.tasks().map(({ doneOn }) => doneOn)).toEqual([TUE, MON]);
  });

  it('stays off a day that is kept free, which goes back with it', async () => {
    const t = await open([task('Sheet 4', { due: THU })]);
    expect(t.on(WED)).toContain('Sheet 4');
    await t.openDay(WED);
    await t.press('Keep this day free');
    expect(t.server.freeDays).toEqual([WED]);
    expect(t.on(TUE)).toContain('Sheet 4');
    expect(t.on(WED)).toMatch(/Kept free/);
    // Plans moved nothing for it, and say it all the same.
    expect(t.says()).toContain('Wednesday, December 23 is kept free.');
    // The popup of the day is still open.
    await settle(() => t.undo()!.click());
    await settle();
    expect(t.server.freeDays).toEqual([]);
    expect(t.on(WED)).toContain('Sheet 4');
  });

  it('is gone while its plugin is off, and right at once after some days', async () => {
    const t = await open([task('Essay', { on: MON }), task('Sheet 4', { doneOn: MON })]);
    await t.change({ kind: 'move', ids: ['Essay'], day: TUE });
    const saved = t.data.get(LIST);
    await t.press('Homework');
    await settle();
    // Not even by a call, which it can't have heard from anybody.
    const tick = { kind: 'tick', id: 'Essay', isDone: true } as const;
    expect(await t.change(tick)).toBeInstanceOf(Error);
    expect(t.error()).toContain('This could not be changed');
    expect(t.data.get(LIST)).toBe(saved);
    expect(t.host.textContent).not.toContain('Essay');
    // The plan is alone in its project now, and there is nothing to take back.
    expect(t.host.textContent).not.toContain('Algebra · ');
    expect(t.undo()).toBeUndefined();
    expect(t.on(MON)).toContain('Groups');

    await goTo(new Date(2026, 11, 24, 9));
    await t.press('Homework');
    await settle();
    expect(t.on(THU)).toContain('Essay');
    expect(t.data.get(LIST)).toBe(saved);
  });
});

describe('a plugin that fails with days', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));

  it('takes only its own entries with it, and both places say so', async () => {
    list.next!.days = () => {
      throw new Error('a mistake of the plugin');
    };
    const page = (
      <>
        <PluginPageView pluginId="calendar" />
        <ProjectsHome />
      </>
    );
    const t = await open([task('Essay')], { page });
    expect(t.host.textContent).not.toContain('Essay');
    expect(t.on(MON)).toContain('Groups');
    expect(t.host.querySelector('.calendar-side')?.textContent).toContain('Could not be read');
    expect(t.host.querySelector('.projects-day')?.textContent).toMatch(
      /The days of “.*Sheets.*” could not be read\./,
    );
  });

  it('changes nothing when its change throws or gives no data, and the rest goes on', async () => {
    const t = await open([task('Essay')]);
    const before = t.data.get(LIST);
    for (const changeDay of [
      () => {
        throw new Error('not today');
      },
      () => undefined as unknown as ItemData,
      async () => ({}),
    ]) {
      list.next!.changeDay = changeDay as never;
      expect(await t.change({ kind: 'move', ids: ['Essay'], day: TUE })).toBeInstanceOf(Error);
      expect(t.error()).toContain('This could not be changed');
    }
    expect(t.data.get(LIST)).toBe(before);
    expect(t.says()).toBe('');
    const ids = [t.of(t.history).items[0]!.id];
    await settle(() => void changeFromCalendar(t.history.id, { kind: 'move', ids, day: THU }));
    expect(t.days(t.history)).toEqual({ Rome: THU });
  });

  it('never puts what it can’t read itself over what they have', async () => {
    const t = await open([task('Essay'), task('Sheet 4')]);
    const before = t.data.get(LIST);
    const move = { kind: 'move', ids: ['Essay'], day: TUE } as const;
    const tick = { kind: 'tick', id: 'Essay', isDone: true } as const;
    const wrong = [
      [move, { oops: true }],
      [tick, { oops: true }],
      // Nothing is left of what was moved, or it is on no day that there is.
      [move, { tasks: [] }],
      [move, { tasks: [{ ...task('Essay'), on: 'Tuesday' }, task('Sheet 4')] }],
    ] as const;
    for (const [change, after] of wrong) {
      list.next!.changeDay = () => after;
      workbenchStore.getState().setGlobalError(null);
      expect(await t.change(change)).toBeInstanceOf(Error);
      expect(t.error()).toContain('This could not be changed');
      expect(t.says()).toBe('');
    }
    expect(t.data.get(LIST)).toBe(before);
    expect(t.updates).toEqual([]);
    expect(t.on(MON)).toMatch(/Essay.*Sheet 4/);
  });

  it('that has no more to show of what is done has an Undo for a tick', async () => {
    list.next!.days = (data, now) => {
      const { entries } = itsOwn.days!(data, now);
      return { entries: entries.filter(({ isDone }) => !isDone) };
    };
    const t = await open([task('Essay')]);
    expect(await t.change({ kind: 'tick', id: 'Essay', isDone: true })).toBeNull();
    expect(t.tasks()[0]?.doneOn).toBe(MON);
    expect(t.on(MON)).not.toContain('Essay');
    expect(t.says()).toMatch(/“.*Essay.*” is done\./);
    await t.press('Undo');
    expect(t.tasks()[0]?.doneOn).toBeNull();
    expect(t.on(MON)).toContain('Essay');
    expect(t.says()).toBe('');
  });

  it('that empties its list with a tick, and sees nothing wrong with that, can be undone', async () => {
    list.next!.days = (data, now) =>
      itsOwn.days!({ tasks: (data as Partial<Homework>).tasks ?? [] }, now);
    list.next!.changeDay = () => ({ oops: true });
    const t = await open([task('Essay'), task('Sheet 4')]);
    const before = t.data.get(LIST);
    expect(await t.change({ kind: 'tick', id: 'Essay', isDone: true })).toBeNull();
    expect(t.data.get(LIST)).toBe('{"oops":true}');
    await t.press('Undo');
    expect(t.data.get(LIST)).toBe(before);
    expect(t.on(MON)).toMatch(/Essay.*Sheet 4/);
  });

  it('gets data and days of its own, so that it can’t change what the app has', async () => {
    const seen: unknown[] = [];
    list.next!.days = (data, now) => {
      seen.push(now);
      (data as { tasks: unknown[] }).tasks.length = 0;
      (now.freeDays as string[]).push(TUE);
      return { entries: [] };
    };
    const t = await open([task('Essay')]);
    expect(seen.length).toBeGreaterThan(0);
    expect(t.tasks()).toHaveLength(1);
    expect(t.cache.getQueryData(queryKeys.freeDays)).toEqual([]);
  });

  it('can only be looked at without a function for changes', async () => {
    delete list.next!.changeDay;
    const t = await open([task('Essay')], { page: <ProjectsHome /> });
    expect(t.host.textContent).toContain('Essay');
    expect(t.host.querySelector('input[aria-label="Done: Essay"]')).toBeNull();
    expect(await t.change({ kind: 'tick', id: 'Essay', isDone: true })).toBeInstanceOf(Error);
  });
});

describe('days that come with a list the tutor wrote', () => {
  /** What the tutor sends, all of it each time. */
  const write = (freeDays: string[], title = 'Chemistry') => ({
    title,
    tasks: [{ title: 'Report', minutes: 30 }],
    freeDays,
  });

  it('are free in every project, and go when it is written without them', async () => {
    const t = await open([task('Essay')]);
    const tutor = async (input: object) => {
      const callId = t.useTool('homework_write', input);
      await vi.waitFor(() => expect(t.answers.get(callId)).toMatchObject({ ok: true }));
      await settle();
    };
    await tutor(write([MON, WED]));
    expect(t.server.freeDays).toEqual([MON, WED]);
    // The work of plans goes around them, and nobody saved anything for it.
    expect(t.days(t.algebra)).toEqual({ Groups: TUE, Rings: THU });
    expect(t.on(WED)).toContain('Kept free');
    // It is the list's to say.
    expect(t.says()).toBe('');

    await tutor(write([WED]));
    expect(t.server.freeDays).toEqual([WED]);
    expect(t.days(t.algebra)).toEqual({ Groups: MON, Rings: TUE });
    // On the day after, one that has passed can still be named.
    vi.setSystemTime(new Date(2026, 11, 22, 9));
    await tutor(write([MON, WED, THU]));
    expect(t.server.freeDays).toEqual([WED, THU]);
    await tutor(write([]));
    expect(t.server.freeDays).toEqual([]);
  });

  it('stay once the learner or another list wants them as well', async () => {
    const t = await open([task('Essay')]);
    const { keepDayFree } = fairuzNextFor('calendar');
    const tutor = async (input: object) => {
      const callId = t.useTool('homework_write', input);
      await vi.waitFor(() => expect(t.answers.get(callId)).toMatchObject({ ok: true }));
      await settle();
    };
    await tutor(write([TUE, WED, THU]));
    await settle(() => void keepDayFree(TUE, false));
    await settle(() => void keepDayFree(TUE, true));
    await tutor(write([WED], 'Biology'));
    await tutor(write([]));
    expect(t.server.freeDays).toEqual([TUE, WED]);
    // What they do themselves is for good, whoever wanted the day free.
    await settle(() => void keepDayFree([TUE, WED], false));
    await settle();
    expect(t.server.freeDays).toEqual([]);
    expect(t.says()).toContain('Tuesday, December 22 is no longer kept free.');
    expect(t.says()).toContain('Wednesday, December 23 is no longer kept free.');
    await t.press('Undo');
    expect(t.server.freeDays).toEqual([TUE, WED]);
  });
});

describe('a list of homework in the places of the app', () => {
  /** The projects, the one that was open last first: how they stand with each, and what is due next. */
  const projects = (host: HTMLElement) =>
    [...host.querySelectorAll('.projects-last, .projects-item:has(.projects-item-state)')].map(
      (one) =>
        ['.projects-standing', '.projects-due'].map((words) =>
          [...one.querySelectorAll(words)].map(({ textContent }) => textContent),
        ),
    );
  const marks = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLElement>('.projects-item .ov-marks i')].map(
      ({ dataset, style }) => [dataset.fill, style.flexGrow],
    );

  it('says on Projects Home how it stands, beside the plans', async () => {
    const tasks = [
      task('Sheet 2', { due: THU }),
      task('Sheet 1', { doneOn: MON }),
      task('Sheet 3', { due: '2027-01-08' }),
    ];
    const t = await open(tasks, { page: <ProjectsHome /> });
    // The plans have topics, and these have none.
    expect(projects(t.host)).toEqual([
      [[], []],
      [['Homework2 to do'], [expect.stringMatching(/Due: Sheet 2.* in 3 days/)]],
    ]);
    // What stands well comes first, and the tip says what is which.
    expect(marks(t.host)).toEqual([
      ['full', ''],
      ['none', ''],
      ['none', ''],
    ]);
    const tip = t.host.querySelector<HTMLElement>('.projects-standing')!.title;
    expect(tip.split('\n')).toEqual(['Sheets', '2 to do', 'Sheet 2', 'Sheet 1', 'Sheet 3']);
  });

  it('says of several what is which, each with marks that stay on one line', async () => {
    const tasks = Array.from({ length: 100 }, (_, i) =>
      task(`Task ${i}`, i < 30 ? { doneOn: MON } : {}),
    );
    const copies = ['Term 2', 'Term 3', 'Term 4', 'Term 5'];
    const t = await open(tasks, { page: <ProjectsHome />, copies });
    expect(projects(t.host).at(-1)![0]).toEqual([
      'Sheets70 to do',
      'Term 270 to do',
      'Term 370 to do',
      '2 more',
    ]);
    // Of so many, only how much of each there is can be seen.
    expect(marks(t.host).slice(0, 2)).toEqual([
      ['full', '30'],
      ['none', '70'],
    ]);
    expect(marks(t.host)).toHaveLength(3 * 2);
  });

  it('needs a word for what it is about', async () => {
    const said = vi.spyOn(console, 'error').mockReturnValue(undefined);
    list.next!.standing = () => ({ of: ' ', text: '2 to do' });
    const t = await open([task('Sheet 2')], { page: <ProjectsHome /> });
    expect(projects(t.host).at(-1)).toEqual([[], []]);
    expect(said.mock.calls.flat().map(String).join('\n')).toContain('standing: it has a text');
  });

  it('has nothing there when its plugin fails or is off, and takes nothing else along', async () => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    list.next!.standing = () => {
      throw new Error('no');
    };
    const t = await open([task('Sheet 2', { due: THU })], { page: <ProjectsHome /> });
    // Its deadline is from its days, which still work.
    expect(projects(t.host).at(-1)).toEqual([[], [expect.stringContaining('Due: Sheet 2')]]);
    await t.press('Homework');
    expect(projects(t.host).at(-1)).toEqual([[], []]);
  });
});
