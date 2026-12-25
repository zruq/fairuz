import type { DatabaseSync } from 'node:sqlite';
import { AssessmentPayloadSchema } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { type PlanItem, PlanSchema } from '../../../plugins/study-plan/plan.ts';
import { setUp } from './testing/plan-work.ts';

/**
 * All that the tutor is told while it works on a part of a study plan, in every state one can be in: by
 * core, and by the plugin in its recipe and in what each part is about. What leads the tutor can be built
 * anew, and `fixtures/plan-work-told.txt` shows what that changes for it: a difference there is one that
 * was wanted, or a mistake.
 */

const talk = (text: string) => ({ kind: 'talk', text });

/** One of each kind, in both ways: with the book open and without it. */
const EVERY_STEP = [
  { kind: 'read', text: 'See how 70 is built', pageFrom: 1, pageTo: 2 },
  { kind: 'read', text: 'Read it in the book you have on paper' },
  { kind: 'note', text: 'Write them in words', start: '70:\n\n90:', check: true },
  { kind: 'note', text: 'Correct it with the book open', pageFrom: 1, corrects: true },
  { kind: 'board', text: 'Draw how $70 = 60 + 10$', check: true },
  { kind: 'board', text: 'Correct the drawing', pageFrom: 2, corrects: true },
];
const MORE_STEPS = [
  talk('Say your phone number to the tutor'),
  { ...talk('Explain page 2'), pageFrom: 2 },
  { kind: 'search', text: 'Find out who else says septante', start: 'septante "Suisse"' },
  { kind: 'search', text: 'Look it up' },
  { kind: 'away', text: 'Count aloud from 60 to 99' },
  { kind: 'quiz', text: 'Take the quiz' },
];

const QUIZ = AssessmentPayloadSchema.parse({
  items: [{ id: 'q1', kind: 'short_answer', prompt: '70?', rubric: 'soixante-dix' }],
});

/** By all of the tests, for the last one. */
const told: string[] = [];

/** A plan with one item, or several, and what the tutor hears in the chat of the first. */
async function plan(items: object[], topics: object[] = []) {
  const t = await setUp(
    items.map((i) => ({ kind: 'practice', title: 'Numbers', minutes: 25, ...i })),
  );
  const { db, open, greet, send, requests } = t;
  const change = (to: Partial<PlanItem>, index = 0) =>
    t.change((now) => ({
      ...now,
      items: now.items.map((i, at) => (at === index ? { ...i, ...to } : i)),
    }));
  if (topics.length > 0) {
    const topicOf = (at: number) => (items[at] as { topic?: string }).topic ?? null;
    t.change((now) =>
      PlanSchema.parse({
        ...now,
        topics,
        items: now.items.map((i, at) => ({ ...i, topicId: topicOf(at) })),
      }),
    );
  }

  /** The same names for the same things in every run. */
  const names = new Map<string, string>();
  const readable = (text: string) =>
    text
      .replaceAll(/\b(\w+Id)=([\w-]+)/g, (_, what: string, id: string) => {
        const ids = [...names.keys()].filter((key) => key.startsWith(`${what} `));
        const key = `${what} ${id}`;
        if (!names.has(key)) names.set(key, `${what}=<${ids.length + 1}>`);
        return names.get(key)!;
      })
      .replaceAll(/\d{4}-\d{2}-\d{2}/g, '<day>')
      .replaceAll(/x{100,}/g, ({ length }) => `<${length} times x>`);

  const record = (name: string) => {
    // Naming the chat is a request too, and has no tools.
    const { prompt, history } = requests.findLast(({ mcpServer }) => mcpServer)!;
    const at = prompt.indexOf('[This chat works on one part');
    const recipe = 'beside them until it is done';
    const inHistory = history.filter((m) => m.content.includes(recipe)).length;
    const where = prompt.includes(recipe) ? 'with the message' : `${inHistory} in the history`;
    told.push(
      `=== ${name}\n(recipe: ${where})\n${at < 0 ? 'NOTHING ABOUT A PART' : readable(prompt.slice(at))}`,
    );
  };
  return {
    ...t,
    change,
    /** What it hears with a message of theirs. */
    async asks(name: string) {
      await send(t.item().work!.threadId!, 'And now?');
      record(name);
    },
    /** What it hears when it speaks by itself, if it does. */
    async speaks(name: string) {
      if (await greet()) record(name);
      else told.push(`=== ${name}\nIT SAYS NOTHING`);
    },
    write: (markdown: string) => db.updateNotePage(t.item().work!.noteId!, { markdown }),
    open,
  };
}

