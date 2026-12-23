import { randomBytes } from 'node:crypto';
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readlinkSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { statfs } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';
import {
  areSearchIndexesSound,
  BACKUP_NAME,
  backupsDirOf,
  check,
  type DatabaseState,
  DatabaseStartupError,
  inspectDatabaseFile,
  IS_SEARCH_TABLE,
  isDamageError,
  isDiskFullError,
  mayBeDiskFullError,
  mayBeIndexError,
  openDatabaseForInspection,
  readDatabaseState,
  toDatabaseStartupError,
} from './database-file.ts';
import { FairuzDatabase } from './db.ts';
import { moveIntoPlace, moveIntoPlaceIfFree, syncFile } from './managed-files.ts';
import { type Step, STEPS, versionWith } from './schema/steps.ts';
import { SEARCH_INDEXES } from './search/search-index.ts';

export { DatabaseStartupError };

export type DatabaseStartupPhase = 'backing_up' | 'migrating';

const BACKUPS_KEPT = 2;
const SPARE_BYTES = 16 * 1024 * 1024;
const PROBE_BYTES = 1024 * 1024;
/** SQLite's temporary files, which are gone again by the time it reports that one did not fit. */
const PROBE_EXTRA_FILES = 3;

/**
 * Opens the learner's database, first backing up and upgrading one from an older version. A
 * failure leaves the database closed and its data as it was. It is a `DatabaseStartupError` when
 * one of the reasons fits, and otherwise the original error.
 */
export async function openDatabase(
  dbPath: string,
  options: {
    onPhase?: (phase: DatabaseStartupPhase) => void;
    /** Where the managed files are; the database's own folder by default. */
    dataDir?: string;
    /** Only for tests, which cannot wait for a real one to try an upgrade. */
    steps?: readonly Step[];
  } = {},
): Promise<FairuzDatabase> {
  const { dataDir, steps = STEPS } = options;
  const startSlowWork = async () => {
    options.onPhase?.('migrating');
    // The work blocks this process; let the message out first.
    await setImmediate();
  };
  const open = () => new FairuzDatabase(dbPath, { dataDir, steps, deferUpgrade: true });
  /** Backs up the database and takes the search indexes out, for `startSearch` to make them again. */
  const repairSearch = async (current: FairuzDatabase, isRepaired = () => false) => {
    current.db.exec('BEGIN IMMEDIATE;');
    // Another launch may have repaired them while this one waited.
    if (isRepaired()) {
      current.db.exec('ROLLBACK;');
      return;
    }
    const made = await backUpDatabase(dbPath, versionWith(steps), options.onPhase);
    await startSlowWork();
    removeSearchIndexes(current.db);
    if (made) removeOldBackups(made.path);
  };
  let fallback: 'migration_failed' | null = null;
  let db: FairuzDatabase | undefined;
  try {
    if (dbPath !== ':memory:' && !existsSync(dbPath)) createDatabase(dbPath, steps, dataDir);
    db = open();
    // From here until the upgrade ends, no other process can change the database or upgrade it.
    if (db.beginUpgrade()) {
      const made = await backUpDatabase(dbPath, versionWith(steps), options.onPhase);
      if (made) {
        // It tells the learner that nothing was changed and that there is a backup.
        fallback = 'migration_failed';
        await startSlowWork();
      }
      let isStillNeeded = true;
      if (made?.isIndexDamaged) {
        removeSearchIndexes(db.db);
        db.cancelUpgrade();
        isStillNeeded = db.beginUpgrade();
      }
      if (isStillNeeded) db.finishUpgrade();
      fallback = null;
      if (made) removeOldBackups(made.path);
    } else if (db.fts5Available && !hasSoundSearch(dbPath)) {
      await repairSearch(db, () => hasSoundSearch(dbPath));
    }
    try {
      db.startSearch();
    } catch (err) {
      if (!mayBeIndexError(err)) throw err;
      // The checks can miss a page that has the content of another one.
      db.close();
      db = open();
      await repairSearch(db);
      db.startSearch();
    }
    removeUnfinishedDatabases(dbPath);
    return db;
  } catch (err) {
    const error = nameFullDisk(err, dbPath);
    db?.close();
    throw toDatabaseStartupError(error, fallback, dbPath);
  }
}

