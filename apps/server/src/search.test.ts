import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSearchQuery, SEARCH_LIST_MAX } from '@fairuz/contracts';
import { DatabaseSync, StatementSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import type { PageChar } from './pdf/passage-match.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { matchSearch } from './pdf/search-match.ts';
import { LibraryService } from './resources/library-service.ts';
import { listRecentItems, searchPdfPages, searchProject } from './search/project-search.ts';
import { ARABIC_PDF, arabicPdf, textPdf } from './test-pdf.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).toReversed()) cleanup();
});

function setup() {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'search-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  cleanups.push(() => db.close());
  const project = db.createProject({ name: 'Algebra' });
  const search = (typed: string) => searchProject(db, project.id, typed);
  return { db, dir, paths, project, search };
}

function addPdf(
  db: FairuzDatabase,
  projectId: string,
  title: string,
  pages: string[],
  extra: { isScanned?: boolean; toc?: Array<{ title: string; pageNum: number }> } = {},
) {
  const pdf = db.insertResource({
    projectId,
    title,
    sha256: `sha-${title}`,
    filePath: `/nowhere/${title}.pdf`,
    captureProfile: 'text_first',
    pageCount: pages.length,
    toc: (extra.toc ?? []).map((entry) => ({ ...entry, level: 1 })),
    ...(extra.isScanned ? { isScanned: true } : {}),
  });
  db.replacePageTexts(
    pdf.id,
    pages.map((text, i) => ({ pageNum: i + 1, text })),
  );
  return pdf;
}

function addThread(db: FairuzDatabase, projectId: string, title: string, messages: string[]) {
  const thread = db.createThread({
    projectId,
    scope: 'project',
    title,
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  const ids = messages.map(
    (content, i) =>
      db.insertMessage({ threadId: thread.id, role: i % 2 ? 'assistant' : 'user', content }).id,
  );
  return { id: thread.id, ids };
}

function addHighlight(db: FairuzDatabase, projectId: string, resourceId: string, text: string) {
  return db.insertCrop({
    id: `crop_${text.length}`,
    projectId,
    resourceId,
    threadId: null,
    pageNum: 2,
    spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.1 }, boxes: [] },
    dpi: 150,
    captureKind: 'text_highlight',
    imagePath: null,
    extractedText: text,
  });
}

