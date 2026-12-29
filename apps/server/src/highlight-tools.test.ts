import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { searchHitPdfs, stepTargetFor } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { searchProject } from './search/project-search.ts';
import { textPdf } from './test-pdf.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import {
  HIGHLIGHTS_READ_MAX_CHARS,
  type readHighlights,
  UNTRUSTED_HIGHLIGHTS_HEADER,
} from './tools/highlight-tools.ts';
import type { ReadingLimits } from './tools/reading-budget.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

async function setUp(readingLimits?: Partial<ReadingLimits>) {
  const dir = createTestDir('highlight-tools-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const library = new LibraryService(db, paths, new PdfiumService());
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library,
    profile: new ProfileService(paths.profilePath),
    readingLimits,
  });
  const project = db.createProject({ name: 'Algebra' });
  const threadId = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'This chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  }).id;
  const addBook = async (title: string, projectId = project.id) => {
    const pages = Array.from({ length: 12 }, (_, i) => [`${title}, line of page ${i + 1}`]);
    const sourcePath = join(dir, `${title}.pdf`);
    writeFileSync(sourcePath, textPdf(pages));
    const book = await library.importResource({
      projectId,
      sourcePath,
      title,
    });
    // One line on a page looks like a scan.
    db.db.prepare("UPDATE resources SET capture_profile = 'text_first' WHERE id = ?").run(book.id);
    return book;
  };
  const mark = async (
    resourceId: string,
    pageNum: number,
    text: string,
    { y = 0.1, area = false, note = '', ask = false } = {},
  ) => {
    const { crop } = await library.createCapture({
      projectId: db.getResource(resourceId)!.projectId,
      resourceId,
      pageNum,
      spot: { in: 'page', bbox: { x: 0.1, y, width: 0.5, height: 0.05 }, boxes: [] },
      dpi: 96,
      captureKind: area ? 'crop' : 'text_highlight',
      extractedText: text,
      createNewThread: ask,
    });
    if (note) db.ensureNotePageForCrop({ cropId: crop.id, markdown: note });
    return crop.id;
  };
  const scope = { projectId: project.id, threadId, turnId: 't1' };
  const run = (tool: string, input: object) => executor.execute(scope, tool, input);
  const read = async (input: object = {}) => {
    const { output, images = [] } = await run('read_highlights', input);
    const result = output as ReturnType<typeof readHighlights>;
    const listed = result.files.flatMap(({ highlights }) => highlights);
    return { ...result, listed, ids: listed.map((h) => h.cropId as string), images };
  };
  const spent = () =>
    db.listReadTokensByTurn(threadId).reduce((sum, { tokens }) => sum + tokens, 0);
  return { db, project, threadId, library, addBook, mark, run, read, spent };
}