/** Looks through a connection of its own: one that has read a damaged index cannot remove it. */
function hasSoundSearch(dbPath: string): boolean {
  const db = openDatabaseForInspection(dbPath);
  try {
    return areSearchIndexesSound(db, SEARCH_INDEXES);
  } finally {
    db.close();
  }
}

/**
 * Makes an error that a full disk caused say so, and returns any other as it is. Call it before
 * closing or removing anything, which can free the space that was missing. SQLite itself may have
 * done so already, so `neededBytes` is what the failed work had to write.
 */
function nameFullDisk(err: unknown, dbPath: string, neededBytes = 0): unknown {
  if (!isDiskFullError(err) && !(mayBeDiskFullError(err) && isDiskFull(dbPath, neededBytes))) {
    return err;
  }
  // Without byte counts: with a quota or no more files allowed, enough can seem to be free.
  return new DatabaseStartupError('disk_full', {
    detail: err instanceof Error ? err.message : String(err),
    cause: err,
  });
}

/** Whether a few files no longer fit: no space, no quota or no more files allowed. */
function isDiskFull(dbPath: string, neededBytes: number): boolean {
  if (dbPath === ':memory:') return false;
  const paths = Array.from({ length: 1 + PROBE_EXTRA_FILES }, () => unfinishedPath(dbPath));
  const block = randomBytes(PROBE_BYTES);
  try {
    for (const path of paths) writeFileSync(path, '', { flag: 'wx' });
    for (let written = 0; written === 0 || written < neededBytes; written += PROBE_BYTES) {
      writeFileSync(paths[0]!, block, { flag: 'a', flush: true });
    }
    return false;
  } catch (err) {
    return isDiskFullError(err);
  } finally {
    for (const path of paths) removeFilesOf(path);
  }
}

/**
 * Makes a new database under a temporary name and gives it its own once it is whole. Otherwise a
 * launch that is killed halfway leaves an empty database, which the next one takes for lost data.
 */
function createDatabase(
  requestedPath: string,
  steps: readonly Step[],
  dataDir = dirname(requestedPath),
): void {
  const dbPath = followLinks(requestedPath);
  // A link to a drive that is away must not get a new database in its place.
  if (dbPath !== requestedPath) accessSync(dirname(dbPath));
  inspectDatabaseFile(dbPath, dataDir, versionWith(steps));
  const newPath = unfinishedPath(dbPath);
  try {
    const db = new FairuzDatabase(newPath, { dataDir, steps });
    try {
      // Closing does this too, but says nothing when it fails.
      db.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } finally {
      db.close();
    }
    syncFile(newPath);
    // SQLite would undo the changes in it on the new database.
    rmSync(`${dbPath}-journal`, { force: true });
    moveIntoPlaceIfFree(newPath, dbPath);
  } catch (err) {
    // Another launch was first: its database is as good.
    if (!existsSync(dbPath)) throw nameFullDisk(err, dbPath);
  } finally {
    removeFilesOf(newPath);
  }
}

/** Where a path leads, also when nothing is there yet. */
function followLinks(path: string): string {
  const isLink = lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink();
  return isLink ? followLinks(resolve(dirname(path), readlinkSync(path))) : path;
}

/** A new name next to the database, for a file that `removeUnfinishedDatabases` may remove. */
function unfinishedPath(dbPath: string): string {
  return `${dbPath}.${randomBytes(6).toString('hex')}.new`;
}

