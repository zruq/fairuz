// @vitest-environment jsdom
import type { AppSettings, PluginItemDetail, Project } from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import calendarCode from '../../../../../plugins/calendar/plugin.tsx';
import { joined } from '../../plugins/added/join.tsx';
import type { DayPickerProps, Plugin } from '../../plugins/plugin.ts';
import { replacePlugins } from '../../plugins/plugins.ts';
import { notable, useDueCards } from '../../plugins/testing/deck.tsx';
import { savedPlan, STUDY_PLAN } from '../../plugins/testing/plans.tsx';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { PluginSwitches } from '../../plugins/testing/switches.tsx';
import { ProjectsHome } from './projects-home.tsx';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({}),
}));

const calendar = joined(
  { json: OUR_PLUGINS.find(({ id }) => id === 'calendar')!, icons: {} },
  calendarCode,
);

// The deck comes first in the list, and still goes below the day's work.
setUpWindow([notable, calendar, STUDY_PLAN]);

const project = (id: string, name: string): Project => ({
  id,
  name,
  purpose: '',
  starts: [],
  setupReplyId: null,
  tutorNote: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});
const PROJECTS = [project('bio', 'Biology'), project('law', 'Law')];

const plan = (projectId: string, items: [title: string, date: string][]) =>
  savedPlan(
    { id: `plan_${projectId}`, projectId, title: 'Plan' },
    {
      items: items.map(([title, date]) => ({ id: title, kind: 'read', title, minutes: 45, date })),
    },
  );
const PLANS = [
  plan('bio', [
    ['Cells', '2026-12-22'],
    ['Genes', '2026-12-23'],
  ]),
  plan('law', [['Courts', '2026-12-22']]),
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 9) });
  useDueCards.setState({}, true);
});
afterEach(() => vi.useRealTimers());

async function open(plans: PluginItemDetail[] = PLANS, more: Partial<FairuzRpcClient> = {}) {
  const page = (
    <>
      <PluginSwitches />
      <ProjectsHome />
    </>
  );
  const t = await show(
    plans.map(({ item }) => item),
    page,
    Object.fromEntries(plans.map(({ item, data }) => [item.id, data!])),
    {
      listProjects: async () => PROJECTS,
      listFreeDays: async () => [],
      ...more,
    },
  );
  /** The work of the day, and what plugins show. */
  const cards = () => [
    ...t.host.querySelectorAll<HTMLElement>('.projects-day, .projects-widgets > section'),
  ];
  const day = (date: string) => t.host.querySelector<HTMLElement>(`button[data-day="${date}"]`)!;
  return {
    ...t,
    /** What has something to show. A widget with nothing is not there: see `projects.css`. */
    parts: () =>
      cards()
        .filter((part) => !part.querySelector('.projects-widget')?.matches(':empty'))
        .map((part) => part.getAttribute('aria-label')),
    /** The work of the day that is shown. */
    work: () =>
      [...t.host.querySelectorAll('li [data-items] > .day-name:first-child')].map(
        (item) => item.textContent,
      ),
    pick: (date: string) => settle(() => day(date).click()),
    marks: () =>
      [...t.host.querySelectorAll('button[data-day]')]
        .map((button) => button.getAttribute('aria-label')!)
        .filter((label) => label.includes('min') || label.includes('hr')),
    text: () =>
      cards()
        .map((card) => card.textContent)
        .join(' '),
    point: (name: string) =>
      settle(() => {
        const row = [...t.host.querySelectorAll('.projects-item')].find((r) =>
          r.textContent!.includes(name),
        )!;
        row.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      }),
  };
}

const TODAY = 'Tuesday, December 22';

