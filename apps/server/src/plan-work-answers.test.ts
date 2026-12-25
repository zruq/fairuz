import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { setUp } from './testing/plan-work.ts';

/**
 * What `review_work` answers the tutor in the chat of a part of a plan, beside what it is told with each
 * message (`plan-work-told.test.ts`): `fixtures/plan-work-answers.txt` was made before where the learner
 * is left the plan. A difference there is one that was wanted, or a mistake. What the plan's own
 * tools answer is in the tests of its plugin (`study-plan.test.tsx`).
 */

const TODAY = new Date('2026-01-05T09:00:00');
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: TODAY }));
afterEach(() => void vi.useRealTimers());

const STEPS = [
  { kind: 'read', text: 'See how 70 is built', pageFrom: 1 },
  { kind: 'note', text: 'Write them in words', start: '70:\n\n90:', check: true },
  { kind: 'note', text: 'Correct it', pageFrom: 1, corrects: true },
  { kind: 'board', text: 'Draw it', check: true },
];
const ITEMS = [
  { kind: 'practice', title: 'Numbers', minutes: 25, steps: STEPS },
  { kind: 'practice', title: 'Dates', minutes: 25, steps: STEPS.slice(0, 1) },
  { kind: 'quiz', title: 'A quiz', minutes: 20 },
];
/** By all of the tests, for the last one. */
const answers: string[] = [];

async function plan(items: object[] = ITEMS) {
  const t = await setUp(items);
  const { db, project, outputs } = t;
  const chat = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'About it',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  const threadOf = (index = 0) => t.item(index).work?.threadId ?? chat.id;

  /** The same names for the same things in every run. */
  const names = new Map<string, string>();
  const readable = (answer: unknown) =>
    Object.entries(typeof answer === 'string' ? { answer } : (answer as object))
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
      .join('\n')
      .replaceAll(/\b([a-z]+)_[0-9a-f-]{8,}\b/g, (id, kind: string) => {
        const alike = [...names.values()].filter((name) => name.startsWith(`<${kind} `)).length;
        if (!names.has(id)) names.set(id, `<${kind} ${alike + 1}>`);
        return names.get(id)!;
      });
  const record = (name: string, from: number) => {
    const { output, isError } = outputs.slice(from).at(-1)!;
    answers.push(`=== ${name}${isError ? ' (refused)' : ''}\n${readable(output)}`);
  };

  return {
    ...t,
    /** What a tool answers in the chat of an item, or in another one. */
    async asks(name: string, tool: string, input: object, threadId = threadOf()) {
      const before = outputs.length;
      await t.send(threadId, 'And now?', { calls: [[tool, input]] });
      record(name, before);
    },
    record,
    tick: (index = 0, done = true) => t.edit({ kind: 'done', done, itemId: t.item(index).id }),
    chat,
  };
}

describe('what it answers the tutor about their work', () => {
  it('says what became of a look at their work', async () => {
    const t = await plan();
    const look = (right: boolean, ...lines: string[]) => ({
      right,
      marks: lines.map((line) => ({ line, ok: right })),
    });
    const { chat } = t;
    await t.asks('in a chat where nothing is worked on', 'review_work', look(true), chat.id);
    await t.open();
    await t.asks('at a step with nothing to look at', 'review_work', look(true));
    await t.open({ step: 1 });
    t.db.updateNotePage(t.item().work!.noteId!, { markdown: '70: soixante-dix\n\n90: nonante' });
    await t.handIn();
    await t.asks('not right', 'review_work', look(false, '90: nonante', '80: huitante'));
    await t.asks('right, with no mark', 'review_work', look(true));
    await t.open({ step: 3 });
    await t.asks('of a drawing, with a mark', 'review_work', look(false, '70: soixante-dix'));
    await t.tick();
    await t.asks('once it is ticked off', 'review_work', look(true));
    for (const [name, go] of [
      ['went on', () => t.open({ step: 1 })],
      ['began again', () => t.open({ again: true })],
      ['ticked it off', () => t.tick()],
    ] as const) {
      const before = t.outputs.length;
      const input = look(true, '70: soixante-dix');
      const threadId = t.item().work!.threadId!;
      await t.send(threadId, 'Check it', { meanwhile: go, calls: [['review_work', input]] });
      t.record(`while it looked, they ${name}`, before);
    }
  });

  it('says that it looked at other work when the step it was at is gone', async () => {
    const t = await plan();
    await t.open({ step: 1 });
    await t.handIn();
    t.change(({ items, ...now }) => ({
      ...now,
      items: items.map((item, i) => (i === 0 ? { ...item, steps: item.steps.slice(0, 1) } : item)),
    }));
    const look = { right: true, marks: [] };
    await t.asks('a look at their work after that', 'review_work', look);
    const before = t.outputs.length;
    await t.send(t.item().work!.threadId!, 'Check it', {
      meanwhile: () => t.open(),
      calls: [['review_work', look]],
    });
    t.record('and while it looked, they went on', before);
  });

  it('answers the same as before', async () => {
    const file = 'fixtures/plan-work-answers.txt';
    await expect(`${answers.join('\n\n')}\n`).toMatchFileSnapshot(file);
  });
});
