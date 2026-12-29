// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { PlanSchema } from '../../../../plugins/study-plan/plan.ts';
import { i18n } from '../i18n/i18n.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import {
  emptyProjectTabs,
  focusedTab,
  getProjectTabs,
  openTab,
  useWorkbenchTabs,
} from '../state/workbench-tabs.ts';
import { followLostWork } from './api/saving.ts';
import { ItemStage } from './items/item-stage.tsx';
import { Plans, showPlans, STUDY_PLAN } from './testing/plans.tsx';
import { layNothingOut, setUpWindow, settle } from './testing/window.tsx';

/** The page of a study plan, on what the server has. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ state: { location: { search: {} } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

setUpWindow([STUDY_PLAN]);
beforeEach(() => {
  layNothingOut();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 9) });
});
afterEach(() => void vi.useRealTimers());

const [MON, TUE, WED, FRI] = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25'] as const;
const read = (title: string, minutes = 60) => ({ kind: 'read', title, minutes });
const page = ({ id }: { id: string }) => <ItemStage itemId={id} onClose={() => undefined} />;

describe('days kept free', () => {
  it('are used again for every plan from the page of one, and Undo there is for all', async () => {
    const plans = new Plans();
    const [algebra, history] = ['Algebra', 'History'].map((title) =>
      plans.add(title, [read('One'), read('Two')]),
    ) as [ReturnType<Plans['add']>, ReturnType<Plans['add']>];
    plans.keepFree(TUE);
    plans.keepFree(FRI);
    const t = await showPlans(plans, page(algebra));
    const itemIds = [t.of(algebra).items[1]!.id];
    await t.change(algebra, { kind: 'move', itemIds, day: TUE });
    const on = (day: string) => t.host.querySelector(`[data-day="${day}"]`);
    // With work on it that they put there, and with none.
    expect(on(TUE)?.textContent).toMatch(/Two.*Kept free.*Use this day/);
    expect(on(FRI)?.textContent).toMatch(/Kept free.*Use this day/);

    const use = [...on(TUE)!.querySelectorAll('button')].find(
      ({ textContent }) => textContent === 'Use this day',
    )!;
    await settle(() => use.click());
    await settle();
    expect(plans.freeDays).toEqual([FRI]);
    expect(t.days(history).Two).toBe(TUE);
    expect(on(TUE)?.textContent).not.toContain('Kept free');

    await t.press('Undo');
    await settle();
    expect(plans.freeDays).toEqual([TUE, FRI]);
    expect(t.days(history).Two).toBe(WED);
    expect(on(TUE)?.textContent).toMatch(/Two.*Kept free/);
  });

  it('are not spoken of any more once they have passed', async () => {
    const plans = new Plans();
    const algebra = plans.add('Algebra', [read('One'), read('Two')]);
    plans.keepFree(TUE);
    plans.keepFree(FRI);
    const t = await showPlans(plans, null);
    const itemId = t.of(algebra).items[0]!.id;
    await t.change(algebra, { kind: 'done', itemId, done: true });
    vi.setSystemTime(new Date(2026, 11, 23, 9));
    await t.render(page(algebra));
    await settle();
    expect(t.host.textContent).toContain('Two');
    // “Tuesday is kept free” would be of no use on Wednesday, nor could Undo do anything about it.
    expect(t.host.querySelector('.study-plan [role="status"]')?.textContent).toBe('');
    expect(plans.freeDays).toEqual([TUE, FRI]);
  });
});

it('is not shown before it is known what they work on in it', async () => {
  const plans = new Plans();
  const algebra = plans.add('Algebra', [read('One', 30), read('Two', 30)]);
  const places = Promise.withResolvers<void>();
  const { listWorkPlaces } = plans.calls;
  const more = { listWorkPlaces: async () => (await places.promise, listWorkPlaces()) };
  const t = await showPlans(plans, page(algebra), { more });
  // One that is being done once more would be offered to be done again.
  expect(t.host.querySelector('.study-plan')).toBeNull();
  await settle(() => places.resolve());
  await settle();
  expect(t.host.querySelector('.study-plan')?.textContent).toContain('One');
});

it('has a part that is done open for doing it again, and not while they do that', async () => {
  const plans = new Plans();
  const algebra = plans.add('Algebra', [read('One', 30), read('Two', 30)]);
  const t = await showPlans(plans, page(algebra));
  const [one] = t.of(algebra).items;
  const done = { kind: 'done', itemId: one!.id, done: true } as const;
  await t.begin(algebra, one!.id);
  await t.change(algebra, done);
  await t.begin(algebra, one!.id, { again: true });
  await t.render(page(algebra));
  await settle();
  const text = () => t.host.querySelector('.study-plan')!.textContent;
  expect(text()).toContain('Continue');
  expect(text()).not.toContain('Do it again');
});

it('opens also when days and places can’t be read, and asks for them once', async () => {
  const plans = new Plans();
  const algebra = plans.add('Algebra', [read('One')]);
  const listFreeDays = vi.fn(() => Promise.reject(new Error('unreadable')));
  const listWorkPlaces = vi.fn(() => Promise.reject(new Error('unreadable')));
  const t = await showPlans(plans, page(algebra), { more: { listFreeDays, listWorkPlaces } });
  await settle();
  expect(t.host.textContent).toContain('One');
  expect([listFreeDays, listWorkPlaces].map((call) => call.mock.calls.length)).toEqual([1, 1]);
});

it('asks whether the rest moves up once they are ahead, and only once', async () => {
  const plans = new Plans();
  const titles = ['One', 'Two', 'Three'];
  const [algebra, history] = ['Algebra', 'History'].map((title) =>
    plans.add(
      title,
      titles.map((name) => read(name)),
    ),
  ) as [ReturnType<Plans['add']>, ReturnType<Plans['add']>];
  const t = await showPlans(plans, page(algebra));
  const text = () => t.host.textContent;
  const ahead = async (plan: typeof algebra) => {
    for (const { id: itemId } of t.of(plan).items.slice(0, 2)) {
      await t.change(plan, { kind: 'done', itemId, done: true });
    }
    await t.render(page(plan));
    await settle();
  };
  await ahead(algebra);
  expect(text()).toContain('You are a day ahead. Move what comes next up?');
  expect(t.days(algebra).Three).toBe(WED);
  await t.press('Move it up');
  await settle();
  expect(t.days(algebra).Three).toBe(TUE);
  expect(text()).toContain('What comes next has moved up.');
  expect(text()).not.toContain('a day ahead');

  await ahead(history);
  await t.press('Leave it');
  await settle();
  expect(t.days(history).Three).toBe(WED);
  expect(text()).not.toContain('a day ahead');
});

it('asks after a longer break whether the new days suit them', async () => {
  const plans = new Plans();
  const algebra = plans.add('Algebra', [read('One'), read('Two'), read('Three')]);
  const t = await showPlans(plans, null);
  const says = () => t.host.querySelector('.study-plan [role="status"]');
  const text = () => says()!.textContent;
  const openAnew = async () => {
    await t.render(null);
    await t.render(page(algebra));
    await vi.waitFor(async () => {
      await settle();
      expect(says()).not.toBeNull();
    });
  };
  vi.setSystemTime(new Date(2026, 11, 23, 9));
  await openAnew();
  expect(text()).toContain('What was left from earlier days has a new day.');
  expect(text()).not.toContain('suit');
  vi.setSystemTime(new Date(2026, 11, 28, 9));
  await openAnew();
  expect(text()).toContain('Do they suit you?');
  expect(text()).toContain('Change it in a chat');
  await t.press('Keep it like this');
  await settle();
  expect(text()).toBe('');
  expect(t.days(algebra)).toMatchObject({ One: '2026-12-28', Two: '2026-12-29' });
});

it('shows what they said about a topic, and takes it back', async () => {
  const plans = new Plans();
  const topics = [{ id: 't', title: 'Groups' }];
  const algebra = plans.add('Algebra', [{ ...read('One'), topicId: 't' }], { topics });
  const t = await showPlans(plans, page(algebra));
  const said = { topicStates: [{ topicId: 't', said: 'I had it at school.' }] };
  await t.tool('study_plan_change', { itemId: algebra.id, ...said }, algebra.projectId);
  await vi.waitFor(() => expect(t.saved(algebra).topics[0]!.said).toBe('I had it at school.'));
  // How it stands is as before, and nothing was changed that they have to hear of.
  expect(t.saved(algebra)).toMatchObject({ topics: [{ state: 'new' }], change: null });
  await settle();
  const press = (name: string) =>
    settle(() =>
      [...t.host.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
    );
  await press('Groups');
  expect(t.host.textContent).toMatch(/You said: .*I had it at school\./);
  await press('Remove');
  await settle();
  expect(t.saved(algebra).topics[0]!.said).toBe('');
});

it('says what the tutor changed, with the one Undo there is', async () => {
  const plans = new Plans();
  const algebra = plans.add('Algebra', [read('One'), read('Two')]);
  const t = await showPlans(plans, page(algebra));
  const input = { itemId: algebra.id, daysOff: [MON], addParts: [read('Three')] };
  await t.tool('study_plan_change', input, algebra.projectId);
  const text = () => t.host.textContent;
  await vi.waitFor(() => expect(text()).toContain('Three'));
  expect(t.data.store.get(algebra.id)).toMatchObject({ tutorChange: 'in' });
  expect(text()).not.toContain('Undo Fairuz’s change');
  await t.press('Undo');
  await settle();
  expect(text()).not.toContain('Three');
  expect(plans.freeDays).toEqual([]);
  // Nor after that, or what they did since would go with the same change.
  expect(text()).not.toContain('Undo Fairuz’s change');
});

it('says that something could not be saved, whatever they did', async () => {
  // What nobody catches is what Fairuz tells them. Here it is Node that hears of it.
  const listeners = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', (reason) => {
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
  });
  followLostWork();
  vi.spyOn(console, 'error').mockReturnValue();
  try {
    const plans = new Plans();
    const algebra = plans.add('Algebra', [read('One', 30), read('Two', 30)], {
      topics: [{ id: 't', title: 'Groups', state: 'new' }],
    });
    const t = await showPlans(plans, page(algebra));
    await t.change(algebra, { kind: 'settings', minutes: 30 });
    const update = vi.spyOn(workbenchStore.getState().rpcClient!, 'updatePluginItem');
    for (const button of ['Mark as done', 'Undo', 'Dismiss']) {
      workbenchStore.setState({ globalError: null });
      update.mockRejectedValueOnce(new Error('offline'));
      await t.press(button);
      await vi.waitFor(() =>
        expect(workbenchStore.getState().globalError).toBe(
          '“Study plans” could not save something.',
        ),
      );
    }
    expect(t.of(algebra)).toMatchObject({ minutes: 30, change: { by: 'learner' } });
  } finally {
    process.removeAllListeners('unhandledRejection');
    for (const one of listeners) process.on('unhandledRejection', one);
    workbenchStore.setState({ globalError: null });
    vi.restoreAllMocks();
  }
});

it('stays open once something in it was changed', async () => {
  const plans = new Plans();
  const algebra = plans.add('Algebra', [read('One')]);
  const { id, projectId } = algebra;
  const passing = openTab(emptyProjectTabs(), { kind: 'plugin_item', id }, { preview: true });
  useWorkbenchTabs.setState({ byProject: { [projectId]: passing } });
  const isPassing = () => focusedTab(getProjectTabs(projectId)!)!.preview;
  const t = await showPlans(plans, page(algebra));
  expect(isPassing()).toBe(true);
  await t.press('Mark as done');
  expect(isPassing()).toBe(false);
});

it('offers to leave work out before all the days there are, and says how a topic stands', async () => {
  const plans = new Plans();
  const more = { exam: '2027-02-15', topics: [{ id: 't', title: 'Groups', state: 'shaky' }] };
  const algebra = plans.add('Algebra', [{ ...read('One'), topicId: 't' }], more);
  const t = await showPlans(plans, page(algebra));
  const menu = () =>
    [...document.querySelectorAll('[role="menuitem"]')].map(({ textContent }) => textContent);
  await t.press('Another day');
  expect(menu().slice(0, 2)).toEqual(['Leave out of the plan', expect.stringMatching(/^Tue/)]);
  await settle(() => document.querySelector<HTMLElement>('[role="menuitem"]')!.click());
  expect(t.of(algebra).items[0]).toMatchObject({ leftOut: true });
  await t.press('State of Groups: Shaky');
  expect(menu()).toEqual(['Solid', 'ShakyNow', 'Not checked', 'Not started']);
});

it('lists days around the one something has weeks from now, and its name once', async () => {
  const plans = new Plans();
  const more = { topics: [{ id: 't', title: 'Groups' }] };
  const back = { kind: 'quiz', title: 'From memory', minutes: 10, topicId: 't', again: true };
  const parts = [
    { ...read('One'), topicId: 't' },
    ...[40, 60].map((waitDays) => ({ ...back, waitDays })),
  ];
  const algebra = plans.add('Algebra', parts, more);
  const t = await showPlans(plans, page(algebra));
  const later = t.of(algebra).items.slice(1);
  expect(later.map(({ date }) => date)).toEqual(['2027-01-30', '2027-03-31']);
  const row = t.host.querySelector<HTMLElement>('[data-day="2027-01-30"] button')!;
  await settle(() => row.click());
  await t.press('Another day');
  const days = [...document.querySelectorAll('[role="menuitem"]')].slice(1);
  expect(days.at(-1)?.textContent).toContain('Feb 20');
  await t.change(algebra, { kind: 'leave_out', itemIds: later.map(({ id }) => id) });
  expect(t.host.querySelector('.study-plan')?.textContent).toMatch(
    /Left out: \u2068From memory\u2069[^,&]*Put/,
  );
});

// By all of this it is found as well.
it('reads in their language, as it stands today', () => {
  const plan = PlanSchema.parse({
    goal: 'Réussir',
    minutes: 45,
    weekdays: [1, 2, 3],
    exam: '2027-01-16',
    topics: [
      {
        id: 't',
        title: 'Sous-groupes',
        state: 'unchecked',
        outcome: 'Les reconnaître',
        question: 'Qu’est-ce qu’un noyau ?',
      },
    ],
    items: [
      { id: '1', title: 'Un', minutes: 45, kind: 'read', topicId: 't', doneOn: '2026-12-15' },
      // Missed, so it is on today.
      { id: '2', title: 'Deux', minutes: 45, kind: 'read', date: '2026-12-16' },
      { id: '3', title: 'Trois', minutes: 45, kind: 'read', leftOut: true },
    ],
  });
  const before = i18n.locale;
  i18n.activate('fr');
  try {
    expect(STUDY_PLAN.items!.plan!.toMarkdown!(plan as never)).toMatchInlineSnapshot(`
      "Réussir

      45 min, lundi – mercredi

      Examen le samedi 16 janvier

      **mar. 15 déc. · 45 min**
      - [x] Un (45 min · Sous-groupes)

      **lun. 21 déc. · 45 min**
      - [ ] Deux (45 min)

      Laissé de côté : Trois

      **Sujets**
      - Sous-groupes: Non testé (Les reconnaître · Qu’est-ce qu’un noyau ?)"
    `);
  } finally {
    i18n.activate(before);
  }
});
