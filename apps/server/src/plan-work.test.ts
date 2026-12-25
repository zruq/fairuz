import type { DatabaseSync } from 'node:sqlite';
import {
  AssessmentPayloadSchema,
  bringsResult,
  type GreetResult,
  isUnspoken,
} from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { PlanStepSchema } from '../../../plugins/study-plan/plan.ts';
import { callRpc } from './test-support.ts';
import { OUR_MANIFESTS } from './testing/our-plugins.ts';
import { NUMBERS, type Reply, setUp } from './testing/plan-work.ts';
import { readChat } from './tools/chat-tools.ts';

const QUIZ = AssessmentPayloadSchema.parse({
  items: [{ id: 'q1', kind: 'short_answer', prompt: '70?', rubric: 'soixante-dix' }],
});

/** What a study plan has: the parts of an item of a plugin, as that plugin says them. */
describe('working on a part of a study plan', () => {
  it('opens a step with what it is done in, and keeps that for the next ones', async () => {
    const { db, item, open } = await setUp();
    expect(item().work).toBeNull();

    const first = await open();
    expect(first.thread.title).toBe(NUMBERS.title);
    expect(item().work).toMatchObject({ at: 0, threadId: first.thread.id, noteId: null });

    await open({ step: 1 });
    const { noteId } = item().work!;
    expect(db.getNotePageDetail(noteId!)).toMatchObject({
      notePage: { title: NUMBERS.title },
      markdown: '70:\n\n90:',
    });
    const third = await open({ step: 2 });
    expect(item().work).toMatchObject({ at: 2, noteId });
    expect(third.thread.id).toBe(first.thread.id);

    // What was deleted is made again, and a step that does not exist leaves them where they are.
    db.deleteNotePage(noteId!);
    db.deleteThread(first.thread.id);
    await open({ step: 2 });
    expect(item().work!.noteId).not.toBe(noteId);
    expect(item().work!.threadId).not.toBe(first.thread.id);
    await open({ step: 9 });
    expect(item().work).toMatchObject({ at: 2 });
  });

  it('keeps a result that comes before the tutor has spoken as a result', async () => {
    const { server, db, project, open, requests } = await setUp();
    const { thread } = await open();
    const quiz = db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title: 'Seventy',
      payload: {
        mode: 'practice',
        timeLimitSeconds: null,
        instructions: '',
        nextStep: 'Go on to ninety',
        items: [
          {
            id: 'q',
            kind: 'short_answer',
            prompt: '70?',
            choices: [],
            hints: [],
            expectedAnswer: 'soixante-dix',
          },
        ],
      },
    });
    const run = db.createAssessmentRun({
      projectId: project.id,
      artifactId: quiz.id,
      itemIds: null,
    });
    await callRpc(server, 'assessmentRuns.submit', {
      runId: run.id,
      answers: { q: { response: 'soixante-dix' } },
    });
    await callRpc(server, 'threads.sendMessage', {
      threadId: thread.id,
      content: '',
      providerId: 'opencode',
      quizRef: { artifactId: quiz.id, runId: run.id },
    });
    await expect.poll(() => server.providers.isBusy()).toBe(false);
    expect(bringsResult(db.listMessages(thread.id)[0]!)).toBe(true);
    expect(requests.at(-1)!.prompt).toContain('Go on to ninety');
  });

  it('tells the tutor that an item was ticked off, and not in the learner’s name', async () => {
    const { server, db, source, itemId, open, greet, edit, call, idle, requests } = await setUp();
    const { thread } = await open();
    await greet();
    await edit({ kind: 'done', done: true });
    const workRef = { source, partId: itemId };
    const tell = { threadId: thread.id, content: '', providerId: 'opencode' };
    await call('threads.sendMessage', { ...tell, workRef });
    await idle();
    const { prompt } = requests.at(-1)!;
    expect(prompt).toContain('Fairuz tells you that they have just ticked this part off.');
    expect(prompt).toContain('They have ticked it off as done.');
    expect(prompt).not.toContain('you speak first');
    const saved = db.listMessages(thread.id).at(-2)!;
    expect(saved).toMatchObject({ content: '', workRef });
    expect(bringsResult(saved)).toBe(true);
    const { messages } = readChat(db, thread.projectId, { chatId: thread.id });
    expect(messages.at(-2)).toMatchObject({ from: 'app', text: `Finished: ${NUMBERS.title}` });

    // Begun once more it is not done, so there is nothing to close: the tutor begins it with them.
    await open({ again: true });
    await expect(call('threads.sendMessage', { ...tell, workRef })).rejects.toThrow('result_gone');
    expect(await greet()).not.toBeNull();

    const gone = { source, partId: 'gone' };
    await expect(
      callRpc(server, 'threads.sendMessage', { ...tell, workRef: gone }),
    ).rejects.toThrow('result_gone');
  });

  it('has the tutor speak first, and again only where it has something to say', async () => {
    const { db, item, open, greet, requests } = await setUp();
    const { thread } = await open();
    const turn = await greet();
    expect(turn && isUnspoken(turn.userMessage)).toBe(true);
    expect(requests[0]!.prompt).toContain('They have just started this part.');
    expect(requests[0]!.prompt).toContain('beside them until it is done');
    expect(requests[0]!.prompt).toContain('"See how 70 is built" <- they are at this step');

    // Going on with the reading, or to a step of their own, needs no word.
    expect(await greet()).toBeNull();
    await open({ step: 1 });
    expect(await greet()).toBeNull();
    // The conversation begins with the tutor, once.
    await open({ step: 3 });
    expect(await greet()).not.toBeNull();
    expect(requests[1]!.prompt).toContain('begin it with them');
    expect(requests[1]!.prompt).not.toContain('beside them until it is done');
    await open({ step: 2 });
    await open({ step: 3 });
    expect(await greet()).toBeNull();
    expect(item().work).toMatchObject({ begun: ['0', '3'] });
    expect(db.listMessages(thread.id)).toHaveLength(4);
    // A session that starts over gets the recipe once, where it belongs.
    const { history } = requests[1]!;
    expect(history.filter((m) => m.content.includes('beside them until'))).toHaveLength(1);
  });

  it('keeps what was open with what the learner says, not with its own greeting', async () => {
    const { db, planId, item, open, call, script } = await setUp();
    await open();
    const activeView = { kind: 'plugin_item', itemId: planId };
    script.push({}, {});
    await call('work.greet', {
      threadId: item().work!.threadId,
      providerId: 'opencode',
      activeView,
    });
    const idle = () => db.db.prepare('SELECT count(*) AS n FROM messages').get()?.n;
    await expect.poll(idle).toBe(2);
    const threadId = item().work!.threadId;
    await call('threads.sendMessage', {
      threadId,
      content: 'Hi',
      providerId: 'opencode',
      activeView,
    });
    await expect.poll(idle).toBe(4);
    const views = db.db.prepare('SELECT content, view_json FROM messages ORDER BY rowid').all();
    expect(views.filter((row) => row.view_json).map((row) => row.content)).toEqual(['Hi']);
  });

  it('greets them when they are back after some time', async () => {
    const { db, open, greet, requests } = await setUp();
    const { thread } = await open();
    await greet();
    // As if the last word was four hours ago.
    const { db: sqlite } = db as unknown as { db: DatabaseSync };
    sqlite
      .prepare('UPDATE messages SET created_at = ? WHERE thread_id = ?')
      .run(new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(), thread.id);
    await open();
    expect(await greet()).not.toBeNull();
    expect(requests[1]!.prompt).toContain('back after some time');
  });

  it('asks again for a greeting that failed', async () => {
    const { db, open, greet, requests } = await setUp();
    const { thread } = await open();
    await greet({ fails: true });
    expect(db.listMessages(thread.id)).toHaveLength(1);
    await open();
    await greet();
    expect(db.listMessages(thread.id).map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(requests[1]!.prompt).toContain('They have just started this part.');
  });

  it('keeps quiet about a greeting that failed once they are elsewhere', async () => {
    const { db, open, greet, requests } = await setUp();
    const { thread } = await open();
    await greet();
    await open({ step: 3 });
    await greet({ fails: true });
    expect(db.listMessages(thread.id)).toHaveLength(3);
    await open({ step: 1 });
    expect(await greet()).toBeNull();
    await open({ step: 3 });
    expect(await greet()).not.toBeNull();
    expect(requests.at(-1)!.prompt).toContain('begin it with them');

    // They did it alone, and look at it again later.
    const alone = await setUp();
    await alone.open();
    await alone.greet({ fails: true });
    await alone.edit({ kind: 'done', done: true });
    await alone.open({ step: 1 });
    expect(await alone.greet()).toBeNull();
    expect(alone.requests).toHaveLength(1);
  });

  it('begins each conversation, whatever step they started with', async () => {
    const talk = (text: string) => ({ kind: 'talk', text });
    const { open, greet, requests } = await setUp([
      { ...NUMBERS, steps: [talk('Say 70'), talk('Say 80'), talk('Say 90')] },
    ]);
    await open({ step: 2 });
    await greet();
    await open({ step: 0 });
    expect(await greet()).not.toBeNull();
    expect(requests[1]!.prompt).toContain('begin it with them');
    await open({ step: 2 });
    expect(await greet()).toBeNull();
  });

  it('has a prompt of its own for a step with the tutor, for as long as they are at it', async () => {
    const task = { kind: 'talk', text: 'Say 70 and why it is built like that' };
    const read = { kind: 'read', text: 'See how 70 is built' };
    const { open, greet, send, requests } = await setUp([{ ...NUMBERS, steps: [task, read] }]);
    const { thread } = await open();
    await greet();
    await send(thread.id, 'Is it 60 and 10?');
    expect(requests).toHaveLength(2);
    for (const { prompt } of requests) {
      expect(prompt).toContain('This is a “With Fairuz” step');
      expect(prompt).toContain(`as they read it above the page: "${task.text}"`);
    }
    await open({ step: 1 });
    await send(thread.id, 'What is on this page?');
    expect(requests.at(-1)!.prompt).not.toContain('This is a “With Fairuz” step');
  });

  it('begins with the step they went to while it was still at the one before', async () => {
    const { item, open, greet, requests } = await setUp();
    await open();
    await greet({ meanwhile: () => open({ step: 3 }) });
    expect(item().work).toMatchObject({ at: 3, begun: ['0'] });
    expect(await greet()).not.toBeNull();
    expect(requests[1]!.prompt).toContain('begin it with them');
  });

  it('says that it is busy, so that it is asked again', async () => {
    const { item, open, greet, call } = await setUp();
    await open();
    let during: GreetResult | null = null;
    await greet({
      meanwhile: async () => {
        during = await call('work.greet', {
          threadId: item().work!.threadId,
          providerId: 'opencode',
        });
      },
    });
    expect(during).toEqual({ turn: null, isBusy: true });
    expect(
      await call('work.greet', { threadId: item().work!.threadId, providerId: 'opencode' }),
    ).toEqual({
      turn: null,
      isBusy: false,
    });
  });

  it('does not take an item they wrote about first for one done again', async () => {
    const { item, open, greet, send, requests } = await setUp();
    const { thread } = await open();
    await send(thread.id, 'What is this?');
    expect(item().work).toMatchObject({ begun: ['0'] });
    await open({ step: 1 });
    expect(await greet()).toBeNull();
    await open({ step: 3 });
    await greet();
    expect(requests.at(-1)!.prompt).toContain('begin it with them');
    expect(requests.at(-1)!.prompt).not.toContain('once more');
  });

  it('tells the tutor what is in the note with every message', async () => {
    const { db, item, open, greet, send } = await setUp();
    const { thread } = await open({ step: 1 });
    await greet();
    db.updateNotePage(item().work!.noteId!, { markdown: '70: soixante-dix\n\n90: neuf-dix' });
    const prompt = await send(thread.id, 'I’m stuck');
    expect(prompt).toContain('90: neuf-dix');
    expect(prompt).toContain('"Write them in words" <- they are at this step');
    expect(prompt).not.toContain('handed in the work of this step');
    expect(prompt).toContain('[End of their note]');

    // What the tutor added and they have not opened is no answer of theirs.
    db.createNoteAddition({
      notePageId: item().work!.noteId!,
      threadId: thread.id,
      caption: null,
      markdown: '80: quatre-vingts',
    });
    const next = await send(thread.id, 'And now?');
    expect(next).toContain('90: neuf-dix');
    expect(next).not.toContain('quatre-vingts');
    expect(next).toContain('What you added yourself is not in it yet');
  });

  it('names the chats of other items on the topic, without what was said in them', async () => {
    const { db, change, items, open, greet, requests } = await setUp([
      NUMBERS,
      { ...NUMBERS, title: 'Write numbers up to 69' },
      { ...NUMBERS, title: 'Order a coffee' },
    ]);
    change((plan) => ({
      ...plan,
      items: plan.items.map((i, at) => ({ ...i, topicId: at < 2 ? 'numbers' : 'cafe' })),
    }));
    const chats: string[] = [];
    for (const { id } of items().slice(1)) {
      const { thread } = await open({ itemId: id });
      db.insertMessage({ threadId: thread.id, role: 'assistant', content: 'You mix up 60 and 70' });
      chats.push(thread.id);
    }
    await open();
    await greet();
    const { prompt } = requests.at(-1)!;
    expect(prompt).toContain(`"Write numbers up to 69" (chatId=${chats[0]}, not done yet)`);
    expect(prompt).not.toContain(chats[1]);
    expect(prompt).not.toContain('You mix up 60 and 70');
  });

  it('gives the recipe to a chat they write in before the tutor has spoken', async () => {
    const { db, open, greet, send, call, idle, requests } = await setUp();
    const { thread } = await open();
    expect(await send(thread.id, 'What is this?')).toContain('beside them until it is done');
    // Once: later messages, and a greeting, find it in the history.
    expect(await send(thread.id, 'And this?')).not.toContain('beside them until it is done');
    await open({ step: 3 });
    await greet();
    const { prompt, history } = requests.at(-1)!;
    expect(prompt).toContain('begin it with them');
    expect(prompt).not.toContain('beside them until it is done');
    expect(history.filter((m) => m.content.includes('beside them until'))).toHaveLength(1);
    // Asked again, the first message is still one of theirs.
    const [first] = db.listMessages(thread.id);
    await call('threads.editMessage', {
      threadId: thread.id,
      messageId: first!.id,
      content: 'What is this one?',
      providerId: 'opencode',
    });
    await idle();
    expect(requests.at(-1)!.prompt).toContain('beside them until it is done');
    expect(requests.at(-1)!.prompt).not.toContain('you speak first');
  });

  it('keeps what the tutor thinks of their work, with a mark for each line', async () => {
    const { db, item, open, greet, send, outputs, handIn } = await setUp();
    const { thread } = await open({ step: 1 });
    await greet();
    db.updateNotePage(item().work!.noteId!, {
      markdown: '- **70:** soixante-dix\n- 90: neuf-dix',
    });
    await handIn();
    expect(item().work!.review).toBe('asked');
    const marks = [
      { line: '70: soixante-dix', ok: true },
      { line: '90: neuf-dix', ok: false },
      { line: '80: huitante', ok: false },
    ];
    const prompt = await send(thread.id, 'Check my answer', {
      calls: [['review_work', { right: false, marks }]],
    });
    expect(prompt).toContain('handed in the work of this step');
    expect(outputs.at(-1)!.output).toMatchObject({ marked: 2, notInTheNote: ['80: huitante'] });
    expect(item().work).toMatchObject({ review: 'open', marks: marks.slice(0, 2) });

    // The marks stay on the note while they correct it, and the next step starts unchecked.
    await open({ step: 2 });
    expect(item().work).toMatchObject({ review: null, marks: marks.slice(0, 2) });
  });

  it('counts how a try went, and begins anew with the next one', async () => {
    const { item, itemId, source, open, greet, send, edit, handIn, call } = await setUp();
    const spend = (seconds: number, round = 0) =>
      call('work.recordTime', { source, partId: itemId, round, seconds });
    const { thread } = await open({ step: 1 });
    await greet();
    const looks = async (right: boolean) => {
      await send(thread.id, 'Check my answer', { calls: [['review_work', { right }]] });
    };
    await spend(30);
    await spend(12);
    await handIn();
    await looks(false);
    // Looked at once more without a word about it being handed in again: the same fault.
    await looks(false);
    await handIn();
    // Pressed again, as after a reply that failed: the same work.
    await handIn();
    await looks(true);
    const { startedAt } = item().work!;
    expect(Date.parse(startedAt!)).toBeGreaterThan(Date.now() - 60_000);
    expect(item().work).toMatchObject({ seconds: 42, handIns: 2, reviews: 3, notRight: 1 });
    expect(item().work!.doneAt).toBeNull();

    // Going on is the same try, and so is taking the tick off again.
    await open({ step: 2 });
    expect(item().work).toMatchObject({ seconds: 42, handIns: 2, notRight: 1, startedAt });
    await edit({ kind: 'done', done: true });
    const { doneAt } = item().work!;
    expect(doneAt! >= startedAt!).toBe(true);
    await open();
    expect(item().work).toMatchObject({ doneAt, startedAt });
    await edit({ kind: 'done', done: false });
    expect(item().work).toMatchObject({ doneAt: null, startedAt, seconds: 42 });

    await edit({ kind: 'done', done: true });
    await open({ again: true });
    const nothing = { seconds: 0, handIns: 0, reviews: 0, notRight: 0, doneAt: null };
    expect(item().work).toMatchObject({ round: 1, ...nothing });
    // What comes late from the first try is not of this one.
    await spend(20, 0);
    expect(item().work!.seconds).toBe(0);
    await spend(20, 1);
    await edit({ kind: 'done', done: true });
    expect(item().work).toMatchObject({ seconds: 20, again: false });
    expect(item().work!.doneAt).not.toBeNull();
  });

  it('counts an answer that is made again once, by what it says now', async () => {
    const { db, item, open, greet, send, handIn, call, idle, script } = await setUp();
    const { thread } = await open({ step: 1 });
    await greet();
    await handIn();
    await send(thread.id, 'Check my answer', { calls: [['review_work', { right: false }]] });
    expect(item().work).toMatchObject({ reviews: 1, notRight: 1 });
    script.push({ calls: [['review_work', { right: true }]] });
    const { id: messageId } = db.listMessages(thread.id).at(-1)!;
    await call('threads.regenerateReply', {
      threadId: thread.id,
      messageId,
      providerId: 'opencode',
    });
    await idle();
    expect(item().work).toMatchObject({ review: 'right', reviews: 1, notRight: 0, handIns: 1 });
  });

  it('takes what it looked at for what that was when the reply began', async () => {
    const { change, item, open, handIn, send } = await setUp();
    const { thread } = await open({ step: 1 });
    const marks = [{ line: '70:', ok: false }];
    await handIn();
    await send(thread.id, 'Check my answer', { calls: [['review_work', { right: false, marks }]] });
    expect(item().work).toMatchObject({ marks });
    // It looks at the note once more, and has them draw instead. Nothing is wrong in the note now.
    await handIn();
    await send(thread.id, 'Check my answer', {
      meanwhile: async () => {
        const drawn = { kind: 'board', text: 'Draw them' } as const;
        change(
          ({ items: [only], ...plan }) => ({
            ...plan,
            items: [
              { ...only!, steps: only!.steps.map((s, i) => (i === 1 ? { ...s, ...drawn } : s)) },
            ],
          }),
          'tutor',
        );
      },
      calls: [['review_work', { right: true, marks: [] }]],
    });
    expect(item().steps[1]).toMatchObject({ kind: 'board' });
    expect(item().work).toMatchObject({ review: 'right', marks: [] });
  });

  it('does not take what the tutor thinks of one step for another', async () => {
    const { db, item, open, greet, send, edit, outputs, handIn } = await setUp();
    const { thread } = await open({ step: 1 });
    await greet();
    const { noteId } = item().work!;
    db.updateNotePage(noteId!, { markdown: '90: neuf-dix' });
    const marks = [{ line: '90: neuf-dix', ok: false }];
    // They go on to correct it before the answer is there: its marks are what they need.
    await handIn();
    await send(thread.id, 'Check my answer', {
      meanwhile: () => open({ step: 2 }),
      calls: [['review_work', { right: false, marks }]],
    });
    expect(item().work).toMatchObject({ at: 2, review: null, marks });

    // They begin again on a new page before the tutor has looked at the old one.
    await edit({ kind: 'done', done: true });
    await send(thread.id, 'I’m done', {
      meanwhile: () => open({ again: true }),
      calls: [['review_work', { right: true, marks: [] }]],
    });
    expect(item().work).toMatchObject({ at: 0, review: null, marks: [] });
    expect(outputs.at(-1)!.output).toMatchObject({ saved: false });
  });

  it('finds a line as it is written, also a task in a list', async () => {
    const { db, item, open, greet, send, outputs } = await setUp();
    const { thread } = await open({ step: 1 });
    await greet();
    const lines = ['- [ ] nous sommes', '> - vous êtes', '| tu | as |'];
    db.updateNotePage(item().work!.noteId!, { markdown: lines.join('\n') });
    await send(thread.id, 'Check my answer', {
      calls: [
        ['review_work', { right: true, marks: lines.map((line) => ({ line, ok: true })) }],
        ['review_work', { right: true, marks: [{ line: 'nous sommes', ok: true }] }],
      ],
    });
    expect(outputs.map((o) => o.output)).toEqual([
      { saved: true, marked: 3 },
      { saved: true, marked: 1 },
    ]);
  });

  it('gives a step a new board when the one it had is gone', async () => {
    const steps = [{ kind: 'board' as const, text: 'Draw the numbers', check: true }];
    const { db, item, open } = await setUp([{ ...NUMBERS, steps }]);
    await open();
    const { boardId } = item().work!;
    db.items.delete(boardId!);
    await open();
    expect(item().work!.boardId).not.toBe(boardId);
    expect(db.items.get(item().work!.boardId!)).not.toBeNull();
  });

  it('does the steps by hand on paper while whiteboards are off', async () => {
    const steps = [{ kind: 'board' as const, text: 'Draw the numbers', check: true }];
    const { db, project, item, open, greet, send, requests } = await setUp([
      { ...NUMBERS, steps },
      { ...NUMBERS, title: 'Again', steps },
    ]);
    const { thread } = await open();
    await greet();
    const { boardId } = item().work!;
    expect(boardId).not.toBeNull();
    expect(requests.at(-1)!.systemPrompt).toContain('whiteboards_draw');
    expect(requests.at(-1)!.prompt).toContain(`itemId=${boardId}`);

    db.updateAppSettings({ plugins: { whiteboards: false } });
    const prompt = await send(thread.id, 'Check my answer');
    expect(prompt).toContain('[board, without the book, on paper: they send a photo');
    expect(prompt).not.toContain(boardId);
    expect(requests.at(-1)!.systemPrompt).not.toMatch(/whiteboard/i);
    expect(prompt).not.toMatch(/whiteboard/i);

    // Nothing is made for it, and the board from before is kept.
    await open({ itemId: item(1).id });
    expect(item(1).work).toMatchObject({ at: 0, boardId: null });
    expect(item().work).toMatchObject({ boardId });
    const boards = db.items.list(project.id).filter(({ pluginId }) => pluginId === 'whiteboards');
    expect(boards).toHaveLength(1);

    db.updateAppSettings({ plugins: { whiteboards: true } });
    await open({ itemId: item(1).id });
    expect(item(1).work!.boardId).not.toBeNull();
    expect(await send(thread.id, 'And now?')).toContain(`itemId=${boardId}`);
  });

  it('goes on with another plugin that can draw when the one it began with is off', async () => {
    const steps = [{ kind: 'board' as const, text: 'Draw the numbers', check: true }];
    const sketches = { id: 'sketches', name: 'Sketches', drawing: 'page' };
    const plugins = [...OUR_MANIFESTS, sketches];
    const { db, item, open } = await setUp([{ ...NUMBERS, steps }], plugins);
    await open();
    const { boardId } = item().work!;
    db.updateAppSettings({ plugins: { whiteboards: false } });
    await open();
    const now = item().work!.boardId!;
    expect(db.items.get(now)).toMatchObject({ pluginId: 'sketches', kind: 'page' });
    // What they drew before is still there.
    expect(db.items.get(boardId!)).not.toBeNull();
    await open();
    expect(item().work!.boardId).toBe(now);
  });

  it('keeps the marks of the note while other work is looked at', async () => {
    const { db, item, open, greet, send, edit, outputs } = await setUp([
      {
        ...NUMBERS,
        steps: [
          { kind: 'note', text: 'Write', check: true },
          { kind: 'board', text: 'Draw', check: true },
        ],
      },
    ]);
    const { thread } = await open();
    await greet();
    db.updateNotePage(item().work!.noteId!, { markdown: '90: neuf-dix' });
    const marks = [{ line: '90: neuf-dix', ok: false }];
    await send(thread.id, 'Check my answer', {
      calls: [['review_work', { right: false, marks }]],
    });
    await open({ step: 1 });
    await send(thread.id, 'Check my answer', {
      calls: [['review_work', { right: true, marks: [] }]],
    });
    expect(item().work).toMatchObject({ review: 'right', marks });

    // Gone on with something else meanwhile: nothing is saved, and the tutor is told so.
    await send(thread.id, 'And now?', {
      meanwhile: () => open({ step: 0 }),
      calls: [['review_work', { right: false, marks: [] }]],
    });
    expect(outputs.at(-1)!.output).toMatchObject({ saved: false });
    expect(item().work).toMatchObject({ at: 0, review: null, marks });

    // A try without a note of its own is told apart too.
    await open({ step: 1 });
    await edit({ kind: 'done', done: true });
    await send(thread.id, 'I’m done', {
      meanwhile: async () => {
        await open({ again: true });
        await open({ step: 1 });
      },
      calls: [['review_work', { right: true, marks: [] }]],
    });
    expect(outputs.at(-1)!.output).toMatchObject({ saved: false });
    expect(item().work).toMatchObject({ round: 1, review: null });
  });

  it('does not take an answer that is made again for one about the step they are at', async () => {
    const { db, item, open, greet, send, call, idle, script, handIn } = await setUp();
    const { thread } = await open({ step: 1 });
    await greet();
    await handIn();
    const check: Reply = { calls: [['review_work', { right: false, marks: [] }]] };
    await send(thread.id, 'Check my answer', check);
    expect(item().work).toMatchObject({ review: 'open' });
    await open({ step: 2 });
    script.push(check);
    const asked = db.listMessages(thread.id).findLast((m) => m.role === 'user')!;
    await call('threads.editMessage', {
      threadId: thread.id,
      messageId: asked.id,
      content: asked.content,
      providerId: 'opencode',
    });
    await idle();
    expect(item().work).toMatchObject({ at: 2, review: null });
    // A photo of paper sent as a message counts, without handing in anything.
    await send(thread.id, 'Here is my page', check);
    expect(item().work).toMatchObject({ review: 'open' });
  });

  it('takes an answer to a message that is tried again, unless they went on since', async () => {
    const { db, item, open, greet, send, call, idle, script, outputs } = await setUp();
    const { thread } = await open({ step: 1 });
    await greet();
    const check: Reply = { calls: [['review_work', { right: true, marks: [] }]] };
    const retry = async () => {
      script.push(check);
      await call('threads.retryTurn', { threadId: thread.id, providerId: 'opencode' });
      await idle();
    };
    await send(thread.id, 'Here is my page', { fails: true });
    await retry();
    expect(item().work).toMatchObject({ at: 1, review: 'right' });

    await send(thread.id, 'Here it is once more', { fails: true });
    await open({ step: 2 });
    await retry();
    expect(item().work).toMatchObject({ at: 2, review: null });
    expect(outputs.at(-1)!.output).toMatchObject({
      saved: false,
      note: expect.stringContaining('they have not handed in the step they are at'),
    });

    // A message that never went out does not make the one before it the last one.
    const before = db.listMessages(thread.id).length;
    await expect(send(thread.id, 'And now?', { refuses: true })).rejects.toThrow();
    expect(db.listMessages(thread.id)).toHaveLength(before);
    const reply = db.listMessages(thread.id).at(-1)!;
    script.push(check);
    await call('threads.regenerateReply', {
      threadId: thread.id,
      messageId: reply.id,
      providerId: 'opencode',
    });
    await idle();
    expect(item().work).toMatchObject({ at: 2, review: null });
  });

  it('has a deleted quiz made again', async () => {
    const { db, change, project, item, open, greet, requests } = await setUp([
      { kind: 'quiz', title: 'Quiz', minutes: 10, steps: [{ kind: 'quiz', text: 'Take it' }] },
    ]);
    const { thread } = await open();
    await greet();
    const quiz = db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title: 'Numbers',
      payload: QUIZ,
    });
    change(
      ({ items: [only], ...plan }) => ({ ...plan, items: [{ ...only!, quizId: quiz.id }] }),
      'tutor',
    );
    await open();
    expect(await greet()).toBeNull();

    db.deleteArtifact(quiz.id);
    await open();
    // The plan may name it still, which nobody goes by.
    expect(item()).toMatchObject({ work: { quizId: null, threadId: thread.id } });
    const { title, items, mode } = { ...QUIZ, title: 'Numbers again' };
    const again = await greet({ calls: [['save_quiz', { title, items, mode }]] });
    expect(again).not.toBeNull();
    expect(requests.at(-1)!.prompt).toContain('begin it with them');

    // The new one is the quiz from here on, though the plan does not know it before it is taken.
    const { quizId } = item().work!;
    expect(db.getArtifact(quizId ?? '')).toMatchObject({ title: 'Numbers again' });
    await open();
    expect(item().work).toMatchObject({ quizId });
    expect(await greet()).toBeNull();
  });

  it('goes on without the pages of a file that was removed', async () => {
    const { db, item, itemId, project, open, greet, requests } = await setUp([
      { ...NUMBERS, kind: 'read', pageFrom: 1 },
    ]);
    expect(item().pages).not.toBeNull();
    for (const { id } of db.listResources(project.id)) db.deleteResource(id);
    await open();
    expect(item().id).toBe(itemId);
    await greet();
    expect(requests[0]!.prompt).toContain('1. [read, not in their files]');
  });

  it('begins an item that was only ticked off, and leaves a done one as it is', async () => {
    const { db, item, project, open, greet, edit, requests } = await setUp();
    await edit({ kind: 'done', done: true });
    await open({ step: 1 });
    expect(item().work).toMatchObject({ at: 1, again: true, round: 0 });
    await greet();
    expect(requests[0]!.prompt).toContain('<- they are at this step');
    expect(requests[0]!.prompt).not.toContain('They have ticked it off as done');

    // Looked at again once it is done, nothing is made, and the tutor stays quiet.
    await edit({ kind: 'done', done: true });
    const { noteId } = item().work!;
    await open({ step: 2 });
    expect(item().work).toMatchObject({ at: 2, again: false, noteId });
    db.deleteNotePage(noteId!);
    await open({ step: 2 });
    expect(item().work).toMatchObject({ noteId: null });
    expect(db.listNotePages(project.id)).toHaveLength(0);
    expect(await greet()).toBeNull();
  });

  it('offers that tool only in the chat of an item', async () => {
    const { db, project, open, greet, call, requests, idle } = await setUp();
    await open();
    await greet();
    expect(requests[0]!.mcpServer!.tools).toContain('review_work');
    const other = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Other',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    await call('threads.sendMessage', {
      threadId: other.id,
      content: 'Hi',
      providerId: 'opencode',
    });
    await idle();
    expect(requests[1]!.mcpServer!.tools).not.toContain('review_work');
    expect(requests[1]!.prompt).not.toContain('This chat works on one part');
  });

  it('lays out an item that has no steps when it is started', async () => {
    const { change, item, open, greet, requests } = await setUp([
      { kind: 'practice', title: 'Introduce yourself', minutes: 20 },
    ]);
    await open();
    await greet({
      meanwhile: async () => {
        const talk = {
          ...PlanStepSchema.parse({ id: 'say', kind: 'talk', text: 'Say who you are' }),
        };
        change(
          ({ items: [only], ...plan }) => ({ ...plan, items: [{ ...only!, steps: [talk] }] }),
          'tutor',
        );
      },
    });
    expect(requests[0]!.prompt).toContain('Its steps are not laid out yet');
    // It has begun with the first of them in the same reply.
    expect(item().work).toMatchObject({ begun: expect.arrayContaining(['say']) });
  });

  it('starts over on a new page, and stays done in the plan', async () => {
    const { item, open, greet, edit, requests } = await setUp();
    await open({ step: 1 });
    await greet();
    const { noteId, threadId } = item().work!;
    await edit({ kind: 'done', done: true });
    const { doneOn } = item();

    await open({ again: true });
    expect(item()).toMatchObject({ doneOn, work: { at: 0, again: true, threadId, noteId: null } });
    expect(await greet()).not.toBeNull();
    expect(requests.at(-1)!.prompt).toContain('once more');
    await open({ step: 1 });
    expect(item().work!.noteId).not.toBe(noteId);
    await edit({ kind: 'done', done: true });
    expect(item()).toMatchObject({ doneOn, work: { again: false } });
  });
});
