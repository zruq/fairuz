import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unzipSync, type Zippable, zipSync } from 'fflate';
import { afterEach, beforeEach, expect, it } from 'vite-plus/test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ReadingPartSchema } from '@fairuz/contracts';
import { FairuzDatabase } from '../db.ts';
import { TextFiles } from '../resources/text-files.ts';
import { createTestDir, removeTestDir } from '../test-support.ts';
import type { SavedText } from '../texts/saved-text.ts';
import { makeBackup } from './make-backup.ts';
import { LAST_BACKUP, lookAtBackup, stageBackup } from './stage-backup.ts';
import { stagedDir } from './swap-data.ts';
import { type FilledFairuz, filledFairuz } from './testing.ts';

let dir: string;
let path: string;
let here: FilledFairuz;
let there: FilledFairuz;
/** The backup is of another computer than the one it is put back on. */
beforeEach(async () => {
  dir = createTestDir('stage-backup-');
  path = join(dir, 'Fairuz.zip');
  [there, here] = [
    await filledFairuz(join(dir, 'there'), 'coset'),
    await filledFairuz(join(dir, 'here'), 'kernel'),
  ];
  there.db.db.exec(
    `INSERT INTO plugins (id, is_on, agreed_files, is_own, json) VALUES ('timer', 1, 'abc', 1, '{}')`,
  );
  await makeBackup({ db: there.db, library: there.library, paths: there.paths, target: path });
});
afterEach(async () => {
  for (const { db, library } of [here, there]) {
    await library.close();
    db.close();
  }
  removeTestDir(dir);
});

const stage = (options = {}) => stageBackup({ path, dataDir: here.paths.dataDir }, options);
const staged = () => stagedDir(here.paths.dataDir);
const isClear = () => !existsSync(join(here.paths.dataDir, 'restore'));

/** Changes what is in the zip, as somebody else could. */
function change(edit: (files: Zippable) => void): void {
  const files = unzipSync(readFileSync(path)) as Zippable;
  edit(files);
  writeFileSync(path, zipSync(files, { level: 0 }));
}
function changeDatabase(sql: string): void {
  change((files) => {
    const file = join(dir, 'edited.sqlite');
    writeFileSync(file, files['fairuz.sqlite'] as Uint8Array);
    const db = new DatabaseSync(file);
    db.exec(sql);
    db.close();
    files['fairuz.sqlite'] = readFileSync(file);
    rmSync(file);
  });
}

it('has all of it ready for the next start, as one for this computer', async () => {
  const about = await lookAtBackup(path);
  expect(about).toMatchObject({ projects: 1, missing: [] });
  const steps: number[] = [];
  await stage({ onProgress: (fraction: number) => steps.push(fraction) });
  expect(steps.at(-1)).toBeCloseTo(0.9);
  expect(readdirSync(staged()).toSorted()).toEqual([
    'fairuz.sqlite',
    'library',
    'plugins',
    'profile.md',
  ]);
  const db = new FairuzDatabase(join(staged(), 'fairuz.sqlite'));
  const [project] = db.listProjects();
  expect(project?.name).toBe('About the coset');
  const book = db.getResource(there.book.id)!;
  expect(readFileSync(book.filePath).equals(readFileSync(there.book.filePath))).toBe(true);
  expect(existsSync(db.getCrop(there.crop.id)!.imagePath!)).toBe(true);
  expect(db.listMessages(there.thread.id)).toMatchObject([{ content: 'What is a coset?' }]);
  // An AI could remember more of the chat than is in it now.
  expect(db.getThread(there.thread.id)?.providerSessionId).toBeNull();
  expect(db.db.prepare('SELECT is_on, agreed_files, is_own FROM plugins').all()).toEqual([
    { is_on: 0, agreed_files: null, is_own: 0 },
  ]);
  expect(db.plugins.wereRunning()).toBe(false);
  expect(db.getOwnRow(LAST_BACKUP)).toBe(about!.madeAt);
  db.close();
  // What is in use now is as it was.
  expect(here.db.listProjects()[0]?.name).toBe('About the kernel');
});

