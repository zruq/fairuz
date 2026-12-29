// @vitest-environment jsdom
import { openWindow } from '../testing/whole-window.tsx';
import { type AssessmentPayload, asResponse, dayOf, rightChoices } from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vite-plus/test';
import {
  type ItemAtWork,
  NUMBERS,
  type Reply,
  setUp,
} from '../../../server/src/testing/plan-work.ts';
import { addDays } from '../../../../plugins/study-plan/days.ts';
import { useWork } from '../components/guide/use-work.ts';
import { WorkShelf } from '../components/guide/work-guide.tsx';
import { useLayoutPreferences } from '../state/layout-preferences.ts';
import { useBegunParts } from '../state/work-places.ts';
import { revealTab, type TabRef, useWorkbenchTabs } from '../state/workbench-tabs.ts';
import { joined } from './added/join.tsx';
import { replacePlugins } from './plugins.ts';
import { STUDY_PLAN } from './testing/plans.tsx';

/**
 * A whole item of a study plan, from the first click to the last, as the learner has it: what
 * the bar says, what comes to the front, and when the tutor speaks. On the server itself.
 */

/** To draw with, without what it draws with. */
const whiteboards = joined(
  { json: OUR_PLUGINS.find(({ id }) => id === 'whiteboards')!, icons: {} },
  {
    items: { board: { version: 1, View: () => null } },
    tools: { whiteboards_draw: async () => 'Drawn.' },
  },
);
/** On the message box of every chat that has work. */
function Shelves() {
  return useBegunParts().map(({ place }) => (
    <WorkShelf key={place.threadId} threadId={place.threadId ?? undefined} />
  ));
}
/** To see where a plan begins, and no quiz of a part of it. */
const START = { mode: 'diagnostic', skillId: 'study-plan/make' };
let putBack = () => {};
beforeEach(() => {
  putBack = replacePlugins([whiteboards, STUDY_PLAN]);
});
afterEach(() => putBack());

function Page({ planId, items }: { planId: string; items: readonly ItemAtWork[] }) {
  const work = useWork();
  const source = { kind: 'plugin_item', id: planId } as const;
  return items.flatMap(({ id: partId, title }) =>
    [false, true].map((again) => (
      <button
        key={`${partId} ${again}`}
        type="button"
        onClick={() => work.open({ source, partId }, { again })}
      >
        {`${again ? 'Again' : 'Open'}: ${title}`}
      </button>
    )),
  );
}

async function open(items: object[], more: TabRef[] = [], shelf: ReactNode = null) {
  useLayoutPreferences.setState({ planGuide: true });
  const t = await setUp(items);
  const { db, project, planId } = t;
  const plan = { kind: 'plugin_item', id: planId } as const;
  const w = await openWindow(t.server, {
    projectId: project.id,
    tabs: [...more, plan],
    page: (
      <>
        <Page planId={planId} items={t.items()} />
        {shelf}
      </>
    ),
  });
  const file = db.listResources(project.id)[0]!;
  const name = (key: string | null) => {
    const [kind = '', id = ''] = key?.split(':') ?? [];
    if (!key) return 'nothing';
    if (id === planId) return 'plan';
    if (id === file.id) return 'book';
    return kind === 'plugin_item' ? 'board' : kind === 'artifact' ? 'quiz' : kind;
  };
  let asked = 0;
  /** What there is after a click, in a few lines. */
  const look = () => {
    const bar = w.bar();
    const screen = w.screen();
    const said = t.requests.slice(asked).filter(({ mcpServer }) => mcpServer);
    asked = t.requests.length;
    const why = said.map(({ prompt }) => {
      const pointer = /you speak first\. (.*?)[.:]/.exec(prompt)?.[1];
      if (pointer) return `by itself: ${pointer}`;
      return prompt.includes('they have just ticked this part off')
        ? 'as they ticked it off'
        : `to “${prompt.split('\n\n').at(-1)}”`;
    });
    return {
      bar: bar && [bar.text, ...bar.buttons],
      screen: screen.tabs
        .map((key) => (key === screen.inUse ? `[${name(key)}]` : name(key)))
        .join(' '),
      ...(screen.page ? { page: screen.page } : {}),
      isChatBeside: screen.chat !== null && screen.chat === t.item().work?.threadId,
      tutor: why,
    };
  };
  const press = async (button: string, ...replies: Reply[]) => {
    t.script.push(...replies);
    await w.press(button);
    return look();
  };
  return { ...t, ...w, look, press };
}

