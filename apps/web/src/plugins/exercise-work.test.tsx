// @vitest-environment jsdom
import { countTakenQuizzes } from './items/taken-quizzes.ts';
import { openWindow } from '../testing/whole-window.tsx';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type AssessmentPayload,
  dayOf,
  isSamePart,
  manifestOf,
  type PluginJson,
  type PluginManifest,
  PluginJsonSchema,
  type TakenQuiz,
  type WorkPlaceInWindow,
  type WorkRef,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import type { ItemViewProps } from 'fairuz';
import type { NextOfItemKind, Now } from 'fairuz/next';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { type Reply, setUp } from '../../../server/src/testing/plan-work.ts';
import { useLayoutPreferences } from '../state/layout-preferences.ts';
import { queryKeys } from '../state/query-keys.ts';
import { useUpdateSettingsMutation } from '../state/use-workbench-data.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import {
  revealTab,
  useProjectTabs,
  useWorkbenchTabs,
  visibleTabKeys,
} from '../state/workbench-tabs.ts';
import { joined, mismatchOf } from './added/join.tsx';
import { fairuzNextFor } from './api/next.ts';
import { contentOf } from './items/item-content.ts';
import { ItemStage } from './items/item-stage.tsx';
import type { ItemData } from './plugin.ts';
import { replacePlugins } from './plugins.ts';
import type { Exercise, Sheet, Step } from './testing/exercise/exercise.ts';
import exerciseJson from './testing/exercise/plugin.json' with { type: 'json' };
import exerciseCode from './testing/exercise/plugin.tsx';

/**
 * An exercise of a book, worked on with the tutor: from the first click to the last, in a
 * window on the server itself. The plugin is no study plan, and has all of it from the API.
 */

const json = PluginJsonSchema.parse(exerciseJson);
const exercise = joined({ json, icons: {} }, exerciseCode);
const sheetKind = exercise.items!.sheet!;
type Next = NextOfItemKind<Sheet>;

/** An activity, with a button for being done in the place of its page, and one that is its end. */
const activities = OUR_PLUGINS.find(({ id }) => id === 'interactive')!;
const interactive = joined(
  { json: activities, icons: {} },
  {
    items: { page: { version: 1, View: Activity } },
    tools: Object.fromEntries(activities.tools.map(({ name }) => [name, async () => 'Done.'])),
  },
);
function Activity({ tutor }: ItemViewProps) {
  const button = (name: string, done: () => void) => (
    <button
      type="button"
      onClick={() => {
        tutor.happened('3 of 4 right');
        done();
      }}
    >
      {name}
    </button>
  );
  return (
    <>
      {button('Done with it', () => tutor.finished())}
      {button('Last question', () => void tutor.next.reachedEnd())}
    </>
  );
}

const recipe = readFileSync(join(import.meta.dirname, 'testing/exercise/work/exercise.md'), 'utf8');
const MANIFESTS: PluginManifest[] = [
  ...OUR_PLUGINS.map(manifestOf),
  { ...manifestOf(json), workRecipes: { sheet: recipe } },
];

let putBack = () => {};
beforeEach(() => {
  putBack = replacePlugins([exercise, interactive]);
  useLayoutPreferences.setState({ planGuide: true });
});
afterEach(() => putBack());

/** The items in front of them, and a switch for the plugin. */
function Page({ projectId }: { projectId: string }) {
  const keys = visibleTabKeys(useProjectTabs(projectId));
  const { mutate } = useUpdateSettingsMutation();
  return (
    <>
      {keys.flatMap((key) =>
        key.startsWith('plugin_item:')
          ? [<ItemStage key={key} itemId={key.slice('plugin_item:'.length)} onClose={() => {}} />]
          : [],
      )}
      {[true, false].map((isOn) => (
        <button
          key={`${isOn}`}
          type="button"
          onClick={() => mutate({ plugins: { exercise: isOn } })}
        >
          {`Turn it ${isOn ? 'on' : 'off'}`}
        </button>
      ))}
    </>
  );
}

const STEPS: Omit<Step, 'id'>[] = [
  { do: 'read', text: 'Read the exercise' },
  { do: 'write', text: 'Write your solution, one step to a line', start: 'Let v be' },
  { do: 'correct', text: 'Put right what was marked' },
  { do: 'talk', text: 'Say what it rests on' },
];

const LAID_OUT: Step[] = STEPS.map((step, i) => ({ ...step, id: `${i + 1}` }));