describe('searching a project', () => {
  it('puts pages where the words stand together first, and counts the others', () => {
    const { db, project, search } = setup();
    const filler = 'Nothing to see here. '.repeat(10);
    const pdf = addPdf(db, project.id, 'Artin', [
      `Lagrange was born in Turin. ${filler} Another theorem.`,
      `The Lagrange form of a theorem.`,
      `By the theorem of Lagrange, the order divides.`,
      'Rings.',
    ]);
    const { pages, items } = search('theorem of Lagrange');
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ resourceId: pdf.id, total: 3 });
    expect(pages[0]?.hits.map((hit) => hit.pageNum)).toEqual([3, 2, 1]);
    expect(pages[0]?.hits[0]?.excerpt).toContain('the theorem of Lagrange');
    expect(items).toEqual([]);
  });

  it('puts the word itself before longer ones, with or without its accents', () => {
    const { db, project, search } = setup();
    const pdf = addPdf(db, project.id, 'Book', [
      'Il faut distinguer, distinguer et distinguer encore.',
      'On peut distinguer deux cas. Un sous-groupe distingué est stable.',
      'Les sous-groupes distingués.',
    ]);
    for (const typed of ['distingue', 'distingué']) {
      const [hits] = search(typed).pages;
      expect(hits?.resourceId).toBe(pdf.id);
      expect(hits?.hits.map((hit) => hit.pageNum).toSorted()).toEqual([1, 2, 3]);
      expect(hits?.hits.at(-1)?.pageNum).toBe(1);
      expect(hits?.hits.find((hit) => hit.pageNum === 2)?.excerpt).toMatch(/^….*distingué est/);
    }
    // A plural also means its singular, but no longer word.
    expect(search('DISTINGUÉS').pages[0]?.hits.map((hit) => hit.pageNum)).toEqual([3, 2]);
  });

  it('puts an Arabic word itself before the same after “and” or “with”', () => {
    const { db, project, search } = setup();
    addPdf(db, project.id, 'Algebra', ['وزمرة بزمرة وزمرة', 'كل مجموعة', 'كل زمرة']);
    expect(search('زمرة').pages[0]).toMatchObject({
      total: 2,
      hits: [{ pageNum: 3 }, { pageNum: 1 }],
    });
  });

  it('shows the best pages of each PDF, and all of one in page order', () => {
    const { db, project, search } = setup();
    const pdf = addPdf(
      db,
      project.id,
      'Artin',
      Array.from({ length: 9 }, (_, i) => `A ${'kernel '.repeat(i + 1)}on this page.`),
    );
    addPdf(db, project.id, 'Lang', ['The kernel.']);
    expect(search('kernel').pages.map((p) => [p.total, p.hits.length])).toEqual(
      expect.arrayContaining([
        [9, 4],
        [1, 1],
      ]),
    );
    const all = searchPdfPages(db, { projectId: project.id, resourceId: pdf.id }, 'kernel');
    expect(all.total).toBe(9);
    expect(all.hits.map((hit) => hit.pageNum)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('takes the excerpt from under the running header', () => {
    const { db, project, search } = setup();
    addPdf(db, project.id, 'Artin', [
      '12 Subgroups\r\nEvery subgroup of a cyclic group is cyclic.',
    ]);
    expect(search('subgroup').pages[0]?.hits[0]?.excerpt).toBe(
      'Every subgroup of a cyclic group is cyclic.',
    );
    // Unless that is the only place.
    expect(search('subgroups 12').pages[0]?.hits[0]?.excerpt).toContain('12 Subgroups');
  });

  it('finds PDFs by name and lines of their contents, the closest first', () => {
    const { db, project, search } = setup();
    const pdf = addPdf(db, project.id, 'Groups and Rings', ['Text.', '', 'Text.'], {
      toc: [
        { title: 'Subgroups and their cosets', pageNum: 1 },
        { title: 'Groups of small order, a survey', pageNum: 2 },
        { title: 'Groups', pageNum: 3 },
      ],
    });
    const { pdfs, contents } = search('groups');
    expect(pdfs).toEqual([pdf.id]);
    expect(contents.map((c) => c.title)).toEqual(['Groups', 'Groups of small order, a survey']);
    expect(contents[0]).toMatchObject({ resourceId: pdf.id, pageNum: 3 });
  });

  it('finds chats once each, at the message that fits', () => {
    const { db, project, search } = setup();
    const chat = addThread(db, project.id, 'Kernels', [
      'What is a kernel?',
      'The kernel of a **map** is what goes to $0$. A kernel is a subgroup.',
      'And the image?',
    ]);
    expect(search('kernel map').items).toEqual([
      expect.objectContaining({
        kind: 'chat',
        id: chat.id,
        messageId: chat.ids[1],
        excerpt: expect.stringContaining('The kernel of a map is what goes to'),
      }),
    ]);
    // By its title alone.
    expect(search('image').items[0]).toMatchObject({ id: chat.id, messageId: chat.ids[2] });
    db.deleteThread(chat.id);
    expect(search('kernel').items).toEqual([]);
  });

  it('leaves out chats nothing was written in', () => {
    const { db, project, search } = setup();
    addThread(db, project.id, 'Kernels', []);
    expect(search('kernels').items).toEqual([]);
  });

  it('finds notes as they change', () => {
    const { db, project, search } = setup();
    const note = db.createNotePage({ projectId: project.id, title: 'Week 3', markdown: 'Cosets.' });
    expect(search('cosets').items).toEqual([
      expect.objectContaining({ kind: 'note', id: note.id, title: 'Week 3', excerpt: 'Cosets.' }),
    ]);
    db.updateNotePage(note.id, { content: '{"type":"doc","content":[]}', markdown: 'Ideals.' });
    expect(search('cosets').items).toEqual([]);
    expect(search('week ideals').items[0]?.id).toBe(note.id);
  });

  it('shows a highlight and the comment on it as one', () => {
    const { db, project, search } = setup();
    const pdf = addPdf(db, project.id, 'Artin', ['One.', 'Every normal subgroup is a kernel.']);
    const crop = addHighlight(db, project.id, pdf.id, 'Every normal subgroup is a kernel.');
    db.ensureNotePageForCrop({ cropId: crop.id, markdown: 'Remember this for the exam.' });
    const highlight = { kind: 'highlight', id: crop.id, resourceId: pdf.id, pageNum: 2 };
    expect(search('normal subgroup').items).toEqual([expect.objectContaining(highlight)]);
    expect(search('exam').items).toEqual([
      expect.objectContaining({ ...highlight, excerpt: 'Remember this for the exam.' }),
    ]);
  });

  it('does not find a commented highlight by the name of its PDF', () => {
    const { db, project, search } = setup();
    const pdf = addPdf(db, project.id, 'Artin', ['One.', 'Two.']);
    // An area of a scan has no text of its own.
    const crop = addHighlight(db, project.id, pdf.id, '');
    db.ensureNotePageForCrop({ cropId: crop.id, markdown: 'Remember this' });
    expect(search('artin').items).toEqual([]);
    expect(search('remember').items).toEqual([
      expect.objectContaining({ kind: 'highlight', id: crop.id, excerpt: 'Remember this' }),
    ]);
  });

  it('never gives away the answers of a quiz', () => {
    const { db, project, search } = setup();
    const quiz = db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title: 'Check yourself',
      pinned: false,
      payload: {
        mode: 'practice',
        timeLimitSeconds: null,
        instructions: '',
        items: [
          {
            id: 'q1',
            kind: 'mcq',
            prompt: 'Which map has a trivial kernel?',
            choices: [
              { id: 'a', text: 'An injective one', right: true },
              { id: 'b', text: 'A surjective one', right: false, why: 'That is about the image.' },
            ],
            hints: ['Think of cancellation.'],
            explanation: 'Injective means only zero goes to zero.',
          },
        ],
      },
    });
    expect(search('trivial kernel').items).toEqual([
      expect.objectContaining({ kind: 'artifact', id: quiz.id, primitive: 'assessment' }),
    ]);
    for (const secret of ['injective', 'surjective', 'image', 'cancellation', 'zero']) {
      expect(search(secret).items).toEqual([]);
    }
  });

  it('finds an item of a plugin by what its text says', () => {
    const { db, project } = setup();
    const markdown = 'Pass the resit\n\n- [ ] Read about cosets\n\n- Quotients: Shaky';
    const { id } = db.items.create({
      pluginId: 'study-plan',
      kind: 'plan',
      projectId: project.id,
      title: 'Until the exam',
      content: { data: '{}', dataVersion: 1, markdown },
    });
    for (const typed of ['until the exam', 'resit', 'quotients', 'cosets']) {
      const { items } = searchProject(db, project.id, typed, () => true);
      expect(items).toEqual([expect.objectContaining({ kind: 'plugin_item', id })]);
    }
  });

  it('stays inside the project', () => {
    const { db, project, search } = setup();
    const other = db.createProject({ name: 'History' });
    addPdf(db, other.id, 'Kernels', ['A kernel.'], { toc: [{ title: 'Kernel', pageNum: 1 }] });
    addThread(db, other.id, 'Kernels', ['A kernel.']);
    db.createNotePage({ projectId: other.id, title: 'Kernel', markdown: 'Kernel.' });
    db.items.create({ ...WHITEBOARD_ITEM, projectId: other.id, title: 'Kernel' });
    expect(search('kernel')).toEqual({
      pdfs: [],
      contents: [],
      pages: [],
      items: [],
      unsearchable: [],
    });
    // Also when it has pages of its own, few of all there are.
    const own = addPdf(db, project.id, 'Book', ['A kernel.', 'Text']);
    addPdf(db, other.id, 'Long', Array<string>(6).fill('A kernel.'));
    expect(search('kernel').pages).toMatchObject([{ resourceId: own.id, total: 1 }]);
    expect(db.findPages('text', { resourceId: own.id })).toEqual([
      { resourceId: own.id, pageNum: 2 },
    ]);
  });

  it('lists the best of many contents and notes', () => {
    const { db, project, search } = setup();
    const toc = Array.from({ length: SEARCH_LIST_MAX + 5 }, (_, i) => ({
      title: `Kernels and more ${i}`,
      pageNum: 1,
    }));
    addPdf(db, project.id, 'Book', ['Text'], { toc: [...toc, { title: 'Kernels', pageNum: 1 }] });
    for (const { title } of toc) db.createNotePage({ projectId: project.id, title });
    db.createNotePage({ projectId: project.id, title: 'Kernels' });
    const { contents, items } = search('kernels');
    expect(contents).toHaveLength(SEARCH_LIST_MAX);
    expect(contents[0]?.title).toBe('Kernels');
    expect(items).toHaveLength(SEARCH_LIST_MAX);
    expect(items[0]?.title).toBe('Kernels');
  });

  it('says which pages are scans, but not which are only blank', () => {
    const { db, project, search } = setup();
    const scan = addPdf(db, project.id, 'Scan', ['', '', ''], { isScanned: true });
    addPdf(db, project.id, 'Book', ['Title', '', 'Text', 'Text']);
    const half = addPdf(db, project.id, 'Half', [...Array<string>(6).fill(''), 'Text', 'Text']);
    expect(search('kernel').unsearchable).toEqual([
      { resourceId: scan.id, notReadYet: 0, notReadable: 0, withoutText: 3 },
      { resourceId: half.id, notReadYet: 0, notReadable: 0, withoutText: 6 },
    ]);
  });

  it('counts pages of a scan with only a stamp or a number on them, but no others', () => {
    const { db, project, search } = setup();
    const pages = [1, 2, 3, 4].map((n) => `Scanned with an app ${n}`);
    const scan = addPdf(db, project.id, 'Scan', [...pages, '5', 'A kernel.'], { isScanned: true });
    addPdf(db, project.id, 'Slides', ['Questions?', 'Questions?', 'Questions?', 'Kernels']);
    expect(search('kernel').pages).toHaveLength(2);
    expect(search('kernel').unsearchable).toEqual([
      { resourceId: scan.id, notReadYet: 0, notReadable: 0, withoutText: 5 },
    ]);
  });
});