it('goes through all of an item, from the first click to the next one', async () => {
  const t = await open([
    { ...NUMBERS, steps: [...NUMBERS.steps, { kind: 'board', text: 'Draw 70' }] },
    { kind: 'read', title: 'Read on', minutes: 10, pageFrom: 2 },
  ]);
  const walk: Record<string, unknown> = { 'before anything': t.look() };
  const step = async (button: string, ...replies: Reply[]) => {
    walk[`${Object.keys(walk).length}. ${button}`] = await t.press(button, ...replies);
  };
  await step(`Open: ${NUMBERS.title}`);
  await step('Next');
  const marks = [{ line: '70:', ok: false }];
  await step('Check my answer', { calls: [['review_work', { right: false, marks }]] });
  await step('Next');
  // Back at work that is handed in, they can hand it in again, and the tutor may say nothing of it.
  await step('Back');
  await step('Check my answer');
  await step('Next');
  await step('Next');
  await step('Next');
  await step('Hide the steps');
  await t.settle(() => useLayoutPreferences.setState({ planGuide: true }));
  await step('Done');
  await step('Start');
  await step('Done');
  expect(walk).toMatchSnapshot();
});

it('has the step on the message box of its chat while the bar is hidden', async () => {
  const Shelf = () => (
    <WorkShelf threadId={useSearch({ from: '__root__', select: (s) => s.threadId })} />
  );
  const t = await open([NUMBERS], [], <Shelf />);
  await t.press(`Open: ${NUMBERS.title}`);
  // Only one of the two is there.
  const shelf = () => [...t.host.querySelectorAll('.guide-shelf')].map((el) => el.textContent);
  expect(shelf()).toEqual([]);
  const { bar } = await t.press('Hide the steps');
  expect(t.host.querySelectorAll('section')).toHaveLength(1);
  expect(shelf()).toHaveLength(1);
  expect(bar).toEqual(expect.arrayContaining([NUMBERS.steps[0]!.text, 'Next']));

  // The list goes to any step, and closes.
  await t.press(`Step 1 of ${NUMBERS.steps.length}. Show all steps`);
  const listed = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const rows = listed();
  // After them the way back to the bar.
  expect(rows).toHaveLength(NUMBERS.steps.length + 1);
  rows[1]!.click();
  await t.quiet();
  expect(listed()).toEqual([]);
  expect(t.look().bar).toContain(NUMBERS.steps[1]!.text);

  await t.press(`Step 2 of ${NUMBERS.steps.length}. Show all steps`);
  await t.settle(() => listed().at(-1)!.click());
  expect(shelf()).toEqual([]);
  expect(t.look().bar).toContain('Hide the steps');
});

it('offers no way to the bar while the plan is before them, where no bar comes', async () => {
  const t = await open([NUMBERS], [], <Shelves />);
  await t.press(`Open: ${NUMBERS.title}`);
  await t.press('Hide the steps');
  const plan = { kind: 'plugin_item', id: t.planId } as const;
  await t.settle(() =>
    useWorkbenchTabs
      .getState()
      .update(t.project.id, (tabs) => revealTab(tabs, plan, { preview: false })),
  );
  await t.press(`Step 1 of ${NUMBERS.steps.length}. Show all steps`);
  expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(NUMBERS.steps.length);
});

it('has the step of each chat in that chat, also with two at once', async () => {
  const t = await open(
    [
      NUMBERS,
      { kind: 'practice', title: 'Dates', minutes: 5, steps: [{ kind: 'talk', text: 'Say it' }] },
    ],
    [],
    <Shelves />,
  );
  await t.press(`Open: ${NUMBERS.title}`);
  await t.press('Open: Dates');
  await t.press('Hide the steps');
  const words = [...t.host.querySelectorAll('.guide-shelf [role=status]')].map(
    (e) => e.textContent,
  );
  expect(words.toSorted()).toEqual([NUMBERS.steps[0]!.text, 'Say it'].toSorted());
});

it('skips the correcting when nothing was wrong', async () => {
  const steps = NUMBERS.steps.map((step, i) => (i === 2 ? { ...step, corrects: true } : step));
  const t = await open([{ ...NUMBERS, steps }]);
  await t.press(`Open: ${NUMBERS.title}`);
  await t.press('Next');
  await t.press('Check my answer', { calls: [['review_work', { right: true, marks: [] }]] });
  expect(await t.press('Next')).toMatchObject({
    bar: expect.arrayContaining(['Say your phone number to the tutor', 'Done']),
  });
});

it('tells the tutor how it went whenever they are done, also of work that it found right', async () => {
  const [, write] = NUMBERS.steps;
  const t = await open([{ ...NUMBERS, steps: [write] }]);
  await t.press(`Open: ${NUMBERS.title}`);
  await t.press('Check my answer', { calls: [['review_work', { right: true }]] });
  expect((await t.press('Done')).tutor).toEqual(['as they ticked it off']);
  const { prompt } = t.requests.findLast(({ mcpServer }) => mcpServer)!;
  expect(prompt).toContain('(planned: 25 minutes)');
  expect(prompt).toContain(
    'They handed in work 1 time. You judged it 1 time, and found nothing wrong.',
  );
});