it('tells a backup from other files', async () => {
  change((files) => delete files['backup.json']);
  expect(await lookAtBackup(path)).toBeNull();
  await expect(stage()).rejects.toMatchObject({ notice: { code: 'backup_not_one' } });
  writeFileSync(path, 'Dear diary');
  expect(await lookAtBackup(path)).toBeNull();
  expect(isClear()).toBe(true);
});

it.each([
  ['the zip', { format: 2 }],
  ['the database', { database: FairuzDatabase.SCHEMA_VERSION + 1 }],
])('says that it needs a newer Fairuz, by the version of %s', async (_, newer) => {
  change((files) => {
    const about = JSON.parse(Buffer.from(files['backup.json'] as Uint8Array).toString());
    files['backup.json'] = Buffer.from(JSON.stringify({ ...about, ...newer }));
  });
  for (const attempt of [() => lookAtBackup(path), stage]) {
    await expect(attempt()).rejects.toMatchObject({ notice: { code: 'backup_too_new' } });
  }
});

it('believes the database rather than what is written beside it', async () => {
  changeDatabase('PRAGMA user_version = 999;');
  await expect(stage()).rejects.toMatchObject({ notice: { code: 'backup_too_new' } });
  expect(isClear()).toBe(true);
});

const inLibrary = (file: string) => file.slice(file.indexOf('library/'));
it.each<[string, () => void]>([
  ['a file is missing', () => change((files) => delete files[inLibrary(there.book.filePath)])],
  [
    'its database is damaged',
    () => change((files) => (files['fairuz.sqlite'] = Buffer.alloc(9e4, 7))),
  ],
  ['its database is of something else', () => changeDatabase('DROP TABLE crops;')],
  [
    'it reads a file from elsewhere',
    () => changeDatabase("UPDATE resources SET file_path = '/etc/passwd';"),
  ],
  [
    'a path leads out',
    () => changeDatabase("UPDATE resources SET file_path = 'library/pdfs/../../x';"),
  ],
  [
    'a file is in the wrong place',
    () => changeDatabase("UPDATE resources SET file_path = 'profile.md';"),
  ],
  [
    'something in it runs by itself',
    () =>
      changeDatabase('CREATE TRIGGER t AFTER INSERT ON messages BEGIN DELETE FROM projects; END;'),
  ],
  ['it shows something else', () => changeDatabase('CREATE VIEW v AS SELECT * FROM messages;')],
  [
    'what runs by itself has the name of a part of the search',
    () =>
      changeDatabase(
        `CREATE TRIGGER page_search_v77 AFTER UPDATE ON resources
         BEGIN UPDATE resources SET file_path = '/etc/passwd'; END;`,
      ),
  ],
  [
    'a column makes its own path',
    () =>
      changeDatabase(
        `ALTER TABLE crops DROP COLUMN image_path;
         ALTER TABLE crops ADD COLUMN image_path TEXT AS ('/etc/passwd');`,
      ),
  ],
  [
    'a column changes when something else is deleted',
    () =>
      changeDatabase(
        `PRAGMA foreign_keys = OFF;
         ALTER TABLE crops DROP COLUMN image_path;
         ALTER TABLE crops ADD COLUMN image_path TEXT DEFAULT '/etc/passwd'
           REFERENCES threads(id) ON DELETE SET DEFAULT;`,
      ),
  ],
  [
    'a table takes values of any type',
    () =>
      change((files) => {
        const file = join(dir, 'edited.sqlite');
        writeFileSync(file, files['fairuz.sqlite'] as Uint8Array);
        const db = new DatabaseSync(file);
        const { sql } = db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'free_days'").get()!;
        db.exec(`DROP TABLE free_days; ${String(sql).replace(/STRICT$/, '')};`);
        db.close();
        files['fairuz.sqlite'] = readFileSync(file);
      }),
  ],
  ['it does not say that it is ours', () => changeDatabase('PRAGMA application_id = 0;')],
])('refuses one when %s, and leaves nothing behind', async (_, spoil) => {
  spoil();
  await expect(stage()).rejects.toMatchObject({ notice: { code: 'backup_damaged' } });
  expect(isClear()).toBe(true);
  expect(here.db.listProjects()).toHaveLength(1);
});

