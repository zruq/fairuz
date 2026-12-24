import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type NormalizedBBox, RpcEventEnvelopeSchema } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { textPdf } from './test-pdf.ts';
import type { buildRecentActivity } from './tools/navigation-tools.ts';
import {
  FAIRUZ_STUDY_TOOLS,
  FairuzToolExecutor,
  type OpenItemRequest,
} from './tools/tool-handlers.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';
import { closedAfterTest, removeTestDir } from './test-support.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

function setup() {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'navigation-tools-'));
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const opened: OpenItemRequest[] = [];
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
    onItemOpenRequested: (request) => opened.push(request),
  });
  const project = db.createProject({ name: 'Algebra' });
  const thread = addThread(db, project.id, 'This chat');
  const scope = { projectId: project.id, threadId: thread.id, turnId: 't1' };
  const run = (tool: string, input: unknown) => executor.execute(scope, tool, input);
  return { db, dir, executor, project, thread, scope, run, opened };
}

function addThread(db: FairuzDatabase, projectId: string, title: string) {
  return db.createThread({
    projectId,
    scope: 'project',
    title,
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
}

function addPdf(
  db: FairuzDatabase,
  projectId: string,
  title = 'Artin',
  pageCount = 300,
  filePath = `/nowhere/${title}.pdf`,
) {
  return db.insertResource({
    projectId,
    title,
    sha256: existsSync(filePath)
      ? createHash('sha256').update(readFileSync(filePath)).digest('hex')
      : `sha-${title}`,
    filePath,
    captureProfile: 'text_first',
    pageCount,
    toc: [],
  });
}

describe('open_item', () => {
  it('is registered once, with get_recent_activity', () => {
    const names = FAIRUZ_STUDY_TOOLS.map((t) => t.name);
    expect(names.filter((n) => n === 'open_item')).toHaveLength(1);
    expect(names.filter((n) => n === 'get_recent_activity')).toHaveLength(1);
  });

  it('asks the chat’s window to open a PDF page', async () => {
    const { db, project, thread, run, opened } = setup();
    const pdf = addPdf(db, project.id);
    const out = await run('open_item', { kind: 'pdf', id: pdf.id, page: 42, beside: true });
    expect(out.isError).toBe(false);
    expect(out.output).toMatchObject({
      opened: { kind: 'pdf', id: pdf.id, title: 'Artin', page: 42, pageCount: 300 },
    });
    expect(opened).toEqual([
      {
        projectId: project.id,
        threadId: thread.id,
        item: { kind: 'pdf', id: pdf.id, title: 'Artin', page: 42 },
        beside: true,
        turnId: 't1',
      },
    ]);
    const event = { kind: 'item.open_requested', ...opened[0] };
    expect(RpcEventEnvelopeSchema.parse({ type: 'event', event }).event).toEqual(event);
  });

  it('opens a PDF at its last page when no page is given', async () => {
    const { db, project, run, opened } = setup();
    const pdf = addPdf(db, project.id);
    await run('open_item', { kind: 'pdf', id: pdf.id });
    expect(opened[0]?.item.page).toBeUndefined();
    db.recordResourceView(pdf.id, 88);
    await run('open_item', { kind: 'pdf', id: pdf.id });
    expect(opened[1]?.item.page).toBe(88);
  });

  it('opens the page with a printed number, and names both numbers', async () => {
    const { db, project, executor, run, opened } = setup();
    const pdf = addPdf(db, project.id, 'Artin', 7);
    db.savePageLabels(pdf.id, ['i', 'ii', 'iii', '1', '2', '3', '1']);
    const out = await run('open_item', { kind: 'pdf', id: pdf.id, printedPage: '2' });
    expect(out.output).toMatchObject({ opened: { page: 5, printedPage: '2' } });
    await run('open_item', { kind: 'pdf', id: pdf.id, printedPage: 3 });
    expect(opened.map((o) => o.item.page)).toEqual([5, 6]);

    const error = async (input: object) =>
      JSON.stringify((await run('open_item', { kind: 'pdf', id: pdf.id, ...input })).output);
    expect(await error({ printedPage: '1' })).toContain('PDF pages 4, 7');
    expect(await error({ printedPage: '9' })).toContain('i–iii (PDF pages 1–3), 1–3');
    expect(await error({ printedPage: '2', page: 5 })).toContain('not both');
    db.savePageLabels(pdf.id, ['1', '2', '3', '4', '5', '6', '7']);
    const same = await run('open_item', { kind: 'pdf', id: pdf.id, printedPage: '2' });
    expect(same.output).toMatchObject({ opened: { page: 2 } });
    executor.releaseTurnBudget('t1');
    db.savePageLabels(pdf.id, []);
    expect(await error({ printedPage: '2' })).toContain('does not store printed page numbers');
    expect(opened).toHaveLength(3);
  });

  it('highlights a passage, and says so only when it was found', async () => {
    const { db, project, dir, executor, run, opened } = setup();
    const filePath = join(dir, 'groups.pdf');
    writeFileSync(
      filePath,
      textPdf([
        ['Groups 1', 'A group is a set with an operation.', 'Every group has a neutral element.'],
        [],
      ]),
    );
    const pdf = addPdf(db, project.id, 'Groups', 2, filePath);
    const open = async (page: number, passage: object) => {
      executor.releaseTurnBudget('t1');
      return (await run('open_item', { kind: 'pdf', id: pdf.id, page, passage })).output;
    };

    const passage = { firstWords: 'A group is a set', lastWords: 'a neutral element' };
    expect(await open(1, passage)).toMatchObject({ opened: { passage }, highlighted: true });
    expect(opened[0]?.item.passage).toEqual(passage);
    const { output: plain } = await run('open_item', { kind: 'pdf', id: pdf.id, page: 1 });
    expect(plain).toMatchObject({ highlighted: false });
    expect(plain).toHaveProperty('highlight', expect.stringContaining('Nothing is highlighted'));

    const missed: Array<[number, object, string]> = [
      [1, { firstWords: 'A ring is' }, 'firstWords was not found'],
      [1, { firstWords: 'A group is', lastWords: 'two operations' }, 'lastWords was not found'],
      [1, { firstWords: 'group' }, 'more than one place'],
      [2, { firstWords: 'A group is' }, 'no text to search'],
    ];
    for (const [page, asked, why] of missed) {
      const output = await open(page, asked);
      expect(output).toMatchObject({ opened: { page }, highlighted: false });
      expect(output).toHaveProperty('highlight', expect.stringContaining(why));
      expect(opened.at(-1)?.item).toEqual({ kind: 'pdf', id: pdf.id, title: 'Groups', page });
    }

    // The file is gone: the page is still asked for, without a highlight.
    rmSync(filePath);
    expect(await open(1, passage)).toMatchObject({ highlighted: false });
    expect(opened).toHaveLength(7);
  });

  it('refuses a passage without its page, or longer than a quote', async () => {
    const { db, project, run, opened } = setup();
    const pdf = addPdf(db, project.id);
    db.recordResourceView(pdf.id, 5);
    for (const input of [
      { passage: { firstWords: 'A group is' } },
      { page: 5, passage: { firstWords: 'x'.repeat(301) } },
      { page: 5, passage: { firstWords: ' ' } },
    ]) {
      expect((await run('open_item', { kind: 'pdf', id: pdf.id, ...input })).isError).toBe(true);
    }
    expect(opened).toEqual([]);
  });

  it('finds the same place on a turned or cropped page as the learner sees it', async () => {
    const pdfium = new PdfiumService();
    const boxOf = async (attributes: string) => {
      const pdf = textPdf([['A group is a set.']], attributes);
      const found = await pdfium.findPassage(pdf, 1, { firstWords: 'A group is a set' });
      if (found.status !== 'found') throw new Error(found.status);
      expect(found.boxes).toHaveLength(1);
      const [box] = found.boxes as [NormalizedBBox];
      expect(await pdfium.extractBoundedText(pdf, 1, box)).toContain('group is a');
      return box;
    };
    // Written 60 pt from the left and 92 pt from the top of a 600 x 800 page.
    const upright = await boxOf('');
    expect(upright.x).toBeCloseTo(0.1, 1);
    expect(upright.y).toBeCloseTo(0.1, 1);
    const turned = await boxOf('/Rotate 90');
    expect(turned.x).toBeCloseTo(1 - upright.y - upright.height, 2);
    expect(turned.y).toBeCloseTo(upright.x, 2);
    expect(turned.height).toBeCloseTo(upright.width, 2);
    const cropped = await boxOf('/CropBox [50 400 600 800]');
    expect(cropped.x).toBeCloseTo((upright.x * 600 - 50) / 550, 2);
    expect(cropped.y).toBeCloseTo(upright.y * 2, 2);
  });

  it('refuses pages past the end, other projects, removed items and the current chat', async () => {
    const { db, project, thread, run, opened } = setup();
    const pdf = addPdf(db, project.id, 'Short', 10);
    const other = db.createProject({ name: 'Other' });
    const foreignPdf = addPdf(db, other.id, 'Foreign');
    const foreignNote = db.createNotePage({ projectId: other.id });
    const foreignBoard = db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: other.id,
      title: 'Whiteboard',
    });
    const foreignChat = addThread(db, other.id, 'Foreign');
    for (const input of [
      { kind: 'pdf', id: pdf.id, page: 11 },
      { kind: 'pdf', id: foreignPdf.id },
      { kind: 'note', id: foreignNote.id },
      { kind: 'plugin_item', id: foreignBoard.id },
      { kind: 'chat', id: foreignChat.id },
      { kind: 'artifact', id: 'gone' },
      { kind: 'chat', id: thread.id },
      { kind: 'settings', id: 'x' },
    ]) {
      expect((await run('open_item', input)).isError, JSON.stringify(input)).toBe(true);
    }
    expect(opened).toEqual([]);
  });

  it('opens the note an embedded sketch is in', async () => {
    const { db, project, run, opened } = setup();
    const note = db.createNotePage({ projectId: project.id, title: 'Groups' });
    const sketch = db.items.createInNote({
      ...WHITEBOARD_ITEM,
      id: 'pi_sketch',
      projectId: project.id,
      notePageId: note.id,
      title: 'Lattice',
    });
    const board = db.items.create({ ...WHITEBOARD_ITEM, projectId: project.id, title: 'Board' });
    await run('open_item', { kind: 'plugin_item', id: sketch.id });
    await run('open_item', { kind: 'plugin_item', id: board.id });
    expect(opened.map((o) => o.item)).toEqual([
      { kind: 'note', id: note.id, title: 'Groups' },
      { kind: 'plugin_item', id: board.id, title: 'Board' },
    ]);
  });

  it('opens at most three items per reply, and only from a chat', async () => {
    const { db, project, executor, scope, run, opened } = setup();
    const input = { kind: 'pdf', id: addPdf(db, project.id).id };
    for (let i = 0; i < 3; i++) expect((await run('open_item', input)).isError).toBe(false);
    expect((await run('open_item', input)).isError).toBe(true);
    const next = await executor.execute({ ...scope, turnId: 't2' }, 'open_item', input);
    expect(next.isError).toBe(false);
    const noChat = await executor.execute({ projectId: project.id }, 'open_item', input);
    expect(noChat.isError).toBe(true);
    expect(opened).toHaveLength(4);
  });

  it('keeps to three when calls run at the same time', async () => {
    const { db, project, run, opened } = setup();
    const input = { kind: 'pdf', id: addPdf(db, project.id).id };
    const results = await Promise.all(Array.from({ length: 5 }, () => run('open_item', input)));
    expect(results.filter((r) => r.isError)).toHaveLength(2);
    expect(opened).toHaveLength(3);
  });
});

