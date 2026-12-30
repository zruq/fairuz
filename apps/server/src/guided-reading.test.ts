import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  type GreetResult,
  type GuidedMove,
  type GuidedReading,
  isUnspoken,
  placeIn,
  READ_TOGETHER_SKILL_ID,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { GuidedReadingService, partOfNote } from './guided/guided-reading-service.ts';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { textPdf } from './test-pdf.ts';
import { callRpc, createTestDir, removeTestDir } from './test-support.ts';
import { callStudyTool } from './testing/stand-in.ts';

const running: RunningFairuzServer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

interface Reply {
  meanwhile?: () => Promise<unknown>;
  calls?: unknown[];
  /** What it says at passages, after those calls. */
  comments?: { pageNum: number; firstWords: string; comment: string; theySaid?: string }[];
  fails?: boolean;
}

const PAGES = [
  ['Nature has made people equal.', 'Everyone is content with his share.', 'Equals want the same.'],
  ['They do not trust each other.', 'So they fight for safety.', 'War is not the battle alone.'],
  ['It is like foul weather.', 'Life is short.', 'Nothing is unjust.'],
];

const CHAPTER = {
  title: 'Chapter 13',
  parts: [
    {
      title: 'The start',
      fromPage: 1,
      toPage: 1,
      lastWords: 'content with his share',
      lookFor: 'What makes people equal?',
    },
    {
      title: 'War',
      fromPage: 1,
      toPage: 2,
      lookFor: 'What does he mean by war?',
      question: 'Is it war when nobody fights?',
    },
    { title: 'The end', fromPage: 3, toPage: 3, lookFor: 'What is unjust?', question: null },
  ],
  notes: [
    { pageNum: 1, firstWords: 'made people equal', note: 'In body and mind.' },
    { pageNum: 2, firstWords: 'not the battle alone', note: 'Slow down here.' },
    { pageNum: 3, firstWords: 'Nothing is unjust', note: 'People disagree.' },
  ],
  offers: ['What did people say?'],
  next: { title: 'Chapter 14', page: 3 },
};

/** A server with a book, and a tutor that plays `script`, one entry a reply. */
async function setUp() {
  const dir = createTestDir('guided-');
  dirs.push(dir);
  const requests: ProviderTurnRequest[] = [];
  const script: Reply[] = [];
  const outputs: Array<Record<string, unknown>> = [];
  const adapter: ProviderAdapter = {
    id: 'opencode',
    displayName: 'Scripted',
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: false,
      mcp: true,
      modelSelection: true,
      permissionModes: ['default'],
    },
    probe: () =>
      Promise.resolve({
        providerId: 'opencode',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    startTurn: (request) => {
      requests.push(request);
      const { meanwhile, calls = [], comments = [], fails } = script.shift() ?? {};
      const run = async () => {
        await meanwhile?.();
        for (const input of calls) {
          const { output } = await callStudyTool(request, 'guide_reading', input);
          outputs.push(output as Record<string, unknown>);
        }
        if (comments.length > 0) {
          const input = { resourceId: book.id, comments };
          await callStudyTool(request, 'comment_on_passages', input);
        }
        if (fails) throw new Error('no connection');
        return { finalText: 'Here we go.', stopReason: 'end_turn' };
      };
      return Promise.resolve({
        turnId: request.turnId,
        done: run(),
        cancel: () => Promise.resolve(),
      });
    },
  };
  const server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
    coalesceMs: 0,
    adapterOverrides: { opencode: adapter },
  });
  running.push(server);
  const { db, library } = server;
  const project = db.createProject({ name: 'Philosophy' });
  const sourcePath = join(dir, 'book.pdf');
  writeFileSync(sourcePath, textPdf(PAGES));
  await library.importResource({ projectId: project.id, sourcePath });
  const book = db.listResources(project.id)[0]!;
  const thread = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'Reading',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });

  const call = <T>(method: string, params: unknown) => callRpc<T>(server, method, params);
  const idle = () => expect.poll(() => server.providers.isBusy()).toBe(false);
  const reading = () => db.getGuidedReading(thread.id)!;
  const send = async (content: string, reply: Reply = {}, skillId?: string) => {
    script.push(reply);
    await call('threads.sendMessage', {
      threadId: thread.id,
      content,
      providerId: 'opencode',
      skillId,
    });
    await idle();
    return requests.at(-1)!.prompt;
  };
  /** The prompt the tutor spoke to, or null when it had nothing to say. */
  const greet = async (reply: Reply = {}) => {
    script.push(reply);
    const { turn } = await call<GreetResult>('guided.greet', {
      threadId: thread.id,
      providerId: 'opencode',
    });
    if (!turn) script.pop();
    await idle();
    return turn && requests.at(-1)!.prompt;
  };
  const go = async (move: GuidedMove = 'on', from = placeIn(reading())) =>
    (await call<{ reading: GuidedReading }>('guided.go', { threadId: thread.id, from, move }))
      .reading;
  const marks = () =>
    db.listCrops({ projectId: project.id, kind: 'marks' }).map((crop) => crop.marginNote?.text);
  const begin = (more: object = {}) =>
    send(
      'Guide me through “Chapter 13”',
      { calls: [{ resourceId: book.id, ...CHAPTER, ...more }] },
      READ_TOGETHER_SKILL_ID,
    );
  return {
    server,
    db,
    project,
    book,
    thread,
    requests,
    outputs,
    script,
    call,
    idle,
    reading,
    send,
    greet,
    go,
    marks,
    begin,
  };
}

