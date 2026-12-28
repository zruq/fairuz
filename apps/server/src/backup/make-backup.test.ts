import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { MANAGED_FILES } from '../db.ts';
import { textPdf } from '../test-pdf.ts';
import { createTestDir, removeTestDir } from '../test-support.ts';
import { Archive } from './archive.ts';
import { APP_CLOSED, clearCutOff, makeBackup } from './make-backup.ts';
import { LIBRARY_FOLDERS } from './own-database.ts';
import { type FilledFairuz, filledFairuz } from './testing.ts';

let dir: string;
let fairuz: FilledFairuz;
beforeEach(async () => {
  dir = createTestDir('make-backup-');
  fairuz = await filledFairuz(join(dir, 'data'));
});
afterEach(async () => {
  await fairuz.library.close();
  fairuz.db.close();
  removeTestDir(dir);
});

const target = () => join(dir, 'Fairuz.zip');
const inLibrary = (path: string) => path.slice(path.indexOf('library/'));
/** The database that is in the backup. */
async function databaseIn(path: string): Promise<DatabaseSync> {
  const archive = await Archive.open(path);
  const out = join(dir, 'out.sqlite');
  rmSync(out, { force: true });
  await archive.extract('fairuz.sqlite', out);
  archive.close();
  return new DatabaseSync(out);
}

it('knows of every file that the database names', () => {
  const tables = fairuz.db.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
  const columns = tables.flatMap(({ name }) =>
    fairuz.db.db
      .prepare('SELECT name FROM pragma_table_info(?)')
      .all(name!)
      .map((column) => `${String(name)}.${String(column.name)}`)
      .filter((column) => column.endsWith('_path')),
  );
  // A new one goes into MANAGED_FILES, or it is missing in backups and never erased.
  expect(columns.toSorted()).toEqual(MANAGED_FILES.map((pair) => pair.join('.')).toSorted());
  expect(Object.keys(LIBRARY_FOLDERS).toSorted()).toEqual(columns.toSorted());
});

it('has everything of the learner, and not their key', async () => {
  const { db, library, paths, book, crop } = fairuz;
  const steps: number[] = [];
  const about = await makeBackup(
    { db, library, paths, target: target() },
    { onProgress: (fraction) => steps.push(fraction) },
  );
  expect(about).toMatchObject({ format: 1, projects: 1, missing: [] });
  expect(steps.at(-1)).toBe(1);
  expect(steps).toEqual(steps.toSorted((a, b) => a - b));

  const archive = await Archive.open(target());
  expect([...archive.sizes.keys()].toSorted()).toEqual(
    [
      'backup.json',
      'fairuz.sqlite',
      'profile.md',
      'plugins/timer/index.js',
      'plugins/timer/plugin.json',
      inLibrary(book.filePath),
      inLibrary(crop.imagePath!),
    ].toSorted(),
  );
  expect(JSON.parse((await archive.read('backup.json', 1e6)).toString())).toEqual(about);
  expect(
    (await archive.read(inLibrary(book.filePath), 1e6)).equals(readFileSync(book.filePath)),
  ).toBe(true);
  archive.close();
  const copy = await databaseIn(target());
  expect(copy.prepare('SELECT content FROM messages').all()).toEqual([
    { content: 'What is a kernel?' },
  ]);
  copy.close();
  // Nothing is left beside the one in use or the backup.
  expect(readdirSync(dir).toSorted()).toEqual(['Fairuz.zip', 'data', 'out.sqlite']);
  expect(existsSync(join(paths.dataDir, 'backing-up'))).toBe(false);
});

it('makes a copy of a PDF that was linked, and says what was gone already', async () => {
  const { db, library, paths, book, crop } = fairuz;
  const outside = join(dir, 'my-own.pdf');
  writeFileSync(outside, readFileSync(book.filePath));
  db.db.prepare('UPDATE resources SET file_path = ? WHERE id = ?').run(outside, book.id);
  rmSync(crop.imagePath!);
  const about = await makeBackup({ db, library, paths, target: target() });
  expect(about.missing).toEqual([inLibrary(crop.imagePath!)]);
  const copy = await databaseIn(target());
  const name = `library/pdfs/${book.sha256}.pdf`;
  expect(copy.prepare('SELECT file_path FROM resources').all()).toEqual([{ file_path: name }]);
  copy.close();
  const archive = await Archive.open(target());
  expect(archive.sizes.has(name)).toBe(true);
  archive.close();
  expect(db.getResource(book.id)?.filePath).toBe(outside);
});