it('counts the time that a part is before them, to the end', async () => {
  const t = await open([{ kind: 'practice', title: 'Numbers', minutes: 25 }]);
  await t.press('Open: Numbers');
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await t.press('Done');
  expect(t.item().work!.seconds).toBeGreaterThan(0);
  expect(t.item().work!.doneAt).not.toBeNull();
});

it('shows what the tutor lays out, and the quiz it makes, once they are there', async () => {
  const t = await open([{ kind: 'quiz', title: 'Numbers', minutes: 10 }]);
  const partId = t.item().id;
  const steps = [
    { kind: 'note', text: 'Write them' },
    { kind: 'quiz', text: 'Take the quiz' },
  ];
  expect(
    await t.press('Open: Numbers', {
      calls: [['study_plan_change', { change: [{ partId, steps }] }]],
    }),
  ).toMatchSnapshot('laid out');
  const quiz = {
    title: 'Numbers',
    mode: 'practice',
    items: [
      { id: 'q1', kind: 'short_answer', prompt: '70?', rubric: 'soixante-dix', topic: 'Numbers' },
    ],
  };
  const made = await t.press('Next', {
    calls: [['save_quiz', quiz]],
  });
  expect(made).toMatchSnapshot('made');
  // One that was made in another chat is linked by the tutor.
  const other = { ...quiz, title: 'Numbers, once more' };
  const chat = t.db.createThread({
    projectId: t.project.id,
    scope: 'project',
    title: 'Other',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  await t.send(chat.id, 'Another one', { calls: [['save_quiz', other]] });
  const quizId = t.db
    .listArtifacts({ projectId: t.project.id, primitive: 'assessment' })
    .find(({ title }) => title === other.title)!.id;
  const link = (id: string): Reply => ({
    calls: [['study_plan_change', { linkQuizzes: [{ partId, quizId: id }] }]],
  });
  await t.send(t.item().work!.threadId!, 'Take the other one', link(quizId));
  await t.quiet();
  expect(t.saved().items[0]).toMatchObject({ quizId });

  // What is no quiz of this part is turned down, and says why.
  await t.send(chat.id, 'Where do I stand?', {
    calls: [['save_quiz', { ...quiz, title: 'To begin with', ...START }]],
  });
  const starting = t.db
    .listArtifacts({ projectId: t.project.id, primitive: 'assessment' })
    .find(({ title }) => title === 'To begin with')!.id;
  const wrong = {
    [starting]: 'is a starting quiz',
    art_none: 'Quiz not found in project: art_none',
  };
  for (const [id, why] of Object.entries(wrong)) {
    await t.send(t.item().work!.threadId!, 'And that one', link(id));
    await t.quiet();
    expect(t.outputs.at(-1)).toMatchObject({ isError: true });
    expect(JSON.stringify(t.outputs.at(-1))).toContain(why);
    expect(t.saved().items[0]).toMatchObject({ quizId, doneOn: null });
  }
});

it('puts a part back whose quiz was deleted, and links none to what is left out', async () => {
  const quizStep = { kind: 'quiz', text: 'Take the quiz' };
  const t = await open([
    { kind: 'quiz', title: 'Numbers', minutes: 10, steps: [quizStep] },
    { kind: 'practice', title: 'Letters', minutes: 10 },
  ]);
  const [{ id: partId }] = t.items() as [ItemAtWork, ItemAtWork];
  const chat = t.db.createThread({
    projectId: t.project.id,
    scope: 'project',
    title: 'Other',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  /** What the tutor hears of one change. */
  const change = async (input: object) => {
    await t.send(chat.id, 'Change it', { calls: [['study_plan_change', input]] });
    await t.quiet();
    return t.outputs.at(-1)!;
  };
  const question = { id: 'q', kind: 'short_answer', prompt: '70?', rubric: 'soixante-dix' };
  await t.send(chat.id, 'A quiz', {
    calls: [['save_quiz', { title: 'Numbers', mode: 'practice', items: [question] }]],
  });
  const [quiz] = t.db.listArtifacts({ projectId: t.project.id, primitive: 'assessment' });
  const link = [{ partId, quizId: quiz!.id }];
  expect(await change({ linkQuizzes: link })).toMatchObject({ isError: false });
  await change({ leaveOut: [partId] });
  const refused = await change({ linkQuizzes: [{ partId, quizId: 'art_none' }] });
  expect(refused).toMatchObject({ isError: true });
  expect(JSON.stringify(refused)).toContain('is left out of the plan');

  // Its quiz is gone by now, which is nothing the tutor did in this change.
  t.db.deleteArtifact(quiz!.id);
  expect(await change({ putBack: [partId], minutesPerDay: 30 })).toMatchObject({ isError: false });
  expect(t.saved()).toMatchObject({ minutes: 30, items: [{ id: partId, leftOut: false }, {}] });
  // In the call that names it, it is.
  const again = await change({ linkQuizzes: link, minutesPerDay: 45 });
  expect(JSON.stringify(again)).toContain('Quiz not found in project');
  expect(t.saved().minutes).toBe(30);

  // One to see where to begin is not what a step waits for, and the tutor hears so.
  const save = (more: object): Reply => ({
    calls: [['save_quiz', { title: 'For the step', items: [question], ...more }]],
  });
  await t.press('Open: Numbers', save(START));
  expect(JSON.stringify(t.outputs.at(-1))).toContain('this one is not for the step');
  expect(t.item().work).toMatchObject({ quizId: null });
  // Any other one is, also when it is to show what they know.
  await t.send(t.item().work!.threadId!, 'Go on', save({ mode: 'diagnostic' }));
  expect(JSON.stringify(t.outputs.at(-1))).toContain('it opens by itself');
  expect(t.db.getArtifact(t.item().work!.quizId ?? '')).toMatchObject({ skillId: null });
});

it('leaves the rest where it is now when a part is finished, by the bar or by its quiz', async () => {
  // The day stays the same until the end, also just before midnight.
  vi.useFakeTimers({ toFake: ['Date'] });
  onTestFinished(() => void vi.useRealTimers());
  const today = dayOf(new Date());
  const day = (offset: number) => addDays(today, offset);
  const quizStep = { kind: 'quiz', text: 'Take the quiz' };
  const t = await open([
    { kind: 'practice', title: 'A', minutes: 60 },
    { kind: 'quiz', title: 'B', minutes: 60, steps: [quizStep] },
    { kind: 'practice', title: 'C', minutes: 60 },
    { kind: 'practice', title: 'D', minutes: 60 },
  ]);
  // One a day from yesterday on, which they missed, and since then a day is kept free.
  t.change((plan) => ({
    ...plan,
    items: plan.items.map((item, i) => ({ ...item, date: day(i - 1) })),
  }));
  await t.call('days.keepFree', { days: [day(2)], isFree: true, today });
  await t.quiet();
  const days = () => t.saved().items.map(({ doneOn, date }) => (doneOn ? 'done' : date));

  await t.press('Open: A');
  await t.press('Done');
  expect(days()).toEqual(['done', day(1), day(3), day(4)]);

  const question = { id: 'q', kind: 'mcq', prompt: '70?' };
  const choices = [{ text: 'soixante-dix', right: true }, { text: 'septante-dix' }];
  const quiz = { title: 'B', mode: 'practice', items: [{ ...question, choices }] };
  await t.press('Open: B', { calls: [['save_quiz', quiz]] });
  const quizId = t.item(1).work!.quizId!;
  const { run } = await t.call<{ run: { id: string } }>('assessmentRuns.start', {
    projectId: t.project.id,
    artifactId: quizId,
  });
  const [asked] = (t.db.getArtifact(quizId)!.payload as AssessmentPayload).items;
  const answers = { q: { response: asResponse(rightChoices(asked!)) } };
  await t.call('assessmentRuns.submit', { runId: run.id, answers });
  await t.quiet();
  expect(days()).toEqual(['done', 'done', day(3), day(4)]);
});

it('holds on to the item while they look at another chat, and lets go of it', async () => {
  const t = await open([NUMBERS]);
  await t.press(`Open: ${NUMBERS.title}`);
  const other = t.db.createThread({
    projectId: t.project.id,
    scope: 'project',
    title: 'Other',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  await t.settle(
    () =>
      void t.router.navigate({
        to: '.',
        search: (prev: object) => ({ ...prev, threadId: other.id }),
      } as never),
  );
  await t.quiet();
  expect(t.look()).toMatchSnapshot('another chat');
  expect(await t.press('Next')).toMatchSnapshot('they go on from there');
});

it('does an item once more, on a new page', async () => {
  const t = await open([NUMBERS]);
  await t.press(`Open: ${NUMBERS.title}`);
  await t.press('Next');
  const first = t.item().work!.noteId;
  await t.edit({ kind: 'done', done: true });
  await t.quiet();
  expect(t.look()).toMatchSnapshot('ticked off elsewhere');
  expect(await t.press(`Again: ${NUMBERS.title}`)).toMatchSnapshot('once more');
  await t.press('Next');
  expect(t.item().work!.noteId).not.toBe(first);
});
