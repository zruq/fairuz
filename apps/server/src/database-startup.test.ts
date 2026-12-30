import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { constants as systemConstants } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue, StatementSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  AssessmentPayloadSchema,
  parseSearchQuery,
  RunAnswerSchema,
  SaveArtifactInputSchema,
} from '@fairuz/contracts';
import {
  DatabaseStartupError,
  type DatabaseStartupPhase,
  openDatabase,
} from './database-startup.ts';
import { describeSchema } from './backup/own-database.ts';
import { FairuzDatabase } from './db.ts';
import { APPLICATION_ID, FIRST_VERSION } from './schema/first-version.ts';
import { type Step, STEPS, versionWith } from './schema/steps.ts';
import { SEARCH_INDEXES } from './search/search-index.ts';
import { createFairuzServer } from './server.ts';
import { startupFailureMessage } from './startup-failure.ts';
import { LATER_STEPS, NEXT_STEPS } from './testing/later-steps.ts';

const disk = vi.hoisted(() => ({
  /** Free bytes to report instead of the real number. */
  availableBytes: null as number | null,
  /** Fails the backup after it has written part of the file. */
  backupError: null as Error | null,
  /** Writes this instead of the backup, without any error. */
  backupContent: null as Uint8Array | null,
  /** Runs when the backup starts. */
  onBackup: null as (() => void) | null,
  /** Fails the small file that is written to see whether the disk is full. */
  probeError: null as { code: string; errno?: number } | null,
  /** How many writes to such files work before one fails. */
  probeWritesThatFit: 0,
  /** What that file finds next to it: the reason has to be found before anything is removed. */
  seenByProbe: [] as string[],
  /** Runs once, right after the next look at a file's size. */
  afterStat: null as (() => void) | null,
  /** Backup files synced and renamed, in order. */
  backupSteps: [] as string[],
}));

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>();
  return {
    ...original,
    statSync: (...args: Parameters<typeof original.statSync>) => {
      const stats = original.statSync(...args);
      const afterStat = disk.afterStat;
      disk.afterStat = null;
      afterStat?.();
      return stats;
    },
    writeFileSync: (...args: Parameters<typeof original.writeFileSync>) => {
      const isProbe = String(args[0]).endsWith('.new');
      if (disk.probeError && isProbe && disk.probeWritesThatFit-- <= 0) {
        const dir = dirname(String(args[0]));
        disk.seenByProbe = original.readdirSync(dir, { recursive: true }).map(String);
        throw Object.assign(new Error('write failed'), disk.probeError);
      }
      original.writeFileSync(...args);
    },
  };
});

vi.mock('./managed-files.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./managed-files.ts')>();
  return {
    ...original,
    syncFile: (path: string) => {
      disk.backupSteps.push(`sync ${path}`);
      original.syncFile(path);
    },
    moveIntoPlace: (from: string, to: string) => {
      disk.backupSteps.push(`rename ${from}`);
      original.moveIntoPlace(from, to);
    },
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...original,
    statfs: async (path: string) =>
      disk.availableBytes === null
        ? original.statfs(path)
        : { bavail: disk.availableBytes, bsize: 1 },
  };
});

vi.mock('node:sqlite', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:sqlite')>();
  return {
    ...original,
    backup: async (source: DatabaseSync, path: string) => {
      disk.onBackup?.();
      if (disk.backupContent) {
        writeFileSync(path, disk.backupContent);
        return 0;
      }
      if (!disk.backupError) return original.backup(source, path);
      writeFileSync(path, 'half a backup');
      throw disk.backupError;
    },
  };
});

const srcDir = dirname(fileURLToPath(import.meta.url));
const dirs: string[] = [];

function makeDir(): string {
  const base = resolve(srcDir, '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'db-startup-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  disk.availableBytes = null;
  disk.backupError = null;
  disk.backupContent = null;
  disk.onBackup = null;
  disk.probeError = null;
  disk.probeWritesThatFit = 0;
  disk.seenByProbe = [];
  disk.afterStat = null;
  disk.backupSteps = [];
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** What Node really throws. For a used-up quota it has only the system's number, and no name. */
const NO_SPACE = { code: 'ENOSPC' };
const OVER_QUOTA =
  // Windows has no number for it.
  process.platform === 'win32'
    ? NO_SPACE
    : { code: 'UNKNOWN', errno: -systemConstants.errno.EDQUOT };

const AT = '2026-01-01T00:00:00.000Z';
function insert(db: DatabaseSync, table: string, row: Record<string, SQLInputValue>): void {
  const columns = Object.keys(row);
  db.prepare(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  ).run(...Object.values(row));
}

/** Puts something of the learner's into the tables that matter most to them. */
function fill(db: DatabaseSync): void {
  const times = { created_at: AT, updated_at: AT };
  const inProject = { project_id: 'p1', ...times };
  insert(db, 'projects', { id: 'p1', name: 'Algebra', ...times });
  for (const [id, name] of [
    ['r1', 'aaa'],
    ['r2', 'bbb'],
  ] as const) {
    insert(db, 'resources', {
      ...inProject,
      id,
      title: name,
      sha256: name,
      file_path: `library/pdfs/${name}.pdf`,
      page_count: 2,
      pages_read: 2,
    });
  }
  insert(db, 'threads', { ...inProject, id: 't1', scope: 'project', title: 'Groups' });
  const message = { id: 'm1', thread_id: 't1', role: 'user', created_at: AT };
  insert(db, 'messages', { ...message, content: 'What is a coset?' });
  insert(db, 'page_texts', { resource_id: 'r1', page_num: 1, content: 'A coset of a subgroup' });
  insert(db, 'page_texts', { resource_id: 'r1', page_num: 2, content: 'A normal subgroup' });
  for (const [id, page] of [
    ['c1', 1],
    ['c2', 2],
  ] as const) {
    insert(db, 'crops', {
      id,
      project_id: 'p1',
      resource_id: 'r1',
      page_num: page,
      spot_json: '{"in":"page","bbox":{"x":0.1,"y":0.1,"width":0.2,"height":0.2},"boxes":[]}',
      dpi: 216,
      image_path: `library/crops/${id}.png`,
      created_at: AT,
    });
  }
  insert(db, 'thread_captures', { thread_id: 't1', crop_id: 'c1', added_at: AT });
  insert(db, 'note_pages', { ...inProject, id: 'np1', title: 'My page' });
  const note = { id: 'np2', title: 'On a highlight', crop_id: 'c1', markdown: 'Remember this' };
  insert(db, 'note_pages', { ...inProject, ...note });
}

/** A database of the version there is now. It is an old one for `upgrade`, and else a current one. */
function createDatabase(dbPath: string, { isFilled = true } = {}): void {
  const db = new FairuzDatabase(dbPath);
  // Waiting for the disk after every row would only make the tests slow.
  db.db.exec('PRAGMA synchronous = OFF;');
  if (isFilled) db.transaction(() => fill(db.db));
  db.close();
}

type OpenOptions = NonNullable<Parameters<typeof openDatabase>[1]>;
/** Opens it as a later version of Fairuz would. */
const upgrade = (dbPath: string, options: OpenOptions = {}) =>
  openDatabase(dbPath, { steps: LATER_STEPS, ...options });

/** Everything a database holds, read without writing to it. */
function dump(dbPath: string): string {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const schema = db.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all();
    const tables = schema.filter(
      (row) => row.type === 'table' && !/^(page|item)_search_/.test(String(row.name)),
    );
    return JSON.stringify([
      db.prepare('PRAGMA user_version').get(),
      schema,
      tables.map((table) => db.prepare(`SELECT rowid, * FROM ${String(table.name)}`).all()),
    ]);
  } finally {
    db.close();
  }
}

function backupsIn(dir: string): string[] {
  return readdirSync(join(dir, 'backups')).sort();
}

/** Overwrites the first page of a table, as a bad sector would. */
function damageTable(dbPath: string, table: string, byte: number): void {
  const db = new DatabaseSync(dbPath);
  const { page } = db
    .prepare('SELECT rootpage AS page FROM sqlite_master WHERE name = ?')
    .get(table) as { page: number };
  const { page_size: size } = db.prepare('PRAGMA page_size').get() as { page_size: number };
  db.close();
  const file = openSync(dbPath, 'r+');
  writeSync(file, Buffer.alloc(size, byte), 0, size, (page - 1) * size);
  closeSync(file);
}

/** An upgrade that goes wrong: it loses the file that passages and pages belong to. */
const BROKEN_STEPS: readonly Step[] = [
  ...STEPS,
  NEXT_STEPS[0],
  (db) => db.exec("DELETE FROM resources WHERE id = 'r1';"),
];

/** Takes tables out of the list of tables, as damage to that list would. */
function forgetTables(dbPath: string, pattern: string): void {
  const db = new DatabaseSync(dbPath);
  if ('enableDefensive' in db) db.enableDefensive(false);
  db.exec(`
    PRAGMA writable_schema = ON;
    DELETE FROM sqlite_master WHERE type = 'table' AND name GLOB '${pattern}';
  `);
  db.close();
}

/** Damages the list of tables: its last page then seems to have only two of its entries. */
function hideTables(dbPath: string): void {
  const file = openSync(dbPath, 'r+');
  const header = Buffer.alloc(112);
  readSync(file, header, 0, 112, 0);
  // The list is a tree that starts after the file's own header of 100 bytes.
  const INNER_PAGE = 5;
  expect(header[100]).toBe(INNER_PAGE);
  const lastPageAt = (header.readUInt32BE(108) - 1) * header.readUInt16BE(16);
  const count = Buffer.alloc(2);
  readSync(file, count, 0, 2, lastPageAt + 3);
  expect(count.readUInt16BE()).toBeGreaterThan(2);
  count.writeUInt16BE(2);
  writeSync(file, count, 0, 2, lastPageAt + 3);
  closeSync(file);
}

/** Damages one table of a search index. */
function damageIndex(dbPath: string, table: string, damage: IndexDamage): void {
  if (typeof damage === 'number') return damageTable(dbPath, table, damage);
  if (damage === 'forgotten') return forgetTables(dbPath, table);
  const raw = new DatabaseSync(dbPath);
  if ('enableDefensive' in raw) raw.enableDefensive(false);
  raw.exec(damage === 'dropped' ? `DROP TABLE ${table};` : `DELETE FROM ${table};`);
  raw.close();
}
/** A number is written over the table's first page. */
type IndexDamage = number | 'dropped' | 'emptied' | 'forgotten';

/** Makes SQL that contains `text` fail. */
function failAt(text: string, error: Error) {
  const exec = Reflect.get(DatabaseSync.prototype, 'exec') as (sql: string) => void;
  return vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (
    this: DatabaseSync,
    sql: string,
  ) {
    if (sql.includes(text)) throw error;
    exec.call(this, sql);
  });
}