describe('reading together', () => {
  it('begins with the tutor’s parts, and shows only the notes of the first one', async () => {
    const { begin, reading, marks, greet, outputs, requests } = await setUp();
    expect(await begin()).toContain('sitting beside them');
    expect(outputs[0]).not.toHaveProperty('notFound');
    const { parts, at, stage, spoken, offers, next } = reading();
    expect(parts.map(({ end }) => end?.quote ?? null)).toEqual([
      'content with his share.',
      null,
      null,
    ]);
    expect({ at, stage, spoken, offers, next }).toEqual({
      at: 0,
      stage: 'reading',
      spoken: ['part 0'],
      offers: CHAPTER.offers,
      next: CHAPTER.next,
    });
    expect(marks()).toEqual(['In body and mind.']);
    // Its reply was its first words.
    expect(await greet()).toBeNull();
    expect(requests).toHaveLength(1);
  });

  it('goes on part by part, and asks only where there is a question', async () => {
    const { begin, go, greet, send, reading, marks, thread, db, requests } = await setUp();
    await begin();
    expect(await go()).toMatchObject({ at: 1, reached: 1, stage: 'reading' });
    expect(marks()).toEqual(['In body and mind.', 'Slow down here.']);
    const prompt = await greet();
    expect(prompt).toContain('They have gone on to part 2');
    expect(prompt).toContain('they are reading this part');
    // Its recipe is in the chat already.
    expect(prompt).not.toContain('sitting beside them');
    expect(requests[1]!.history.filter((m) => m.content.includes('sitting beside'))).toHaveLength(
      1,
    );
    expect(isUnspoken(db.listMessages(thread.id).at(-2)!)).toBe(true);
    expect(await greet()).toBeNull();

    // They stay at the part until the question was asked.
    expect(await go()).toMatchObject({ at: 1, stage: 'asked' });
    expect(await greet()).toContain('"Is it war when nobody fights?" Only the question');
    expect(reading().stage).toBe('asked');
    const { id: noteId } = db.getCrop(reading().parts[1]!.noteIds[0]!)!;
    await send('Yes, it can start any day', {
      calls: [{ keepAnswers: [{ noteId, words: 'It can start any day' }] }],
    });
    expect(reading().stage).toBe('answered');
    expect(db.getCrop(noteId)?.marginNote).toEqual({
      pluginId: null,
      text: 'Slow down here.',
      said: 'It can start any day',
    });

    expect(await go()).toMatchObject({ at: 2, stage: 'reading' });
    await greet();
    expect(await go()).toMatchObject({ at: 2, stage: 'done' });
    expect(await greet()).toContain('read it to the end');
    const { id: closing } = db.listMessages(thread.id).at(-1)!;
    expect(reading().closedIn).toBe(closing);
    expect(await greet()).toBeNull();
    await send('And then?');
    expect(reading().closedIn).toBe(closing);
  });

  it('knows the reply that closed it, also made again', async () => {
    const { begin, go, send, reading, db, thread, call, idle } = await setUp();
    await begin({ parts: [CHAPTER.parts[0]], notes: [] });
    await go();
    const last = () => db.listMessages(thread.id).at(-1)!.id;
    const again = async () => {
      const how = { threadId: thread.id, providerId: 'opencode' };
      await call('threads.regenerateReply', { ...how, messageId: last() });
      await idle();
    };
    // They wrote before the tutor spoke, so this reply is at the end.
    await send('Is that all?');
    const first = last();
    expect(reading().closedIn).toBe(first);
    await again();
    expect(last()).not.toBe(first);
    expect(reading().closedIn).toBe(last());
    const closing = last();
    await send('And then?');
    await again();
    expect(reading().closedIn).toBe(closing);
  });

  it('finds the closing reply again when making it anew failed at first', async () => {
    const { begin, go, greet, reading, db, thread, call, idle, script } = await setUp();
    await begin({ parts: [CHAPTER.parts[0]], notes: [] });
    await go();
    await greet();
    const how = { threadId: thread.id, providerId: 'opencode' };
    script.push({ fails: true });
    const { id: messageId } = db.listMessages(thread.id).at(-1)!;
    await call('threads.regenerateReply', { ...how, messageId });
    await idle();
    await call('threads.retryTurn', how);
    await idle();
    expect(reading().closedIn).toBe(db.listMessages(thread.id).at(-1)!.id);
    expect(await go()).toMatchObject({ stage: 'done' });
  });

  it('says the same again when they ask for it', async () => {
    const { begin, go, greet, call, thread, idle, requests, reading, db } = await setUp();
    await begin();
    await go();
    await go();
    await greet();
    const { id: messageId } = db.listMessages(thread.id).at(-1)!;
    await call('threads.regenerateReply', {
      threadId: thread.id,
      messageId,
      providerId: 'opencode',
    });
    await idle();
    expect(requests.at(-1)!.prompt).toContain('Only the question');
    // Asking for it again is no answer.
    expect(reading().stage).toBe('asked');
  });

  it('takes a message before the question was asked for no answer to it', async () => {
    const { begin, go, send, reading } = await setUp();
    await begin();
    await go();
    await go();
    expect(await send('What is foul weather?')).toContain('You have not asked it yet.');
    expect(reading()).toMatchObject({ stage: 'asked', at: 1 });
    // Scrolling does not answer it, and a second press at the same moment does not skip it.
    expect(await go('past')).toMatchObject({ stage: 'asked', at: 1 });
    expect(await go('on', 'part 1')).toMatchObject({ stage: 'asked', at: 1 });
    // Skipped: they go on.
    expect(await go()).toMatchObject({ at: 2, stage: 'reading' });
  });

  it('comes along when they read past the end of a part, once', async () => {
    const { begin, go, marks } = await setUp();
    await begin();
    await go('past');
    // The question is not asked behind their back, and the same end is not passed twice.
    expect(await go('past')).toMatchObject({ at: 2, stage: 'reading' });
    expect(await go('past', 'part 1')).toMatchObject({ at: 2 });
    expect(await go('on', 'part 0')).toMatchObject({ at: 2, stage: 'reading' });
    // The end is for them to say.
    expect(await go('past')).toMatchObject({ at: 2, stage: 'reading' });
    expect(marks()).toHaveLength(3);
  });

  it('is quiet when they go back, and does not ask the same again', async () => {
    const { begin, go, greet } = await setUp();
    await begin();
    for (const _ of [1, 2]) {
      await go();
      await greet();
    }
    expect(await go({ part: 0 })).toMatchObject({ at: 0, reached: 1, stage: 'reading' });
    expect(await greet()).toBeNull();
    await go();
    expect(await go()).toMatchObject({ at: 2, stage: 'reading' });
  });

  it('says where they were when they come back after some time', async () => {
    const { begin, db, thread, greet, go } = await setUp();
    await begin();
    const { db: sqlite } = db as unknown as { db: DatabaseSync };
    sqlite
      .prepare('UPDATE messages SET created_at = ? WHERE thread_id = ?')
      .run(new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(), thread.id);
    expect(await go('resume')).toMatchObject({ at: 0, stage: 'reading' });
    expect(await greet()).toContain('back after some time');
    expect(await greet()).toBeNull();
  });

  it('asks again for words that failed, and says when it is busy', async () => {
    const { begin, go, greet, call, thread, script, idle, db } = await setUp();
    await begin();
    await go();
    await greet({ fails: true });
    expect(db.listMessages(thread.id)).toHaveLength(3);
    expect(await greet()).toContain('part 2');
    expect(db.listMessages(thread.id)).toHaveLength(4);

    await go({ part: 2 });
    let release = () => {};
    script.push({ meanwhile: () => new Promise<void>((resolve) => (release = resolve)) });
    const how = { threadId: thread.id, providerId: 'opencode' };
    await call('threads.sendMessage', { ...how, content: 'What is that?' });
    expect(await call('guided.greet', how)).toEqual({ turn: null, isBusy: true });
    release();
    await idle();
    // It was told where they are with that message.
    expect(await greet()).toBeNull();
  });

  it('says what is not in the file, and takes it again', async () => {
    const { begin, outputs, reading, send, marks } = await setUp();
    const [first, ...rest] = CHAPTER.parts;
    await begin({
      parts: [{ ...first, lastWords: 'words of another book' }, ...rest],
      notes: [
        { pageNum: 2, firstWords: 'not in there', note: 'Lost.' },
        { pageNum: 1, note: 'Nowhere.' },
      ],
    });
    expect(outputs[0]!.notFound).toHaveLength(3);
    expect(reading().parts.map(({ end }) => end)).toEqual([null, null, null]);
    expect(marks()).toEqual([]);
    await send('go on', {
      calls: [
        {
          ends: [{ part: 1, lastWords: 'content with his share' }],
          notes: [{ pageNum: 1, firstWords: 'content with his share', note: 'A joke.' }],
        },
      ],
    });
    expect(reading().parts[0]!.end?.quote).toBe('content with his share.');
    expect(marks()).toEqual(['A joke.']);
  });

  it('makes only the parts still to come anew', async () => {
    const { begin, go, send, reading, outputs } = await setUp();
    await begin();
    const rest = { title: 'The rest', fromPage: 2, toPage: 3, lookFor: 'What follows?' };
    await send('Make it shorter', { calls: [{ fromPart: 2, parts: [rest] }] });
    expect(reading().parts.map(({ title }) => title)).toEqual(['The start', 'The rest']);
    await go();
    await send('And again', { calls: [{ fromPart: 2, parts: [rest] }] });
    expect(JSON.stringify(outputs.at(-1))).toContain('only the parts after it');
    // Another one in the same chat begins at its own start.
    await send('Now read page 3 with me', {
      calls: [{ title: 'Page 3', parts: [{ ...rest, fromPage: 3 }] }],
    });
    expect(reading()).toMatchObject({ title: 'Page 3', at: 0, reached: 0, spoken: ['part 0'] });
  });

  it('goes on with parts that are added once all was read', async () => {
    const { begin, go, greet, send, reading, marks } = await setUp();
    await begin({ parts: [CHAPTER.parts[0]], notes: [] });
    await go();
    await greet();
    expect(reading()).toMatchObject({ stage: 'done', spoken: ['part 0', 'end'] });
    const more = { title: 'War', fromPage: 1, toPage: 2, lookFor: 'What is war?' };
    const note = { pageNum: 2, firstWords: 'not the battle alone', note: 'Slow down here.' };
    await send('Go on with me', { calls: [{ fromPart: 2, parts: [more], notes: [note] }] });
    expect(reading()).toMatchObject({ at: 1, stage: 'reading', closedIn: null });
    expect(reading().spoken).toEqual(['part 0', 'part 1']);
    expect(marks()).toEqual(['Slow down here.']);
    expect(await go()).toMatchObject({ stage: 'done' });
    expect(await greet()).toContain('read it to the end');
  });

  it('changes nothing about the parts when it gets none', async () => {
    const { begin, go, send, reading, marks } = await setUp();
    await begin();
    await go();
    const titles = CHAPTER.parts.map(({ title }) => title);
    const note = { pageNum: 3, firstWords: 'Life is short', note: 'Famous.' };
    await send('And a note', { calls: [{ fromPart: 3, notes: [note] }] });
    expect(reading().parts.map(({ title }) => title)).toEqual(titles);
    // Both wait for the last part.
    expect(reading().parts[2]!.waiting).toHaveLength(2);
    expect(marks()).toHaveLength(2);
    const [noteId] = reading().parts[1]!.noteIds;
    for (const fromPart of [2, 1]) {
      await send('Yes', { calls: [{ fromPart, keepAnswers: [{ noteId, words: 'Any day' }] }] });
      expect(reading()).toMatchObject({ at: 1, parts: { length: 3 } });
    }
    expect(await go()).toMatchObject({ stage: 'asked' });
  });

  it('begins from any part when nothing was read yet', async () => {
    const { begin, outputs, reading } = await setUp();
    await begin({ fromPart: 1 });
    expect(outputs[0]).not.toHaveProperty('notFound');
    expect(reading().parts).toHaveLength(3);
  });

  it('stays quiet after a reply that was stopped or failed, until they go on', async () => {
    const { book, db, go, greet, reading, send, thread, script, call, idle } = await setUp();
    // The first reply: the reading is there, and the tutor has said nothing yet.
    await send(
      'Guide me through “Chapter 13”',
      { calls: [{ resourceId: book.id, ...CHAPTER }], fails: true },
      READ_TOGETHER_SKILL_ID,
    );
    expect(reading()).toMatchObject({ at: 0, spoken: [] });
    expect(await greet()).toBeNull();
    // They try it again: the same message, and one set of notes.
    script.push({ calls: [{ resourceId: book.id, ...CHAPTER }] });
    await call('threads.retryTurn', { threadId: thread.id, providerId: 'opencode' });
    await idle();
    expect(reading().spoken).toEqual(['part 0']);
    expect(db.listCrops({ projectId: thread.projectId, kind: 'marks' })).toHaveLength(1);
    // A question at a part it has said nothing about yet.
    await go();
    await send('What is foul weather?', { fails: true });
    expect(await greet()).toBeNull();
    await go({ part: 2 });
    expect(await greet()).toContain('They have gone on to part 3');
  });

  it('does not take them back to the start when they go on after a first reply that failed', async () => {
    const { book, go, greet, send } = await setUp();
    await send(
      'Guide me through “Chapter 13”',
      { calls: [{ resourceId: book.id, ...CHAPTER }], fails: true },
      READ_TOGETHER_SKILL_ID,
    );
    await go();
    const prompt = await greet();
    expect(prompt).toContain('They have gone on to part 2');
    expect(prompt).not.toContain('got no reply');
  });

  it('answers a question that got no reply when they come back to it, also after a restart', async () => {
    const { begin, db, server, thread, reading, send, greet, go } = await setUp();
    await begin();
    await send('What is foul weather?', { fails: true });
    db.db.prepare('UPDATE messages SET created_at = ?').run('2026-01-01T00:00:00.000Z');
    expect(await greet()).toBeNull();
    await go('resume');
    const prompt = await greet();
    expect(prompt).toContain('They are back after some time');
    expect(prompt).toContain('got no reply: "What is foul weather?"');
    // Nothing is known of what was asked for before.
    const restarted = new GuidedReadingService({ db, library: server.library });
    expect(restarted.hasMovedOn(thread)).toBe(false);
    restarted.go({ threadId: thread.id, from: placeIn(reading()), move: 'on' });
    expect(restarted.hasMovedOn(thread)).toBe(true);
  });

  it('answers a question that got no reply along with the next part', async () => {
    const { begin, go, greet, send, db, thread } = await setUp();
    await begin();
    await send('What is foul weather?', { fails: true });
    // Where they are, nothing is new: it waits for them to try again.
    expect(await greet()).toBeNull();
    await go();
    const prompt = await greet();
    expect(prompt).toContain('They have gone on to part 2');
    expect(prompt).toContain('got no reply: "What is foul weather?"');
    expect(db.listMessages(thread.id).map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
      'user',
      'assistant',
    ]);
  });

  it('puts parts right after the last one when they are said to come later', async () => {
    const { begin, send, reading } = await setUp();
    await begin({ parts: [CHAPTER.parts[0]], notes: [] });
    const more = { title: 'War', fromPage: 1, toPage: 2, lookFor: 'What is war?' };
    await send('More', { calls: [{ fromPart: 5, parts: [more] }] });
    expect(reading().parts.map(({ title }) => title)).toEqual(['The start', 'War']);
  });

  it('keeps what they said at a passage that gets another note', async () => {
    const { begin, send, reading, db } = await setUp();
    await begin();
    const [noteId] = reading().parts[0]!.noteIds;
    await send('Even in strength?', { calls: [{ keepAnswers: [{ noteId, words: 'Even so' }] }] });
    const note = { ...CHAPTER.notes[0], note: 'Better put.' };
    await send('Say it better', { calls: [{ notes: [note] }] });
    expect(db.getCrop(noteId!)?.marginNote).toMatchObject({
      text: 'Better put.',
      said: 'Even so',
    });
  });

  it('does not leave two sets of notes when its first reply is made again', async () => {
    const { begin, call, db, thread, book, script, idle, marks, send, reading } = await setUp();
    await begin();
    script.push({
      calls: [{ resourceId: book.id, ...CHAPTER, notes: [{ ...CHAPTER.notes[0], note: 'New.' }] }],
    });
    await call('threads.regenerateReply', {
      threadId: thread.id,
      messageId: db.listMessages(thread.id).at(-1)!.id,
      providerId: 'opencode',
    });
    await idle();
    expect(marks()).toEqual(['New.']);
    // Asked for with another message, it is another reading: the notes of this one stay.
    const page = { title: 'Page 3', fromPage: 3, toPage: 3, lookFor: 'What is unjust?' };
    const note = { pageNum: 3, firstWords: 'Life is short', note: 'Famous.' };
    await send('Now page 3', { calls: [{ title: 'Page 3', parts: [page], notes: [note] }] });
    expect(reading().title).toBe('Page 3');
    expect(marks()).toEqual(['New.', 'Famous.']);
  });

  it('has the comments that the tutor writes on its pages, and lets go of them with their reply', async () => {
    const { call, db, thread, book, script, idle, marks, send, reading } = await setUp();
    const { notes: _, ...chapter } = CHAPTER;
    const calls = [{ resourceId: book.id, ...chapter }];
    const [equal, unjust] = [
      { pageNum: 1, firstWords: 'made people equal', comment: 'In body and mind.' },
      { pageNum: 3, firstWords: 'Nothing is unjust', comment: 'People disagree.' },
    ];
    script.push({ calls, comments: [equal, unjust] });
    await call('threads.sendMessage', {
      threadId: thread.id,
      content: 'Guide me',
      providerId: 'opencode',
      skillId: READ_TOGETHER_SKILL_ID,
    });
    await idle();
    // Each is there at once, and belongs to the part it stands in.
    expect(marks()).toEqual(['In body and mind.', 'People disagree.']);
    expect(reading().parts.map(({ noteIds }) => noteIds.length)).toEqual([1, 0, 1]);
    const [cropId] = reading().parts[0]!.noteIds;
    const later = { pageNum: 2, firstWords: 'not the battle alone', comment: 'Slow down.' };
    expect(await send('And here?', { comments: [later] })).toContain(
      `"In body and mind." (cropId=${cropId}, page 1)`,
    );
    expect(reading().parts.map(({ noteIds }) => noteIds.length)).toEqual([1, 1, 1]);

    const again = async (reply: Reply, content?: string) => {
      script.push(reply);
      const messages = db.listMessages(thread.id);
      await (content
        ? call('threads.editMessage', {
            threadId: thread.id,
            messageId: messages[0]!.id,
            content,
            providerId: 'opencode',
          })
        : call('threads.regenerateReply', {
            threadId: thread.id,
            messageId: messages.at(-1)!.id,
            providerId: 'opencode',
          }));
      await idle();
    };
    await again({});
    expect(marks()).toEqual(['In body and mind.', 'People disagree.']);
    // Put right in the same reply, the reading still has them.
    await again({ calls: [...calls, ...calls], comments: [equal] }, 'Guide me through it');
    expect(marks()).toEqual(['In body and mind.']);
    expect(reading().parts.map(({ noteIds }) => noteIds.length)).toEqual([1, 0, 0]);
  });

  it('takes back only what the reply itself wrote when that is made again', async () => {
    const { call, db, thread, project, script, idle, marks, send } = await setUp();
    const equal = { pageNum: 1, firstWords: 'made people equal' };
    const other = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Another chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    script.push({
      comments: [{ ...equal, comment: 'In body and mind.', theySaid: 'Also in strength?' }],
    });
    await call('threads.sendMessage', {
      threadId: other.id,
      content: 'Hi',
      providerId: 'opencode',
    });
    await idle();
    const said = () =>
      db
        .listCrops({ projectId: project.id, kind: 'marks' })
        .map(({ marginNote }) => [marginNote?.text, marginNote?.said]);

    // Another chat says something else there, twice, and something of its own.
    const mine = { pageNum: 3, firstWords: 'Nothing is unjust', comment: 'People disagree.' };
    await send('And you?', { comments: [{ ...equal, comment: 'Wrong.' }, mine] });
    await send('Sure?', { comments: [{ ...equal, comment: 'Wronger.', theySaid: 'No.' }] });
    expect(said()).toEqual([
      ['Wronger.', 'No.'],
      ['People disagree.', ''],
    ]);
    const [first] = db.listMessages(thread.id);
    script.push({ fails: true, comments: [{ ...mine, comment: 'Stopped here.' }] });
    await call('threads.editMessage', {
      threadId: thread.id,
      messageId: first!.id,
      content: 'And you two?',
      providerId: 'opencode',
    });
    await idle();
    expect(said()).toEqual([
      ['In body and mind.', 'Also in strength?'],
      ['Stopped here.', ''],
    ]);
    // It failed before it said anything, so only the message knows of it.
    script.push({});
    await call('threads.retryTurn', { threadId: thread.id, providerId: 'opencode' });
    await idle();
    expect(marks()).toEqual(['In body and mind.']);
  });

  it('keeps comments with a reading whose parts are made anew, and none of another file', async () => {
    const { db, thread, book, project, send, reading, server } = await setUp();
    const { notes: _, ...chapter } = CHAPTER;
    const last = { pageNum: 3, firstWords: 'Nothing is unjust', comment: 'People disagree.' };
    await send('Guide me', { calls: [{ resourceId: book.id, ...chapter }], comments: [last] });
    const anew = { title: 'The rest', fromPage: 2, toPage: 3, lookFor: 'What is war?' };
    await send('Shorter', { calls: [{ fromPart: 2, parts: [anew] }] });
    expect(reading().parts.map(({ noteIds }) => noteIds.length)).toEqual([0, 1]);

    const sourcePath = join(dirs.at(-1)!, 'other.pdf');
    writeFileSync(sourcePath, textPdf([...PAGES, ['One page more.']]));
    const twin = await server.library.importResource({ projectId: project.id, sourcePath });
    expect(twin.id).not.toBe(book.id);
    await send('The other', {
      calls: [
        { resourceId: book.id, ...chapter },
        { resourceId: twin.id, ...chapter },
      ],
    });
    expect(db.getGuidedReading(thread.id)!.parts.flatMap(({ noteIds }) => noteIds)).toEqual([]);
  });

  it('keeps its notes apart from marks, also on the same words', async () => {
    const { begin, book, db, server, project, marks, send } = await setUp();
    const { library } = server;
    const same = { pageNum: 1, firstWords: 'made people equal' };
    // The learner made a mark of the tutor's on these words their own.
    const { outcomes } = await library.markPassages(book, [same]);
    const [made] = outcomes;
    if (!made || !('crop' in made)) throw new Error('not marked');
    await library.changeMarks([made.crop.id], 'highlight');
    await begin();
    expect(marks()).toEqual(['In body and mind.']);
    // Marks made in place of the earlier ones leave the notes alone.
    await library.markPassages(book, [{ pageNum: 3, firstWords: 'foul weather' }]);
    await library.markPassages(book, [{ pageNum: 3, firstWords: 'Life is short' }], {
      replace: true,
    });
    expect(marks()).toEqual(['In body and mind.', undefined]);
    expect(db.listCrops({ projectId: project.id })).toHaveLength(1);
    await send('Thanks');
  });

  it('leaves its notes in the file when the chat goes', async () => {
    const { begin, db, thread, project, marks, call } = await setUp();
    await begin();
    await call('threads.delete', { threadId: thread.id });
    expect(db.listGuidedReadings(project.id)).toEqual([]);
    expect(marks()).toEqual(['In body and mind.']);
  });

  it('keeps a note when the learner asks about its passage', async () => {
    const { begin, db, thread, reading } = await setUp();
    await begin();
    const [id] = reading().parts[0]!.noteIds;
    db.attachCropToThread(id!, thread.id);
    expect(db.getCrop(id!)).toMatchObject({ byTutor: true, marginNote: { said: '' } });
    // Taken off the page, it still is what the chat is about.
    db.changeMarks([id!], 'removed');
    db.forgetRemovedCrops();
    expect(db.getCrop(id!)?.extractedText).toContain('made people equal');
    expect(db.listShownCrops([id!])).toMatchObject([
      { byTutor: false, onlyAsked: true, marginNote: null },
    ]);
    // Highlighted, it is the learner's, without the note they took off, and can be removed.
    expect(db.changeMarks([id!], 'highlight')).toMatchObject([
      { byTutor: false, onlyAsked: false, marginNote: null },
    ]);
    expect(db.removeHighlight(id!).left).toMatchObject({ onlyAsked: true, marginNote: null });
    db.deleteThread(thread.id);
    expect(db.listShownCrops([id!])).toEqual([]);
    db.forgetRemovedCrops();
    expect(db.getCrop(id!)).toBeNull();
  });
});

