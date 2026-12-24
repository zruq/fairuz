import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readingInResult } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { photoPdf, textPdf } from './test-pdf.ts';
import {
  imageTokens,
  type ReadingLimits,
  textTokens,
  tokenFamilyOf,
} from './tools/reading-budget.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

interface ReadOutput {
  pages: Array<{ pageNum: number; text: string; workspacePath?: string }>;
  unreadablePages?: Array<{ pageNum: number; error: string }>;
  dpi?: number;
  nextPage?: number;
  limit?: string;
  limitNote?: string;
  error?: string;
  readingLeft: Record<'thisReply' | 'thisChat', { asText: number; asPictures: number }>;
}

/** Pages of about 2,300 characters, like the ones measured in real books. */
function bookPages(count: number): string[][] {
  return Array.from({ length: count }, (_, i) =>
    Array.from({ length: 33 }, (_line, l) => `Page ${i + 1} line ${l + 1} `.padEnd(70, 'x')),
  );
}

let dir: string;
let db: FairuzDatabase;
let library: LibraryService;
let pdfium: PdfiumService;
let projectId: string;
let threadId: string;

function executorWith(readingLimits: Partial<ReadingLimits> = {}): FairuzToolExecutor {
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const profile = new ProfileService(paths.profilePath);
  return new FairuzToolExecutor({ db, paths, library, profile, readingLimits });
}

function newChat(title: string): string {
  const place = { resourceId: null, pageNum: null, pinned: false };
  return db.createThread({ projectId, scope: 'project', title, ...place }).id;
}

async function addPdf(pages: string[][] | Buffer, title = 'Book', project = projectId) {
  const sourcePath = join(dir, `${title}.pdf`);
  writeFileSync(sourcePath, Buffer.isBuffer(pages) ? pages : textPdf(pages));
  return library.importResource({ projectId: project, sourcePath, title });
}