function addLibraryFile(dir: string): void {
  mkdirSync(join(dir, 'library', 'pdfs'), { recursive: true });
  writeFileSync(join(dir, 'library', 'pdfs', 'aaa.pdf'), 'a PDF');
}

/** Runs `openDatabase` in processes of their own, started together. */
async function openInProcesses(
  dbPath: string,
  count: number,
  { isLater = false } = {},
): Promise<string[]> {
  const urlOf = (file: string) => JSON.stringify(pathToFileURL(join(srcDir, file)).href);
  const script = `
    const { openDatabase } = await import(${urlOf('database-startup.ts')});
    const { LATER_STEPS } = await import(${urlOf('testing/later-steps.ts')});
    const steps = ${isLater ? 'LATER_STEPS' : 'undefined'};
    const seen = [];
    try {
      const db = await openDatabase(${JSON.stringify(dbPath)}, { steps, onPhase: (phase) => seen.push(phase) });
      seen.push('found ' + db.searchPages('coset').length);
      db.close();
    } catch (err) { seen.push(err.reason + ' ' + err.detail); }
    console.log(seen.join(', '));`;
  return Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise<string>((done, fail) => {
          const child = spawn(
            process.execPath,
            ['--no-warnings', '--input-type=module', '-e', script],
            { stdio: ['ignore', 'pipe', 'inherit'] },
          );
          let output = '';
          child.stdout.on('data', (chunk) => (output += String(chunk)));
          child.on('error', fail);
          child.on('close', () => done(output.trim()));
        }),
    ),
  );
}

async function startupErrorFrom(opening: Promise<unknown>): Promise<DatabaseStartupError> {
  const err = await opening.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(err instanceof DatabaseStartupError)) throw new Error('Expected a refusal', { cause: err });
  expect(err.name).toBe('DatabaseStartupError');
  return err;
}

describe('what the boot screen says', () => {
  it.each([
    ['too_new', 'startup_data_too_new'],
    ['disk_full', 'startup_disk_full'],
    ['unreadable', 'startup_data_unreadable'],
    ['migration_failed', 'startup_update_failed'],
    ['busy', 'startup_data_busy'],
    ['not_writable', 'startup_data_not_writable'],
  ] as const)('has its own message for %s', (reason, code) => {
    const err = new DatabaseStartupError(reason, { detail: 'raw' });
    expect(startupFailureMessage(err)).toMatchObject({ code, detail: 'raw' });
  });

  it('is general for an error without a reason, and has the numbers of a full disk', () => {
    expect(startupFailureMessage(new Error('disk I/O error'))).toMatchObject({
      code: 'startup_failed',
      detail: 'disk I/O error',
    });
    const params = { requiredBytes: 20_000_000, availableBytes: 3_000_000 };
    expect(startupFailureMessage(new DatabaseStartupError('disk_full', { params }))).toMatchObject({
      params: { requiredMb: 20, availableMb: 3 },
    });
  });
});

const opened = (db: FairuzDatabase) => ({ db: db.db, close: () => db.close() });

describe('new and current databases', () => {
  it('creates the current version without a backup or a phase', async () => {
    const dir = makeDir();
    const onPhase = vi.fn();
    const db = await openDatabase(join(dir, 'fairuz.sqlite'), { onPhase });
    expect(db.db.prepare('PRAGMA user_version').get()).toEqual({
      user_version: FairuzDatabase.SCHEMA_VERSION,
    });
    expect(db.db.prepare('PRAGMA application_id').get()).toEqual({
      application_id: APPLICATION_ID,
    });
    expect(db.db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    db.close();
    expect(onPhase).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'backups'))).toBe(false);
  });

  it('does nothing to a current database', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    const first = await openDatabase(dbPath);
    first.createProject({ name: 'Algebra' });
    first.close();
    const before = dump(dbPath);

    const onPhase = vi.fn();
    (await openDatabase(dbPath, { onPhase })).close();
    expect(dump(dbPath)).toBe(before);
    expect(onPhase).not.toHaveBeenCalled();
  });

  it('changes the schema only together with its version', () => {
    const db = new FairuzDatabase(':memory:');
    const schema = db.db
      .prepare('SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name')
      .all()
      .map((row) => String(row.sql).replace(/\s+/g, ' '))
      .join('\n');
    db.close();
    const fingerprint = createHash('sha256').update(schema).digest('hex').slice(0, 16);
    // Changed the schema? Databases that already have this version will not get the change. Leave the
    // first version as it is, add a step (`schema/steps.ts`), then update both values here.
    expect({ version: FairuzDatabase.SCHEMA_VERSION, fingerprint }).toEqual({
      version: 5,
      fingerprint: 'fdc581ecf3be9aa9',
    });
  });

  it('has an index for every foreign key, and only strict tables', () => {
    const { db, close } = opened(new FairuzDatabase(':memory:'));
    const tables = db
      .prepare(
        `SELECT name, strict FROM pragma_table_list
         WHERE schema = 'main' AND type = 'table' AND name NOT GLOB 'sqlite_*'`,
      )
      .all() as Array<{ name: string; strict: number }>;
    expect(tables.length).toBeGreaterThan(25);
    expect(tables.filter(({ strict }) => !strict)).toEqual([]);
    const keys = tables.flatMap(({ name }) =>
      db
        .prepare('SELECT ? AS "table", "from" AS "column" FROM pragma_foreign_key_list(?)')
        .all(name, name),
    ) as Array<{ table: string; column: string }>;
    expect(keys.length).toBeGreaterThan(40);
    const without = keys.filter(({ table, column }) => {
      const indexes = db
        .prepare(
          `SELECT l.partial, s.sql FROM pragma_index_list(?) l
           JOIN pragma_index_info(l.name) i ON i.seqno = 0 AND i.name = ?
           LEFT JOIN sqlite_schema s ON s.name = l.name`,
        )
        .all(table, column) as Array<{ partial: number; sql: string | null }>;
      // One that leaves out the rows without a value has all that can be looked for.
      return !indexes.some((i) => !i.partial || i.sql?.endsWith(`WHERE ${column} IS NOT NULL`));
    });
    // Deleting a row would read these tables whole, and so does asking for what belongs to it.
    expect(without).toEqual([]);
    close();
  });
});