describe('read_highlights', () => {
  it('gives the passages in the order of the pages, with their notes', async () => {
    const { db, threadId, addBook, mark, read, spent } = await setUp();
    const { id: artin, sha256 } = await addBook('Artin');
    const second = await mark(artin, 9, 'Later passage');
    const lower = await mark(artin, 2, 'Lower on the page', { y: 0.7 });
    const first = await mark(artin, 2, 'Higher on the page', { note: 'Why **is** this?' });
    const all = await read();
    expect(all.warning).toBe(UNTRUSTED_HIGHLIGHTS_HEADER);
    expect(all).toMatchObject({ total: 3, files: [{ resourceId: artin, title: 'Artin' }] });
    expect(all.next).toBeUndefined();
    expect(all.ids).toEqual([first, lower, second]);
    expect(all.listed[0]).toMatchObject({
      page: 2,
      text: 'Higher on the page',
      note: { begins: 'Why is this?' },
    });
    expect(all.listed[0]).not.toHaveProperty('picture');
    // Counted as reading, though no page of its own.
    const chars = all.listed.reduce((sum, { text }) => sum + text.length, 0);
    expect(spent()).toBe(Math.ceil(chars / 2));
    expect(db.listPagesRead(sha256, { threadId })).toEqual(new Set());
    expect((await read({ withNote: true })).ids).toEqual([first]);
  });

  it('can be asked for one file and a run of its pages', async () => {
    const { addBook, mark, read, run } = await setUp();
    const artin = await addBook('Artin');
    const lang = await addBook('Lang');
    await mark(artin.id, 2, 'Before');
    const inside = [await mark(artin.id, 4, 'First'), await mark(artin.id, 6, 'Last')];
    await mark(lang.id, 5, 'Another book');
    expect((await read({ resourceId: artin.id, fromPage: 4, toPage: 6 })).ids).toEqual(inside);
    expect((await read({ resourceId: lang.id, fromPage: 6 })).note).toContain('nothing here');
    expect((await read()).total).toBe(4);
    // A page number says nothing without its book.
    expect((await run('read_highlights', { fromPage: 4 })).isError).toBe(true);
  });

  it('comes in pieces, the first with how many each section has', async () => {
    const { db, addBook, mark, read } = await setUp();
    const { id } = await addBook('Artin');
    const toc = [
      { title: 'Groups', pageNum: 1, level: 1 },
      { title: 'Rings', pageNum: 5, level: 1 },
    ];
    db.db.prepare('UPDATE resources SET toc_json = ? WHERE id = ?').run(JSON.stringify(toc), id);
    const long = 'x'.repeat(900);
    const made: string[] = [];
    for (let i = 0; i < 30; i++) {
      made.push(await mark(id, i < 20 ? 2 : 8, long, { y: 0.01 + (i % 20) * 0.03 }));
    }
    const first = await read();
    expect(first.total).toBe(30);
    expect(first.files[0]?.perSection).toEqual([
      { title: 'Groups', fromPage: 1, highlights: 20 },
      { title: 'Rings', fromPage: 5, highlights: 10 },
    ]);
    const pieces = [first];
    while (pieces.at(-1)?.next) pieces.push(await read({ skip: pieces.at(-1)!.next }));
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.flatMap(({ ids }) => ids)).toEqual(made);
    expect(pieces[1]?.files[0]).not.toHaveProperty('perSection');
    for (const { listed } of pieces) {
      expect(JSON.stringify(listed).length).toBeLessThan(HIGHLIGHTS_READ_MAX_CHARS * 1.2);
    }
  });

  it('attaches the pictures of areas when asked, at most six at a time', async () => {
    const { addBook, mark, read, spent } = await setUp();
    const { id } = await addBook('Artin');
    const text = await mark(id, 1, 'Plain words');
    const areas: string[] = [];
    for (let page = 2; page < 10; page++) areas.push(await mark(id, page, '', { area: true }));
    const without = await read();
    expect(without.images).toEqual([]);
    expect(without.listed[0]).not.toHaveProperty('picture');
    expect(without.listed[1]).toMatchObject({ area: true, picture: 'not attached' });
    expect(without.pictureNote).toContain('pictures: true');

    const before = spent();
    const first = await read({ pictures: true });
    expect(first.ids).toEqual([text, ...areas.slice(0, 6)]);
    expect(first.listed.slice(1).map((h) => h.picture)).toEqual(Array(6).fill('attached'));
    expect(first.images).toHaveLength(6);
    expect(first).toMatchObject({ next: 7 });
    expect(spent()).toBeGreaterThan(before);
    const rest = await read({ pictures: true, skip: 7 });
    expect(rest.ids).toEqual(areas.slice(6));
    expect(rest.next).toBeUndefined();
  });

  it('still gives the text at the reading limit, but no pictures', async () => {
    const { addBook, mark, read } = await setUp({ tokensPerReply: 10 });
    const { id } = await addBook('Artin');
    await mark(id, 1, 'A passage longer than the limit allows', { y: 0.01 });
    await mark(id, 2, 'Figure 1', { area: true });
    await read();
    const out = await read({ pictures: true });
    expect(out.listed.map((h) => h.text)).toEqual([
      'A passage longer than the limit allows',
      'Figure 1',
    ]);
    expect(out.images).toEqual([]);
    expect(out).toMatchObject({ limit: 'reply' });
    expect(out.listed[1]).toMatchObject({ picture: 'not attached' });
  });

  it('says that the text of a scan is only a hint', async () => {
    const { db, addBook, mark, read } = await setUp();
    const { id } = await addBook('Scan');
    const cropId = await mark(id, 1, 'G1bberish');
    db.db.prepare("UPDATE resources SET capture_profile = 'vision_first' WHERE id = ?").run(id);
    // Highlighted before it was known to be a scan, so there is no picture of it.
    expect((await read()).listed).toMatchObject([{ cropId, picture: 'none' }]);
  });

  it('names the file for the citations of a reply, and stays in the project', async () => {
    const { db, addBook, mark, read, run } = await setUp();
    const { id } = await addBook('Artin');
    await mark(id, 3, 'Mine');
    const { output } = await run('read_highlights', {});
    expect(searchHitPdfs('read_highlights', output)).toEqual([id]);
    expect(stepTargetFor('read_highlights', { resourceId: id, fromPage: 3 })).toEqual({
      kind: 'pdf',
      id,
      page: 3,
    });
    const other = db.createProject({ name: 'Private' });
    const secret = await addBook('Secret', other.id);
    await mark(secret.id, 1, 'Do not read');
    expect(JSON.stringify(await read())).not.toContain('Do not read');
    const refused = await run('read_highlights', { resourceId: secret.id });
    expect(refused.isError).toBe(true);
  });
});

