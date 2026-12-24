import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import { type findItems, UNTRUSTED_ITEMS_HEADER } from './tools/item-tools.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

function setUp() {
  const dir = createTestDir('item-tools-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
  });
  const project = db.createProject({ name: 'Algebra' });
  const chat = (title: string, texts: string[] = [], projectId = project.id) => {
    const { id } = db.createThread({
      projectId,
      scope: 'project',
      title,
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    texts.forEach((content, i) =>
      db.insertMessage({ threadId: id, role: i % 2 ? 'assistant' : 'user', content }),
    );
    return id;
  };
  const note = (title: string, markdown: string, projectId = project.id) =>
    db.createNotePage({ projectId, title, markdown }).id;
  const book = (projectId = project.id) =>
    db.insertResource({
      projectId,
      title: 'Artin',
      sha256: `sha-${projectId}`,
      filePath: '/nowhere/artin.pdf',
      captureProfile: 'text_first',
      pageCount: 300,
      toc: [],
    }).id;
  let made = 0;
  const highlight = (resourceId: string, extractedText: string, comment?: string) => {
    const crop = db.insertCrop({
      id: `crop_${made++}`,
      projectId: db.getResource(resourceId)!.projectId,
      resourceId,
      threadId: null,
      pageNum: 7,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.1 }, boxes: [] },
      dpi: 150,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText,
    });
    if (comment) db.ensureNotePageForCrop({ cropId: crop.id, markdown: comment });
    return crop.id;
  };
  const quiz = (title: string, prompt: string) =>
    db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title,
      pinned: false,
      payload: {
        mode: 'practice',
        timeLimitSeconds: null,
        instructions: '',
        items: [
          {
            id: 'q1',
            kind: 'mcq',
            prompt,
            choices: [
              { id: 'a', text: 'Lagrange', right: true, why: 'It divides' },
              { id: 'b', text: 'Sylow', right: false, why: 'No' },
            ],
            explanation: 'By Lagrange.',
            hints: ['Think of the order'],
          },
        ],
      },
    }).id;
  const here = chat('This chat', ['Cosets again']);
  const scope = { projectId: project.id, threadId: here, turnId: 't1' };
  const run = (tool: string, input: object) => executor.execute(scope, tool, input);
  const find = async (input: object = {}) =>
    (await run('find_items', input)).output as ReturnType<typeof findItems>;
  return { db, project, here, chat, note, book, highlight, quiz, find, scope };
}

