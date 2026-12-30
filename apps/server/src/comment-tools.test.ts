import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Crop, marksInResult } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { textPdf } from './test-pdf.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import type { describeComments } from './tools/comment-tools.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

const PAGES = [
  [
    'The feeble reports of the scribes.',
    'They slew many, and the scribes wrote',
    'of the scribes.',
  ],
  ['Their jargon was not Arabic.'],
  [''],
];

async function setUp() {
  const dir = createTestDir('comment-tools-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const library = new LibraryService(db, paths, new PdfiumService());
  const changed: string[] = [];
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library,
    profile: new ProfileService(paths.profilePath),
    onMarksChanged: (_, resourceId) => changed.push(resourceId),
  });
  const project = db.createProject({ name: 'History' });
  const sourcePath = join(dir, 'history.pdf');
  writeFileSync(sourcePath, textPdf(PAGES));
  const book = await library.importResource({ projectId: project.id, sourcePath });
  const threadId = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'Chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  }).id;
  const run = async (tool: string, input: object, scope: object = {}) => {
    const { output, isError } = await executor.execute(
      { projectId: project.id, threadId, turnId: 't1', ...scope },
      tool,
      { resourceId: book.id, ...input },
    );
    if (isError) throw new Error(JSON.stringify(output));
    return output;
  };
  const comment = async (comments: unknown, input: object = {}) =>
    (await run('comment_on_passages', { comments, ...input })) as ReturnType<
      typeof describeComments
    >;
  /** The words that each stands on, and what it says. */
  const there = () =>
    db
      .listCrops({ projectId: project.id, kind: 'marks' })
      .flatMap(({ extractedText, marginNote }) =>
        marginNote ? [[extractedText, marginNote.text, marginNote.said]] : [],
      );
  return { db, library, project, book, threadId, changed, run, comment, there };
}

