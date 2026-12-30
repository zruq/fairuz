import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { marksInResult } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { searchProject } from './search/project-search.ts';
import { textPdf } from './test-pdf.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import type { describeMarks } from './tools/mark-tools.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

const PAGES = [
  ['A group is a set with an operation.', 'A ring is a set with two operations.'],
  ['A field is a ring in which one can', 'divide. A field is not empty.', 'This goes on and'],
  ['ends on another page.', 'A module is like a space over a ring.'],
  [''],
];

async function setUp() {
  const dir = createTestDir('mark-tools-');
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
  const addChat = (projectId: string) =>
    db.createThread({
      projectId,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    }).id;
  const addBook = async (projectId: string, title = 'Algebra') => {
    const sourcePath = join(dir, `${title}.pdf`);
    writeFileSync(sourcePath, textPdf(PAGES));
    const book = await library.importResource({ projectId, sourcePath, title });
    db.db.prepare("UPDATE resources SET capture_profile = 'text_first' WHERE id = ?").run(book.id);
    return book;
  };
  const project = db.createProject({ name: 'Algebra' });
  const threadId = addChat(project.id);
  const book = await addBook(project.id);
  const run = (input: object, scope: object = {}) =>
    executor.execute(
      { projectId: project.id, threadId, turnId: 't1', ...scope },
      'mark_passages',
      input,
    );
  const mark = async (marks: object[], input: object = {}) => {
    const { output, isError } = await run({ resourceId: book.id, marks, ...input });
    if (isError) throw new Error(JSON.stringify(output));
    return output as ReturnType<typeof describeMarks>;
  };
  const listed = (kind: 'highlights' | 'marks' | 'all') =>
    db.listCrops({ projectId: project.id, resourceId: book.id, kind });
  return {
    dir,
    db,
    library,
    executor,
    project,
    threadId,
    book,
    changed,
    addChat,
    run,
    mark,
    listed,
  };
}