it('has nothing in it of what was deleted before', async () => {
  const { db, library, paths, project } = fairuz;
  const gone = db.createProject({ name: 'Gone' });
  const { id } = db.createThread({
    projectId: gone.id,
    scope: 'project',
    title: 'Chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  for (let i = 0; i < 300; i++) {
    db.insertMessage({
      threadId: id,
      role: 'user',
      content: `A secret of mine, number ${i}. `.repeat(9),
    });
  }
  const pdf = join(dir, 'mine.pdf');
  writeFileSync(pdf, textPdf([['Zanzibar is where I went.']]));
  await library.importResource({ projectId: gone.id, sourcePath: pdf });
  await library.deleteProject(gone.id);
  rmSync(pdf);
  await makeBackup({ db, library, paths, target: target() });
  (await databaseIn(target())).close();
  const bytes = readFileSync(join(dir, 'out.sqlite'));
  // The search has words of its own, in small letters.
  for (const secret of ['A secret of mine', 'Zanzibar', 'anzibar', 'key-of-kernel']) {
    expect(bytes.includes(secret), secret).toBe(false);
  }
  expect(bytes.includes(project.name)).toBe(true);
});

it('gives a file with a path of another kind a place that can be restored', async () => {
  const { db, library, paths, crop } = fairuz;
  const odd = join(paths.dataDir, 'library', 'old: crop?.png');
  writeFileSync(odd, 'picture');
  db.db
    .prepare('UPDATE crops SET image_path = ? WHERE id = ?')
    .run('library/old: crop?.png', crop.id);
  expect(await makeBackup({ db, library, paths, target: target() })).toMatchObject({ missing: [] });
  const copy = await databaseIn(target());
  const [row] = copy.prepare('SELECT image_path AS path FROM crops').all();
  copy.close();
  expect(row?.path).toMatch(/^library\/crops\/[0-9a-f]{64}\.png$/);
  const archive = await Archive.open(target());
  expect((await archive.read(String(row?.path), 100)).toString()).toBe('picture');
  archive.close();
});

it('does not make one that could not be restored', async () => {
  const { db, library, paths } = fairuz;
  db.db.exec('CREATE INDEX of_mine ON messages (content);');
  await expect(makeBackup({ db, library, paths, target: target() })).rejects.toThrow('of_mine');
  expect(existsSync(target())).toBe(false);
});

it('is known to be cut off when the app closed, with nothing left of it', async () => {
  const { db, library, paths } = fairuz;
  const stop = new AbortController();
  const backup = makeBackup(
    { db, library, paths, target: target() },
    { signal: stop.signal, onProgress: () => stop.abort(APP_CLOSED) },
  );
  await expect(backup).rejects.toMatchObject({ name: 'AbortError' });
  expect(readdirSync(dir)).toEqual(['data']);
  expect(clearCutOff(paths.dataDir)).toBe(true);
  expect(clearCutOff(paths.dataDir)).toBe(false);

  // Killed, there was no time to remove the half of a zip either.
  const half = join(dir, '.Fairuz.zip.0123abcd');
  const mine = join(dir, 'thesis.pdf');
  for (const path of [half, mine]) {
    writeFileSync(path, 'half');
    mkdirSync(join(paths.dataDir, 'backing-up'), { recursive: true });
    writeFileSync(join(paths.dataDir, 'backing-up', 'unfinished.json'), JSON.stringify(path));
    expect(clearCutOff(paths.dataDir)).toBe(true);
  }
  expect(existsSync(half)).toBe(false);
  expect(existsSync(mine)).toBe(true);
});

// What a folder that nobody may write in says is taken for a zip that a program holds on Windows.
describe.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('half of a zip', () => {
  let stick: string;
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stick = join(dir, 'stick');
    mkdirSync(stick);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    chmodSync(stick, 0o700);
  });

  /** Ends one in the middle while its zip can't be removed, and gives how many ms that takes. */
  async function endOne(reason?: symbol): Promise<number> {
    const { db, library, paths } = fairuz;
    const stop = new AbortController();
    let from = 0;
    const onProgress = () => {
      // The first word of progress can come before the zip is there.
      if (readdirSync(stick).length === 0) return;
      chmodSync(stick, 0o500);
      from ||= performance.now();
      stop.abort(reason);
    };
    const target = join(stick, 'Fairuz.zip');
    const backup = makeBackup({ db, library, paths, target }, { signal: stop.signal, onProgress });
    await expect(backup).rejects.toMatchObject({ name: 'AbortError' });
    const ms = performance.now() - from;
    expect(readdirSync(stick)).toHaveLength(1);
    return ms;
  }

  it('goes at the next start, which says nothing of a backup that they stopped', async () => {
    const { paths } = fairuz;
    await endOne();
    // It is still held.
    expect(clearCutOff(paths.dataDir)).toBe(false);
    expect(readdirSync(stick)).toHaveLength(1);
    chmodSync(stick, 0o700);
    expect(clearCutOff(paths.dataDir)).toBe(false);
    expect(readdirSync(stick)).toEqual([]);
    expect(existsSync(join(paths.dataDir, 'backing-up'))).toBe(false);
  });

  it('goes with the next backup', async () => {
    const { db, library, paths } = fairuz;
    await endOne();
    chmodSync(stick, 0o700);
    await makeBackup({ db, library, paths, target: join(stick, 'Fairuz.zip') });
    expect(readdirSync(stick)).toEqual(['Fairuz.zip']);
  });

  it('does not keep Fairuz from closing, and the next start tells of it once', async () => {
    const { paths } = fairuz;
    expect(await endOne(APP_CLOSED)).toBeLessThan(2500);
    expect(clearCutOff(paths.dataDir)).toBe(true);
    expect(clearCutOff(paths.dataDir)).toBe(false);
    chmodSync(stick, 0o700);
    // By now also what went on trying since then can have removed it.
    clearCutOff(paths.dataDir);
    expect(readdirSync(stick)).toEqual([]);
  });
});