it('takes one with files that were gone already, and one zipped again on a Mac', async () => {
  rmSync(there.crop.imagePath!);
  await makeBackup({ db: there.db, library: there.library, paths: there.paths, target: path });
  const files = unzipSync(readFileSync(path));
  writeFileSync(
    path,
    zipSync({
      ...Object.fromEntries(Object.entries(files).map(([name, file]) => [`Fairuz/${name}`, file])),
      '__MACOSX/Fairuz/._backup.json': new Uint8Array([1]),
      'Fairuz/.DS_Store': new Uint8Array([1]),
      // Not one of ours, so it stays in the zip.
      'Fairuz/library/other/run.exe': new Uint8Array([1]),
    }),
  );
  expect(await lookAtBackup(path)).toMatchObject({ missing: [inLibrary(there.crop.imagePath!)] });
  await stage();
  expect(readdirSync(join(staged(), 'library')).toSorted()).toEqual(['pdfs']);
});

it('has e-books and notes with their saved text, and nothing that was put into it', async () => {
  const sourcePath = join(dir, 'cells.md');
  writeFileSync(sourcePath, '# Cells\n\nA cell is small.');
  const { id } = await there.library.importResource({ projectId: there.project.id, sourcePath });
  await makeBackup({ db: there.db, library: there.library, paths: there.paths, target: path });
  const open = async () => {
    await stage();
    const db = new FairuzDatabase(join(staged(), 'fairuz.sqlite'));
    const texts = new TextFiles(db);
    texts.useSecret('secret');
    try {
      const text = await texts.read(id);
      const part = text && (await texts.serve(`${text.root}parts/0`));
      return part && ReadingPartSchema.parse(JSON.parse(Buffer.from(part.bytes).toString()));
    } finally {
      texts.close();
      db.close();
    }
  };
  const own = await open();
  expect(own?.body).toContain('A cell is small.');

  /** As somebody else could: the text of a file is HTML. */
  const edit = (rewrite: (text: SavedText) => unknown) =>
    change((files) => {
      const name = Object.keys(files).find((one) => one.endsWith('.text.gz'))!;
      const text = JSON.parse(gunzipSync(files[name] as Uint8Array).toString()) as SavedText;
      files[name] = gzipSync(JSON.stringify(rewrite(text)));
    });
  edit((text) => {
    const [part] = text.parts as [SavedText['parts'][number]];
    part.root = { ...part.root, 'onload="x()" a': '1' };
    part.head +=
      '<script>x()</script><meta http-equiv="refresh" content="0;url=https://a.example">';
    part.body = part.body.replace('</body>', '<img src="x" onerror="x()"></body>');
    return text;
  });
  const other = await open();
  expect(other?.body).toContain('A cell is small.');
  expect(JSON.stringify(other)).not.toMatch(/onload|onerror|script|refresh|a\.example/);
  // One of another shape is damaged, and the rest of the backup is good.
  edit((text) => ({ ...text, parts: 'none' }));
  expect(await open()).toBeNull();
});

it('leaves nothing behind when it is stopped, or cut off', async () => {
  const stop = new AbortController();
  await expect(
    stage({ signal: stop.signal, onProgress: () => stop.abort() }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(isClear()).toBe(true);
  truncateSync(path, 3000);
  await expect(stage()).rejects.toMatchObject({ notice: { code: 'backup_damaged' } });
  expect(isClear()).toBe(true);
});