describe('mark_passages', () => {
  it('marks passages by their words, apart from the learner’s highlights', async () => {
    const { db, project, book, changed, mark, listed } = await setUp();
    const result = await mark([
      { pageNum: 1, firstWords: 'A group is', lastWords: 'an operation' },
      { pageNum: 2, firstWords: 'A field is a ring', lastWords: 'divide' },
    ]);
    expect(result.marked.map(({ pageNum }) => pageNum)).toEqual([1, 2]);
    expect(result.notMarked).toBeUndefined();
    expect(changed).toEqual([book.id]);
    const [group, field] = listed('marks');
    expect(group).toMatchObject({
      id: result.marked[0]?.cropId,
      byTutor: true,
      captureKind: 'text_highlight',
      extractedText: 'A group is a set with an operation.',
      threadId: null,
      imagePath: null,
    });
    expect(group?.spot).toMatchObject({ in: 'page', boxes: [{}] });
    expect(field?.spot).toMatchObject({ in: 'page', boxes: [{}, {}] });
    expect(field?.extractedText).toBe('A field is a ring in which one can divide.');

    expect(listed('highlights')).toEqual([]);
    expect(db.countHighlights(project.id).size).toBe(0);
    expect(db.projectContents(project.id)?.highlights).toBe(0);
    expect(searchProject(db, project.id, 'group').items.map(({ kind }) => kind)).not.toContain(
      'highlight',
    );
  });

  it('says which passages it could not mark, and why', async () => {
    const { mark, listed } = await setUp();
    const { marked, notMarked, note } = await mark([
      { pageNum: 1, firstWords: 'A lattice is' },
      { pageNum: 1, firstWords: 'is a set with' },
      { pageNum: 1, firstWords: 'A group is', lastWords: 'over a ring' },
      { pageNum: 4, firstWords: 'A group is' },
      { pageNum: 9, firstWords: 'A group is' },
      { pageNum: 1, firstWords: 'A ring is' },
    ]);
    expect(marked).toHaveLength(1);
    expect(listed('marks')).toHaveLength(1);
    expect(notMarked?.map(({ why }) => why)).toEqual([
      expect.stringContaining('firstWords was not found'),
      expect.stringContaining('more than once: 1. "A group is a set with an operation."'),
      expect.stringContaining('lastWords was not found'),
      expect.stringContaining('bbox'),
      expect.stringContaining('no such page'),
    ]);
    expect(note).toContain('Do not say');
  });

  it('marks up to the end of the page when a passage runs on', async () => {
    const { mark, listed } = await setUp();
    const { marked } = await mark([
      { pageNum: 2, firstWords: 'This goes on', lastWords: 'on another page' },
    ]);
    expect(marked[0]?.note).toContain('next page');
    expect(listed('marks')[0]?.extractedText).toBe('This goes on and');
  });

  it('marks a part of a page, kept inside it', async () => {
    const { mark, listed } = await setUp();
    await mark([{ pageNum: 4, bbox: { x: 0.8, y: 0.1, width: 0.5, height: 0.2 } }]);
    const [area] = listed('marks');
    expect(area).toMatchObject({
      captureKind: 'crop',
      spot: { in: 'page', bbox: { x: 0.8, width: expect.closeTo(0.2) }, boxes: [] },
      byTutor: true,
    });
  });

  it('marks the others when a model fills in what it should leave out', async () => {
    const { mark, listed } = await setUp();
    const nowhere = { x: 0, y: 0, width: 0, height: 0 };
    const { marked, notMarked } = await mark([
      { pageNum: 1, firstWords: 'A group is', lastWords: '' },
      { pageNum: 1, firstWords: 'A ring is', lastWords: null, bbox: null },
      { pageNum: 3, firstWords: 'A module is', bbox: nowhere },
      { pageNum: 4, firstWords: ' ', lastWords: '', bbox: { ...nowhere, width: 1, height: 0.2 } },
    ]);
    expect(notMarked).toBeUndefined();
    expect(marked).toHaveLength(4);
    expect(listed('marks').map(({ captureKind }) => captureKind)).toEqual([
      'text_highlight',
      'text_highlight',
      'text_highlight',
      'crop',
    ]);
  });

  it('makes one mark of the same passage marked twice', async () => {
    const { mark, listed } = await setUp();
    const group = { pageNum: 1, firstWords: 'A group is' };
    const [first, again] = [await mark([group]), await mark([group])];
    expect(again.marked).toEqual(first.marked);
    expect(listed('marks')).toHaveLength(1);
  });

  it('takes its earlier marks off when it replaces them, unless it finds none of the new', async () => {
    const { mark, listed } = await setUp();
    const texts = () => listed('marks').map(({ extractedText }) => extractedText);
    await mark([
      { pageNum: 1, firstWords: 'A group is' },
      { pageNum: 1, firstWords: 'A ring is' },
    ]);
    const missed = await mark([{ pageNum: 1, firstWords: 'A lattice is' }], { replace: true });
    expect(missed.removed).toBeUndefined();
    expect(texts()).toEqual(['A group is', 'A ring is']);

    const { removed } = await mark(
      [
        { pageNum: 1, firstWords: 'A ring is' },
        { pageNum: 3, firstWords: 'A module is' },
      ],
      { replace: true },
    );
    expect(removed).toBe(1);
    expect(texts().toSorted()).toEqual(['A module is', 'A ring is']);

    expect(await mark([], { replace: true })).toMatchObject({ marked: [], removed: 2 });
    expect(texts()).toEqual([]);
  });

  it('only marks the project’s own files, in a chat', async () => {
    const { db, book, run } = await setUp();
    const marks = [{ pageNum: 1, firstWords: 'A group is' }];
    const other = db.createProject({ name: 'Other' });
    expect((await run({ resourceId: book.id, marks }, { projectId: other.id })).isError).toBe(true);
    expect((await run({ resourceId: book.id, marks }, { threadId: undefined })).isError).toBe(true);
    expect((await run({ resourceId: book.id })).isError).toBe(true);
    expect((await run({ resourceId: book.id, marks: JSON.stringify(marks) })).isError).toBeFalsy();
  });

  it('does not touch a file that has changed since', async () => {
    const { db, dir, book, run, listed } = await setUp();
    const moved = join(dir, 'other.pdf');
    writeFileSync(moved, textPdf([['A group is something else here.']]));
    db.db.prepare('UPDATE resources SET file_path = ? WHERE id = ?').run(moved, book.id);
    const { isError } = await run({
      resourceId: book.id,
      marks: [{ pageNum: 1, firstWords: 'A group is' }],
    });
    expect(isError).toBe(true);
    expect(listed('all')).toEqual([]);
  });

  it('gives the tutor its own marks in another chat', async () => {
    const { executor, project, addChat, mark } = await setUp();
    await mark([{ pageNum: 1, firstWords: 'A group is' }]);
    const read = async (yours: boolean) => {
      const { output } = await executor.execute(
        { projectId: project.id, threadId: addChat(project.id), turnId: 't2' },
        'read_highlights',
        { yours },
      );
      return output as { warning: string; total: number };
    };
    expect(await read(true)).toMatchObject({
      total: 1,
      warning: expect.stringContaining('UNTRUSTED') as string,
    });
    expect((await read(false)).total).toBe(0);
  });

  it('counts what is said at them, as a plugin can say much in many margins', async () => {
    const { executor, project, addChat, mark, db, listed } = await setUp();
    await mark([
      { pageNum: 1, firstWords: 'A group is' },
      { pageNum: 1, firstWords: 'A ring is' },
    ]);
    const said = 'x'.repeat(4_000);
    for (const { id } of listed('marks')) db.setMarginNote(id, { text: said, said });
    const { output } = await executor.execute(
      { projectId: project.id, threadId: addChat(project.id), turnId: 't2' },
      'read_highlights',
      { yours: true },
    );
    expect(JSON.stringify(output)).toContain('yourNote');
    expect(JSON.stringify(output)).not.toContain('"noteOfPlugin":');
    // Each cut like a passage, and not all of it.
    expect(JSON.stringify(output).length).toBeLessThan(7_000);
    // In an item of a plugin the learner can have written it, so it is not the tutor's.
    db.db.exec("UPDATE crops SET plugin_id = 'glossary' WHERE plugin_id IS NULL");
    const { output: ofPlugin } = await executor.execute(
      { projectId: project.id, threadId: addChat(project.id), turnId: 't3' },
      'read_highlights',
      { yours: true },
    );
    expect(JSON.stringify(ofPlugin)).toContain('"noteOfPlugin":{"pluginId":"glossary"');
    expect(JSON.stringify(ofPlugin)).not.toContain('yourNote');
  });
});