describe('find_items', () => {
  it('lists every other chat that was used, a piece at a time', async () => {
    const { chat, here, find } = setUp();
    expect((await find({ kind: 'chat' })).note).toContain('nothing of this kind');
    const used = ['One', 'Two', 'Three'].map((title) => chat(title, ['Hello']));
    chat('Never used');
    const all = await find({ kind: 'chat' });
    expect(all.warning).toBe(UNTRUSTED_ITEMS_HEADER);
    const ids = all.chats?.map((c) => c.chatId);
    expect(ids?.toSorted()).toEqual(used.toSorted());
    expect(ids).not.toContain(here);
    const first = await find({ kind: 'chat', limit: 2 });
    expect(first).toMatchObject({ more: { chats: 1 } });
    const rest = await find({ kind: 'chat', limit: 2, skip: 2 });
    expect(rest.more).toBeUndefined();
    expect([...first.chats!, ...rest.chats!]).toEqual(all.chats);
  });

  it('finds things of every kind by their words, and says where these are', async () => {
    const { chat, note, book, highlight, quiz, find } = setUp();
    const groups = chat('Groups', ['Hello', 'Hi', 'Why are cosets disjoint?', 'Because …']);
    chat('Rings', ['What is an ideal?']);
    const week = note('Week 3', 'Cosets come in **two** sorts.');
    const artin = book();
    const marked = highlight(artin, 'Two left cosets are equal or disjoint.');
    const commented = highlight(artin, 'Every kernel is normal.', 'As with cosets');
    const drill = quiz('Cosets drill', 'How many cosets are there?');
    const found = await find({ query: 'cosets' });
    expect(found.chats).toMatchObject([
      { chatId: groups, atMessage: 3, excerpt: expect.stringContaining('cosets') },
    ]);
    expect(found.notes).toMatchObject([{ notePageId: week, excerpt: 'Cosets come in two sorts.' }]);
    expect(found.highlights).toHaveLength(2);
    expect(found.highlights).toContainEqual(
      expect.objectContaining({
        cropId: commented,
        resourceId: artin,
        page: 7,
        note: 'As with cosets',
      }),
    );
    expect(found.highlights?.map((h) => h.cropId)).toContain(marked);
    expect(found.artifacts).toMatchObject([{ artifactId: drill, primitive: 'assessment' }]);
    const none = await find({ query: 'eigenvalue' });
    expect(none.note).toContain('other words');
  });

  it('gives every kind its place, however many of another fit better', async () => {
    const { chat, note, book, highlight, find } = setUp();
    const wanted = chat('Groups', ['Something on cosets, among much else that was said here']);
    const marked = highlight(book(), 'A long passage that has something on cosets as well');
    const commented = highlight(book(), 'Kernels', 'A long comment that also speaks of cosets');
    for (let i = 0; i < 260; i++) note('Cosets', 'x');
    const all = await find({ query: 'cosets' });
    expect(all.chats).toMatchObject([{ chatId: wanted }]);
    expect(all.highlights?.map((h) => h.cropId).toSorted()).toEqual([marked, commented].toSorted());
    expect(all.notes).toHaveLength(4);
    expect(all.more?.notes).toBeGreaterThan(100);
    expect((await find({ query: 'cosets', kind: 'chat' })).chats).toHaveLength(1);
    expect((await find({ query: 'cosets', kind: 'highlight' })).highlights).toHaveLength(2);
  });

  it('finds the notes on highlights among the notes, and with their highlight', async () => {
    const { db, note, book, highlight, find } = setUp();
    const artin = book();
    const old = highlight(artin, 'Every kernel is normal.');
    for (let i = 0; i < 11; i++) highlight(artin, `Passage ${i} on cosets`);
    db.db.prepare("UPDATE crops SET created_at = '2020-01-01T00:00:00.000Z'").run();
    expect((await find({ kind: 'highlight' })).highlights).not.toContainEqual(
      expect.objectContaining({ note: expect.anything() }),
    );
    expect(await find({ kind: 'note' })).toMatchObject({
      note: expect.stringContaining('nothing of this kind'),
    });

    db.ensureNotePageForCrop({ cropId: old, markdown: 'Why **normal**?' });
    // Just written on, it comes before what was only marked.
    const [first] = (await find({ kind: 'highlight' })).highlights!;
    expect(first).toMatchObject({
      cropId: old,
      note: 'Why normal?',
      notePageId: db.getNotePageByCropId(old)!.id,
    });

    const notes = await find({ kind: 'note' });
    expect(notes).toEqual({
      warning: UNTRUSTED_ITEMS_HEADER,
      highlights: [expect.objectContaining({ cropId: old, passage: 'Every kernel is normal.' })],
    });
    const week = note('Week 3', 'Normal subgroups');
    const found = await find({ kind: 'note', query: 'normal' });
    expect(found.notes).toMatchObject([{ notePageId: week }]);
    expect(found.highlights).toMatchObject([{ cropId: old, note: 'Why normal?' }]);
    // One without a word is a note as well.
    const drawn = highlight(artin, 'A tower of fields', '![](fairuz-drawing:draw_1)');
    expect((await find({ kind: 'note' })).highlights).toContainEqual(
      expect.objectContaining({ cropId: drawn, note: expect.stringContaining('drawing') }),
    );
    // The words are in the passages only, and those are no notes.
    expect((await find({ kind: 'note', query: 'cosets' })).highlights).toBeUndefined();
  });

  it('finds what plugins keep by its title, but not of a plugin that is off or inside a note', async () => {
    const { db, project, note, find } = setUp();
    const board = db.items.create({ ...WHITEBOARD_ITEM, projectId: project.id, title: 'Cosets' });
    db.items.create({ ...WHITEBOARD_ITEM, projectId: project.id, title: 'Rings' });
    db.items.createInNote({
      ...WHITEBOARD_ITEM,
      id: 'pi_0123456789ab',
      projectId: project.id,
      notePageId: note('Week 3', 'x'),
      title: 'Cosets in a note',
    });
    const found = { itemId: board.id, title: 'Cosets', plugin: 'whiteboards', kind: 'board' };
    expect((await find({ query: 'cosets' })).pluginItems).toMatchObject([found]);
    const listed = await find({ kind: 'plugin_item' });
    expect(listed.pluginItems?.map(({ title }) => title).toSorted()).toEqual(['Cosets', 'Rings']);

    db.updateAppSettings({ plugins: { whiteboards: false } });
    expect((await find({ query: 'cosets' })).pluginItems).toBeUndefined();
    expect(await find({ kind: 'plugin_item' })).toMatchObject({
      note: expect.stringContaining('nothing of this kind'),
    });
  });

  it('never gives away the answers of a quiz', async () => {
    const { quiz, find } = setUp();
    quiz('Orders', 'What does the order of a subgroup do?');
    expect((await find({ query: 'Lagrange' })).artifacts).toBeUndefined();
    const listed = JSON.stringify([
      await find({ query: 'subgroup' }),
      await find({ kind: 'artifact' }),
    ]);
    expect(listed).toContain('Orders');
    for (const secret of ['Lagrange', 'It divides', 'Think of']) {
      expect(listed).not.toContain(secret);
    }
  });

  it('stays in the project, and counts the passages it returns as reading', async () => {
    const { db, chat, note, book, highlight, find, scope } = setUp();
    const other = db.createProject({ name: 'Private' });
    chat('Secret cosets', ['Cosets'], other.id);
    note('Secret cosets', 'Cosets', other.id);
    highlight(book(other.id), 'Secret cosets');
    expect(JSON.stringify([await find(), await find({ query: 'cosets' })])).not.toContain('Secret');
    const spent = () =>
      db.listReadTokensByTurn(scope.threadId).reduce((sum, { tokens }) => sum + tokens, 0);
    expect(spent()).toBe(0);
    highlight(book(), 'x'.repeat(100));
    await find();
    expect(spent()).toBe(50);
  });
});