describe('creating a database next to library files', () => {
  /** One SQL call or one change to a file while a new database is made. */
  interface MakingStep {
    /** In the one transaction that brings the new file to its version, before it has its place. */
    isInUpgrade: boolean;
  }

  /**
   * Opens a new database in a process of its own, and gives the steps of that. With `killAt` it kills
   * itself before that step: then there are none, unless it got to the end all the same.
   */
  async function createAndKill(dbPath: string, killAt = -1): Promise<MakingStep[] | null> {
    const script = `
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      import { DatabaseSync } from 'node:sqlite';
      const steps = [];
      const killBefore = (object, name) => {
        const original = object[name];
        object[name] = function (...args) {
          if (steps.length === ${killAt}) process.kill(process.pid, 'SIGKILL');
          const isInUpgrade =
            object !== fs && this.isTransaction === true && this.location().endsWith('.new');
          steps.push({ isInUpgrade });
          return original.apply(this, args);
        };
      };
      for (const name of ['exec', 'close']) killBefore(DatabaseSync.prototype, name);
      for (const name of ['fsyncSync', 'linkSync', 'renameSync', 'rmSync']) killBefore(fs, name);
      syncBuiltinESMExports();
      const { openDatabase } = await import(${JSON.stringify(pathToFileURL(join(srcDir, 'database-startup.ts')).href)});
      (await openDatabase(${JSON.stringify(dbPath)})).close();
      process.stdout.write(JSON.stringify(steps));`;
    return new Promise((done, fail) => {
      const child = spawn(
        process.execPath,
        ['--no-warnings', '--input-type=module', '-e', script],
        { stdio: ['ignore', 'pipe', 'inherit'] },
      );
      let said = '';
      child.stdout.on('data', (chunk: Buffer) => (said += chunk.toString()));
      child.on('error', fail);
      child.on('close', (code, signal) => {
        if (code === 0) done(JSON.parse(said) as MakingStep[]);
        else if (signal === 'SIGKILL' || process.platform === 'win32') done(null);
        else fail(new Error(`exited with ${code}`));
      });
    });
  }

  // Each point takes a process, and some machines are three times as slow as others.
  it('works after a launch that was killed at any point', { timeout: 300_000 }, async () => {
    const steps = (await createAndKill(join(makeDir(), 'fairuz.sqlite')))!;
    const points = steps.map(({ isInUpgrade }, at) => ({ at, isInUpgrade }));
    expect(points.filter(({ isInUpgrade }) => isInUpgrade).length).toBeGreaterThan(5);
    expect(points.filter(({ isInUpgrade }) => !isInUpgrade).length).toBeGreaterThan(15);
    const leftInUpgrade = new Set<string>();
    while (points.length > 0) {
      await Promise.all(
        points.splice(0, 6).map(async ({ at, isInUpgrade }) => {
          const dir = makeDir();
          addLibraryFile(dir);
          const dbPath = join(dir, 'fairuz.sqlite');
          expect(await createAndKill(dbPath, at), `killed at ${at}`).toBeNull();
          if (isInUpgrade) {
            const left = readdirSync(dir).map((name) => name.replace(/[0-9a-f]{12}/, '…'));
            leftInUpgrade.add(left.sort().join(' '));
          }
          const db = await openDatabase(dbPath);
          db.createProject({ name: `Killed at ${at}` });
          db.close();
          // Nothing half-made is left behind once there is a database.
          (await openDatabase(dbPath)).close();
          expect(readdirSync(dir).sort()).toEqual(['fairuz.sqlite', 'library']);
        }),
      );
    }
    expect([...leftInUpgrade]).toEqual([
      'fairuz.sqlite.….new fairuz.sqlite.….new-shm fairuz.sqlite.….new-wal library',
    ]);
  });

  it('works for several first launches at once', { timeout: 60_000 }, async () => {
    for (let round = 0; round < 3; round++) {
      const dir = makeDir();
      addLibraryFile(dir);
      const results = await openInProcesses(join(dir, 'fairuz.sqlite'), 6);
      expect(results).toEqual(Array.from({ length: 6 }, () => 'found 0'));
      expect(readdirSync(dir).filter((name) => name.includes('.new'))).toEqual([]);
    }
  });

  it('keeps the database another launch made in the meantime', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    const exec = Reflect.get(DatabaseSync.prototype, 'exec') as (sql: string) => void;
    vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (
      this: DatabaseSync,
      sql: string,
    ) {
      if (sql.includes('wal_checkpoint')) {
        const other = new FairuzDatabase(dbPath);
        other.createProject({ name: 'Theirs' });
        other.close();
      }
      exec.call(this, sql);
    });
    const db = await openDatabase(dbPath);
    expect(db.listProjects().map((project) => project.name)).toEqual(['Theirs']);
    db.close();
    expect(readdirSync(dir)).toEqual(['fairuz.sqlite']);
  });

  it('is made where a link leads, unless its folder is away', async () => {
    const dir = makeDir();
    const other = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    symlinkSync(join(other, 'real.sqlite'), dbPath);
    const db = await openDatabase(dbPath);
    db.createProject({ name: 'Algebra' });
    db.close();
    expect(readdirSync(other)).toEqual(['real.sqlite']);
    expect(readdirSync(dir)).toEqual(['fairuz.sqlite']);
    const again = await openDatabase(dbPath);
    expect(again.listProjects()).toHaveLength(1);
    again.close();

    const away = join(dir, 'away.sqlite');
    symlinkSync(join(dir, 'drive', 'real.sqlite'), away);
    await expect(openDatabase(away)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(existsSync(join(dir, 'drive'))).toBe(false);
  });

  it('does not take a database that appears during the check for a lost one', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    let other: FairuzDatabase | undefined;
    disk.afterStat = () => {
      other = new FairuzDatabase(dbPath);
      other.createProject({ name: 'Theirs' });
    };
    const db = await openDatabase(dbPath);
    expect(db.listProjects()).toHaveLength(1);
    db.close();
    other?.close();
  });

  it.each(['CREATE TABLE', 'COMMIT', 'wal_checkpoint'])(
    'works after the disk was full (at %s)',
    async (sql) => {
      const dir = makeDir();
      addLibraryFile(dir);
      const dbPath = join(dir, 'fairuz.sqlite');
      const full = Object.assign(new Error('database or disk is full'), { errcode: 13 });
      const failing = failAt(sql, full);
      expect((await startupErrorFrom(openDatabase(dbPath))).reason).toBe('disk_full');
      expect(readdirSync(dir)).toEqual(['library']);
      failing.mockRestore();
      (await openDatabase(dbPath)).close();
    },
  );

  it('finds out that the disk is full before it removes the unfinished database', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    const error = Object.assign(new Error('unable to open database file'), { errcode: 14 });
    const failing = failAt('wal_checkpoint', error);
    disk.probeError = NO_SPACE;
    expect((await startupErrorFrom(openDatabase(dbPath))).reason).toBe('disk_full');
    expect(disk.seenByProbe).toEqual([expect.stringMatching(/\.new$/)]);
    expect(readdirSync(dir)).toEqual([]);
    disk.probeError = null;
    await expect(openDatabase(dbPath)).rejects.toBe(error);
    expect(readdirSync(dir)).toEqual([]);
    failing.mockRestore();
    (await openDatabase(dbPath)).close();
  });
});