describe('the part a note is in', () => {
  const part = (from: number, to: number, endsAt?: number, at: number | null = null) => ({
    title: 'p',
    from,
    to,
    lookFor: '?',
    question: '',
    end:
      endsAt === undefined
        ? null
        : {
            pageNum: to,
            spot: {
              in: 'page' as const,
              bbox: { x: 0, y: endsAt, width: 1, height: 0.02 },
              boxes: [{ x: 0, y: endsAt, width: 1, height: 0.02 }],
            },
            quote: 'the end',
            at,
          },
    waiting: [],
    noteIds: [],
  });
  const note = (pageNum: number, y: number, at: number | null = null) => ({
    pageNum,
    at,
    spot: { in: 'page' as const, bbox: { x: 0, y, width: 0.5, height: 0.02 }, boxes: [] },
  });

  it('is decided by the end of the part on a page that two share', () => {
    const parts = [part(1, 2, 0.4), part(2, 4)];
    expect(partOfNote(parts, note(1, 0.9), 0)).toBe(0);
    expect(partOfNote(parts, note(2, 0.4), 0)).toBe(0);
    expect(partOfNote(parts, note(2, 0.5), 0)).toBe(1);
    expect(partOfNote(parts, note(9, 0.5), 1)).toBe(1);
  });

  it('is decided by the letters in a text', () => {
    const at = (start: number, end: number) => ({ in: 'text' as const, part: 0, start, end });
    const parts = [
      { ...part(1, 2, 0), end: { pageNum: 2, spot: at(900, 960), quote: 'the end', at: null } },
      part(2, 4),
    ];
    expect(partOfNote(parts, { pageNum: 2, spot: at(910, 940), at: null }, 0)).toBe(0);
    expect(partOfNote(parts, { pageNum: 2, spot: at(961, 990), at: null }, 0)).toBe(1);
  });

  it('goes by the order of reading where a page has columns', () => {
    // The first part ends low in the first column.
    const parts = [part(1, 1, 0.8, 900), part(1, 1)];
    expect(partOfNote(parts, note(1, 0.2, 1200), 0)).toBe(1);
    expect(partOfNote(parts, note(1, 0.7, 700), 0)).toBe(0);
    // In the last words of the part itself.
    expect(partOfNote(parts, note(1, 0.8, 904), 0)).toBe(0);
  });
});