describe('what the tutor only looked at', () => {
  const bbox = { x: 0.1, y: 0.1, width: 0.5, height: 0.2 };

  it('is not a highlight, until it has a note or the learner marks the same', async () => {
    const { db, project, threadId, library, addBook, read, run } = await setUp();
    const { id } = await addBook('Artin');
    const look = async (pageNum: number) => {
      const { output } = await run('crop_region', { resourceId: id, pageNum, bbox });
      return (output as { cropId: string }).cropId;
    };
    const [seen, noted, marked] = [await look(1), await look(2), await look(3)];
    expect((await read()).total).toBe(0);
    expect(searchProject(db, project.id, 'line of page').items).toEqual([]);
    expect(db.resourceContents(id)).toEqual({ highlights: 0, comments: 0, drawnPages: 0 });
    expect(db.projectContents(project.id)?.highlights).toBe(0);
    // It still belongs to the chat it was made in.
    expect(db.listCrops({ projectId: project.id, threadId }).map((c) => c.id)).toContain(seen);

    await run('append_to_note', { cropId: noted, markdown: 'Look here' });
    await library.createCapture({
      projectId: project.id,
      resourceId: id,
      pageNum: 3,
      spot: { in: 'page', bbox, boxes: [] },
      dpi: 216,
      captureKind: 'crop',
      createNewThread: false,
    });
    expect((await read()).ids).toEqual([noted, marked]);
    await look(3);
    expect((await read()).ids).toEqual([noted, marked]);
    const context = (await run('get_project_context', {})).output as { resources: object[] };
    expect(context.resources).toMatchObject([{ id, highlights: 2 }]);

    // Without its note and highlight, it is again what the tutor looked at, and nothing asked.
    expect(db.removeHighlight(noted).left).toBeNull();
    expect((await read()).ids).toEqual([marked]);
    expect(db.listCrops({ projectId: project.id, threadId }).map((c) => c.id)).toContain(noted);
  });

  it('gives what was only asked about as that, not as highlights', async () => {
    const { db, project, addBook, mark, run, read } = await setUp();
    const { id } = await addBook('Artin');
    const highlight = await mark(id, 2, 'Kept');
    const asked = await mark(id, 3, 'Asked', { ask: true });
    // A highlight that a chat is about stays one.
    await mark(id, 2, 'Kept', { ask: true });

    const { ids, listed, files } = await read();
    expect(ids).toEqual([highlight, asked]);
    expect(listed[0]).not.toHaveProperty('askedAbout');
    expect(listed[1]).toMatchObject({ text: 'Asked', askedAbout: true });
    expect(files).toMatchObject([{ total: 2 }]);
    const context = (await run('get_project_context', {})).output as { resources: object[] };
    expect(context.resources).toMatchObject([{ id, highlights: 1, askedAbout: 1 }]);

    // Everywhere else, only the highlight counts.
    expect(db.listCrops({ projectId: project.id }).map((c) => c.id)).toEqual([highlight]);
    expect(db.resourceContents(id)).toEqual({ highlights: 1, comments: 0, drawnPages: 0 });
    expect(db.projectContents(project.id)?.highlights).toBe(1);
    expect(searchProject(db, project.id, 'asked').items).not.toContainEqual(
      expect.objectContaining({ kind: 'highlight' }),
    );

    // A note makes it one.
    db.ensureNotePageForCrop({ cropId: asked, markdown: 'Why?' });
    expect((await read({ withNote: true })).listed).toMatchObject([{ cropId: asked }]);
    expect(db.resourceContents(id)).toEqual({ highlights: 2, comments: 1, drawnPages: 0 });
  });

  it('leads to the chat where it was asked, not to where the tutor had looked', async () => {
    const { db, project, threadId, addBook, run, read } = await setUp();
    const { id } = await addBook('Artin');
    const look = async () => {
      const { output } = await run('crop_region', { resourceId: id, pageNum: 1, bbox });
      return (output as { cropId: string }).cropId;
    };
    const cropId = await look();
    const asking = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Why',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    db.attachCropToThread(cropId, asking.id);
    expect(db.getCrop(cropId)).toMatchObject({ onlyAsked: true, threadId: asking.id });

    // Out of the message, looked at again by the tutor meanwhile, and back in it.
    db.detachCropFromThread(cropId, asking.id);
    expect((await read()).total).toBe(0);
    await look();
    db.attachCropToThread(cropId, asking.id);
    expect(db.getCrop(cropId)).toMatchObject({ onlyAsked: true, threadId: asking.id });
    expect((await read()).listed).toMatchObject([{ cropId, askedAbout: true }]);

    // With that chat gone, nobody asks about it.
    db.deleteThread(asking.id);
    expect((await read()).total).toBe(0);
    expect(db.listCrops({ projectId: project.id, threadId })).toHaveLength(1);
  });
});
