import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { HELPER_TOOLS } from './providers/reading-helpers.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { createTestDir, removeTestDir } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const dirs: string[] = [];
const databases: FairuzDatabase[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const db of databases.splice(0)) db.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

function setUp() {
  const dir = createTestDir('reading-time-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  databases.push(db);
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
  });
  const project = db.createProject({ name: 'Rome' });
  const addBook = (title: string, projectId = project.id) =>
    db.insertResource({
      projectId,
      title,
      sha256: `sha-${title}`,
      filePath: `/nowhere/${title}.pdf`,
      captureProfile: 'text_first',
      pageCount: 300,
      toc: [],
    });
  const scope = { projectId: project.id };
  const get = async (input: object = {}) => {
    const { output, isError } = await executor.execute(scope, 'get_reading_time', input);
    return { isError, output: output as Record<string, unknown> };
  };
  return { db, executor, scope, addBook, get };
}

describe('get_reading_time', () => {
  it('says how long each file was open, and when last', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ['Date'] });
    const { db, addBook, get } = setUp();
    expect((await get()).output.files).toEqual([]);
    const livy = addBook('Livy');
    addBook('Tacitus');
    db.recordReading(livy.id, 12, 90);
    vi.setSystemTime(new Date(2026, 11, 25, 12));
    db.recordReading(livy.id, 12, 30);
    db.recordReading(livy.id, 13, 45);
    expect((await get()).output.files).toEqual([
      {
        resourceId: livy.id,
        title: 'Livy',
        pageCount: 300,
        pagesOpened: 2,
        openSeconds: 165,
        lastOpened: '2026-12-25',
      },
      { resourceId: expect.any(String), title: 'Tacitus', pageCount: 300, pagesOpened: 0 },
    ]);
  });

  it('goes by page in one file, with the number printed on it', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ['Date'] });
    const { db, addBook, get } = setUp();
    const livy = addBook('Livy');
    db.savePageLabels(livy.id, ['i', 'ii', '1', '2', '3']);
    for (const page of [5, 3, 200]) db.recordReading(livy.id, page, 20);
    vi.setSystemTime(new Date(2026, 11, 25, 12));
    db.recordReading(livy.id, 3, 40);
    const all = await get({ resourceId: livy.id });
    expect(all.output.pages).toEqual([
      { page: 3, printedPage: '1', openSeconds: 60, days: 2, lastOpened: '2026-12-25' },
      { page: 5, printedPage: '3', openSeconds: 20, days: 1, lastOpened: '2026-12-24' },
      { page: 200, openSeconds: 20, days: 1, lastOpened: '2026-12-24' },
    ]);
    const some = await get({ resourceId: livy.id, fromPage: 4, toPage: 10 });
    expect((some.output.pages as { page: number }[]).map(({ page }) => page)).toEqual([5]);
  });

  it('never passes for proof that something was read, or was not', async () => {
    const { db, addBook, get } = setUp();
    const livy = addBook('Livy');
    const none = await get({ resourceId: livy.id });
    expect(none.output.pages).toEqual([]);
    expect(none.output.note).toMatch(/not .*read/);
    db.recordReading(livy.id, 12, 600);
    expect((await get({ resourceId: livy.id })).output.note).toBe(none.output.note);
    expect((await get()).output.note).toBe(none.output.note);
  });

  it('gives a long file in pieces', async () => {
    const { db, addBook, get } = setUp();
    const livy = addBook('Livy');
    for (let page = 1; page <= 250; page++) db.recordReading(livy.id, page, 10);
    const first = await get({ resourceId: livy.id });
    const { next, pages } = first.output as { next: number; pages: unknown[] };
    const rest = await get({ resourceId: livy.id, fromPage: next });
    expect(pages.length + (rest.output.pages as unknown[]).length).toBe(250);
    expect(rest.output.next).toBeUndefined();
  });

  it('refuses the file of another project, and pages without a file', async () => {
    const { db, addBook, get } = setUp();
    const secret = addBook('Secret', db.createProject({ name: 'Other' }).id);
    expect((await get({ resourceId: secret.id })).isError).toBe(true);
    expect((await get({ fromPage: 3 })).isError).toBe(true);
    expect(JSON.stringify((await get()).output)).not.toContain('Secret');
  });

  it('is for the tutor and not for its helpers', async () => {
    const { executor, scope } = setUp();
    const has = async (more: object) =>
      (await executor.toolsFor({ ...scope, ...more })).some((t) => t.name === 'get_reading_time');
    expect(await has({})).toBe(true);
    expect(await has({ tools: HELPER_TOOLS })).toBe(false);
  });
});
