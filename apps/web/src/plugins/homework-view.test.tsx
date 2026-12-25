// @vitest-environment jsdom
import { PluginJsonSchema } from '@fairuz/contracts';
import type { ItemViewProps } from 'fairuz';
import { expect, it, vi } from 'vite-plus/test';
import { joined } from './added/join.tsx';
import { ItemStage } from './items/item-stage.tsx';
import type { Homework, Task } from './testing/homework/homework.ts';
import { replacePlugins } from './plugins.ts';
import homeworkJson from './testing/homework/plugin.json' with { type: 'json' };
import homeworkCode from './testing/homework/plugin.tsx';
import { deckItem, layNothingOut, setUpWindow, settle, show } from './testing/window.tsx';

/** The tab of a list of homework, which only tests have. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ state: { location: { search: { projectId: 'p' } } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

const json = PluginJsonSchema.parse(homeworkJson);
const homework = joined({ json, icons: {} }, homeworkCode);
setUpWindow([homework]);

const ID = 'pi_homework0001';
const task = (title: string): Task => ({
  id: title,
  title,
  minutes: 30,
  due: null,
  on: null,
  doneOn: null,
});

async function open(...tasks: Task[]) {
  layNothingOut();
  const freeDays = new Set<string>();
  const item = deckItem({ pluginId: 'homework', kind: 'list', id: ID, title: 'Sheets' });
  const t = await show(
    [item],
    <ItemStage itemId={ID} onClose={() => undefined} />,
    { [ID]: JSON.stringify({ tasks }) },
    {
      listFreeDays: async () => [...freeDays],
      keepDaysFree: async (days, isFree) => {
        for (const day of days) freeDays[isFree ? 'add' : 'delete'](day);
        return { freeDays: [...freeDays] } as never;
      },
    },
  );
  await settle();
  return {
    ...t,
    freeDays,
    /** The tutor writes the list anew, which is on screen then. */
    rewrite: async (titles: string[], days: string[] = []) => {
      const tasks = titles.map((title) => ({ title, minutes: 20 }));
      const answer = await t.toolAnswer('homework_write', {
        title: 'Sheets',
        tasks,
        freeDays: days,
      });
      expect(answer).toMatchObject({ ok: true });
      expect(t.data.store.get(ID)).toMatchObject({ tutorChange: 'in' });
    },
    text: () => t.host.textContent,
    saved: () => JSON.parse(t.data.get(ID)!) as Homework,
  };
}

it('has its own way back from what the tutor changed, and no other', async () => {
  const t = await open(task('Sheet 1'), task('Sheet 2'));
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv');
  await t.rewrite(['Sheet 1', 'Essay', 'Poem'], [tomorrow]);
  expect([...t.freeDays]).toEqual([tomorrow]);
  expect(t.text()).toContain('Fairuz wrote this list anew.');
  expect(t.text()).not.toContain('Undo Fairuz’s change');
  expect(t.text()).not.toContain('Sheet 2');

  // What they do now stays: a task of their own, and two that are done.
  const field = t.host.querySelector<HTMLInputElement>('form input')!;
  await settle(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Mine');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await t.press('Add');
  const ticks = t.host.querySelectorAll<HTMLElement>('input[type="checkbox"]');
  await settle(() => ticks[0]!.click());
  await settle(() => ticks[1]!.click());

  await t.press('Undo');
  expect(t.text()).not.toContain('Fairuz wrote this list anew.');
  await vi.waitFor(() => {
    const now = t.saved().tasks.map(({ title, minutes, doneOn }) => [title, minutes, !!doneOn]);
    expect(now).toEqual([
      ['Sheet 1', 30, true],
      ['Sheet 2', 30, false],
      ['Essay', 20, true],
      ['Mine', 30, false],
    ]);
  }, 3000);
  // The day that came with it as well.
  expect([...t.freeDays]).toEqual([]);
  // For the server it is the tutor's change still. Undone once more, “Mine” would go.
  expect(t.data.store.get(ID)).toMatchObject({ tutorChange: 'in' });
  expect(t.text()).not.toContain('Undo Fairuz’s change');
  await t.render(null);
  await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
  await vi.waitFor(() => expect(t.text()).toContain('Mine'));
  expect(t.text()).not.toContain('Undo Fairuz’s change');
});

it('leaves a change it knows nothing of to Fairuz', async () => {
  const t = await open(task('Sheet 1'));
  // As the plugin saved it before it had an Undo of its own.
  await t.rewrite(['Essay']);
  const { rewritten: _, ...before } = t.saved();
  t.data.set(ID, JSON.stringify(before));
  await t.render(null);
  await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
  await t.press('Undo Fairuz’s change');
  expect(t.saved().tasks).toMatchObject([{ title: 'Sheet 1' }]);
});

it('has the way back of Fairuz when its own went with the view', async () => {
  vi.spyOn(console, 'error').mockReturnValue(undefined);
  const list = homework.items!.list!;
  const { View: Works } = list;
  const View = (props: ItemViewProps) => {
    const { tasks } = props.data as unknown as Homework;
    if (tasks.some(({ title }) => title === 'Broken')) throw new Error('It can’t draw this.');
    return <Works {...props} />;
  };
  replacePlugins([{ ...homework, items: { list: { ...list, View } } }]);
  const t = await open(task('Sheet 1'));
  await t.rewrite(['Sheet 1', 'Essay']);
  expect(t.text()).not.toContain('Undo Fairuz’s change');
  t.startNextReply();
  await t.rewrite(['Broken']);
  await t.press('Undo Fairuz’s change');
  await vi.waitFor(
    () => expect(t.saved().tasks).toMatchObject([{ title: 'Sheet 1' }, { title: 'Essay' }]),
    3000,
  );
});

it('has a month to pick a day from', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 9) });
  try {
    const t = await open(task('Sheet 1'));
    await t.press('Pick a day');
    const cells = () => [...document.querySelectorAll<HTMLElement>('.day-picker-cell')];
    const find = (day: string) => cells().find((cell) => cell.textContent === day)!;
    // Before today there is nothing to pick.
    expect(find('20').matches('[data-disabled], :disabled, [aria-disabled="true"]')).toBe(true);
    await settle(() => find('24').click());
    await settle();
    expect(cells()).toEqual([]);
    expect(t.text()).toContain('Dec 24, 2026');
  } finally {
    vi.useRealTimers();
  }
});