function removeFilesOf(newPath: string): void {
  for (const suffix of ['', '-journal', '-shm', '-wal']) {
    try {
      rmSync(`${newPath}${suffix}`, { force: true });
    } catch {
      // On Windows another program can hold it. A later launch removes it.
    }
  }
}

/** What killed launches left. One that is still at work finds the database there and uses it. */
function removeUnfinishedDatabases(openedPath: string): void {
  if (openedPath === ':memory:') return;
  const dbPath = followLinks(openedPath);
  const name = basename(dbPath);
  try {
    for (const entry of readdirSync(dirname(dbPath))) {
      if (!entry.startsWith(`${name}.`)) continue;
      const suffix = /^\.[0-9a-f]{12}\.new(?=$|-)/.exec(entry.slice(name.length))?.[0];
      if (suffix) removeFilesOf(`${dbPath}${suffix}`);
    }
  } catch {
    // They do no harm.
  }
}

async function availableBytesAt(dir: string): Promise<number | undefined> {
  try {
    const stats = await statfs(dir);
    return stats.bavail * stats.bsize;
  } catch {
    // Some file systems do not say. Writing the backup is then the test.
    return undefined;
  }
}

interface MadeBackup {
  path: string;
  /** The learner's data is whole, but the search index or the free space is not. */
  isIndexDamaged: boolean;
}

/**
 * Copies the database to its own new file in `backups/` next to it, or returns null when it has
 * nothing in it yet. Goes through SQLite's own backup: recent changes may be only in the `-wal`
 * file, so copying the file could lose them all. The caller holds the write lock.
 */
async function backUpDatabase(
  dbPath: string,
  supportedVersion: number,
  onPhase?: (phase: DatabaseStartupPhase) => void,
): Promise<MadeBackup | null> {
  if (dbPath === ':memory:') return null;
  const source = openDatabaseForInspection(dbPath);
  const dir = backupsDirOf(dbPath);
  let partialPath: string | undefined;
  let backupBytes = 0;
  try {
    const state = readDatabaseState(source, supportedVersion);
    if (state.isEmpty) return null;
    backupBytes = state.sizeBytes;
    // Only the holder of the write lock makes backups, so these are from a launch that was killed.
    removePartialBackups(dir);

    // The backup, then as much again for the upgrade itself.
    const requiredBytes = state.sizeBytes * 2 + SPARE_BYTES;
    const availableBytes = await availableBytesAt(dirname(dbPath));
    if (availableBytes !== undefined && availableBytes < requiredBytes) {
      throw new DatabaseStartupError('disk_full', { params: { requiredBytes, availableBytes } });
    }

    mkdirSync(dir, { recursive: true });
    // SQLite would only say that it cannot open the file.
    accessSync(dir, constants.W_OK);
    onPhase?.('backing_up');
    const day = new Date().toISOString().slice(0, 10);
    const name = `fairuz-v${state.version}-${day}-${randomBytes(4).toString('hex')}.sqlite`;
    const path = join(dir, name);
    partialPath = `${path}.partial`;
    await backup(source, partialPath);
    const isIndexDamaged = verifyBackup(partialPath, state, source);

    // An upgrade that keeps failing would otherwise add the same backup at every launch.
    const same = finishedBackups(dir).find((other) => haveSameContent(other, partialPath!));
    if (same) {
      removePartialBackups(dir);
      return { path: same, isIndexDamaged };
    }
    syncFile(partialPath);
    moveIntoPlace(partialPath, path);
    return { path, isIndexDamaged };
  } catch (err) {
    const error = nameFullDisk(err, dbPath, backupBytes);
    if (partialPath) removePartialBackups(dir);
    throw error;
  } finally {
    source.close();
  }
}