describe('databases that are refused', () => {
  /** A newer database; `inWal` leaves its content in the `-wal` file, as after a crash. */
  function createNewerDatabase(dir: string, inWal: boolean): string {
    const made = join(dir, 'made.sqlite');
    const db = new DatabaseSync(made);
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT, renamed_later TEXT);
      INSERT INTO projects VALUES ('p1', 'From the future', 'x');
      PRAGMA application_id = ${APPLICATION_ID};
      PRAGMA user_version = 99;
    `);
    const dbPath = join(dir, 'fairuz.sqlite');
    if (inWal) copyFileSync(`${made}-wal`, `${dbPath}-wal`);
    else db.close();
    copyFileSync(made, dbPath);
    if (inWal) db.close();
    return dbPath;
  }

  it.each([false, true])('leaves a newer database byte-identical (in WAL: %s)', async (inWal) => {
    const dir = makeDir();
    const dbPath = createNewerDatabase(dir, inWal);
    const read = () =>
      [dbPath, ...(inWal ? [`${dbPath}-wal`] : [])].map((path) =>
        readFileSync(path).toString('base64'),
      );
    const before = read();
    const onPhase = vi.fn();

    expect((await startupErrorFrom(openDatabase(dbPath, { onPhase }))).reason).toBe('too_new');
    expect(() => new FairuzDatabase(dbPath)).toThrow(DatabaseStartupError);
    const fromServer = await startupErrorFrom(
      createFairuzServer({ dbPath, dataDir: dir, onStartupPhase: onPhase }),
    );
    expect(fromServer.reason).toBe('too_new');

    expect(read()).toEqual(before);
    expect(onPhase).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'backups'))).toBe(false);
  });

  it.each([0, 47, 99])(
    'leaves one from before the first version as it was, whatever its version (%i)',
    async (version) => {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      const old = new DatabaseSync(dbPath);
      old.exec(`
        CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE resources (id TEXT PRIMARY KEY, project_id TEXT, sha256 TEXT, file_path TEXT);
        CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT, scope TEXT, pinned INTEGER);
        INSERT INTO projects VALUES ('p1', 'Private', '${AT}');
        PRAGMA user_version = ${version};
      `);
      old.close();
      const before = readFileSync(dbPath);
      // Also by a version that is past it.
      const steps = Array.from({ length: 60 }, () => NEXT_STEPS[0]);
      for (const options of [{}, { steps }]) {
        const err = await startupErrorFrom(openDatabase(dbPath, options));
        expect(err).toMatchObject({ reason: 'unreadable', detail: 'not a Fairuz database' });
        expect(readdirSync(dir)).toEqual(['fairuz.sqlite']);
        expect(readFileSync(dbPath).equals(before)).toBe(true);
      }
    },
  );

  it('refuses files that are not a Fairuz database', async () => {
    const dir = makeDir();
    const garbage = join(dir, 'garbage.sqlite');
    writeFileSync(garbage, 'not a database '.repeat(100));
    const other = join(dir, 'other.sqlite');
    const db = new DatabaseSync(other);
    db.exec('CREATE TABLE bookmarks (id INTEGER PRIMARY KEY);');
    db.close();
    // One of ours, by its number, that was never finished.
    const half = join(dir, 'half.sqlite');
    const halfDb = new DatabaseSync(half);
    halfDb.exec(`BEGIN; ${FIRST_VERSION} PRAGMA application_id = ${APPLICATION_ID}; COMMIT;`);
    halfDb.close();

    for (const path of [garbage, other, half]) {
      const before = readFileSync(path);
      const err = await startupErrorFrom(openDatabase(path));
      expect(err.reason).toBe('unreadable');
      expect(err.detail).toBeTruthy();
      expect(readFileSync(path).equals(before)).toBe(true);
    }
  });
});

describe('an empty database file where there was data', () => {
  it.each(['wal', 'missing file with a wal', 'library', 'backup'])(
    'is not opened as a new one (%s)',
    async (evidence) => {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      let kept: string;
      if (evidence.includes('wal')) {
        const made = join(dir, 'made.sqlite');
        const writer = new DatabaseSync(made);
        writer.exec('PRAGMA journal_mode = WAL; CREATE TABLE projects (id TEXT);');
        kept = `${dbPath}-wal`;
        copyFileSync(`${made}-wal`, kept);
        writer.close();
      } else {
        const folder = evidence === 'library' ? join('library', 'pdfs') : 'backups';
        kept = join(dir, folder, evidence === 'library' ? 'aaa.pdf' : 'fairuz-v0.sqlite');
        mkdirSync(join(dir, folder), { recursive: true });
        writeFileSync(kept, 'something');
      }
      if (evidence !== 'missing file with a wal') writeFileSync(dbPath, '');
      const before = readFileSync(kept);

      const err = await startupErrorFrom(openDatabase(dbPath));
      expect(err.reason).toBe('unreadable');
      expect(err.detail).toContain('empty');
      expect(readFileSync(kept).equals(before)).toBe(true);
      if (existsSync(dbPath)) expect(readFileSync(dbPath)).toHaveLength(0);
    },
  );

  it('is a new database when nothing else is there', async () => {
    const dir = makeDir();
    mkdirSync(join(dir, 'library', 'pdfs'), { recursive: true });
    writeFileSync(join(dir, 'fairuz.sqlite'), '');
    (await openDatabase(join(dir, 'fairuz.sqlite'))).close();
  });
});

describe('a database that cannot be used right now', () => {
  function waitBriefly() {
    const exec = Reflect.get(DatabaseSync.prototype, 'exec') as (sql: string) => void;
    vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (
      this: DatabaseSync,
      sql: string,
    ) {
      exec.call(this, sql.replace('busy_timeout = 5000', 'busy_timeout = 20'));
    });
  }

  it.each(['BEGIN IMMEDIATE;', 'PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE;'])(
    'is busy while another process holds it (%s)',
    async (lock) => {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      createDatabase(dbPath);
      waitBriefly();
      const other = new DatabaseSync(dbPath);
      other.exec(lock);
      const onPhase = vi.fn();
      expect((await startupErrorFrom(upgrade(dbPath, { onPhase }))).reason).toBe('busy');
      expect(onPhase).not.toHaveBeenCalled();
      other.close();
      (await upgrade(dbPath)).close();
    },
  );

  describe.each(['new', 'old', 'current'])('an I/O error in a %s database', (age) => {
    async function openWithError(
      error: Error,
      probeError: typeof disk.probeError,
    ): Promise<unknown> {
      const dbPath = join(makeDir(), 'fairuz.sqlite');
      if (age !== 'new') createDatabase(dbPath);
      const open = age === 'old' ? upgrade : openDatabase;
      disk.probeError = probeError;
      // The first thing SQLite is asked, before it can create the `-shm` file.
      const failing = failAt('busy_timeout', error);
      try {
        return await open(dbPath).catch((err: unknown) => err);
      } finally {
        failing.mockRestore();
        disk.probeError = null;
        (await open(dbPath)).close();
      }
    }
    // SQLITE_IOERR_SHMSIZE, then SQLITE_CANTOPEN.
    const codes = [4874, 14];

    it.each(codes)('is disk_full when nothing more can be written (%i)', async (errcode) => {
      const error = Object.assign(new Error('disk I/O error'), { errcode });
      // No space or no more files, then a quota.
      for (const probeError of [NO_SPACE, OVER_QUOTA]) {
        const err = await openWithError(error, probeError);
        expect(err).toBeInstanceOf(DatabaseStartupError);
        expect(err).toMatchObject({ reason: 'disk_full', detail: 'disk I/O error' });
      }
    });

    it('is disk_full when only the files SQLite adds while it works do not fit', async () => {
      const error = Object.assign(new Error('unable to open database file'), { errcode: 14 });
      disk.probeWritesThatFit = 3;
      expect(await openWithError(error, NO_SPACE)).toMatchObject({ reason: 'disk_full' });
    });

    if (age === 'current') {
      it('is looked into before the database is closed', async () => {
        const dbPath = join(makeDir(), 'fairuz.sqlite');
        (await openDatabase(dbPath)).close();
        disk.probeError = NO_SPACE;
        vi.spyOn(FairuzDatabase.prototype, 'startSearch').mockImplementation(() => {
          throw Object.assign(new Error('disk I/O error'), { errcode: 778 });
        });
        expect((await startupErrorFrom(openDatabase(dbPath))).reason).toBe('disk_full');
        // Closing removes it, and it can be what filled the disk.
        expect(disk.seenByProbe).toContain('fairuz.sqlite-wal');
      });
    }

    it.each(codes)('stays a plain error otherwise (%i)', async (errcode) => {
      const error = Object.assign(new Error('disk I/O error'), { errcode });
      expect(await openWithError(error, null)).toBe(error);
      expect(await openWithError(error, { code: 'EIO' })).toBe(error);
      expect(await openWithError(error, { code: 'UNKNOWN', errno: -4094 })).toBe(error);
    });
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is not_writable when only the backups folder is read-only',
    async () => {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      createDatabase(dbPath);
      const before = dump(dbPath);
      mkdirSync(join(dir, 'backups'), { mode: 0o555 });
      const onPhase = vi.fn();
      const err = await startupErrorFrom(upgrade(dbPath, { onPhase }));
      chmodSync(join(dir, 'backups'), 0o755);
      expect(err.reason).toBe('not_writable');
      expect(onPhase).not.toHaveBeenCalled();
      expect(dump(dbPath)).toBe(before);
      (await upgrade(dbPath)).close();
    },
  );

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0).each([
    ['file', 0o444],
    ['file', 0o000],
    ['folder', 0o555],
  ] as const)('is not_writable when its %s has mode %o', async (what, mode) => {
    for (const isCurrent of [false, true]) {
      const dir = join(makeDir(), 'data');
      mkdirSync(dir);
      const dbPath = join(dir, 'fairuz.sqlite');
      createDatabase(dbPath);
      const open = isCurrent ? openDatabase : upgrade;
      const target = what === 'file' ? dbPath : dir;
      chmodSync(target, mode);
      const err = await startupErrorFrom(open(dbPath));
      chmodSync(target, 0o755);
      expect(err.reason).toBe('not_writable');
      (await open(dbPath)).close();
    }
  });
});

describe('upgrading an older database', () => {
  it('keeps all the data, and comes to the same as a new one', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    const read = (db: DatabaseSync) =>
      [
        'resources',
        'threads',
        'messages',
        'page_texts',
        'crops',
        'thread_captures',
        'note_pages',
      ].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all());
    const old = new DatabaseSync(dbPath, { readOnly: true });
    const before = read(old);
    old.close();

    const phases: DatabaseStartupPhase[] = [];
    const db = await upgrade(dbPath, { onPhase: (phase) => phases.push(phase) });
    expect(phases).toEqual(['backing_up', 'migrating']);
    expect(read(db.db)).toEqual(before);
    expect(db.db.prepare('SELECT name, color, initial FROM projects').all()).toEqual([
      { name: 'Algebra', color: 'green', initial: 'A' },
    ]);
    expect(db.searchPages('coset')).toHaveLength(1);
    // Foreign keys work again afterwards, and point to the table that was made anew.
    expect(db.db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    db.db.exec("DELETE FROM crops WHERE id = 'c1';");
    expect(db.getNotePageByCropId('c1')).toBeNull();

    // Else a backup from that version would be refused.
    const fresh = new FairuzDatabase(':memory:', { steps: LATER_STEPS });
    expect(describeSchema(db.db)).toEqual(describeSchema(fresh.db));
    fresh.close();
    db.close();

    // Done once: the next start has nothing to do, and the version before cannot open it.
    const again = vi.fn();
    (await upgrade(dbPath, { onPhase: again })).close();
    expect(again).not.toHaveBeenCalled();
    expect((await startupErrorFrom(openDatabase(dbPath))).reason).toBe('too_new');
  });

  it('keeps the quizzes of the first release, which can’t open them any more', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    const old = new FairuzDatabase(dbPath, { steps: [] });
    const { id: projectId } = old.createProject({ name: 'Algebra' });
    const item = { id: 'q1', kind: 'free_response', prompt: 'Why?', choices: [], hints: [] };
    const payload = { mode: 'practice', timeLimitSeconds: null, instructions: '', items: [item] };
    const quiz = SaveArtifactInputSchema.parse({
      projectId,
      primitive: 'assessment',
      title: 'Groups',
      payload,
    });
    const saved = old.saveArtifact(quiz);
    const run = old.createAssessmentRun({ projectId, artifactId: saved.id, itemIds: null });
    old.close();

    const db = await openDatabase(dbPath);
    expect(db.getArtifact(saved.id)).toEqual(saved);
    expect(db.getAssessmentRun(run.id)).toEqual(run);
    db.close();
    // It would erase the pictures that questions can have since.
    const reason = (await startupErrorFrom(openDatabase(dbPath, { steps: [] }))).reason;
    expect(reason).toBe('too_new');
  });

  it('has a place for sketches in a quiz that was begun with the first version', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    const first = new FairuzDatabase(dbPath, { steps: [] });
    fill(first.db);
    const payload = AssessmentPayloadSchema.parse({
      items: [{ id: 'q1', kind: 'short_answer', prompt: 'Draw a group.' }],
    });
    const quiz = { projectId: 'p1', title: 'Groups', pinned: false, payload };
    const { id } = first.saveArtifact({ ...quiz, primitive: 'assessment' });
    const { id: runId } = first.createAssessmentRun({
      projectId: 'p1',
      artifactId: id,
      itemIds: null,
    });
    const answer = RunAnswerSchema.parse({ response: 'The symmetries of a square.' });
    first.saveAssessmentRunAnswers(runId, { q1: answer });
    const before = first.getAssessmentRun(runId);
    first.close();

    const db = await openDatabase(dbPath);
    expect(db.getAssessmentRun(runId)).toEqual(before);
    const sketch = {
      pluginId: 'whiteboards',
      kind: 'board',
      data: '{"elements":[]}',
      dataVersion: 1,
    };
    const place = { runId, itemId: 'q1', sketchId: 'sk_1' };
    db.sketches.save(place, sketch);
    expect(db.sketches.get(place)).toEqual(sketch);
    db.deleteArtifact(id, {});
    expect(db.sketches.of(runId)).toEqual({});
    db.close();
  });

  it('puts the one picture that an answer had into its text, and loses no sketch', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    // Before the pictures of an answer were in its text.
    const old = new FairuzDatabase(dbPath, { steps: STEPS.slice(0, 2) });
    fill(old.db);
    const itemIds = ['photo', 'sketch', 'more', 'lost', 'out', 'words'];
    const payload = AssessmentPayloadSchema.parse({
      items: itemIds.map((id) => ({ id, kind: 'short_answer', prompt: `Draw ${id}.` })),
    });
    const quiz = { projectId: 'p1', title: 'Groups', pinned: false, payload };
    const { id: artifactId } = old.saveArtifact({ ...quiz, primitive: 'assessment' });
    const { id: runId } = old.createAssessmentRun({ projectId: 'p1', artifactId, itemIds: null });
    const attempt = old.createAttempt({
      projectId: 'p1',
      artifactId,
      runId,
      itemId: 'photo',
      responseText: 'As here:',
    });
    old.db.exec(`
      INSERT INTO drawings (id, project_id, kind, mime_type, image_path, created_at) VALUES
        ('drw_photo', 'p1', 'attachment', 'image/png', 'a.png', '2026-12-01T00:00:00.000Z'),
        ('drw_ink', 'p1', 'ink', 'image/png', 'b.png', '2026-12-01T00:00:00.000Z');
      UPDATE attempts SET drawing_id = 'drw_photo';
      INSERT INTO answer_sketches VALUES
        ('${runId}', 'sketch', 'whiteboards', 'board', '{"n":1}', 1, 'drw_ink'),
        ('${runId}', 'more', 'whiteboards', 'board', '{"n":2}', 1, NULL),
        ('${runId}', 'lost', 'whiteboards', 'board', '{"n":3}', 1, NULL),
        ('${runId}', 'out', 'whiteboards', 'board', '{"n":4}', 1, 'drw_ink');
    `);
    const answers = {
      photo: { response: 'As here:', drawingId: 'drw_photo', confidence: 'sure' },
      sketch: { response: '', drawingId: 'drw_ink' },
      more: { response: 'So far', drawingId: 'drw_ink' },
      out: { response: 'No picture', drawingId: null },
      words: { response: 'Words' },
    };
    old.db.prepare('UPDATE assessment_runs SET answers_json = ?').run(JSON.stringify(answers));
    old.close();

    const db = await openDatabase(dbPath);
    expect(db.getAttempt(attempt.id)!.responseText).toBe(
      'As here:\n\n![image](fairuz-drawing:drw_photo)',
    );
    const run = db.getAssessmentRun(runId)!;
    expect(run.answers.photo!.confidence).toBe('sure');
    const texts = Object.entries(run.answers).map(([id, { response }]) => [id, response]);
    expect(Object.fromEntries(texts)).toEqual({
      photo: 'As here:\n\n![image](fairuz-drawing:drw_photo)',
      sketch: '![sketch](fairuz-drawing:drw_ink#sk_1)',
      // They drew more since that picture, and before there was any.
      more: 'So far\n\n![sketch](fairuz-drawing:drw_ink#sk_1)',
      lost: '![sketch](fairuz-drawing:#sk_1)',
      out: 'No picture',
      words: 'Words',
    });
    const dataOf = (itemId: string) => db.sketches.get({ runId, itemId, sketchId: 'sk_1' })?.data;
    expect(['sketch', 'more', 'lost', 'out'].map(dataOf)).toEqual([
      '{"n":1}',
      '{"n":2}',
      '{"n":3}',
      '{"n":4}',
    ]);
    db.close();
  });

  it('runs each step once, from whichever version on', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    createDatabase(dbPath);
    const steps = [...STEPS, NEXT_STEPS[0]];
    (await openDatabase(dbPath, { steps })).close();
    const db = await upgrade(dbPath);
    expect(db.db.prepare('SELECT purpose FROM projects').get()).toEqual({ purpose: '!' });
    expect(db.db.prepare('PRAGMA user_version').get()).toEqual({
      user_version: versionWith(LATER_STEPS),
    });
    db.close();
  });

  it('rolls back completely, whichever write fails', { timeout: 30_000 }, () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    createDatabase(dbPath);
    const before = dump(dbPath);

    // oxlint-disable-next-line typescript/unbound-method -- called with the right `this` below
    const { exec } = DatabaseSync.prototype;
    // oxlint-disable-next-line typescript/unbound-method -- called with the right `this` below
    const { run } = StatementSync.prototype;
    let writes = 0;
    let failAt = 0;
    const countWrite = () => {
      if (++writes === failAt) throw new Error(`write ${failAt} failed`);
    };
    vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (
      this: DatabaseSync,
      sql: string,
    ) {
      const isEnd = /^(COMMIT|ROLLBACK)/.test(sql);
      if (sql === 'COMMIT;') countWrite();
      const wasInside = this.isTransaction;
      // Not waiting for the disk keeps this many upgrades fast; what rolls back is the same.
      exec.call(this, sql.replace('synchronous = NORMAL', 'synchronous = OFF'));
      // After the statement, so that its changes are what has to be undone.
      if (wasInside && !isEnd) countWrite();
    });
    vi.spyOn(StatementSync.prototype, 'run').mockImplementation(function (
      this: StatementSync,
      ...args: unknown[]
    ) {
      const result = (run as (...values: unknown[]) => ReturnType<typeof run>).apply(this, args);
      countWrite();
      return result;
    });

    for (;;) {
      failAt++;
      writes = 0;
      let db: FairuzDatabase;
      try {
        db = new FairuzDatabase(dbPath, { deferUpgrade: true, steps: LATER_STEPS });
        try {
          if (db.beginUpgrade()) db.finishUpgrade();
        } catch (err) {
          db.close();
          throw err;
        }
      } catch (err) {
        expect((err as Error).message).toBe(`write ${failAt} failed`);
        expect(dump(dbPath), `after write ${failAt}`).toBe(before);
        continue;
      }
      db.close();
      break;
    }
    // Two columns, what is in them, a table and its indexes, the search and the version.
    expect(failAt).toBeGreaterThan(12);
    expect(dump(dbPath)).not.toBe(before);
  });

  it('reports an upgrade that loses a row others need, and keeps the data and the backup', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    const before = dump(dbPath);

    const err = await startupErrorFrom(upgrade(dbPath, { steps: BROKEN_STEPS }));
    expect(err.reason).toBe('migration_failed');
    expect(err.detail).toContain('-> resources');
    expect(dump(dbPath)).toBe(before);
    expect(backupsIn(dir)).toHaveLength(1);
    expect(dump(join(dir, 'backups', backupsIn(dir)[0]!))).toBe(before);
  });

  it('upgrades a database that already had broken references, and deletes nothing', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    createDatabase(dbPath);
    const raw = new DatabaseSync(dbPath);
    raw.exec(`
      PRAGMA foreign_keys = OFF;
      UPDATE crops SET resource_id = 'gone' WHERE id = 'c2';
      UPDATE note_pages SET crop_id = 'also gone' WHERE id = 'np2';
    `);
    raw.close();

    const db = await upgrade(dbPath);
    expect(db.db.prepare("SELECT resource_id FROM crops WHERE id = 'c2'").get()).toEqual({
      resource_id: 'gone',
    });
    // The highlight is gone, but the note on it was written by the learner.
    const note = db.listNotePages('p1').find((page) => page.excerpt === 'Remember this');
    expect(note).toMatchObject({ anchor: null });
    db.close();
  });

  const DAMAGE: ReadonlyArray<[suffix: string, damage: IndexDamage]> = [
    ['_data', 0],
    ['_data', 255],
    ['_idx', 0],
    ['_docsize', 0],
    ['_config', 0],
    ['_config', 'emptied'],
    ['_config', 'dropped'],
    ['_data', 'dropped'],
    ['_docsize', 'dropped'],
    ['_idx', 'dropped'],
    ['', 'forgotten'],
    ['_[cdi]*', 'forgotten'],
    ['_content', 0],
    ['_content', 'dropped'],
  ];
  /** Everything works as if the index had never been damaged. */
  function expectWorkingSearch(db: FairuzDatabase): void {
    const found = (word: string) => db.search.items(parseSearchQuery(word));
    expect(db.searchPages('coset')).toHaveLength(1);
    db.upsertPageText('r1', 2, 'Now about quotient rings');
    expect(db.searchPages('quotient')).toHaveLength(1);
    expect(found('coset').messages.size).toBe(1);
    db.insertMessage({ threadId: 't1', role: 'user', content: 'And a kernel?' });
    expect(found('kernel').messages.size).toBe(1);
    expect(found('remember').note_pages.size).toBe(1);
    expect(db.listMessages('t1')).toHaveLength(2);
    // Nothing of the damage is left in the file.
    expect(db.db.prepare('PRAGMA quick_check').all()).toEqual([{ quick_check: 'ok' }]);
  }

  it.each(DAMAGE)('upgrades when %s of an index is damaged (%s)', async (suffix, damage) => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    damageIndex(dbPath, SEARCH_INDEXES[1] + suffix, damage);
    const phases: DatabaseStartupPhase[] = [];
    const db = await upgrade(dbPath, { onPhase: (phase) => phases.push(phase) });
    expect(phases).toEqual(['backing_up', 'migrating']);
    expectWorkingSearch(db);
    db.close();
    expect(backupsIn(dir)).toHaveLength(1);
  });

  it.each(
    SEARCH_INDEXES.flatMap((index) =>
      DAMAGE.map(([suffix, damage]): [string, IndexDamage] => [index + suffix, damage]),
    ),
  )('repairs a current database when %s is damaged (%s), after a backup', async (table, damage) => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    const before = JSON.parse(dump(dbPath)) as unknown[];
    damageIndex(dbPath, table, damage);

    const startSearch = vi.spyOn(FairuzDatabase.prototype, 'startSearch');
    const phases: DatabaseStartupPhase[] = [];
    const db = await openDatabase(dbPath, { onPhase: (phase) => phases.push(phase) });
    expect(phases).toEqual(['backing_up', 'migrating']);
    // Found by looking, not by an error once the index was in use.
    expect(startSearch).toHaveBeenCalledOnce();
    // The learner's own rows, in the database and in its backup.
    const copy = join(dir, 'backups', backupsIn(dir)[0]!);
    for (const path of [dbPath, copy]) {
      expect((JSON.parse(dump(path)) as unknown[])[2]).toEqual(before[2]);
    }
    expectWorkingSearch(db);
    db.close();
    const again = vi.fn();
    (await openDatabase(dbPath, { onPhase: again })).close();
    expect(again).not.toHaveBeenCalled();
  });

  it.each(['old', 'current'] as const)(
    'repairs an index whose damage shows only when it is used (%s)',
    async (age) => {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      createDatabase(dbPath);
      // oxlint-disable-next-line typescript/unbound-method -- called with the right `this` below
      const { startSearch } = FairuzDatabase.prototype;
      vi.spyOn(FairuzDatabase.prototype, 'startSearch').mockImplementationOnce(function (
        this: FairuzDatabase,
      ) {
        startSearch.call(this);
        throw Object.assign(new Error('constraint failed'), { errcode: 19 });
      });
      const db = await (age === 'old' ? upgrade : openDatabase)(dbPath);
      expectWorkingSearch(db);
      db.close();
      expect(backupsIn(dir)).toHaveLength(age === 'current' ? 1 : 2);
    },
  );

  it.each(['old', 'current'] as const)(
    'refuses a list of tables that hides some of them (%s)',
    async (age) => {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      createDatabase(dbPath);
      hideTables(dbPath);
      const before = readFileSync(dbPath);
      const onPhase = vi.fn();
      const open = age === 'old' ? upgrade : openDatabase;
      const err = await startupErrorFrom(open(dbPath, { onPhase }));
      expect(err.reason).toBe('unreadable');
      expect(err.detail).toContain('list of tables');
      expect(onPhase).not.toHaveBeenCalled();
      expect(readFileSync(dbPath).equals(before)).toBe(true);
    },
  );

  it.each(['the upgrade', 'search'])(
    'says that nothing changed only when that is so (%s fails)',
    async (what) => {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      createDatabase(dbPath);
      const before = dump(dbPath);
      const error = new Error('failed');
      vi.spyOn(
        FairuzDatabase.prototype,
        what === 'search' ? 'startSearch' : 'finishUpgrade',
      ).mockImplementation(() => {
        throw error;
      });
      const err = await upgrade(dbPath).catch((reason: unknown) => reason);
      expect(backupsIn(dir)).toHaveLength(1);
      if (what === 'search') {
        expect(err).toBe(error);
        expect(dump(dbPath)).not.toBe(before);
      } else {
        expect(err).toMatchObject({ reason: 'migration_failed' });
        expect(dump(dbPath)).toBe(before);
      }
    },
  );

  it('reports damage in the data itself, and changes nothing', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    damageTable(dbPath, 'messages', 255);
    const before = readFileSync(dbPath);
    const err = await startupErrorFrom(upgrade(dbPath));
    expect(err.reason).toBe('unreadable');
    expect(err.detail).toContain('messages');
    expect(readFileSync(dbPath).equals(before)).toBe(true);
  });

  it('does not make a sound search index again', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    createDatabase(dbPath);
    (await openDatabase(dbPath)).close();
    const exec = vi.spyOn(DatabaseSync.prototype, 'exec');
    (await openDatabase(dbPath)).close();
    expect(exec.mock.calls.filter(([sql]) => sql.includes('VACUUM'))).toEqual([]);
  });

  it('repairs a search index once when several launches start together', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    damageIndex(dbPath, `${SEARCH_INDEXES[1]}_data`, 'dropped');
    const results = await openInProcesses(dbPath, 4);
    expect(results.filter((result) => !result.endsWith('found 1'))).toEqual([]);
    const db = await openDatabase(dbPath);
    expectWorkingSearch(db);
    db.close();
  });

  it('does not take an upgrade that has not filled the search index yet for damage', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    createDatabase(dbPath);
    const first = new FairuzDatabase(dbPath, { deferUpgrade: true, steps: LATER_STEPS });
    expect(first.beginUpgrade()).toBe(true);
    first.finishUpgrade();
    const onPhase = vi.fn();
    const second = await upgrade(dbPath, { onPhase });
    expect(onPhase).not.toHaveBeenCalled();
    first.startSearch();
    for (const db of [first, second]) {
      expect(db.searchPages('coset')).toHaveLength(1);
      db.insertMessage({ threadId: 't1', role: 'user', content: 'And a kernel?' });
      db.close();
    }
  });

  it('indexes pages that another launch is indexing too', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    createDatabase(dbPath);
    const first = new FairuzDatabase(dbPath, { deferUpgrade: true, steps: LATER_STEPS });
    first.beginUpgrade();
    first.finishUpgrade();
    const second = new FairuzDatabase(dbPath, { deferUpgrade: true, steps: LATER_STEPS });
    const exec = Reflect.get(DatabaseSync.prototype, 'exec') as (sql: string) => void;
    let isFirstDone = false;
    vi.spyOn(second.db, 'exec').mockImplementation((sql) => {
      if (sql.startsWith('BEGIN') && !isFirstDone) {
        isFirstDone = true;
        first.startSearch();
      }
      exec.call(second.db, sql);
    });
    second.startSearch();
    expect(isFirstDone).toBe(true);
    expect(second.searchPages('coset')).toHaveLength(1);
    first.close();
    second.close();
  });

  it('lets no other launch change the pages between looking and indexing', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    createDatabase(dbPath);
    const first = new FairuzDatabase(dbPath, { deferUpgrade: true, steps: LATER_STEPS });
    first.beginUpgrade();
    first.finishUpgrade();
    const second = new FairuzDatabase(dbPath, { deferUpgrade: true, steps: LATER_STEPS });
    second.db.exec('PRAGMA busy_timeout = 20;');
    const prepare = Reflect.get(DatabaseSync.prototype, 'prepare') as DatabaseSync['prepare'];
    let refusal: unknown;
    vi.spyOn(first.db, 'prepare').mockImplementation((sql) => {
      // Prepared once it has looked for the pages that are missing.
      if (sql.startsWith(`INSERT INTO ${SEARCH_INDEXES[0]}`) && !refusal) {
        try {
          second.startSearch();
          refusal = 'none';
        } catch (err) {
          refusal = err;
        }
      }
      return prepare.call(first.db, sql);
    });
    first.startSearch();
    expect(refusal).toMatchObject({ message: 'database is locked' });
    expect(first.searchPages('coset')).toHaveLength(1);
    first.close();
    second.close();
  });

  it('finishes indexing when damage has put the pages out of order', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    const db = await openDatabase(dbPath);
    db.db.exec(`
      INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p1', 'Algebra', '', '');
      INSERT INTO resources (id, project_id, title, sha256, file_path, page_count, created_at, updated_at)
        VALUES ('r1', 'p1', 'Artin', 'aaa', 'aaa.pdf', 600, '', '');
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 600)
        INSERT INTO page_texts (resource_id, page_num, content)
        SELECT 'r1', i, 'coset ' || hex(zeroblob(400)) FROM n;
    `);
    const { root } = db.db
      .prepare("SELECT rootpage AS root FROM sqlite_master WHERE name = 'page_texts'")
      .get() as { root: number };
    const { page_size: size } = db.db.prepare('PRAGMA page_size').get() as { page_size: number };
    db.close();
    // Swap the third leaf with the last one, as two misplaced writes would.
    const bytes = readFileSync(dbPath);
    const start = (root - 1) * size;
    const leaves = bytes.readUInt16BE(start + 3);
    expect(leaves).toBeGreaterThan(50);
    const a = start + bytes.readUInt16BE(start + 12 + 2 * 2);
    // The last one is not in a cell but in the page's header.
    const b = start + 8;
    const page = bytes.readUInt32BE(a);
    bytes.writeUInt32BE(bytes.readUInt32BE(b), a);
    bytes.writeUInt32BE(page, b);
    writeFileSync(dbPath, bytes);

    const damaged = await openDatabase(dbPath);
    let steps = 0;
    while (damaged.search.indexPages(50) && steps < 100) steps++;
    expect(steps).toBeLessThan(100);
    damaged.close();
  });

  it('is done once when several launches start together', { timeout: 60_000 }, async () => {
    for (let round = 0; round < 3; round++) {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      createDatabase(dbPath);
      const results = await openInProcesses(dbPath, 4, { isLater: true });
      expect(results.sort()).toEqual([
        'backing_up, migrating, found 1',
        'found 1',
        'found 1',
        'found 1',
      ]);
      expect(backupsIn(dir)).toHaveLength(1);
    }
  });

  it('opens a database that crashed before its first switch to WAL', async () => {
    const dir = makeDir();
    const made = join(dir, 'made.sqlite');
    const dbPath = join(dir, 'fairuz.sqlite');
    const raw = new DatabaseSync(made);
    raw.exec(`
      PRAGMA cache_size = 1;
      BEGIN;
      ${FIRST_VERSION}
      PRAGMA application_id = ${APPLICATION_ID};
      PRAGMA user_version = 1;
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200)
        INSERT INTO projects (id, name, purpose, created_at, updated_at)
        SELECT 'p' || i, 'Kept', hex(zeroblob(250)), '${AT}', '${AT}' FROM n;
      COMMIT;
      BEGIN;
      UPDATE projects SET name = 'Unfinished';
    `);
    copyFileSync(made, dbPath);
    copyFileSync(`${made}-journal`, `${dbPath}-journal`);
    raw.close();
    // More than the cache has room for, so the unfinished change is in the file itself.
    expect(readFileSync(dbPath).includes('Unfinished')).toBe(true);

    const db = await openDatabase(dbPath);
    const names = db.listProjects().map((project) => project.name);
    expect(names).toEqual(Array.from({ length: 200 }, () => 'Kept'));
    db.close();
  });
});

describe('the backup', () => {
  it('has the changes that were only in the WAL file, and opens on its own', async () => {
    const dir = makeDir();
    const made = join(dir, 'made.sqlite');
    createDatabase(made);
    const writer = new DatabaseSync(made);
    writer.exec("PRAGMA wal_autocheckpoint = 0; UPDATE projects SET name = 'Only in the WAL';");
    const dbPath = join(dir, 'fairuz.sqlite');
    copyFileSync(made, dbPath);
    copyFileSync(`${made}-wal`, `${dbPath}-wal`);
    writer.close();
    const before = dump(dbPath);
    expect(before).toContain('Only in the WAL');

    (await upgrade(dbPath)).close();
    const [backup, ...others] = backupsIn(dir);
    expect(backup).toMatch(/^fairuz-v\d-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.sqlite$/);
    expect(backup).toContain(`-v${FairuzDatabase.SCHEMA_VERSION}-`);
    expect(others).toEqual([]);
    // Alone in another folder, as someone would put it back.
    const restored = join(makeDir(), 'fairuz.sqlite');
    copyFileSync(join(dir, 'backups', backup!), restored);
    expect(dump(restored)).toBe(before);
    (await upgrade(restored)).close();
  });

  function addBackups(dir: string, names: Record<string, Date>): void {
    mkdirSync(join(dir, 'backups'));
    for (const [name, date] of Object.entries(names)) {
      writeFileSync(join(dir, 'backups', name), 'old');
      utimesSync(join(dir, 'backups', name), date, date);
    }
  }

  it('is on the disk before it gets its name', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    (await upgrade(dbPath)).close();
    const partial = join(dir, 'backups', `${backupsIn(dir)[0]}.partial`);
    expect(disk.backupSteps).toEqual([`sync ${partial}`, `rename ${partial}`]);
  });

  it('keeps the new one and the most recent other, whatever the clock said', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    addBackups(dir, {
      'fairuz-v7.sqlite': new Date(2099, 0, 1),
      'fairuz-v8.sqlite': new Date(2099, 0, 2),
      'my-notes.txt': new Date(2020, 0, 1),
    });
    (await upgrade(dbPath)).close();
    const [made, ...rest] = backupsIn(dir);
    expect(rest).toEqual(['fairuz-v8.sqlite', 'my-notes.txt']);
    expect(dump(join(dir, 'backups', made!))).toContain('Algebra');
  });

  it('is made while no other process can change the database', async () => {
    const dbPath = join(makeDir(), 'fairuz.sqlite');
    createDatabase(dbPath);
    const attempts: string[] = [];
    disk.onBackup = () => {
      const other = new DatabaseSync(dbPath);
      try {
        other.exec("UPDATE projects SET name = 'Changed after the backup';");
        attempts.push('written');
      } catch (err) {
        attempts.push((err as Error).message);
      } finally {
        other.close();
      }
    };
    (await upgrade(dbPath)).close();
    expect(attempts).toEqual(['database is locked']);
  });

  it('never replaces a finished one', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    (await upgrade(dbPath)).close();
    const [first] = backupsIn(dir);
    const good = dump(join(dir, 'backups', first!));

    // Another database of that version in the same place, with nothing of the learner's in it.
    for (const suffix of ['', '-wal', '-shm']) rmSync(`${dbPath}${suffix}`, { force: true });
    createDatabase(dbPath, { isFilled: false });
    (await upgrade(dbPath)).close();
    expect(backupsIn(dir)).toHaveLength(2);
    expect(dump(join(dir, 'backups', first!))).toBe(good);
  });

  it('adds one file however often the upgrade fails, and removes none until it works', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    addBackups(dir, {
      'fairuz-v7.sqlite': new Date(2020, 0, 1),
      'fairuz-v8.sqlite': new Date(2020, 0, 2),
      // From a launch that was killed.
      'fairuz-v1-2020-01-01-aaaaaaaa.sqlite.partial': new Date(2020, 0, 1),
    });
    for (let attempt = 0; attempt < 4; attempt++) {
      await startupErrorFrom(upgrade(dbPath, { steps: BROKEN_STEPS }));
      expect(backupsIn(dir)).toEqual([
        expect.stringMatching(/^fairuz-v\d-.*[0-9a-f]\.sqlite$/),
        'fairuz-v7.sqlite',
        'fairuz-v8.sqlite',
      ]);
    }
    (await upgrade(dbPath)).close();
    expect(backupsIn(dir)).toEqual([expect.stringMatching(/^fairuz-v\d-2/), 'fairuz-v8.sqlite']);
  });

  it.each(['garbage', 'another database', 'half'])(
    'is not trusted when what was written is %s',
    async (kind) => {
      const dir = makeDir();
      const dbPath = join(dir, 'fairuz.sqlite');
      createDatabase(dbPath);
      const before = dump(dbPath);
      const other = join(dir, 'other.sqlite');
      createDatabase(other);
      const more = new DatabaseSync(other);
      more.exec('UPDATE messages SET content = hex(zeroblob(50000));');
      more.close();
      disk.backupContent =
        kind === 'garbage'
          ? Buffer.alloc(8192, 1)
          : kind === 'half'
            ? readFileSync(dbPath).subarray(0, 40_960)
            : readFileSync(other);
      const err = await upgrade(dbPath).catch((reason: unknown) => reason);
      // The learner's own database is fine, and there is no backup: no reason fits.
      expect(err).not.toBeInstanceOf(DatabaseStartupError);
      expect((err as Error).message).toContain('could not be verified');
      expect(backupsIn(dir)).toEqual([]);
      expect(dump(dbPath)).toBe(before);
    },
  );

  it('stops before touching anything when space is short', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    const before = readFileSync(dbPath);
    disk.availableBytes = 1000;
    const onPhase = vi.fn();

    const err = await startupErrorFrom(upgrade(dbPath, { onPhase }));
    expect(err.reason).toBe('disk_full');
    expect(err.params.availableBytes).toBe(1000);
    expect(err.params.requiredBytes).toBeGreaterThan(before.byteLength);
    expect(onPhase).not.toHaveBeenCalled();
    expect(readFileSync(dbPath).equals(before)).toBe(true);
    expect(existsSync(join(dir, 'backups'))).toBe(false);
  });

  it('finds out that the disk is full before it removes the unfinished one', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    const before = dump(dbPath);
    disk.backupError = Object.assign(new Error('disk I/O error'), { errcode: 778 });
    disk.probeError = OVER_QUOTA;
    const err = await startupErrorFrom(upgrade(dbPath));
    // A quota says nothing about the bytes that are free, so no numbers that make no sense.
    expect(err).toMatchObject({ reason: 'disk_full', params: {} });
    expect(disk.seenByProbe).toContainEqual(expect.stringMatching(/\.partial$/));
    expect(backupsIn(dir)).toEqual([]);
    expect(dump(dbPath)).toBe(before);
    disk.backupError = null;
    disk.probeError = null;
    (await upgrade(dbPath)).close();
  });

  it('is too big for the disk when a file of its size no longer fits', async () => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    const raw = new DatabaseSync(dbPath);
    raw.exec("UPDATE messages SET content = hex(zeroblob(5000000)) WHERE id = 'm1';");
    raw.close();
    disk.backupError = Object.assign(new Error('disk I/O error'), { errcode: 778 });
    disk.probeError = OVER_QUOTA;
    // Small files fit again, because SQLite has removed what it wrote itself.
    disk.probeWritesThatFit = 10;
    expect((await startupErrorFrom(upgrade(dbPath))).reason).toBe('disk_full');
    expect(readdirSync(dir).filter((name) => name.endsWith('.new'))).toEqual([]);
  });

  it.each([
    ['disk_full', Object.assign(new Error('database or disk is full'), { errcode: 13 })],
    ['disk_full', Object.assign(new Error('no space left on device'), NO_SPACE)],
    ['disk_full', Object.assign(new Error('unknown error, write'), OVER_QUOTA)],
    ['no reason', Object.assign(new Error('disk I/O error'), { errcode: 778 })],
  ])('reports %s when writing it fails, and leaves the original alone', async (reason, error) => {
    const dir = makeDir();
    const dbPath = join(dir, 'fairuz.sqlite');
    createDatabase(dbPath);
    const before = readFileSync(dbPath);
    mkdirSync(join(dir, 'backups'));
    writeFileSync(join(dir, 'backups', 'fairuz-v0.sqlite'), 'an earlier backup');
    disk.backupError = error;
    const phases: DatabaseStartupPhase[] = [];

    const opening = upgrade(dbPath, { onPhase: (phase) => phases.push(phase) });
    if (reason === 'no reason') await expect(opening).rejects.toBe(error);
    else await expect(opening).rejects.toMatchObject({ reason, detail: error.message });
    expect(phases).toEqual(['backing_up']);
    expect(readFileSync(dbPath).equals(before)).toBe(true);
    // No half backup, and the earlier one is still there.
    expect(readdirSync(join(dir, 'backups'))).toEqual(['fairuz-v0.sqlite']);
    expect(readFileSync(join(dir, 'backups', 'fairuz-v0.sqlite'), 'utf8')).toBe(
      'an earlier backup',
    );

    disk.backupError = null;
    (await upgrade(dbPath)).close();
  });
});