it('lists what was worked on lately, newest first', () => {
  const { db, project } = setup();
  const pdf = addPdf(db, project.id, 'Artin', ['One.', 'Two.']);
  addPdf(db, project.id, 'Never opened', ['One.']);
  addThread(db, project.id, 'Empty', []);
  expect(listRecentItems(db, project.id)).toEqual([]);
  const at = (table: string, column: string, id: string, minute: number) =>
    db.db
      .prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`)
      .run(`2026-01-01T10:0${minute}:00.000Z`, id);
  const note = db.createNotePage({ projectId: project.id, title: 'Week 3' });
  const chat = addThread(db, project.id, 'Kernels', ['What is a kernel?']);
  db.recordResourceView(pdf.id, 2);
  at('note_pages', 'learner_updated_at', note.id, 1);
  at('resources', 'last_viewed_at', pdf.id, 2);
  at('threads', 'updated_at', chat.id, 3);
  expect(listRecentItems(db, project.id)).toMatchObject([
    { kind: 'chat', id: chat.id },
    { kind: 'pdf', id: pdf.id, pageNum: 2 },
    { kind: 'note', id: note.id },
  ]);
});

it('reads the pages of a long PDF that its import left out', async () => {
  const { db, dir, paths, project, search } = setup();
  const file = join(dir, 'long.pdf');
  writeFileSync(file, textPdf(Array.from({ length: 503 }, (_, i) => [`Lesson number${i + 1}`])));
  const library = new LibraryService(db, paths, new PdfiumService());
  const pdf = await library.importResource({
    projectId: project.id,
    title: 'Long',
    sourcePath: file,
  });
  expect(search('number500').pages[0]?.hits[0]?.pageNum).toBe(500);
  expect(search('number503')).toMatchObject({
    pages: [],
    unsearchable: [{ resourceId: pdf.id, notReadYet: 3, notReadable: 0, withoutText: 0 }],
  });
  const found = () => search('number503').pages[0]?.hits[0]?.pageNum;
  for (let i = 0; i < 100 && !found(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(found()).toBe(503);
  expect(search('number503').unsearchable).toEqual([]);
  await library.close();
});

it('finds and shows every word of an Arabic PDF stored in pieces', async () => {
  const { db, dir, paths, project, search } = setup();
  const lines = ['فضاء المتجهات', 'نسمي زمرة كل مجموعة غير خالية', 'مزودة بقانون تركيب داخلي'];
  const file = join(dir, 'arabic.pdf');
  writeFileSync(file, arabicPdf(lines));
  const pdfium = new PdfiumService();
  const library = new LibraryService(db, paths, pdfium);
  await library.importResource({ projectId: project.id, sourcePath: file });
  await library.close();
  for (const typed of [...lines, ...lines.flatMap((line) => line.split(' '))]) {
    const row = lines.findIndex((line) => line.includes(typed));
    expect(search(typed).pages).toMatchObject([
      { total: 1, hits: [{ pageNum: 1, excerpt: expect.stringContaining(lines[row] ?? '') }] },
    ]);
    const boxes = await pdfium.findSearchMatches(arabicPdf(lines), 1, typed);
    const { width, height, right, top, letter, line } = ARABIC_PDF;
    // The first letter, how many there are, and the line.
    const places = boxes.map((box) => [
      Math.round((right - (box.x + box.width) * width) / letter),
      Math.round((box.width * width) / letter),
      Math.round(((box.y + box.height) * height - top) / line),
    ]);
    expect(places).toEqual([[lines[row]?.indexOf(typed), typed.length, row]]);
  }
});

it('finds words with the letters of formulas, which PDFium hands over in halves', async () => {
  const pdfium = new PdfiumService();
  const pdf = textPdf([['a vector @']], '', { '@': '𝑢' });
  const { text } = (await pdfium.readPageTexts(pdf, 1, 1))[0]!;
  expect(text).toBe('a vector 𝑢');
  expect(await pdfium.findSearchMatches(pdf, 1, 'vector 𝑢')).toHaveLength(1);
  expect(await pdfium.findPassage(pdf, 1, { firstWords: 'a vector 𝑢' })).toMatchObject({
    status: 'found',
  });
});

/** Makes the last write of an import or an accepted version fail, once. */
function failOnce(db: FairuzDatabase) {
  const save = db.savePageLabels.bind(db);
  db.savePageLabels = () => {
    db.savePageLabels = save;
    throw new Error('disk full');
  };
}

it('imports a PDF with its pages or not at all', async () => {
  const { db, dir, paths, project, search } = setup();
  const file = join(dir, 'book.pdf');
  writeFileSync(file, textPdf([['A kernel.']]));
  const library = new LibraryService(db, paths, new PdfiumService());
  const add = () => library.importResource({ projectId: project.id, sourcePath: file });
  failOnce(db);
  await expect(add()).rejects.toThrow('disk full');
  expect(db.listResources(project.id)).toEqual([]);
  expect(search('kernel').pages).toEqual([]);
  const pdf = await add();
  expect(search('kernel').pages).toMatchObject([{ resourceId: pdf.id, total: 1 }]);
  await library.close();
});

it('reads a file again whose pages count as not read, and finds its old text until then', async () => {
  const { db, dir, paths, project, search } = setup();
  const file = join(dir, 'book.pdf');
  writeFileSync(file, textPdf([['A kernel.']]));
  const before = new LibraryService(db, paths, new PdfiumService());
  const pdf = await before.importResource({ projectId: project.id, sourcePath: file });
  await before.close();
  // What a step does when pages are read in another way.
  db.db.exec("UPDATE page_texts SET content = 'A lenrek.'; UPDATE resources SET pages_read = 0;");
  expect(search('lenrek').pages).toMatchObject([{ resourceId: pdf.id }]);
  const library = new LibraryService(db, paths, new PdfiumService());
  library.readRemainingPages();
  await waitFor(() => search('kernel').pages.length > 0);
  expect(search('kernel').pages).toMatchObject([{ resourceId: pdf.id, total: 1 }]);
  expect(search('lenrek').pages).toEqual([]);
  await library.close();
});

/** Imports a PDF of 503 pages, 3 more than an import reads. */
async function importLong(library: LibraryService, projectId: string, file: string) {
  writeFileSync(file, textPdf(Array.from({ length: 503 }, (_, i) => [`Lesson number${i + 1}`])));
  return library.importResource({
    projectId,
    title: 'Long',
    sourcePath: file,
  });
}

async function waitFor(done: () => boolean) {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
}

it('finds what another program wrote while the app was closed', () => {
  const { db, paths, project } = setup();
  const pdf = addPdf(db, project.id, 'Book', ['Nomads.', 'Dynasties.']);
  const note = db.createNotePage({ projectId: project.id, title: 'Week 1', markdown: 'Cosets.' });
  const chat = addThread(db, project.id, 'Kernels', ['What is a kernel?']);
  const other = new DatabaseSync(paths.dbPath);
  other.prepare("UPDATE note_pages SET markdown = 'Ideals.' WHERE id = ?").run(note.id);
  other.prepare("UPDATE page_texts SET content = 'Caravans.' WHERE page_num = 2").run();
  // A new row can take the number of one that is gone.
  other.prepare('DELETE FROM messages WHERE thread_id = ?').run(chat.id);
  other
    .prepare(
      "INSERT INTO messages (id, thread_id, role, content, created_at) VALUES (?, ?, 'user', ?, '')",
    )
    .run('msg_other', chat.id, 'What is an image?');
  other.close();

  const reopened = new FairuzDatabase(paths.dbPath);
  cleanups.push(() => reopened.close());
  const search = (typed: string) => searchProject(reopened, project.id, typed);
  expect(search('cosets').items).toEqual([]);
  expect(search('ideals').items).toMatchObject([{ kind: 'note', id: note.id }]);
  expect(search('dynasties').pages).toEqual([]);
  expect(search('caravans').pages).toMatchObject([{ resourceId: pdf.id, total: 1 }]);
  expect(search('nomads').pages).toMatchObject([{ resourceId: pdf.id, total: 1 }]);
  expect(search('image').items).toMatchObject([{ kind: 'chat', messageId: 'msg_other' }]);
});

it('does not promise pages of a PDF it cannot read', async () => {
  const { db, dir, paths, project, search } = setup();
  const file = join(dir, 'long.pdf');
  const before = new LibraryService(db, paths, new PdfiumService());
  await before.close();
  const long = await importLong(before, project.id, file);
  expect(search('nothing').unsearchable).toEqual([
    { resourceId: long.id, notReadYet: 3, notReadable: 0, withoutText: 0 },
  ]);
  const kept = long.filePath;
  renameSync(kept, `${kept}.away`);
  const library = new LibraryService(db, paths, new PdfiumService());
  library.readRemainingPages();
  const unread = () => search('nothing').unsearchable;
  await waitFor(() => unread()[0]?.notReadYet === 0);
  expect(unread()).toEqual([
    { resourceId: long.id, notReadYet: 0, notReadable: 3, withoutText: 0 },
  ]);
  renameSync(`${kept}.away`, kept);
  library.readRemainingPages();
  await waitFor(() => search('number503').pages.length > 0);
  expect(search('number503').pages[0]?.hits[0]?.pageNum).toBe(503);
  expect(unread()).toEqual([]);
  await library.close();
});

it('does not keep what it reads of a damaged PDF', async () => {
  const { db, dir, paths, project, search } = setup();
  const library = new LibraryService(db, paths, new PdfiumService());
  // Closed, so that only what is asked for is read.
  await library.close();
  const { id, filePath } = await importLong(library, project.id, join(dir, 'long.pdf'));
  const good = readFileSync(filePath);
  writeFileSync(filePath, textPdf(Array.from({ length: 503 }, (_, i) => [`Other part${i + 1}`])));
  expect((await library.readPageText(id, 502)).text).toBe('Other part502');
  expect(search('part502').pages).toEqual([]);
  writeFileSync(filePath, good);
  expect((await library.readPageText(id, 502)).text).toBe('Lesson number502');
  expect(search('number502').pages).toHaveLength(1);
});

it('tries pages that cannot be read once, and not over and over', async () => {
  const { db, dir, paths, project, search } = setup();
  const before = new LibraryService(db, paths, new PdfiumService());
  await before.close();
  await importLong(before, project.id, join(dir, 'long.pdf'));
  const pdfium = new PdfiumService();
  let tries = 0;
  pdfium.readPageTexts = async () => {
    if (++tries > 3) await new Promise(() => {});
    throw new Error('damaged');
  };
  const library = new LibraryService(db, paths, pdfium);
  library.readRemainingPages();
  await waitFor(() => search('nothing').unsearchable[0]?.notReadable === 3);
  await library.close();
  expect(tries).toBe(1);
});

it('says that stored pages are not searchable until they are indexed', () => {
  const { db, paths, project } = setup();
  const pdf = addPdf(
    db,
    project.id,
    'Long',
    Array.from({ length: 320 }, (_, i) => `number${i + 1}`),
  );
  db.db.exec('DELETE FROM page_search_v3');
  const reopened = new FairuzDatabase(paths.dbPath);
  cleanups.push(() => reopened.close());
  expect(searchProject(reopened, project.id, 'number320')).toMatchObject({
    pages: [],
    unsearchable: [{ resourceId: pdf.id, notReadYet: 20, notReadable: 0, withoutText: 0 }],
  });
  while (reopened.search.indexPages(50));
  expect(searchProject(reopened, project.id, 'number320')).toMatchObject({
    pages: [{ total: 1 }],
    unsearchable: [],
  });
});

it('indexes a changed page again when a part of its entry is lost', () => {
  const { db, paths, project } = setup();
  addPdf(
    db,
    project.id,
    'Long',
    Array.from({ length: 320 }, (_, i) => `number${i + 1}`),
  );
  const other = new DatabaseSync(paths.dbPath);
  if ('enableDefensive' in other) other.enableDefensive(false);
  // Among the pages that are not looked at before the app has started.
  other.exec(`
    DELETE FROM page_search_v3_docsize WHERE id = 310;
    UPDATE page_texts SET content = 'caravans' WHERE rowid = 310;
  `);
  other.close();
  const reopened = new FairuzDatabase(paths.dbPath);
  cleanups.push(() => reopened.close());
  while (reopened.search.indexPages(50));
  const search = (typed: string) => searchProject(reopened, project.id, typed);
  expect(search('caravans').pages).toMatchObject([{ total: 1 }]);
  expect(search('number320').pages).toMatchObject([{ total: 1 }]);
});

describe('a database that another program changed', () => {
  /** Changes it where Fairuz does not see it, then opens it as the next start does. */
  function changeOutside(change: string) {
    const { db, paths, project } = setup();
    addPdf(
      db,
      project.id,
      'Artin',
      Array.from({ length: 30 }, (_, i) => `coset number${i + 1}`),
    );
    addThread(
      db,
      project.id,
      'Kernels',
      Array.from({ length: 30 }, (_, i) => `kernel number${i + 1}`),
    );
    const other = new DatabaseSync(paths.dbPath);
    other.exec(change);
    other.close();
    const reported = watchRowIds();
    const reopened = new FairuzDatabase(paths.dbPath);
    cleanups.push(() => reopened.close());
    return { db: reopened, project, reported };
  }

  /**
   * The row ids `run()` gives back. FTS5 has rows of its own past what a number can hold: Node 26
   * throws when it meets one, earlier versions only round it.
   */
  function watchRowIds(): Array<number | bigint> {
    const reported: Array<number | bigint> = [];
    const run = Reflect.get(StatementSync.prototype, 'run') as StatementSync['run'];
    const spy = vi.spyOn(StatementSync.prototype, 'run').mockImplementation(function (
      this: StatementSync,
      ...values: Parameters<StatementSync['run']>
    ) {
      const result = run.apply(this, values);
      reported.push(result.lastInsertRowid);
      return result;
    });
    cleanups.push(() => spy.mockRestore());
    return reported;
  }

  // How many are gone matters: after some counts the last row FTS5 wrote has a small id.
  it.each([
    ['changed pages', "UPDATE page_texts SET content = 'ring ' || content", 30, 30],
    ['removed pages', 'DELETE FROM page_texts WHERE page_num <= 10', 20, 30],
    ['changed messages', "UPDATE messages SET content = 'ring ' || content", 30, 30],
    ['removed messages', 'DELETE FROM messages WHERE rowid <= 15', 30, 15],
  ])('is searchable and can be written to after %s', (_, change, pages, messages) => {
    const { db, project, reported } = changeOutside(change);
    expect(db.updateProject(project.id, { name: 'Rings' })?.name).toBe('Rings');
    expect(reported).not.toEqual([]);
    expect(reported.filter((id) => !Number.isSafeInteger(Number(id)))).toEqual([]);
    expect(searchProject(db, project.id, 'coset').pages).toMatchObject([{ total: pages }]);
    expect(db.search.items(parseSearchQuery('kernel')).messages.size).toBe(messages);
  });
});

describe('where a search is on a page', () => {
  /** Characters 6 points apart on a page of 600 by 800, a string per line. */
  const page = (...lines: string[]): PageChar[] =>
    lines.flatMap((text, row) => [
      ...Array.from(text, (char, i) => ({
        text: char,
        box:
          char === ' '
            ? null
            : { x: (50 + i * 6) / 600, y: (40 + row * 14) / 800, width: 5 / 600, height: 8 / 800 },
      })),
      { text: '\r', box: null },
      { text: '\n', box: null },
    ]);
  /** The line and the first and last column of each box. */
  const places = (chars: PageChar[], typed: string) =>
    matchSearch(chars, typed, 600 / 800).map(({ x, y, width }) => [
      Math.round((y * 800 - 40) / 14),
      Math.round((x * 600 - 50) / 6),
      Math.round(((x + width) * 600 - 55) / 6),
    ]);

  it('boxes every match', () => {
    const chars = page('A group is a set.', 'Every group has', 'one unit.');
    expect(places(chars, 'group')).toEqual([
      [0, 2, 6],
      [1, 6, 10],
    ]);
    expect(places(chars, 'kernel')).toEqual([]);
  });

  it('gives a match over two lines a box on each', () => {
    const chars = page('the normal', 'subgroup');
    expect(places(chars, 'normal subgroup')).toEqual([
      [0, 4, 9],
      [1, 0, 7],
    ]);
  });
});