describe('comment_on_passages', () => {
  it('puts each comment on its own words', async () => {
    const { comment, there, changed, book } = await setUp();
    const output = await comment([
      { pageNum: 1, firstWords: 'feeble', comment: 'Weak, not to be relied on.' },
      { pageNum: 1, firstWords: 'slew', comment: 'Killed.' },
      { pageNum: 2, firstWords: 'Their jargon', lastWords: 'not Arabic', comment: 'Berber.' },
    ]);
    expect(output.commented.map(({ pageNum }) => pageNum)).toEqual([1, 1, 2]);
    expect(output).not.toHaveProperty('notWritten');
    expect(there()).toEqual([
      ['feeble', 'Weak, not to be relied on.', ''],
      ['slew', 'Killed.', ''],
      ['Their jargon was not Arabic.', 'Berber.', ''],
    ]);
    expect(changed).toEqual([book.id]);
    expect(marksInResult('comment_on_passages', output).marked?.cropIds).toHaveLength(3);
  });

  it('asks which one is meant where a word is there several times, and underlines only that', async () => {
    const { comment, there } = await setUp();
    const scribes = { pageNum: 1, firstWords: 'scribes', comment: 'Those who copied books.' };
    const { notWritten = [], commented } = await comment([scribes]);
    expect(commented).toEqual([]);
    expect(notWritten[0]).toMatchObject({ pageNum: 1, firstWords: 'scribes' });
    const { why = '' } = notWritten[0] ?? {};
    expect(why).toContain('more than once');
    const around = /2\. "([^"]+)"/.exec(why)![1]!;
    expect(around).toContain('wrote');
    expect((await comment([{ ...scribes, around }])).commented).toHaveLength(1);
    expect(there()).toEqual([['scribes', 'Those who copied books.', '']]);
  });

  it('writes the others when one is wrong, and says what is wrong with it', async () => {
    const { comment, there } = await setUp();
    const { notWritten } = await comment([
      { pageNum: 1, firstWords: 'feeble' },
      { firstWords: 'feeble', comment: 'Where?' },
      { pageNum: 2, firstWords: 'lattice', comment: 'Not there.' },
      { pageNum: 1, firstWords: 'slew', comment: 'x'.repeat(5_000) },
      'slew',
      { cropId: 'nothing', comment: 'Lost.' },
      { pageNum: 1, firstWords: 'slew', lastWords: '', bbox: null, comment: 'Killed.' },
      { pageNum: 1, bbox: { x: 10, y: 20, width: 300, height: 40 }, comment: 'In pixels.' },
    ]);
    expect(there()).toEqual([['slew', 'Killed.', '']]);
    expect(notWritten?.map(({ why }) => why)).toEqual([
      expect.stringContaining('no `comment`'),
      expect.stringContaining('pageNum'),
      expect.stringContaining('not found'),
      expect.stringContaining('`comment`'),
      expect.any(String),
      expect.stringContaining('cropId'),
      expect.stringContaining('from 0 to 1'),
    ]);
  });

  it('changes a comment, by its words or its id, and keeps what they said there', async () => {
    const { comment, there } = await setUp();
    const slew = { pageNum: 1, firstWords: 'slew' };
    const { commented } = await comment([{ ...slew, comment: 'Killed.' }]);
    const { cropId } = commented[0]!;
    await comment([{ cropId, theySaid: 'Like “slay”' }]);
    await comment([{ ...slew, comment: 'Killed, in old English.' }]);
    expect(there()).toEqual([['slew', 'Killed, in old English.', 'Like “slay”']]);
    await comment(JSON.stringify([{ cropId, comment: 'Past of slay.' }]));
    expect(there()).toEqual([['slew', 'Past of slay.', 'Like “slay”']]);
  });

  it('does not bring back what was said at one that was taken off', async () => {
    const { comment, there, library } = await setUp();
    const slew = { pageNum: 1, firstWords: 'slew', comment: 'Killed.' };
    const { commented } = await comment([{ ...slew, theySaid: 'Slay!' }]);
    await library.changeMarks([commented[0]!.cropId], 'removed');
    await comment([slew]);
    expect(there()).toEqual([['slew', 'Killed.', '']]);
  });

  it('says when a passage goes on, and leaves alone what the learner made their own', async () => {
    const { comment, there, library } = await setUp();
    const runsOn = {
      pageNum: 1,
      firstWords: 'of the scribes.',
      around: '2',
      lastWords: 'not Arabic',
    };
    const { commented } = await comment([{ ...runsOn, comment: 'Both.' }]);
    expect(commented).toMatchObject([{ underlined: 'to the end of this page' }]);
    await library.changeMarks([commented[0]!.cropId], 'highlight');
    const { notWritten } = await comment([{ ...runsOn, comment: 'Again.' }]);
    expect(notWritten?.[0]?.why).toContain('append_to_note');
    expect(there()).toEqual([]);
  });

  it('knows which reply said what, so that each can be taken back alone', async () => {
    const { db, there, run, project } = await setUp();
    const chat = () => {
      const thread = db.createThread({
        projectId: project.id,
        scope: 'project',
        title: 'Chat',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      const turnId = `turn of ${thread.id}`;
      const messageId = `message of ${thread.id}`;
      const message = { id: messageId, threadId: thread.id, role: 'user' as const, content: 'Hi' };
      db.insertMessage({ ...message, turnId });
      const again = () =>
        db.rewindThreadToMessage({ threadId: thread.id, messageId, turnId: `${turnId} again` });
      return { scope: { threadId: thread.id, turnId }, again };
    };
    const slew = { pageNum: 1, firstWords: 'slew' };
    const write = ({ scope }: ReturnType<typeof chat>, said: object) =>
      run('comment_on_passages', { comments: [{ ...slew, ...said }] }, scope);

    // What another chat put on top stays, with the words of the learner in it.
    const [a, b] = [chat(), chat()];
    await write(a, { comment: 'One' });
    await write(b, { comment: 'Two', theySaid: 'Mine' });
    a.again();
    expect(there()).toEqual([['slew', 'Two', 'Mine']]);
    b.again();
    expect(there()).toEqual([]);

    // One from the middle does not come back with those above it.
    const [c, d, e] = [chat(), chat(), chat()];
    await write(c, { comment: 'One' });
    await write(d, { comment: 'Two' });
    await write(e, { comment: 'Three' });
    d.again();
    expect(there()).toEqual([['slew', 'Three', '']]);
    e.again();
    expect(there()).toEqual([['slew', 'One', '']]);
    // One that no reply is known for, as from an older version, is never taken back.
    db.db.exec(
      `UPDATE crops SET made_in = NULL, margin_note_json = '{"text":"Old","said":"Mine"}'`,
    );
    const f = chat();
    await write(f, { comment: 'New' });
    f.again();
    expect(there()).toEqual([['slew', 'Old', 'Mine']]);

    // A mark that two made stays until both are gone, also when one put it in place of the others.
    const marks = () => db.listCrops({ projectId: project.id, kind: 'marks' }).length - 1;
    const mark = ({ scope }: ReturnType<typeof chat>, words: string[], replace = false) =>
      run(
        'mark_passages',
        { marks: words.map((firstWords) => ({ pageNum: 1, firstWords })), replace },
        scope,
      );
    const [g, h] = [chat(), chat()];
    await mark(g, ['feeble', 'slew many']);
    await mark(h, ['feeble'], true);
    expect(marks()).toBe(1);
    h.again();
    expect(marks()).toBe(1);
    g.again();
    expect(marks()).toBe(0);
  });

  it('writes on what the learner highlighted, and leaves that as it is', async () => {
    const { comment, there, db, library, book, project, run } = await setUp();
    const { marked } = (await run('mark_passages', {
      marks: [{ pageNum: 1, firstWords: 'feeble reports' }],
    })) as { marked: { cropId: string }[] };
    const { cropId } = marked[0]!;
    await library.changeMarks([cropId], 'highlight');
    await comment([{ cropId, comment: 'He means the storytellers.' }]);
    expect(there()).toEqual([['feeble reports', 'He means the storytellers.', '']]);
    const highlights = db.listCrops({ projectId: project.id, resourceId: book.id });
    expect(highlights.map(({ id }: Crop) => id)).toEqual([cropId]);
  });

  it('stands on a part of a page without text', async () => {
    const { comment, there } = await setUp();
    const bbox = { x: 0.1, y: 0.1, width: 0.3, height: 0.1 };
    expect((await comment([{ pageNum: 3, bbox, comment: 'A seal.' }])).commented).toHaveLength(1);
    expect(there()).toEqual([['', 'A seal.', '']]);
  });

  it('takes off its own, but not what the learner said, nor what is not a comment', async () => {
    const { comment, there, run } = await setUp();
    const { commented } = await comment([
      { pageNum: 1, firstWords: 'feeble', comment: 'Weak.' },
      { pageNum: 1, firstWords: 'slew', comment: 'Killed.', theySaid: 'Slay!' },
    ]);
    const { marked } = (await run('mark_passages', {
      marks: [{ pageNum: 2, firstWords: 'Their jargon' }],
    })) as { marked: { cropId: string }[] };
    const [feeble, slew] = commented.map(({ cropId }) => cropId);
    const output = await comment(undefined, { remove: [feeble, feeble, slew, marked[0]!.cropId] });
    expect(output).toMatchObject({ removed: 1, notRemoved: [{ cropId: slew }, {}] });
    expect(marksInResult('comment_on_passages', output)).toEqual({ unmarked: 1 });
    expect(there()).toEqual([['slew', 'Killed.', 'Slay!']]);
    // Marks are replaced without them.
    await run('mark_passages', { replace: true });
    expect(there()).toHaveLength(1);
  });

  it('keeps one that it writes anew on words whose comment it takes off in the same call', async () => {
    const { comment, there } = await setUp();
    const slew = { pageNum: 1, firstWords: 'slew' };
    const { commented } = await comment([
      { ...slew, comment: 'Killed.' },
      { pageNum: 1, firstWords: 'feeble', comment: 'Weak.' },
    ]);
    const output = await comment([{ ...slew, comment: 'Past of slay.' }], {
      remove: commented.map(({ cropId }) => cropId),
    });
    expect(output).toMatchObject({ commented: [{ cropId: commented[0]!.cropId }], removed: 1 });
    expect(there()).toEqual([['slew', 'Past of slay.', '']]);
  });

  it('needs a chat, a file of the project and something to say', async () => {
    const { run, db } = await setUp();
    const comments = [{ pageNum: 1, firstWords: 'slew', comment: 'Killed.' }];
    const other = db.createProject({ name: 'Other' });
    const tool = 'comment_on_passages';
    await expect(run(tool, { comments }, { projectId: other.id })).rejects.toThrow();
    await expect(run(tool, { comments }, { threadId: undefined })).rejects.toThrow('chat');
    await expect(run(tool, {})).rejects.toThrow('Pass the comments');
  });
});