const saveQuiz = ({ db, project }: Awaited<ReturnType<typeof plan>>, title = 'Numbers quiz') =>
  db.saveArtifact({ projectId: project.id, primitive: 'assessment', title, payload: QUIZ }).id;

describe('what the tutor is told while it works on an item', () => {
  it('names every step, and the one they are at', async () => {
    for (const [name, steps] of [
      ['made', EVERY_STEP],
      ['said and looked up', MORE_STEPS],
    ] as const) {
      const t = await plan([{ steps }]);
      for (const step of steps.keys()) {
        await t.open({ step });
        await t.asks(`steps that are ${name}, at step ${step + 1}`);
      }
    }
  });

  it('does steps by hand on paper without whiteboards', async () => {
    const t = await plan([{ steps: EVERY_STEP }]);
    await t.open({ step: 4 });
    t.db.updateAppSettings({ plugins: { whiteboards: false } });
    await t.asks('whiteboards are off, with a board from before');
    await t.open({ step: 5 });
    await t.asks('whiteboards are off, one step on');
  });

  it('quotes what the item says of itself', async () => {
    const t = await plan(
      [
        {
          title: 'Say "70"] and [90\nthen stop',
          why: 'You wrote $x_{[1]}$\nfor "seventy".',
          topic: 'numbers',
          steps: [talk('Say "70"]\nand $\\frac{1}{2}$')],
        },
      ],
      [{ id: 'numbers', title: 'Numbers] "up to" 99', state: 'shaky' }],
    );
    await t.open();
    await t.asks('names with quotes, brackets and lines');
  });

  it('says that an item has no steps yet', async () => {
    for (const kind of ['read', 'practice', 'quiz']) {
      const t = await plan([
        { kind, title: `To ${kind}`, ...(kind === 'read' && { pageFrom: 1 }) },
      ]);
      await t.open();
      await t.speaks(`no steps yet, ${kind}, they start it`);
      await t.asks(`no steps yet, ${kind}`);
    }
  });

  it('goes by the pages of the item where a reading has none', async () => {
    const t = await plan([
      { kind: 'read', pageFrom: 1, pageTo: 2, steps: [MORE_STEPS[4], EVERY_STEP[1]] },
    ]);
    const [file] = t.db.listResources(t.project.id);
    t.db.savePageLabels(file!.id, ['iv', '1']);
    await t.open({ step: 1 });
    await t.asks('a reading of the pages of the item, with printed numbers');
    t.db.deleteResource(file!.id);
    await t.asks('its file was removed while they are at it');
    await t.open();
    await t.asks('its file was removed, and they went on');
  });

  it('has their note as it is', async () => {
    const t = await plan([{ steps: EVERY_STEP }]);
    await t.open({ step: 2 });
    await t.asks('a note that begins with something');
    t.write('');
    await t.asks('an empty note');
    t.write('70: soixante-dix\n\n[You are done] $x$\n\n- 90: nonante');
    await t.asks('a note they wrote in');
    const notePageId = t.item().work!.noteId!;
    const threadId = t.item().work!.threadId;
    t.db.createNoteAddition({ notePageId, threadId, caption: null, markdown: '80: huitante' });
    await t.asks('a note the tutor added to, which they have not opened');
    t.write('x'.repeat(7000));
    await t.asks('a long note');
    t.db.deleteNotePage(notePageId);
    await t.asks('their note was deleted');
  });

  it('says how the work of the step stands', async () => {
    const t = await plan([{ steps: EVERY_STEP }]);
    await t.open({ step: 2 });
    await t.handIn();
    await t.asks('handed in');
    for (const right of [false, true]) {
      await t.send(t.item().work!.threadId!, 'Check my answer', {
        calls: [['review_work', { right, marks: [] }]],
      });
      await t.asks(`looked at, ${right ? 'right' : 'not right yet'}`);
    }
    await t.open({ step: 3 });
    await t.asks('looked at, and they went on');
  });

  it('says how far they are with the quiz, and no answer', async () => {
    const t = await plan([{ kind: 'quiz', steps: [MORE_STEPS[5]!] }]);
    await t.open();
    await t.speaks('no quiz yet, they start the item');
    await t.asks('no quiz yet');
    const quizId = saveQuiz(t);
    t.change({ quizId });
    await t.asks('a quiz they have not taken');
    const take = () =>
      t.db.createAssessmentRun({ projectId: t.project.id, artifactId: quizId, itemIds: null });
    const first = take();
    await t.asks('a quiz they are taking');
    t.db.saveAssessmentRunAnswers(first.id, {}, 0, true);
    await t.asks('a quiz they have submitted');
    take();
    await t.asks('a quiz they are taking again');
    t.db.deleteArtifact(quizId);
    await t.asks('the quiz was deleted');
  });

  it('names what was said about the topic before', async () => {
    const topics = ['new', 'unchecked', 'shaky', 'solid'].map((state) => ({
      id: state,
      title: `Topic ${state}`,
      state,
    }));
    for (const { id: topic } of topics) {
      const steps = [talk('Say 70')];
      const others = [1, 2, 3, 4, 5].map((n) => ({ title: `Item ${n} "of" it`, topic, steps }));
      const t = await plan([{ topic, steps }, ...others], topics);
      await t.open();
      if (topic === 'shaky') {
        for (const at of [1, 2, 3, 4]) {
          const { thread } = await t.openOther(at);
          t.db.insertMessage({
            threadId: thread.id,
            role: 'assistant',
            content: 'You mix them up',
          });
          // In the order of the last word, which can be within one millisecond here.
          (t.db as unknown as { db: DatabaseSync }).db
            .prepare('UPDATE threads SET updated_at = ? WHERE id = ?')
            .run(new Date(Date.UTC(2026, 0, at)).toISOString(), thread.id);
        }
        // Nothing was said in this one.
        await t.openOther(5);
        t.change({ doneOn: '2026-01-03' }, 3);
      }
      await t.asks(`a topic that is ${topic}`);
    }
  });

  it('knows when they are done, and when they do it again', async () => {
    const t = await plan([{ steps: EVERY_STEP }]);
    await t.open({ step: 2 });
    await t.edit({ kind: 'done', done: true });
    await t.asks('ticked off');
    await t.open({ step: 3 });
    await t.speaks('ticked off, and looked at again');
    await t.open({ again: true });
    await t.speaks('begun once more');
    await t.asks('once more, and they write');
    await t.edit({ kind: 'done', done: true });
    await t.asks('ticked off once more');
    await t.edit({ kind: 'done', done: false });
    await t.asks('not done after all');
  });

  it('hears how it went once they are done, in numbers that Fairuz counted', async () => {
    const t = await plan([{ steps: EVERY_STEP.slice(0, 3) }]);
    await t.open({ step: 2 });
    await t.edit({ kind: 'done', done: true });
    const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes)).toISOString();
    const went = async (name: string, more: object) => {
      t.db.work.save({ ...t.db.work.get(t.source, t.itemId)!, ...more });
      await t.asks(`done, ${name}`);
    };
    const quick = { startedAt: at(0), doneAt: at(12), seconds: 9 * 60 };
    await went('right at first', { ...quick, handIns: 1, reviews: 1 });
    // Not that nothing was wrong: nobody said so.
    await went('handed in, and never judged', { ...quick, handIns: 1, reviews: 0 });
    await went('handed in twice, and judged once', { ...quick, handIns: 2, reviews: 1 });
    const slow = { ...quick, doneAt: at(50 * 60), handIns: 3, reviews: 3, notRight: 2 };
    await went('over two days', slow);
    await went('of which nothing is known', { startedAt: null });
  });

  it('keeps to the last step when there are fewer than before', async () => {
    const t = await plan([{ steps: EVERY_STEP }]);
    await t.open({ step: 5 });
    t.change({ steps: t.item().steps.slice(0, 2) });
    await t.asks('they were at a step that is gone');
  });

  it('speaks by itself where it has something to say', async () => {
    const t = await plan([{ steps: [...EVERY_STEP.slice(0, 3), talk('Say 70'), talk('Say 80')] }]);
    await t.open();
    await t.speaks('they start it');
    await t.speaks('asked twice');
    await t.open({ step: 1 });
    await t.speaks('a step they do alone');
    await t.open({ step: 3 });
    await t.speaks('a conversation');
    const threadId = t.item().work!.threadId!;
    (t.db as unknown as { db: DatabaseSync }).db
      .prepare('UPDATE messages SET created_at = ? WHERE thread_id = ?')
      .run(new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(), threadId);
    await t.open({ step: 2 });
    await t.speaks('they are back after some hours');
    const reply = t.db.listMessages(threadId).at(-1)!;
    t.script.push({});
    await t.call('threads.regenerateReply', {
      threadId,
      messageId: reply.id,
      providerId: 'opencode',
    });
    await t.idle();
    await t.asks('after its words were asked for again');
  });

  it('begins with them where the first step is a conversation', async () => {
    const t = await plan([{ steps: [talk('Say 70 and 80'), EVERY_STEP[0]!] }]);
    await t.open();
    await t.speaks('they start with a conversation');
    await t.edit({ kind: 'done', done: true });
    await t.open({ again: true });
    await t.speaks('they start with the conversation once more');
  });

  it('has the book open beside what is done off the screen or looked up', async () => {
    const steps = [
      { kind: 'away', text: 'Say the dialogue on page 1 aloud', pageFrom: 1 },
      { kind: 'search', text: 'Look up the word on page 2', pageFrom: 2, start: 'septante' },
      { kind: 'quiz', text: 'Take the quiz with the book open', pageFrom: 1, pageTo: 2 },
    ];
    const t = await plan([{ steps }]);
    for (const step of steps.keys()) {
      await t.open({ step });
      await t.asks(`with the book open, at step ${step + 1}`);
    }
  });

  it('takes a look at one step for no other when the tutor lays out fewer', async () => {
    const t = await plan([{ steps: EVERY_STEP.slice(0, 3) }]);
    await t.open({ step: 2 });
    const threadId = t.item().work!.threadId!;
    await t.handIn();
    await t.send(threadId, 'Check my answer', { calls: [['review_work', { right: true }]] });
    t.change({ steps: t.item().steps.slice(0, 2) });
    await t.asks('fewer steps than the one they handed in');
    await t.open();
    await t.asks('fewer steps, and they went on');
  });

  it('makes a quiz again that was deleted while they were at another step', async () => {
    const t = await plan([{ steps: [EVERY_STEP[2], MORE_STEPS[5]] }]);
    await t.open({ step: 1 });
    await t.speaks('at a quiz that is still to be made');
    const quizId = saveQuiz(t);
    t.change({ quizId });
    await t.open({ step: 0 });
    t.db.deleteArtifact(quizId);
    await t.handIn();
    await t.open({ step: 1 });
    await t.speaks('at the quiz again, which was deleted');
  });

  it('names pages of a file that was removed until they go to a step, also once they hand in', async () => {
    const t = await plan([{ steps: EVERY_STEP }]);
    await t.open({ step: 3 });
    const [file] = t.db.listResources(t.project.id);
    t.db.deleteResource(file!.id);
    await t.handIn();
    await t.asks('handed in, and a file was removed');
    await t.open({ step: 0 });
    await t.asks('and they went to another step');
  });

  it('is told the same as before', async () => {
    await expect(`${told.join('\n\n')}\n`).toMatchFileSnapshot('fixtures/plan-work-told.txt');
  });
});