/** Refuses a backup that does not hold the learner's data. Returns whether the rest is damaged. */
function verifyBackup(partialPath: string, state: DatabaseState, source: DatabaseSync): boolean {
  const copy = new DatabaseSync(partialPath);
  try {
    let problems: string[];
    try {
      // Out of WAL mode the backup is one self-contained file.
      copy.exec('PRAGMA journal_mode = DELETE;');
      problems = findDataDamage(copy);
      const copied = readDatabaseState(copy, state.version);
      if (copied.version !== state.version || copied.sizeBytes !== state.sizeBytes) {
        problems.push(`copied ${copied.sizeBytes} of ${state.sizeBytes} bytes`);
      }
    } catch (err) {
      if (!isDamageError(err)) throw err;
      problems = [(err as Error).message];
    }
    if (problems.length > 0) {
      // Calling the database damaged when only the copy is could make someone delete it.
      const inSource = findDataDamage(source);
      if (inSource.length > 0) {
        throw new DatabaseStartupError('unreadable', { detail: inSource.slice(0, 5).join('\n') });
      }
      throw new Error(`The backup could not be verified: ${problems[0]}`);
    }
    return !areSearchIndexesSound(copy) || check(copy).length > 0;
  } finally {
    copy.close();
  }
}

/**
 * Damage in the learner's own tables. They are checked one by one, because a check of everything
 * names only a page number and so cannot tell them from the search index.
 */
export function findDataDamage(db: DatabaseSync): string[] {
  const tables = db
    .prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND NOT ${IS_SEARCH_TABLE}`)
    .all() as Array<{ name: string }>;
  return tables.flatMap(({ name }) => check(db, name).map((line) => `${name}: ${line}`));
}

/**
 * Takes all search indexes out of the database. `DROP TABLE` cannot do that with a damaged one: it
 * fails, or follows a wrong pointer and frees a page of another table. Instead they are only
 * forgotten, and `VACUUM` then writes a new file from the tables that are left. It leaves out what
 * no table points to, so only call this with a backup of data that was checked. Ends the caller's
 * transaction, which keeps other launches from making the indexes again meanwhile.
 */
function removeSearchIndexes(db: DatabaseSync): void {
  // Newer Node versions refuse to change the list of tables unless asked.
  if ('enableDefensive' in db) db.enableDefensive(false);
  db.exec(`
    PRAGMA writable_schema = ON;
    DELETE FROM sqlite_schema WHERE ${IS_SEARCH_TABLE};
    PRAGMA writable_schema = RESET;
    COMMIT;
    VACUUM;
  `);
  if ('enableDefensive' in db) db.enableDefensive(true);
}

function haveSameContent(pathA: string, pathB: string): boolean {
  if (statSync(pathA).size !== statSync(pathB).size) return false;
  const a = openSync(pathA, 'r');
  const b = openSync(pathB, 'r');
  try {
    const chunkA = Buffer.alloc(1024 * 1024);
    const chunkB = Buffer.alloc(1024 * 1024);
    for (;;) {
      const lengthA = readSync(a, chunkA);
      const lengthB = readSync(b, chunkB);
      if (!chunkA.subarray(0, lengthA).equals(chunkB.subarray(0, lengthB))) return false;
      if (lengthA === 0) return true;
    }
  } finally {
    closeSync(a);
    closeSync(b);
  }
}

function finishedBackups(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => BACKUP_NAME.test(name))
    .map((name) => join(dir, name));
}

function removePartialBackups(dir: string): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (!/^fairuz-v.*\.sqlite\.partial(-\w+)?$/.test(name)) continue;
    try {
      rmSync(join(dir, name), { force: true });
    } catch {
      // Another program has it. It is only half a backup, and goes the next time.
    }
  }
}

/** Only after an upgrade has worked. `newest` stays whatever the clock said about the others. */
function removeOldBackups(newest: string): void {
  try {
    const others = finishedBackups(dirname(newest))
      .filter((path) => path !== newest)
      .map((path) => ({ path, mtimeMs: statSync(path).mtimeMs }))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const old of others.slice(BACKUPS_KEPT - 1)) rmSync(old.path, { force: true });
  } catch {
    // An extra backup does no harm.
  }
}