it('keeps what is deleted meanwhile until it is done, unless it is there again', async () => {
  const { db, library, paths, project, book, crop, add } = fairuz;
  let isDeleted = false;
  await makeBackup(
    { db, library, paths, target: target() },
    {
      onProgress: () => {
        if (isDeleted) return;
        isDeleted = true;
        library.deleteResource(book.id);
        expect(existsSync(book.filePath)).toBe(true);
      },
    },
  );
  const archive = await Archive.open(target());
  expect(archive.sizes.has(inLibrary(book.filePath))).toBe(true);
  archive.close();
  expect(existsSync(book.filePath)).toBe(false);
  expect(existsSync(crop.imagePath!)).toBe(false);

  const again = await add('Again');
  const release = library.holdFiles();
  library.deleteResource(again.id);
  const third = await add('Once more');
  release();
  expect(third.filePath).toBe(book.filePath);
  expect(existsSync(third.filePath)).toBe(true);
  expect(db.listResources(project.id)).toHaveLength(1);
});

it('leaves an older backup and nothing of its own when it does not get to the end', async () => {
  const { db, library, paths, book } = fairuz;
  writeFileSync(target(), 'the one from last week');
  const stop = new AbortController();
  await expect(
    makeBackup(
      { db, library, paths, target: target() },
      { signal: stop.signal, onProgress: () => stop.abort() },
    ),
  ).rejects.toMatchObject({ name: 'AbortError' });
  await expect(
    makeBackup({ db, library, paths, target: join(dir, 'away', 'Fairuz.zip') }),
  ).rejects.toMatchObject({ code: 'ENOENT' });
  expect(readFileSync(target(), 'utf8')).toBe('the one from last week');
  expect(readdirSync(dir).toSorted()).toEqual(['Fairuz.zip', 'data']);
  expect(existsSync(join(paths.dataDir, 'backing-up'))).toBe(false);
  // Deleting works as before.
  library.deleteResource(book.id);
  expect(existsSync(book.filePath)).toBe(false);
});