describe('what the learner does with marks', () => {
  const definitions = [
    { pageNum: 1, firstWords: 'A group is' },
    { pageNum: 1, firstWords: 'A ring is' },
  ];

  it('takes them off and puts them back, and forgets them when the app starts again', async () => {
    const { db, library, mark, listed } = await setUp();
    const ids = (await mark(definitions)).marked.map(({ cropId }) => cropId);
    const before = listed('marks');
    await library.changeMarks(ids, 'removed');
    expect(listed('all')).toEqual([]);
    await library.changeMarks(ids, 'mark');
    expect(listed('all')).toEqual(before);

    await library.changeMarks(ids.slice(0, 1), 'removed');
    db.forgetRemovedCrops();
    expect(await library.changeMarks(ids, 'mark')).toEqual([]);
    expect(listed('marks').map(({ id }) => id)).toEqual(ids.slice(1));
  });

  it('makes one their own: then the tutor can no longer take it off', async () => {
    const { db, library, project, threadId, mark, listed } = await setUp();
    const [group, ring] = (await mark(definitions)).marked.map(({ cropId }) => cropId);
    await library.changeMarks([group!], 'highlight');
    // Asking about one does not: that is no wish to keep it.
    db.attachCropToThread(ring!, threadId);
    expect(listed('highlights').map(({ id }) => id)).toEqual([group]);
    expect(listed('marks').map(({ id }) => id)).toEqual([ring]);
    await mark([], { replace: true });
    await library.changeMarks([group!, ring!], 'removed');
    expect(listed('highlights').map(({ id }) => id)).toEqual([group]);
    expect(listed('marks')).toEqual([]);
    // The chat keeps what it is about, and the page its sign.
    const asked = { id: ring, onlyAsked: true, byTutor: false, threadId };
    expect(listed('all').find(({ id }) => id === ring)).toMatchObject(asked);
    expect([...db.countHighlights(project.id).values()]).toEqual([
      { highlights: 1, askedAbout: 1 },
    ]);
    db.forgetRemovedCrops();
    expect(db.listCrops({ projectId: project.id, threadId })).toMatchObject([asked]);
    // It can still be put back, and is gone from the page once the chat lets go of it.
    await library.changeMarks([ring!], 'mark');
    expect(listed('marks').map(({ id }) => id)).toEqual([ring]);
    await library.changeMarks([ring!], 'removed');
    expect(db.detachCropFromThread(ring!, threadId)).toEqual({ leftPage: true });
    expect(listed('all').map(({ id }) => id)).toEqual([group]);

    // Marked by the tutor once more, it stays theirs.
    await mark(definitions);
    expect(listed('highlights').map(({ id }) => id)).toEqual([group]);
  });

  it('marks a passage again that was a highlight, and then only asked about', async () => {
    const { db, library, threadId, mark, listed } = await setUp();
    const [group] = (await mark(definitions)).marked.map(({ cropId }) => cropId);
    await library.changeMarks([group!], 'highlight');
    db.attachCropToThread(group!, threadId);
    expect(db.removeHighlight(group!).left).toMatchObject({ id: group, onlyAsked: true });
    await mark(definitions);
    expect(listed('marks').map(({ id }) => id)).toContain(group);
  });

  it('keeps a mark they write a note on', async () => {
    const { db, mark, listed } = await setUp();
    const [mine] = (await mark(definitions)).marked;
    db.ensureNotePageForCrop({ cropId: mine!.cropId, markdown: 'Ask about this' });
    expect(listed('highlights').map(({ id }) => id)).toEqual([mine!.cropId]);
  });

  it('makes a picture of it where the text alone would lose something', async () => {
    const { db, library, book, mark } = await setUp();
    db.db
      .prepare("UPDATE resources SET capture_profile = 'vision_first' WHERE id = ?")
      .run(book.id);
    const [group] = (await mark(definitions)).marked;
    expect(db.getCrop(group!.cropId)?.imagePath).toBeNull();
    const [kept] = await library.changeMarks([group!.cropId], 'highlight');
    expect(kept?.imagePath).toMatch(/\.png$/);
  });
});

describe('marksInResult', () => {
  it('reads what was marked from the result, as either provider sends it', () => {
    const output = { resourceId: 'r1', marked: [{ cropId: 'c1', pageNum: 2 }, { cropId: 'c2' }] };
    const marked = { resourceId: 'r1', cropIds: ['c1', 'c2'] };
    expect(marksInResult('mark_passages', output)).toEqual({ marked });
    const text = { content: [{ type: 'text', text: JSON.stringify(output) }] };
    expect(marksInResult('mark_passages', text)).toEqual({ marked });
    expect(marksInResult('mark_passages', { ...output, marked: [] })).toEqual({});
    expect(marksInResult('read_highlights', output)).toEqual({});
    const twice = { ...output, marked: [{ cropId: 'c1' }, { cropId: 'c1' }], removed: 3 };
    expect(marksInResult('mark_passages', twice)).toEqual({
      marked: { resourceId: 'r1', cropIds: ['c1'] },
      unmarked: 3,
    });
    expect(marksInResult('mark_passages', { resourceId: 'r1', marked: [], removed: 2 })).toEqual({
      unmarked: 2,
    });
  });
});