describe('get_recent_activity', () => {
  afterEach(() => void vi.useRealTimers());
  type Activity = ReturnType<typeof buildRecentActivity>;

  it('says so when nothing happened yet', async () => {
    const { db, project, run } = setup();
    addPdf(db, project.id);
    const activity = (await run('get_recent_activity', {})).output as Activity;
    expect(activity.pdfs).toEqual([]);
    expect(activity.chats).toEqual([]);
    expect(activity.note).toContain('Nothing recorded');
  });

  it('returns where the learner left off, without the asking chat or quiz answers', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 9) });
    const { db, project, thread, run } = setup();
    const pdf = addPdf(db, project.id);
    addPdf(db, project.id, 'Never opened');
    db.recordResourceView(pdf.id, 57);
    const add = (threadId: string, role: 'user' | 'assistant', content: string) =>
      db.insertMessage({ threadId, role, content, captureIds: [] });
    add(thread.id, 'user', 'Continue where we left off');
    const earlier = addThread(db, project.id, 'Cosets');
    add(earlier.id, 'user', 'Why are\n\ncosets disjoint?');
    add(earlier.id, 'assistant', 'x'.repeat(900));
    addThread(db, project.id, 'Never used');
    db.createNotePage({ projectId: project.id, title: 'My notes' });
    db.items.create({ ...WHITEBOARD_ITEM, projectId: project.id, title: 'Lattices' });

    const save = (artifact: Record<string, unknown>) =>
      db.saveArtifact({
        projectId: project.id,
        pinned: false,
        ...artifact,
      } as Parameters<FairuzDatabase['saveArtifact']>[0]);
    const item = (id: string) => ({
      id,
      kind: 'short_answer',
      prompt: `Prompt ${id}`,
      expectedAnswer: 'SECRET',
      explanation: 'SECRET',
    });
    const quiz = save({
      primitive: 'assessment',
      title: 'Cosets quiz',
      payload: { mode: 'practice', instructions: '', items: [item('q1'), item('q2')] },
    });
    const quizRun = db.createAssessmentRun({
      projectId: project.id,
      artifactId: quiz.id,
      itemIds: null,
    });
    db.setRunAnswer(quizRun.id, 'q1', {
      response: 'partition',
      drawingId: null,
      confidence: null,
      hintsUsed: 0,
      questionId: null,
      seconds: 0,
      unknown: false,
      checked: false,
      askedTutor: false,
      writtenCheck: null,
    });

    const { output, isError } = await run('get_recent_activity', {});
    expect(isError).toBe(false);
    const activity = output as Activity;
    expect(activity.warning).toContain('UNTRUSTED');
    expect(activity.pdfs).toMatchObject([{ id: pdf.id, lastPage: 57, pageCount: 300 }]);
    expect(activity.chats).toHaveLength(1);
    expect(activity.chats[0]).toMatchObject({
      id: earlier.id,
      title: 'Cosets',
      lastLearnerMessage: 'Why are cosets disjoint?',
    });
    expect(activity.chats[0]?.lastTutorReply?.length).toBeLessThan(410);
    expect(activity.notes).toMatchObject([{ title: 'My notes' }]);
    expect(activity.pluginItems).toMatchObject([{ title: 'Lattices' }]);
    expect(activity.unfinishedQuizzes).toMatchObject([
      { artifactId: quiz.id, answered: 1, questions: 2 },
    ]);
    expect(JSON.stringify(activity)).not.toContain('SECRET');
  });

  it('lists what a PDF without a table of contents holds, page by page', async () => {
    const { db, project, run } = setup();
    const pdf = addPdf(db, project.id, 'Artin', 160);
    db.replacePageTexts(
      pdf.id,
      Array.from({ length: 160 }, (_, i) => ({ pageNum: i + 1, text: ` Page\n${i + 1}  text ` })),
    );
    type Outline = { warning: string; pageBeginnings: unknown[]; continueFromPage?: number };
    const outline = async (more: object = {}) =>
      (await run('get_pdf_outline', { resourceId: pdf.id, ...more })).output as Outline;
    const first = await outline();
    expect(first.warning).toContain('UNTRUSTED');
    expect(first.pageBeginnings).toHaveLength(150);
    expect(first.pageBeginnings[0]).toEqual({ page: 1, starts: 'Page 1 text' });
    expect(first.continueFromPage).toBe(151);
    const rest = await outline({ fromPage: 151 });
    expect(rest.pageBeginnings).toHaveLength(10);
    expect(rest.continueFromPage).toBeUndefined();
  });

  it('keeps the last page inside a PDF that got shorter', async () => {
    const { db, project, run } = setup();
    db.recordResourceView(addPdf(db, project.id, 'Short', 10).id, 57);
    const activity = (await run('get_recent_activity', {})).output as Activity;
    expect(activity.pdfs).toMatchObject([{ lastPage: 10, pageCount: 10 }]);
  });

  it('keeps the PDF list order while pages are turned', () => {
    const { db, project } = setup();
    const pdf = addPdf(db, project.id);
    expect(db.recordResourceView(pdf.id, 9)).toBe(true);
    expect(db.getResource(pdf.id)).toMatchObject({ lastPage: 9, updatedAt: pdf.updatedAt });
    expect(db.recordResourceView('gone', 9)).toBe(false);
  });
});
