// @vitest-environment jsdom
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import code from '../../../../plugins/calendar/plugin.tsx';
// It is loaded with the page, so that React has it at once.
import '../../../../plugins/calendar/calendar-page.tsx';
import { useCalendarLook } from '../../../../plugins/calendar/calendar-view.ts';
import { lastChange, NO_CHANGE } from '../components/days/change-days.ts';
import { joined } from './added/join.tsx';
import { fairuzNextFor } from './api/next.ts';
import { PluginPageView } from './plugin-page.tsx';
import { Plans, showPlans, STUDY_PLAN } from './testing/plans.tsx';
import { layNothingOut, setUpWindow, settle } from './testing/window.tsx';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({}),
}));

const json = OUR_PLUGINS.find(({ id }) => id === 'calendar')!;
setUpWindow([joined({ json, icons: {} }, code), STUDY_PLAN]);

const [MON, TUE, WED, THU] = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'] as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 9) });
  useCalendarLook.setState({ view: 'agenda', hidden: new Set() });
  lastChange.setState(NO_CHANGE, true);
});
afterEach(() => vi.useRealTimers());

const read = (title: string, minutes = 60) => ({ kind: 'read', title, minutes });

/** The page of the calendar, on the plans of the server. */
async function open(server: Plans) {
  layNothingOut();
  const t = await showPlans(server, <PluginPageView pluginId="calendar" />);
  // Its page is loaded when it is opened.
  await vi.waitFor(async () => {
    await settle();
    expect(t.host.querySelector('.calendar-body section')).not.toBeNull();
  });
  const day = (name: string) => t.host.querySelector(`section[aria-label="${name}"]`);
  return {
    ...t,
    /** What stands on a day, as it is read. */
    on: (name: string) => day(name)?.textContent ?? null,
    pressOn: (name: string, button: string) =>
      settle(() =>
        [...day(name)!.querySelectorAll('button')]
          .find(({ textContent }) => textContent === button)!
          .click(),
      ),
    says: () => t.host.querySelector('[role="status"]')?.textContent ?? '',
  };
}
it('says that a day is kept free also when no plan is about it, with Undo', async () => {
  const server = new Plans();
  server.add('Algebra', [read('Algebra 1')], { exam: WED });
  const t = await open(server);
  const { keepDayFree } = fairuzNextFor('calendar');
  await settle(() => void keepDayFree(THU, true));
  await settle();
  expect(t.says()).toContain('Thursday, December 24 is kept free.');
  await t.press('Undo');
  expect(server.freeDays).toEqual([]);
  expect(t.says()).toBe('');

  server.keepFree(THU);
  await settle(() => void keepDayFree(THU, false));
  await settle();
  expect(t.says()).toContain('Thursday, December 24 is no longer kept free.');
  await t.press('Dismiss');
  expect(t.says()).toBe('');
  expect(server.freeDays).toEqual([]);
});

describe('Undo of a day kept free', () => {
  const { keepDayFree } = fairuzNextFor('calendar');

  it('leaves alone a plan that changed something else before, though its exam is sooner', async () => {
    const server = new Plans();
    const work = [read('Algebra 1'), read('Algebra 2')];
    const algebra = server.add('Algebra', work, { exam: '2027-01-10' });
    server.add('History', [read('History 1')]);
    const t = await open(server);
    const itemIds = [t.of(algebra).items[1]!.id];
    await t.change(algebra, { kind: 'move', itemIds, day: '2026-12-31' });
    await t.change(algebra, { kind: 'settings', exam: '2026-12-28' });
    await settle(() => void keepDayFree('2026-12-31', true));
    await settle();
    expect(t.says()).toContain('Thursday, December 31 is kept free.');
    expect(t.says()).not.toContain('exam');
    await t.press('Undo');
    expect(server.freeDays).toEqual([]);
    expect(t.of(algebra).exam).toBe('2026-12-28');
  });

  it('is not offered for a second click, which leaves the last change as it was', async () => {
    const server = new Plans();
    server.add('Algebra', [read('Algebra 1'), read('Algebra 2')]);
    const t = await open(server);
    await settle(() => {
      void keepDayFree(TUE, true);
      void keepDayFree(TUE, true);
    });
    await settle();
    expect(t.says()).toContain('Tuesday, December 22 is kept free.');
    await t.press('Undo');
    expect(server.freeDays).toEqual([]);

    // It was free before, so there is nothing to take back.
    server.keepFree(THU);
    await settle(() => void keepDayFree(THU, true));
    await settle();
    expect(t.says()).toBe('');
  });
});

const NAMES = {
  [TUE]: 'Tuesday, December 22',
  [WED]: 'Wednesday, December 23',
  [THU]: 'Thursday, December 24',
};

describe('a day kept free', () => {
  it('says so with what the learner put there, and is used again for every plan', async () => {
    const server = new Plans();
    const [algebra, history] = ['Algebra', 'History'].map((name) =>
      server.add(name, [read(`${name} 1`), read(`${name} 2`)]),
    );
    server.keepFree(TUE);
    const t = await open(server);
    const itemIds = [t.of(algebra!).items[1]!.id];
    await t.change(algebra!, { kind: 'move', itemIds, day: TUE });
    expect(t.on(NAMES[TUE])).toMatch(/Algebra 2.*Kept free.*Use this day/);
    expect(t.on(NAMES[WED])).toMatch(/History 2/);
    expect(t.on(NAMES[WED])).not.toContain('Kept free');

    await t.pressOn(NAMES[TUE], 'Use this day');
    expect(server.freeDays).toEqual([]);
    expect(t.days(history!)).toEqual({ 'History 1': MON, 'History 2': TUE });
    expect(t.on(NAMES[TUE])).toMatch(/Algebra 2.*History 2/);
    expect(t.on(NAMES[TUE])).not.toContain('Kept free');
    expect(t.says()).toContain('Tuesday, December 22 is no longer kept free.');

    await t.press('Undo');
    expect(server.freeDays).toEqual([TUE]);
    expect(t.days(history!)).toEqual({ 'History 1': MON, 'History 2': WED });
    expect(t.on(NAMES[TUE])).toContain('Kept free');
    expect(t.says()).toBe('');
  });
});