async function open() {
  const t = await setUp(undefined, MANIFESTS);
  const { db, project } = t;
  const projectId = project.id;
  const [file] = db.listResources(projectId);
  const task: Omit<Exercise, 'id' | 'title'> = {
    text: 'Show that 70 is not prime.',
    fileId: file!.id,
    page: 1,
    place: 'Seventy.',
    steps: [],
    doneOn: null,
  };
  const data: Sheet = {
    exercises: [
      { ...task, id: 'a', title: 'Exercise A' },
      { ...task, id: 'b', title: 'Exercise B' },
    ],
  };
  const type = { pluginId: 'exercise', kind: 'sheet', projectId };
  const content = contentOf(sheetKind, data as unknown as ItemData);
  const sheet = db.items.create({ ...type, title: 'Book', content });
  // From before, so it was made in another chat than that of a step.
  const { id: threadId } = db.createThread({
    projectId,
    scope: 'project',
    title: 'Earlier',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  const activity = db.items.create(
    {
      pluginId: 'interactive',
      kind: 'page',
      projectId,
      title: 'Try it',
      content: { data: '{}', dataVersion: 1, markdown: null },
    },
    { threadId, turnId: 'earlier' },
  );
  const ref: WorkRef = { source: { kind: 'plugin_item', id: sheet.id }, partId: 'a' };
  const place = () => db.work.list(projectId).find((each) => isSamePart(each, ref)) ?? null;
  const saved = () => (JSON.parse(db.items.saved(sheet.id).data!) as Sheet).exercises;

  const openIt = (more?: ReactNode) =>
    openWindow(t.server, {
      projectId,
      tabs: [{ kind: 'plugin_item', id: sheet.id }],
      page: (
        <>
          <Page projectId={projectId} />
          {more}
        </>
      ),
    });
  let w = await openIt();
  const names: Record<string, string> = {
    [sheet.id]: 'sheet',
    [activity.id]: 'activity',
    [file!.id]: 'book',
  };
  let asked = 0;
  /** What there is after a click, in a few lines. */
  const look = () => {
    const bar = w.bar();
    const { tabs, inUse, chat } = w.screen();
    const name = (key: string) => {
      const [kind = '', id = ''] = key.split(':');
      return key === inUse ? `[${names[id] ?? kind}]` : (names[id] ?? kind);
    };
    const said = t.requests.slice(asked).filter(({ mcpServer }) => mcpServer);
    asked = t.requests.length;
    return {
      bar: bar && [bar.text, ...bar.buttons],
      screen: tabs.map(name).join(' '),
      isChatBeside: chat !== null && chat === place()?.threadId,
      tutor: said.map(({ prompt }) => {
        const own = /The learner has written nothing: (?:you speak first\. )?(.*?)[.:\]]/.exec(
          prompt,
        );
        return own ? `[${own[1]}]` : `to “${prompt.split('\n\n').at(-1)}”`;
      }),
    };
  };
  const press = async (button: string | Element, ...replies: Reply[]) => {
    t.script.push(...replies);
    if (typeof button === 'string') await w.press(button);
    else {
      await w.settle(() => (button as HTMLElement).click());
      await w.quiet();
    }
    return look();
  };
  /** The button of an exercise in the view of the plugin. */
  const start = (title: string) =>
    [...w.host.querySelectorAll('li')]
      .find((li) => li.textContent?.includes(title))!
      .querySelector('button:last-of-type')!;
  const lay = (steps: readonly object[] = STEPS): Reply => ({
    calls: [['exercise_steps', { steps }]],
  });
  return {
    ...t,
    projectId,
    sheet,
    activity,
    place,
    saved,
    contentWith: (exercises: Exercise[]) =>
      contentOf(sheetKind, { exercises } as unknown as ItemData),
    look,
    press,
    start,
    lay,
    window: () => w,
    /** Its tab is still there, behind what they worked in. */
    toSheet: async () => {
      await w.settle(() =>
        useWorkbenchTabs
          .getState()
          .update(projectId, (tabs) =>
            revealTab(tabs, { kind: 'plugin_item', id: sheet.id }, { preview: false }),
          ),
      );
      await w.quiet();
    },
    reopen: async () => {
      w.close();
      w = await openIt();
      return look();
    },
    /** With something else on the page. */
    show: async (more: ReactNode) => {
      w.close();
      w = await openIt(more);
      return w;
    },
    text: () => w.host.textContent,
  };
}

it('is a plugin that Fairuz takes', () => {
  expect(mismatchOf(json, exerciseCode)).toBeNull();
});

it('goes through an exercise, from the first click to the last', async () => {
  const t = await open();
  const [read, ...rest] = STEPS;
  const steps = [read!, { do: 'try', text: 'Try it out', itemId: t.activity.id }, ...rest];
  const walk: Record<string, unknown> = { 'before anything': t.look() };
  const step = async (name: string, button: string | Element, ...replies: Reply[]) => {
    walk[`${Object.keys(walk).length}. ${name}`] = await t.press(button, ...replies);
  };
  await step('Start', t.start('Exercise A'), t.lay(steps));
  const first = t.requests.find(({ mcpServer }) => mcpServer)!.prompt;
  expect(first).toContain('Show that 70 is not prime.');
  expect(first).toContain('Solve the exercise yourself first');

  await step('Next', 'Next');
  await step('Done with it', 'Done with it');
  expect(t.place()).toMatchObject({ finished: [t.saved()[0]!.steps[1]!.id] });
  await step('Next', 'Next');
  const marks = [{ line: 'Let v be', ok: false }];
  await step('Check my answer', 'Check my answer', {
    calls: [['review_work', { right: false, marks }]],
  });
  await step('Next', 'Next');
  await step('Next', 'Next');
  expect(t.saved()[0]).toMatchObject({ doneOn: null });
  await step('Done', 'Done');
  expect(walk).toMatchSnapshot();
  expect(t.saved().map(({ doneOn }) => doneOn !== null)).toEqual([true, false]);
  // Ticking it off is the learner's own work, and nothing of the tutor's.
  expect(t.db.items.get(t.sheet.id)).toMatchObject({ learnerUpdatedAt: expect.any(String) });
});

describe('an exercise they are in the middle of', () => {
  async function inTheMiddle() {
    const t = await open();
    await t.press(t.start('Exercise A'), t.lay());
    await t.press('Next');
    return t;
  }

  it('goes on where they were when Fairuz was closed', async () => {
    const t = await inTheMiddle();
    const place = t.place();
    expect(await t.reopen()).toMatchObject({ bar: null, screen: '[sheet]' });
    expect(t.text()).toContain('Continue');
    const again = await t.press(t.start('Exercise A'));
    expect(again).toMatchObject({
      bar: expect.arrayContaining(['Write your solution, one step to a line', 'Check my answer']),
      screen: expect.stringMatching(/\[note\].*book/),
      isChatBeside: true,
      // The tutor has spoken there, and it is the same day.
      tutor: [],
    });
    // It goes on counting the seconds that they are there, and a slow computer needs more of them.
    const { seconds } = t.place()!;
    expect(t.place()).toEqual({ ...place, seconds });
    expect(seconds).toBeGreaterThanOrEqual(place!.seconds);
  });

  it('stays at its step when a change of the tutor’s is undone', async () => {
    const t = await inTheMiddle();
    const threadId = t.place()!.threadId!;
    const before = t.saved();
    const [read, write] = STEPS;
    await t.send(threadId, 'Make it shorter', t.lay([write!, read!]));
    await t.window().quiet();
    expect(t.saved()[0]!.steps).toHaveLength(2);
    expect(t.look().bar).toContain('Step 1 of 2. Show all steps');
    const itemId = t.sheet.id;
    await t.call('pluginItems.setTutorChange', { itemId, tutorChange: 'out' });
    await t.window().quiet();
    expect(t.saved()).toEqual(before);
    expect(t.look().bar).toEqual(
      expect.arrayContaining(['Step 2 of 4. Show all steps', 'Check my answer']),
    );
  });

  it('is there again after another chat, and has its bar while they are in that', async () => {
    const t = await inTheMiddle();
    const other = t.db.createThread({
      projectId: t.projectId,
      scope: 'project',
      title: 'Other',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const w = t.window();
    await w.settle(
      () =>
        void w.router.navigate({
          to: '.',
          search: (prev: object) => ({ ...prev, threadId: other.id }),
        } as never),
    );
    await w.quiet();
    expect(t.look()).toMatchObject({
      bar: expect.arrayContaining(['Check my answer', 'Put aside for now']),
      isChatBeside: false,
    });
    expect(await t.press('Check my answer')).toMatchObject({
      isChatBeside: true,
      tutor: ['to “Check my answer”'],
    });
  });

  it('has no bar while its plugin is off, and all of it back after that', async () => {
    const t = await inTheMiddle();
    const before = t.look();
    expect(await t.press('Turn it off')).toMatchObject({ bar: null });
    // The chat goes on.
    const prompt = await t.send(t.place()!.threadId!, 'And now?');
    expect(prompt).not.toContain('one part of');
    expect(await t.press('Turn it on')).toMatchObject({ bar: before.bar });
  });

  it('can be begun once more when it is done', async () => {
    const t = await inTheMiddle();
    for (const button of ['Check my answer', 'Next', 'Next', 'Done']) await t.press(button);
    const { doneOn } = t.saved()[0]!;
    expect(doneOn).not.toBeNull();
    await t.toSheet();
    expect(await t.press(t.start('Exercise A'))).toMatchObject({
      bar: expect.arrayContaining(['Read the exercise', 'Next']),
      tutor: ['[They do this part once more, from its first step and on a new page]'],
    });
    // The button of the sheet goes on with it from now on.
    await t.press('Next');
    await t.toSheet();
    expect(t.start('Exercise A').textContent).toBe('Continue');
    expect(await t.press(t.start('Exercise A'))).toMatchObject({ tutor: [] });
    expect(t.place()).toMatchObject({ round: 1, stepId: t.saved()[0]!.steps[1]!.id });
    const all = ['Check my answer', 'Next', 'Next', 'Done'];
    for (const button of all) await t.press(button);
    expect(t.place()).toMatchObject({ again: false, round: 1 });
    expect(t.look().bar).toBeNull();
    expect(t.saved()[0]).toMatchObject({ doneOn });
  });

  it('stays open when its plugin can’t tick it off, and says so', async () => {
    const t = await inTheMiddle();
    for (const button of ['Check my answer', 'Next', 'Next']) await t.press(button);
    const work = sheetKind.next!.work!;
    const { finish } = work;
    try {
      for (const bad of [(data: ItemData) => data, () => null as never]) {
        work.finish = bad;
        workbenchStore.getState().setGlobalError(null);
        const after = await t.press('Done');
        expect(after).toMatchObject({ bar: expect.arrayContaining(['Done']), tutor: [] });
        expect(t.saved()[0]).toMatchObject({ doneOn: null });
        const said = workbenchStore.getState().globalError;
        expect(JSON.stringify(said)).toContain('This could not be ticked off.');
      }
    } finally {
      work.finish = finish;
    }
    expect((await t.press('Done')).bar).toBeNull();
  });
});

it('opens what the tutor makes for the step they are at', async () => {
  const t = await open();
  const [read] = STEPS;
  const tryIt = { do: 'try', text: 'Try it out' };
  await t.press(t.start('Exercise A'), t.lay([read!, tryIt]));
  // Until it is there the step is the tutor's: it begins, and sends the steps again with it.
  const made = [read!, { ...tryIt, itemId: t.activity.id }];
  expect(await t.press('Next', t.lay(made))).toMatchObject({
    bar: expect.arrayContaining(['Try it out', 'Done']),
    screen: '[activity]',
    isChatBeside: true,
    tutor: ['[They have come to the step they are at now]'],
  });
});

it('ticks a step at the end of what it is done in, and tells the chat of the step', async () => {
  const t = await open();
  const steps = [{ do: 'try', text: 'Try it out', itemId: t.activity.id }, STEPS[1]!];
  await t.press(t.start('Exercise A'), t.lay(steps));
  expect(await t.press('Last question')).toMatchObject({
    // They go on themselves.
    bar: expect.arrayContaining(['Try it out', 'Next']),
    screen: '[activity]',
    isChatBeside: true,
    tutor: ['[Fairuz tells you that they are done with what this step is done in]'],
  });
  expect(t.place()).toMatchObject({ finished: [t.saved()[0]!.steps[0]!.id] });
});

it('has the tutor speak once when it begins with a step that is its own', async () => {
  const t = await open();
  const talk = [
    { do: 'talk', text: 'Say what is given' },
    { do: 'write', text: 'Write it' },
  ];
  expect(await t.press(t.start('Exercise A'), t.lay(talk))).toMatchObject({
    bar: expect.arrayContaining(['Say what is given']),
    tutor: ['[They have just started this part]'],
  });
  // Laid out by its plugin and not by the tutor, they are there without a word.
  const none = { ...t.saved()[1]!, steps: [] };
  t.db.items.update(t.sheet.id, t.contentWith([t.saved()[0]!, none]));
  await t.toSheet();
  await t.press(t.start('Exercise B'));
  const steps: Step[] = [{ id: 'mine', do: 'write', text: 'Say it, and write it down' }];
  const content = t.contentWith([t.saved()[0]!, { ...none, steps }]);
  content.parts![1]!.steps[0]!.tutorBegins = true;
  t.db.items.update(t.sheet.id, content);
  await t.window().quiet();
  expect(t.look()).toMatchObject({
    bar: expect.arrayContaining(['Say it, and write it down']),
    screen: expect.stringContaining('[note]'),
    tutor: [],
  });
});

it('is begun from a day as well, where the entry is a part', async () => {
  const t = await open();
  const days: Next['days'] = ({ exercises }: Sheet, { today }) => ({
    entries: [
      ...exercises.map(({ id, title }) => ({ id, title, day: today })),
      { id: 'hand in', title: 'Hand in the sheet', day: today },
    ],
  });
  const api = fairuzNextFor('exercise');
  sheetKind.next!.days = days as never;
  try {
    const w = await t.show(
      <>
        {['a', 'hand in'].map((entryId) => (
          <p key={entryId} id={entryId}>
            <api.StartEntry sourceId={t.sheet.id} entryId={entryId} />
          </p>
        ))}
      </>,
    );
    const buttons = [...w.host.querySelectorAll('p[id] button')];
    // There is nothing to work on in the other one, so it opens the sheet.
    expect(buttons.map((b) => b.textContent)).toEqual(['Start', 'Open']);
    expect(await t.press(buttons[0]!, t.lay())).toMatchObject({
      bar: expect.arrayContaining(['Read the exercise']),
      tutor: ['[They have just started this part]'],
    });
  } finally {
    delete sheetKind.next!.days;
  }
});

it('says where they are to code that is no component, and takes a tick from there', async () => {
  const t = await open();
  const { getWork, finishWork } = fairuzNextFor('exercise');
  expect(await getWork(t.sheet.id)).toEqual(new Map());
  // With nothing in it, one the tutor has still to lay out is at no step.
  await t.press(t.start('Exercise A'));
  expect(await getWork(t.sheet.id)).toEqual(
    new Map([['a', { stepId: null, isUnderWay: true, review: null, tookMinutes: null }]]),
  );
  await t.send(t.place()!.threadId!, 'Lay them out', t.lay());
  await t.window().quiet();
  const [read] = t.saved()[0]!.steps;
  expect((await getWork(t.sheet.id)).get('a')).toMatchObject({ stepId: read!.id });

  await finishWork(t.sheet.id, 'a');
  await t.window().quiet();
  // None on a quick computer.
  const { seconds } = t.place()!;
  expect((await getWork(t.sheet.id)).get('a')).toEqual({
    stepId: null,
    isUnderWay: false,
    review: null,
    tookMinutes: seconds > 0 ? 1 : null,
  });
  // The tutor is not told, and one that was never begun is ticked just as well.
  expect(t.look()).toMatchObject({ bar: null, tutor: ['to “Lay them out”'] });
  await finishWork(t.sheet.id, 'b');
  expect(t.saved().map(({ doneOn }) => doneOn !== null)).toEqual([true, true]);
  await expect(finishWork(t.sheet.id, 'c')).rejects.toThrow('This could not be ticked off.');

  await t.toSheet();
  await t.press(t.start('Exercise A'));
  expect(t.place()).toMatchObject({ again: true });
  await finishWork(t.sheet.id, 'a');
  expect(t.place()).toMatchObject({ again: false });
});

describe('an exercise with a quiz at the end', () => {
  const question = (id: string) => ({
    id,
    kind: 'mcq',
    prompt: `Is ${id} a multiple of 7?`,
    choices: [{ text: 'Yes', right: true }, { text: 'No' }],
  });
  const quiz = { title: 'Multiples', mode: 'practice', items: [question('7'), question('70')] };

  /** At its quiz, which the tutor has made. */
  async function atTheQuiz(after: readonly object[] = []) {
    const t = await open();
    const steps = [
      { do: 'write', text: 'Write them down' },
      { do: 'test', text: 'Take the quiz' },
      ...after,
    ];
    await t.press(t.start('Exercise A'), t.lay(steps));
    await t.press('Check my answer');
    await t.press('Next', { calls: [['save_quiz', quiz]] });
    const { quizId } = t.place()!;
    const take = async (answers: Record<string, string>, itemIds?: string[], of = quizId) => {
      const { run } = await t.call<{ run: { id: string } }>('assessmentRuns.start', {
        projectId: t.projectId,
        artifactId: of,
        itemIds,
      });
      const { items } = t.db.getArtifact(of!)!.payload as AssessmentPayload;
      // By its words: the choices do not stand in the order they were sent in.
      const pick = (id: string, said: string) =>
        items.find((item) => item.id === id)!.choices.find(({ text }) => text === said)!.id;
      const given = Object.entries(answers).map(([id, said]) => [id, { response: pick(id, said) }]);
      await t.call('assessmentRuns.submit', { runId: run.id, answers: Object.fromEntries(given) });
      await t.window().quiet();
    };
    const isDone = () => t.saved()[0]!.doneOn !== null;
    const untick = async () => {
      const [first, ...rest] = t.saved();
      const content = t.contentWith([{ ...first!, doneOn: null }, ...rest]);
      await t.call('pluginItems.update', { itemId: t.sheet.id, ...content });
      await t.window().quiet();
    };
    const waiting = async () =>
      (await t.call<{ quizzes: TakenQuiz[] }>('work.takenQuizzes', {})).quizzes;
    /** What marking an answer gave, or that it failed: that is where they can have it done again. */
    const mark = async (isCorrect: boolean | null) => {
      const [attempt] = t.db.listAttempts({ projectId: t.projectId });
      const grading = { ...attempt!.grading!, status: isCorrect === null ? 'failed' : 'done' };
      t.db.updateAttemptGrade(attempt!.id, { ...attempt!, grading, isCorrect } as never);
      await t.window().settle(() => countTakenQuizzes(t.window().queryClient));
      await t.window().quiet();
    };
    return { ...t, quizId: quizId!, take, isDone, untick, waiting, mark };
  }
  const RIGHT = { 7: 'Yes', 70: 'Yes' };

  it('is done with that, as its plugin says, and not by going over what was missed', async () => {
    const t = await atTheQuiz();
    // Handing it in is the way on.
    expect(t.look().bar).not.toContain('Done');
    await t.take({ 7: 'Yes', 70: 'No' });
    expect(t.isDone()).toBe(false);
    await t.take({ 70: 'Yes' }, ['70']);
    expect(t.isDone()).toBe(false);
    // Its plugin wants all of it right, and they can leave it at that.
    expect(t.look().bar).toContain('Done');
    await t.take(RIGHT);
    expect(t.isDone()).toBe(true);
    expect(t.db.items.get(t.sheet.id)).toMatchObject({ tutorChange: 'in' });
    expect(await t.waiting()).toEqual([]);
  });

  it('gets what day it is and what they keep free, with Done and with the quiz', async () => {
    // The day stays the same until the end, also just before midnight.
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    const t = await atTheQuiz();
    const work = sheetKind.next!.work!;
    const { finish, quizTaken } = work;
    const today = dayOf(new Date());
    await t.call('days.keepFree', { days: [today], isFree: true, today });
    await t.window().quiet();
    const given: unknown[] = [];
    // One of its own each time: a plugin may change what it gets.
    const taking = (now: Now) => {
      given.push(structuredClone(now));
      (now.freeDays as string[]).length = 0;
    };
    try {
      work.finish = (data, partId, now) => (taking(now), finish(data, partId, { ...now, today }));
      work.quizTaken = (data, partId, quiz, now) => (
        taking(now),
        quizTaken!(data, partId, quiz, now)
      );
      await t.take(RIGHT);
      await fairuzNextFor('exercise').finishWork(t.sheet.id, 'b');
      expect(given).toEqual(Array(2).fill({ today, freeDays: [today] }));
    } finally {
      Object.assign(work, { finish, quizTaken });
    }
  });

  it.each([
    ['is not done with a quiz to see where something begins', 'study-plan/make', false],
    ['is done with any other that shows what they know', 'diagnostic-quiz', true],
  ])('%s', async (_, skillId, isDone) => {
    const t = await atTheQuiz();
    const { id: _id, payload, ...rest } = t.db.getArtifact(t.quizId)!;
    const quiz = { ...rest, skillId, payload: { ...(payload as object), mode: 'diagnostic' } };
    const { id: quizId } = t.db.saveArtifact(quiz as never);
    const parts = t.db.items.partsOf(t.sheet.id).map((part) => ({ ...part, quizId }));
    t.db.items.renewParts(t.sheet.id, parts, t.db.items.get(t.sheet.id)!.updatedAt);
    await t.take(RIGHT, undefined, quizId);
    expect([t.isDone(), await t.waiting()]).toEqual([isDone, []]);
  });

  it('is over with being done once more', async () => {
    const t = await atTheQuiz();
    await t.take(RIGHT);
    await t.toSheet();
    await t.press(t.start('Exercise A'));
    expect(t.place()).toMatchObject({ again: true });
    await t.take(RIGHT);
    expect(t.place()).toMatchObject({ again: false });
  });

  it('goes on with being done once more where steps come after the quiz', async () => {
    const t = await atTheQuiz([{ do: 'talk', text: 'Say what it shows' }]);
    await t.take(RIGHT);
    expect(t.isDone()).toBe(true);
    await t.toSheet();
    await t.press(t.start('Exercise A'));
    await t.take(RIGHT);
    expect(t.place()).toMatchObject({ again: true });
    // Nor does an old sitting end it whose marks come only now.
    await t.mark(null);
    await t.mark(true);
    expect(t.place()).toMatchObject({ again: true });
  });

  it('counts each sitting once, whatever they do with the tick after it', async () => {
    const t = await atTheQuiz();
    await t.take(RIGHT);
    await t.untick();
    expect(t.isDone()).toBe(false);
    await t.press('Turn it off');
    await t.press('Turn it on');
    expect(t.isDone()).toBe(false);
    // A copy of the sheet knows of it as well.
    await t.call('pluginItems.copy', { itemId: t.sheet.id, title: 'Copy' });
    expect(await t.waiting()).toEqual([]);
  });

  it('takes in the marks that come only after marking had failed', async () => {
    const t = await atTheQuiz();
    await t.press('Turn it off');
    await t.take(RIGHT);
    await t.mark(null);
    await t.press('Turn it on');
    expect([t.isDone(), await t.waiting()]).toEqual([false, []]);
    // They can also leave it at that.
    expect(t.look().bar).toContain('Done');
    await t.mark(true);
    expect(t.isDone()).toBe(true);
    // Nothing more comes of it.
    await t.untick();
    await t.press('Turn it off');
    await t.press('Turn it on');
    expect(t.isDone()).toBe(false);
  });

  it('goes by the last sitting, also when one before it is marked again', async () => {
    const t = await atTheQuiz();
    await t.take({ 7: 'Yes', 70: 'No' });
    await t.take(RIGHT);
    await t.untick();
    const [older] = t.db.listAssessmentRuns(t.quizId, 'submitted').slice(-1);
    for (const { id, ...attempt } of t.db.listAttempts({
      projectId: t.projectId,
      runId: older!.id,
    })) {
      const grading = { ...attempt.grading!, status: 'done' };
      t.db.updateAttemptGrade(id, { ...attempt, grading, isCorrect: true } as never);
    }
    expect(await t.waiting()).toEqual([]);
    expect(t.isDone()).toBe(false);
  });

  it('was taken on its own day, when the part only has it since', async () => {
    const t = await atTheQuiz();
    await t.press('Turn it off');
    await t.take(RIGHT);
    const then = new Date(2026, 11, 20, 12).toISOString();
    t.db.db.prepare('UPDATE assessment_runs SET submitted_at = ?').run(then);
    await t.press('Turn it on');
    expect(t.saved()[0]!.doneOn).toBe('2026-12-20');
  });

  it('waits for its plugin while that is off', async () => {
    const t = await atTheQuiz();
    await t.press('Turn it off');
    await t.take(RIGHT);
    expect([t.isDone(), await t.waiting()]).toEqual([false, []]);
    await t.press('Turn it on');
    expect(t.isDone()).toBe(true);
    expect(await t.waiting()).toEqual([]);
  });

  it('waits where its plugin fails, and takes nobody else along', async () => {
    const t = await atTheQuiz();
    const work = sheetKind.next!.work!;
    const { quizTaken } = work;
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      work.quizTaken = () => {
        throw new Error('no');
      };
      await t.take(RIGHT);
      expect(t.isDone()).toBe(false);
      expect(said).toHaveBeenCalled();
      expect(await t.waiting()).toMatchObject([{ partId: 'a', before: null }]);
    } finally {
      work.quizTaken = quizTaken;
      said.mockRestore();
    }
    await t.press('Turn it on');
    expect(t.isDone()).toBe(true);
  });

  it('saves nothing of a part that failed halfway, and all of the others', async () => {
    const t = await atTheQuiz();
    const { quizId } = t;
    await t.press('Turn it off');
    const parts = t.db.items.partsOf(t.sheet.id).map((part) => ({ ...part, quizId }));
    t.db.items.renewParts(t.sheet.id, parts, t.db.items.get(t.sheet.id)!.updatedAt);
    await t.take(RIGHT);
    const work = sheetKind.next!.work!;
    const { quizTaken } = work;
    const said = vi.spyOn(console, 'error').mockReturnValue();
    try {
      work.quizTaken = (data, partId, ...taken) => {
        if (partId === 'b') return quizTaken!(data, partId, ...taken);
        (data as unknown as Sheet).exercises.length = 0;
        throw new Error('no');
      };
      await t.press('Turn it on');
      expect(t.saved().map(({ id, doneOn }) => [id, doneOn !== null])).toEqual([
        ['a', false],
        ['b', true],
      ]);
      expect(await t.waiting()).toMatchObject([{ partId: 'a' }]);
    } finally {
      work.quizTaken = quizTaken;
      said.mockRestore();
    }
  });

  it('saves an item once for all that waits in it, and goes on past one that is gone', async () => {
    const t = await atTheQuiz();
    const { quizId } = t;
    await t.press('Turn it off');
    const { id: gone } = t.db.items.copy({ itemId: t.sheet.id, title: 'Gone' });
    const { id: last } = t.db.items.copy({ itemId: t.sheet.id, title: 'Last' });
    // Three parts of one item, and two copies of it, all with this quiz.
    for (const itemId of [t.sheet.id, gone, last]) {
      const parts = t.db.items.partsOf(itemId).map((part) => ({ ...part, quizId }));
      t.db.items.renewParts(itemId, parts, t.db.items.get(itemId)!.updatedAt);
    }
    await t.take(RIGHT);
    const { client, quiet } = t.window();
    const update = vi.spyOn(client, 'updatePluginItem');
    const get = client.getPluginItem.bind(client);
    client.getPluginItem = async (id) => {
      if (id === gone) throw new Error('It was deleted.');
      return get(id);
    };
    const said = vi.spyOn(console, 'error').mockReturnValue();
    await t.press('Turn it on');
    await quiet();
    said.mockRestore();
    expect(t.saved().map(({ doneOn }) => doneOn !== null)).toEqual([true, true]);
    // Their pictures are saved on their own.
    const saves = update.mock.calls.filter(([{ data }]) => data !== undefined);
    expect(saves.map(([{ itemId }]) => itemId)).toEqual([t.sheet.id, last]);
  });
});

it('goes on when the tutor said their step in other words before they hand it in', async () => {
  const t = await open();
  await t.press(t.start('Exercise A'), t.lay());
  await t.press('Next');
  const [read, write, ...rest] = STEPS;
  const clearer = { ...write!, text: 'Write your solution. Begin with what is given' };
  await t.send(t.place()!.threadId!, 'What do I have to do?', t.lay([read!, clearer, ...rest]));
  await t.window().quiet();
  expect(t.look().bar).toEqual(expect.arrayContaining([clearer.text, 'Check my answer']));
  const right: Reply = { calls: [['review_work', { right: true, marks: [] }]] };
  const { bar, tutor } = await t.press('Check my answer', right);
  expect(tutor).toEqual(['to “Check my answer”']);
  expect(bar).toContain('Next');
  // It was right, so there is nothing to put right.
  expect((await t.press('Next')).bar).toContain('Say what it rests on');
});

describe('a sheet from before its plugin had anything to work on', () => {
  /** As it was saved then, and as the plugin is now. */
  const without = (t: Awaited<ReturnType<typeof open>>) => {
    const { parts: _parts, ...content } = t.contentWith(t.saved());
    t.db.items.update(t.sheet.id, content);
  };

  it('can be worked on with the first click, and is no newer for that', async () => {
    const t = await open();
    without(t);
    const before = t.db.items.get(t.sheet.id);
    const w = await t.show(null);
    expect(t.db.items.partsOf(t.sheet.id)).toEqual([]);
    expect(await t.press(t.start('Exercise A'), t.lay())).toMatchObject({
      bar: expect.arrayContaining(['Read the exercise']),
      tutor: ['[They have just started this part]'],
    });
    expect(w.host.textContent).not.toContain('no longer exists');
    // The tutor laid out the steps since, and before that nobody had changed anything.
    expect(t.db.items.get(t.sheet.id)).toMatchObject({
      learnerUpdatedAt: before!.learnerUpdatedAt,
      createdAt: before!.createdAt,
    });
  });

  it('can be ticked off as well', async () => {
    const t = await open();
    await t.press(t.start('Exercise A'), t.lay());
    t.db.items.update(t.sheet.id, t.contentWith(t.saved().map((one) => ({ ...one, doneOn: 'x' }))));
    await t.window().quiet();
    await t.toSheet();
    await t.press(t.start('Exercise A'));
    expect(t.place()).toMatchObject({ again: true });
    without(t);
    await fairuzNextFor('exercise').finishWork(t.sheet.id, 'a');
    expect(t.place()).toMatchObject({ again: false });
  });

  it('has the bar again in the middle of it, without a click', async () => {
    const t = await open();
    await t.press(t.start('Exercise A'), t.lay());
    t.window().close();
    without(t);
    expect(t.db.items.partsOf(t.sheet.id)).toEqual([]);
    await t.reopen();
    await t.window().quiet();
    expect((await t.window().client.listWorkPlaces())[0]!.part).toMatchObject({ id: 'a' });
    expect(await t.press(t.start('Exercise A'))).toMatchObject({
      bar: expect.arrayContaining(['Read the exercise', 'Next']),
      tutor: [],
    });
  });

  it('keeps the bar when a change is undone that is from before', async () => {
    const t = await open();
    without(t);
    const exercises = t.saved().map((one) => ({ ...one, steps: LAID_OUT }));
    t.db.items.changeByTutor(t.sheet.id, { content: t.contentWith(exercises), reply: {} });
    await t.window().quiet();
    await t.press(t.start('Exercise A'));
    expect(t.db.items.partsOf(t.sheet.id)[0]).toMatchObject({ isLaidOut: true });
    // What was in it then has no steps, and nothing says that it could be worked on.
    const itemId = t.sheet.id;
    await t.call('pluginItems.setTutorChange', { itemId, tutorChange: 'out' });
    await t.window().quiet();
    expect(t.db.items.partsOf(t.sheet.id)[0]).toMatchObject({ isLaidOut: false });
    expect(t.look().bar).toEqual(expect.arrayContaining(['Exercise A', 'Done']));
  });

  it('looks once for a part that stays gone, whatever changes in the others', async () => {
    const t = await open();
    await t.press(t.start('Exercise A'), t.lay());
    await t.toSheet();
    await t.press(t.start('Exercise B'), t.lay());
    const [first] = t.saved();
    const { client, quiet } = t.window();
    const look = vi.spyOn(client, 'getPluginItem');
    // The last one goes, so that a change of the other puts that after it.
    t.db.items.update(t.sheet.id, t.contentWith([first!]));
    await quiet();
    const looked = look.mock.calls.length;
    expect(looked).toBeGreaterThan(0);
    // Handing in and going on change the other one, and nobody clicks on a button of the sheet.
    const { threadId } = t.db.work.list(t.projectId).find(({ partId }) => partId === 'a')!;
    for (const marks of [[], []]) {
      await t.call('work.handIn', { threadId });
      await t.send(threadId!, 'And now?', { calls: [['review_work', { right: false, marks }]] });
      await quiet();
    }
    expect(look).toHaveBeenCalledTimes(looked);
  });

  it('is begun once more once, however long it takes to look at it', async () => {
    const t = await open();
    await t.press(t.start('Exercise A'), t.lay());
    await fairuzNextFor('exercise').finishWork(t.sheet.id, 'a');
    await t.toSheet();
    const { client, settle, quiet } = t.window();
    const get = client.getPluginItem.bind(client);
    const slow = Promise.withResolvers<void>();
    client.getPluginItem = async (id) => {
      await slow.promise;
      return get(id);
    };
    const button = t.start('Exercise A') as HTMLButtonElement;
    await settle(() => button.click());
    expect(button.disabled).toBe(true);
    // Later than a double click.
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5_000);
    await settle(() => button.click());
    vi.restoreAllMocks();
    await settle(() => slow.resolve());
    await quiet();
    expect(t.place()).toMatchObject({ again: true, round: 1 });
  });

  it('keeps what it had when its plugin has a mistake in it now', async () => {
    const t = await open();
    const work = sheetKind.next!.work!;
    const { parts } = work;
    const had = t.db.items.partsOf(t.sheet.id);
    work.parts = () => {
      throw new Error('oops');
    };
    const said = vi.spyOn(console, 'error').mockReturnValue();
    try {
      await t.press(t.start('Exercise A'));
    } finally {
      work.parts = parts;
      said.mockRestore();
    }
    expect(t.db.items.partsOf(t.sheet.id)).toEqual(had);
    expect(t.place()).toMatchObject({ partId: 'a' });
  });
});

it('has a button only where there is something to begin, and off until that is known', async () => {
  const t = await open();
  const api = fairuzNextFor('exercise');
  const { id: notePageId } = t.db.createNotePage({ projectId: t.projectId, title: 'Notes' });
  const { item } = t.db.items.claimInNote({ itemId: t.sheet.id, notePageId, title: 'In a note' });
  const w = await t.show(
    <p id="in-note">
      <api.StartWork itemId={item.id} partId="a" />
    </p>,
  );
  expect(w.host.querySelector('#in-note button')).toBeNull();

  const list = Promise.withResolvers<WorkPlaceInWindow[]>();
  w.client.listWorkPlaces = () => list.promise;
  await w.settle(() => void w.queryClient.resetQueries({ queryKey: queryKeys.workPlaces }));
  expect((t.start('Exercise A') as HTMLButtonElement).disabled).toBe(true);
  await w.settle(() => list.resolve([]));
  expect((t.start('Exercise A') as HTMLButtonElement).disabled).toBe(false);
});

it('shows small what each exercise is worked on in, as it is by now', async () => {
  const t = await open();
  const sheets = () => [...t.window().host.querySelectorAll('li .work-sheet')];
  // Not laid out yet: the tutor begins.
  expect(sheets()).toHaveLength(2);
  const steps = [STEPS[1]!, STEPS[0]!, STEPS[3]!];
  await t.press(t.start('Exercise A'), t.lay(steps));
  await t.toSheet();
  const [first] = t.window().host.querySelectorAll('li');
  expect(first!.querySelectorAll('.work-sheet')).toHaveLength(3);
  // Their note, with what is in it, and under it the page of the book.
  expect(first!.querySelector('.work-place')!.textContent).toContain('Let v be');
  expect(first!.querySelector('[data-paper]')).not.toBeNull();
  // It says nothing that is not in the steps.
  expect(first!.querySelector('[aria-hidden] .work-sheet')).not.toBeNull();
});

it('has no button of its plugin start anything twice', async () => {
  const t = await open();
  const button = t.start('Exercise A') as HTMLElement;
  t.script.push(t.lay());
  await t.window().settle(() => {
    button.click();
    button.click();
  });
  await t.window().quiet();
  expect(t.look().tutor).toHaveLength(1);
  expect(
    t.db.listThreads({ projectId: t.projectId }).filter(({ title }) => title === 'Exercise A'),
  ).toHaveLength(1);
});

/** What `plugin.json` and the code say of work has to fit. */
describe('what somebody may have written', () => {
  const sheet = exerciseCode.items!.sheet!;
  const withWork = (work: unknown) => ({
    ...exerciseCode,
    items: { sheet: { ...sheet, next: { ...sheet.next, work } } },
  });
  it('is told to them when it can’t work', () => {
    expect(mismatchOf(json, withWork(7))).toContain(
      '`work` of The item “sheet” has to be an object',
    );
    expect(mismatchOf(json, withWork({ parts: sheet.next!.work!.parts }))).toContain(
      'needs `finish`',
    );
    expect(mismatchOf(json, withWork({ ...sheet.next!.work, begin: () => {} }))).toContain(
      '“begin”',
    );
    const none = mismatchOf(json, withWork(undefined));
    expect(none).toContain('plugin.json has a workRecipe for “sheet”');
    expect(none).toContain('The tool “exercise_steps” is onlyAtWork');
    const other = structuredClone(json) as PluginJson;
    delete other.items.sheet!.next;
    expect(mismatchOf(other, exerciseCode)).toBeNull();
  });
});