beforeEach(() => {
  const base = join(process.cwd(), '.vitest-tmp');
  mkdirSync(base, { recursive: true });
  dir = mkdtempSync(join(base, 'reading-'));
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  db = new FairuzDatabase(paths.dbPath);
  pdfium = new PdfiumService();
  library = new LibraryService(db, paths, pdfium);
  projectId = db.createProject({ name: 'Reading' }).id;
  threadId = newChat('Chat');
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('reading budget', () => {
  it('reads a 30-page chapter in one reply, in parts a CLI does not cut', async () => {
    const book = await addPdf(bookPages(40));
    const executor = executorWith();
    const read: number[] = [];
    let calls = 0;
    let next: number | undefined = 3;
    while (next !== undefined) {
      const { output, isError } = await executor.execute(
        { projectId, threadId, turnId: 't1' },
        'read_pdf_page',
        { resourceId: book.id, pageNum: next, toPage: 32 },
      );
      expect(isError).toBe(false);
      expect(JSON.stringify(output).length).toBeLessThan(50_000);
      const { pages, nextPage } = output as ReadOutput;
      read.push(...pages.map((p) => p.pageNum));
      next = nextPage;
      calls++;
    }
    expect(read).toEqual(Array.from({ length: 30 }, (_, i) => i + 3));
    expect(calls).toBe(2);
  });

  it('returns what fits, says which limit stopped it, and refuses the rest', async () => {
    const book = await addPdf(bookPages(10));
    const executor = executorWith({ tokensPerReply: 4000, tokensPerChat: 6500 });
    const read = (turnId: string, pageNum: number, toPage?: number) =>
      executor.execute({ projectId, threadId, turnId }, 'read_pdf_page', {
        resourceId: book.id,
        pageNum,
        toPage,
      });

    const first = await read('t1', 1, 10);
    const output = first.output as ReadOutput;
    expect(first.isError).toBe(false);
    expect(output.pages.map((p) => p.pageNum)).toEqual([1, 2, 3]);
    expect(output).toMatchObject({ nextPage: 4, limit: 'reply' });
    expect(output.readingLeft.thisReply.asText).toBe(0);
    expect(readingInResult('read_pdf_page', output)).toEqual({
      pages: { from: 1, to: 3 },
      limit: 'reply',
    });

    const refused = await read('t1', 4);
    expect(refused.isError).toBe(true);
    expect(refused.output).toMatchObject({ limit: 'reply' });

    // The next reply starts afresh, until the chat has read its share.
    expect((await read('t2', 4, 10)).output).toMatchObject({ limit: 'chat', nextPage: 6 });
    expect((await read('t3', 6)).output).toMatchObject({ limit: 'chat' });
    // Another chat may go on.
    const other = newChat('Other');
    const inOther = await executor.execute(
      { projectId, threadId: other, turnId: 't4' },
      'read_pdf_page',
      { resourceId: book.id, pageNum: 6 },
    );
    expect(inOther.isError).toBe(false);
  });

  it('keeps the count when the app restarts, and drops replies that are redone', async () => {
    const book = await addPdf(bookPages(6));
    const limits = { tokensPerChat: 4000 };
    const read = (executor: FairuzToolExecutor, turnId: string, earlierTurnIds?: string[]) =>
      executor.execute({ projectId, threadId, turnId, earlierTurnIds }, 'read_pdf_page', {
        resourceId: book.id,
        pageNum: 1,
        toPage: 3,
      });
    expect((await read(executorWith(limits), 't1')).isError).toBe(false);
    const restarted = executorWith(limits);
    expect((await read(restarted, 't2', ['t1'])).output).toMatchObject({ limit: 'chat' });
    // Regenerated: the reply that read them is no longer in the chat.
    expect((await read(restarted, 't3', [])).isError).toBe(false);
  });

  it('has no limit per book, and keeps no record once the chat is gone', async () => {
    const book = await addPdf(bookPages(80));
    const executor = executorWith();
    const readBy = async (turnId: string, pageNum: number, toPage: number) => {
      const scope = { projectId, threadId, turnId, earlierTurnIds: [] };
      let next: number | undefined = pageNum;
      while (next !== undefined) {
        const { output } = await executor.execute(scope, 'read_pdf_page', {
          resourceId: book.id,
          pageNum: next,
          toPage,
        });
        expect((output as ReadOutput).limit).toBeUndefined();
        next = (output as ReadOutput).nextPage;
      }
    };
    // Two helpers of one chat, each with a count of its own.
    await readBy('helper_1', 1, 40);
    await readBy('helper_2', 41, 80);
    expect(db.listPagesRead(book.sha256, { threadId }).size).toBe(80);

    db.deleteThread(threadId);
    expect(db.listPagesRead(book.sha256, { threadId }).size).toBe(0);
    expect(db.listReadTokensByTurn(threadId)).toEqual([]);
  });

  it('counts pictures, crops and search excerpts too', async () => {
    const book = await addPdf(bookPages(9));
    const executor = executorWith({ tokensPerReply: 12_000 });
    const scope = { projectId, threadId, turnId: 't1' };
    const spent = () => db.listReadTokensByTurn(threadId)[0]?.tokens ?? 0;

    const looked = await executor.execute(scope, 'render_pdf_page', {
      resourceId: book.id,
      pageNum: 1,
      toPage: 9,
    });
    const { pages, dpi, nextPage } = looked.output as ReadOutput;
    expect(looked.images).toHaveLength(6);
    expect(pages.map((p) => p.pageNum)).toEqual([1, 2, 3, 4, 5, 6]);
    expect({ dpi, nextPage }).toEqual({ dpi: 110, nextPage: 7 });
    const afterPictures = spent();
    expect(afterPictures).toBe(6 * imageTokens('claude', 917, 1223));

    await executor.execute(scope, 'search_pages', { query: 'line' });
    const afterSearch = spent();
    expect(afterSearch).toBeGreaterThan(afterPictures);

    // A crop of a whole page is a page: it gives its picture and all its text.
    const wholePage = {
      resourceId: book.id,
      pageNum: 8,
      bbox: { x: 0, y: 0, width: 1, height: 1 },
    };
    const crop = await executor.execute(scope, 'crop_region', wholePage);
    expect(crop.isError).toBe(false);
    expect(db.listPagesRead(book.sha256, { threadId })).toEqual(new Set([1, 2, 3, 4, 5, 6, 8]));

    // Now over the reply's limit: nothing more is cropped or saved, but search still answers.
    const crops = db.listCrops({ projectId, threadId }).length;
    const refused = await executor.execute(scope, 'crop_region', { ...wholePage, pageNum: 9 });
    expect(refused).toMatchObject({ isError: true, output: { limit: 'reply' } });
    expect(db.listCrops({ projectId, threadId })).toHaveLength(crops);
    expect((await executor.execute(scope, 'search_pages', { query: 'line' })).isError).toBe(false);
  });

  it('does not count pages without text, and says which they are', async () => {
    const book = await addPdf([
      ['Only this page has words on it, and quite a few of them.'],
      [],
      [],
    ]);
    const executor = executorWith();
    const { output } = await executor.execute(
      { projectId, threadId, turnId: 't1' },
      'read_pdf_page',
      { resourceId: book.id, pageNum: 1, toPage: 99 },
    );
    expect((output as ReadOutput).pages.map((p) => p.pageNum)).toEqual([1, 2, 3]);
    expect(db.listPagesRead(book.sha256, { threadId })).toEqual(new Set([1]));
  });

  it('cannot be passed by asking for many pages at once', async () => {
    const book = await addPdf(bookPages(8));
    const executor = executorWith({ tokensPerReply: 3000 });
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((pageNum) =>
        executor.execute({ projectId, threadId, turnId: 't1' }, 'read_pdf_page', {
          resourceId: book.id,
          pageNum,
        }),
      ),
    );
    expect(results.filter((r) => !r.isError)).toHaveLength(2);
  });

  it('cannot be passed by cutting out many crops at once', async () => {
    const book = await addPdf(bookPages(5));
    const executor = executorWith({ tokensPerReply: 3000 });
    const bbox = { x: 0, y: 0, width: 1, height: 1 };
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((pageNum) =>
        executor.execute({ projectId, threadId, turnId: 't1' }, 'crop_region', {
          resourceId: book.id,
          pageNum,
          bbox,
        }),
      ),
    );
    expect(results.map((r) => r.isError)).toEqual([false, true, true, true, true]);
    expect(db.listCrops({ projectId, threadId })).toHaveLength(1);
  });

  it('counts the PDF pictures in a note, and leaves them out at the limit', async () => {
    const book = await addPdf(bookPages(2));
    const crop = await executorWith().execute({ projectId, threadId }, 'crop_region', {
      resourceId: book.id,
      pageNum: 2,
      bbox: { x: 0, y: 0, width: 1, height: 0.5 },
    });
    const { cropId } = crop.output as { cropId: string };
    const markdown = `See ![figure](fairuz-crop:${cropId})`;
    const note = db.createNotePage({ projectId, title: 'Note', markdown });

    const chat = newChat('Other');
    const scope = { projectId, threadId: chat, turnId: 't2' };
    const read = await executorWith().execute(scope, 'read_note', { notePageId: note.id });
    expect(read.images).toHaveLength(1);
    expect(db.listPagesRead(book.sha256, { threadId: chat })).toEqual(new Set([2]));
    expect(db.listReadTokensByTurn(chat)[0]?.tokens).toBeGreaterThan(1000);

    const refused = await executorWith({ tokensPerReply: 100 }).execute(
      { ...scope, turnId: 't3' },
      'read_note',
      { notePageId: note.id },
    );
    expect(refused.isError).toBe(false);
    expect(refused.images).toBeUndefined();
    expect(refused.output).toMatchObject({ images: [{ cropId, included: false }] });
    expect((refused.output as ReadOutput).limitNote).toContain('were left out');
  });

  it('does not count a page as read when its picture did not reach the model', async () => {
    const book = await addPdf(bookPages(3));
    const looked = await executorWith().execute(
      { projectId, threadId, turnId: 't1' },
      'render_pdf_page',
      { resourceId: book.id, pageNum: 1, toPage: 3 },
    );
    const before = db.listReadTokensByTurn(threadId);
    looked.images?.[1]?.onLost?.();
    expect(db.listPagesRead(book.sha256, { threadId })).toEqual(new Set([1, 3]));
    expect(db.listReadTokensByTurn(threadId)).toEqual(before);
  });

  it('shows the other pages when one is damaged, and says which', async () => {
    // The second page of three is not in the file.
    const pdf = textPdf(bookPages(3)).toString('latin1').replace('[4 0 R 6 0 R', '[4 0 R 0 0 R');
    const book = await addPdf(Buffer.from(pdf, 'latin1'));
    const look = (pageNum: number, toPage?: number) =>
      executorWith().execute({ projectId, threadId, turnId: 't1' }, 'render_pdf_page', {
        resourceId: book.id,
        pageNum,
        toPage,
      });
    const { output, images } = await look(1, 3);
    expect((output as ReadOutput).pages.map((p) => p.pageNum)).toEqual([1, 3]);
    expect((output as ReadOutput).unreadablePages).toMatchObject([{ pageNum: 2 }]);
    expect(images).toHaveLength(2);
    expect(db.listPagesRead(book.sha256, { threadId })).toEqual(new Set([1, 3]));
    expect(await look(2)).toMatchObject({ isError: true });
  });

  it('sends photographed pages as JPEG, so that a chapter of them fits in one request', async () => {
    const book = await addPdf(photoPdf(2));
    const scope = { projectId, threadId, turnId: 't1' };
    const look = () =>
      executorWith().execute(scope, 'render_pdf_page', {
        resourceId: book.id,
        pageNum: 1,
        toPage: 2,
      });
    const { output, images } = await look();
    expect(images).toHaveLength(2);
    expect((output as ReadOutput).pages[0]?.workspacePath).toMatch(/\.jpg$/);
    for (const { imagePath, mimeType } of images ?? []) {
      expect(mimeType).toBe('image/jpeg');
      expect(readFileSync(imagePath).subarray(0, 2).toString('hex')).toBe('ffd8');
      expect(statSync(imagePath).size).toBeLessThan(500 * 1024);
      expect(statSync(imagePath.replace('.jpg', '.png')).size).toBeGreaterThan(500 * 1024);
    }
    // The size on the page is what counts, not the kind of file.
    expect(db.listReadTokensByTurn(threadId)[0]?.tokens).toBe(2 * imageTokens('claude', 917, 1222));
    // Looked at again, they come from the cache and not from the PDF.
    writeFileSync(book.filePath, 'no PDF anymore');
    expect((await look()).images).toHaveLength(2);
  });

  it('tells blank pages from scans without decoding them, and lets other work go on', async () => {
    const book = await addPdf([['Words.'], [], ['More words.'], []]);
    const render = vi.spyOn(pdfium as unknown as { renderRegion: () => unknown }, 'renderRegion');
    let turns = 0;
    let looking = true;
    const otherWork = () => {
      turns++;
      if (looking) setImmediate(otherWork);
    };
    setImmediate(otherWork);
    expect(await library.blankPages(book.id, [1, 2, 3, 4])).toEqual([2, 4]);
    looking = false;
    expect(turns).toBeGreaterThanOrEqual(4);
    expect(render).toHaveBeenCalledTimes(4);

    render.mockClear();
    const scan = await addPdf(photoPdf(2), 'Scan');
    expect(await library.blankPages(scan.id, [1, 2])).toEqual([]);
    // The same picture, inside a form as some scanners write it.
    expect(await library.blankPages((await addPdf(photoPdf(1, true), 'Form')).id, [1])).toEqual([]);
    expect(render).not.toHaveBeenCalled();
  });

  it('opens a PDF only for pages nobody read yet, and then for several at once', async () => {
    const pages = bookPages(40);
    pages[1] = [];
    const book = await addPdf(pages);
    const read = async (pageNum: number, toPage: number) => {
      const { output } = await executorWith().execute(
        { projectId, turnId: 't1' },
        'read_pdf_page',
        {
          resourceId: book.id,
          pageNum,
          toPage,
        },
      );
      return (output as ReadOutput).pages.map((p) => p.text !== '');
    };
    const readPages = vi.spyOn(pdfium, 'readPageTexts');
    expect(await read(1, 3)).toEqual([true, false, true]);
    expect(readPages).not.toHaveBeenCalled();

    // As in a long book whose later pages are still waiting to be read.
    db.replacePageTexts(book.id, [{ pageNum: 1, text: 'The first page.' }]);
    expect(await read(1, 12)).toEqual([true, false, ...Array.from({ length: 10 }, () => true)]);
    expect(readPages.mock.calls.map(([, first]) => first)).toEqual([2]);
  });

  it('counts in the tokens of the model that reads', () => {
    expect(tokenFamilyOf('codex_cli')).toBe('openai');
    expect(tokenFamilyOf('antigravity_cli', 'gemini-helium-high')).toBe('gemini');
    expect(tokenFamilyOf('antigravity_cli', 'claude-sonnet-5-6')).toBe('claude');
    expect(tokenFamilyOf('opencode', 'openai/gpt-6-luna')).toBe('openai');
    expect(tokenFamilyOf('opencode', 'some/other-model')).toBe('claude');
    expect(textTokens('claude', 2300)).toBe(1150);
    expect(textTokens('openai', 2300)).toBe(767);
    // An A4 page at 110 dpi.
    expect(imageTokens('claude', 910, 1287)).toBe(1518);
    const left = executorWith().reading.left({ projectId, threadId, turnId: 't1' });
    expect(left.thisReply).toEqual({ asText: 43, asPictures: 32 });
    expect(left.thisChat).toEqual({ asText: 86, asPictures: 65 });
  });
});