describe('the work of the day, and the widgets', () => {
  it('has the weeks below the work of the day, and then every other widget', async () => {
    useDueCards.setState({ bio: 12 });
    const t = await open();
    expect(t.parts()).toEqual([TODAY, 'Calendar', 'Decks']);
    expect(t.work()).toEqual(['Cells', 'Courts']);
  });

  it('follows the day that is picked, until the next morning', async () => {
    const t = await open();
    await t.pick('2026-12-23');
    expect(t.parts()).toEqual(['Wednesday, December 23', 'Calendar']);
    expect(t.work()).toEqual(['Genes']);

    vi.setSystemTime(new Date(2026, 11, 23, 7));
    await settle(() => document.dispatchEvent(new Event('visibilitychange')));
    await t.pick('2026-12-24');
    // “Cells” was left from yesterday and is for today, so this one comes after it.
    expect(t.work()).toEqual(['Genes']);
    vi.setSystemTime(new Date(2026, 11, 24, 7));
    await settle(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(t.parts()).toEqual(['Thursday, December 24', 'Calendar']);
    expect(t.text()).toContain('Today');
  });

  it('tells its widgets which project is pointed at', async () => {
    useDueCards.setState({ bio: 12, law: 3 });
    const t = await open();
    expect(t.marks()).toEqual([`${TODAY}, 1 hr 30 min`, 'Wednesday, December 23, 45 min']);
    expect(t.text()).toContain('15 cards to go over');
    await t.point('Law');
    expect(t.marks()).toEqual([`${TODAY}, 45 min`]);
    expect(t.text()).toContain('3 cards to go over');
    // The work stays what is to do that day.
    expect(t.work()).toEqual(['Cells', 'Courts']);
  });

  it('has the work of today alone without the calendar, whatever day was picked', async () => {
    const t = await open();
    await t.pick('2026-12-23');
    await t.press('Calendar');
    expect(t.parts()).toEqual([TODAY]);
    expect(t.work()).toEqual(['Cells', 'Courts']);
    await t.press('Calendar');
    expect(t.parts()).toContain('Calendar');
  });

  it('never shows a plugin that is off, however late the settings come', async () => {
    const { promise, resolve: answer } = Promise.withResolvers<AppSettings>();
    const t = await open(PLANS, { getSettings: () => promise });
    expect(t.host.querySelector('.projects-home')).toBeNull();
    await settle(() => answer({ ...DEFAULT_APP_SETTINGS, plugins: { calendar: false } }));
    await settle();
    expect(t.parts()).toEqual([TODAY]);
  });

  it('is there when the settings cannot be read, and stays', async () => {
    const getSettings = vi.fn(() => Promise.reject(new Error('No answer.')));
    const t = await open(PLANS, { getSettings });
    const page = t.host.querySelector('.projects-home');
    expect(t.parts()).toEqual([TODAY, 'Calendar']);
    await settle();
    expect(t.host.querySelector('.projects-home')).toBe(page);
    expect(getSettings.mock.calls.length).toBeLessThan(5);
  });

  it('is there without a plan for as long as a widget has something to show', async () => {
    const t = await open([]);
    expect(t.parts()).toEqual([]);
    await settle(() => useDueCards.setState({ bio: 12 }));
    expect(t.parts()).toEqual(['Decks']);
    await t.press('Decks');
    expect(t.parts()).toEqual([]);
    await t.press('Decks');
    expect(t.parts()).toEqual(['Decks']);
    await settle(() => useDueCards.setState({}, true));
    expect(t.parts()).toEqual([]);
  });

  it('goes on without a widget that throws', async () => {
    const words = (message: string) => ({ id: message, message });
    const broken: Plugin = {
      id: 'broken',
      name: words('Broken'),
      homeWidget: {
        View: () => {
          throw new Error('It broke.');
        },
      },
    };
    /** Works until another day is picked with it. */
    const picker: Plugin = {
      id: 'picker',
      name: words('Picker'),
      homeWidget: {
        picksDay: true,
        View: ({ day, pickDay }: DayPickerProps) => {
          if (day !== '2026-12-22') throw new Error('Not that day.');
          return (
            <button type="button" onClick={() => pickDay('2026-12-23')}>
              Next day
            </button>
          );
        },
      },
    };
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    replacePlugins([broken, picker, notable, STUDY_PLAN]);
    useDueCards.setState({ bio: 12 });
    const t = await open();
    expect(t.parts()).toEqual([TODAY, 'Picker', 'Broken', 'Decks']);
    expect(t.host.textContent).toContain('“Broken” stopped working.');
    await t.press('Next day');
    expect(t.host.textContent).toContain('“Picker” stopped working.');
    // On today, as there would be no way back to it from another day.
    expect(t.parts()).toEqual([TODAY, 'Picker', 'Broken', 'Decks']);
    expect(t.work()).toEqual(['Cells', 'Courts']);
    expect(t.button('New project')).toBeDefined();
    expect(said.mock.calls.flat().map(String).join()).toContain('It broke.');
    said.mockRestore();
  });
});
