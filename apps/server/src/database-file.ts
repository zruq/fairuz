import { accessSync, constants, existsSync, readdirSync, statSync } from 'node:fs';
import { constants as systemConstants } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { APPLICATION_ID } from './schema/first-version.ts';

export type DatabaseStartupReason =
  | 'too_new'
  | 'disk_full'
  | 'unreadable'
  | 'migration_failed'
  /** Another process holds the database. */
  | 'busy'
  /** The file or its folder is read-only, or the account may not write there. */
  | 'not_writable';

export interface DatabaseStartupParams {
  requiredBytes?: number;
  availableBytes?: number;
}

/** Why the learner's database could not be opened. The file itself is left as it was. */
export class DatabaseStartupError extends Error {
  override readonly name = 'DatabaseStartupError';
  readonly reason: DatabaseStartupReason;
  readonly params: DatabaseStartupParams;
  /** Raw library or system output, for logs and an untranslated details block. */
  readonly detail?: string;

  constructor(
    reason: DatabaseStartupReason,
    options: { params?: DatabaseStartupParams; detail?: string; cause?: unknown } = {},
  ) {
    super(`Cannot open the database (${reason})${options.detail ? `: ${options.detail}` : ''}`, {
      cause: options.cause,
    });
    this.reason = reason;
    this.params = options.params ?? {};
    if (options.detail) this.detail = options.detail;
  }
}

const SQLITE_ERROR = 1;
const SQLITE_PERM = 3;
const SQLITE_BUSY = 5;
const SQLITE_LOCKED = 6;
const SQLITE_READONLY = 8;
const SQLITE_IOERR = 10;
const SQLITE_CORRUPT = 11;
const SQLITE_FULL = 13;
const SQLITE_CANTOPEN = 14;
const SQLITE_CONSTRAINT = 19;
const SQLITE_NOTADB = 26;

/** SQLite's primary result code, or null when the error did not come from SQLite. */
function sqliteResultCode(err: unknown): number | null {
  const code = (err as { errcode?: unknown } | null)?.errcode;
  return typeof code === 'number' ? code & 0xff : null;
}

export function isDiskFullError(err: unknown): boolean {
  const { code, errno } = (err ?? {}) as NodeJS.ErrnoException;
  // Node has no name for a used-up quota, only the system's own number, and calls it `UNKNOWN`.
  const isOverQuota = errno === -systemConstants.errno.EDQUOT;
  return code === 'ENOSPC' || isOverQuota || sqliteResultCode(err) === SQLITE_FULL;
}

/**
 * Whether a full disk could be behind the error without it saying so. SQLite reports a `-shm` file
 * it has no room for as a plain I/O error, and it needs that file even to read.
 */
export function mayBeDiskFullError(err: unknown): boolean {
  const code = sqliteResultCode(err);
  return code === SQLITE_IOERR || code === SQLITE_CANTOPEN;
}

export function isDamageError(err: unknown): boolean {
  const code = sqliteResultCode(err);
  return code === SQLITE_CORRUPT || code === SQLITE_NOTADB;
}

/** Whether damage in a search index could be behind an error while it is brought up to date. */
export function mayBeIndexError(err: unknown): boolean {
  const code = sqliteResultCode(err);
  return code === SQLITE_CORRUPT || code === SQLITE_CONSTRAINT;
}

const NOT_WRITABLE_CODES = new Set<unknown>(['EACCES', 'EPERM', 'EROFS']);

function reasonOf(
  err: unknown,
  fallback: DatabaseStartupReason | null,
  dbPath: string,
): DatabaseStartupReason | null {
  if (isDiskFullError(err)) return 'disk_full';
  if (isDamageError(err)) return 'unreadable';
  const systemCode = (err as NodeJS.ErrnoException | null)?.code;
  if (systemCode === 'EBUSY') return 'busy';
  if (NOT_WRITABLE_CODES.has(systemCode)) return 'not_writable';
  switch (sqliteResultCode(err)) {
    case SQLITE_BUSY:
    case SQLITE_LOCKED:
      return 'busy';
    case SQLITE_PERM:
    case SQLITE_READONLY:
      return 'not_writable';
    case SQLITE_CANTOPEN:
      // SQLite does not say why, and calling a file damaged could make someone delete it.
      try {
        assertWritable(dbPath);
      } catch (accessError) {
        return reasonOf(accessError, fallback, dbPath);
      }
  }
  return fallback;
}

/** Gives the error its reason. Without one that fits, and no fallback, it stays as it is. */
export function toDatabaseStartupError(
  err: unknown,
  fallback: DatabaseStartupReason | null,
  dbPath: string,
): unknown {
  if (err instanceof DatabaseStartupError) return err;
  const reason = reasonOf(err, fallback, dbPath);
  if (!reason) return err;
  return new DatabaseStartupError(reason, {
    detail: err instanceof Error ? err.message : String(err),
    cause: err,
  });
}

/** SQLite opens a read-only file without complaint and fails at the first change, so ask first. */
function assertWritable(dbPath: string): void {
  accessSync(dirname(dbPath), constants.W_OK);
  for (const path of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    try {
      accessSync(path, constants.R_OK | constants.W_OK);
    } catch (err) {
      // Not there, or no longer: another launch removes the last two when it closes.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
}

/**
 * Opens an existing database without changing it. Read-only matters even for a quick look: when a
 * writable connection closes, SQLite copies the `-wal` file into the database.
 */
export function openDatabaseForInspection(dbPath: string): DatabaseSync {
  const open = (readOnly: boolean): DatabaseSync => {
    const db = new DatabaseSync(dbPath, { readOnly });
    try {
      db.exec('PRAGMA busy_timeout = 5000;');
      db.prepare('PRAGMA user_version').get();
      return db;
    } catch (err) {
      db.close();
      throw err;
    }
  };
  try {
    return open(true);
  } catch (err) {
    // A crash before the database first switched to WAL leaves a rollback journal, which only a
    // writable connection can finish undoing.
    if (existsSync(`${dbPath}-journal`)) return open(false);
    throw err;
  }
}

export interface DatabaseState {
  version: number;
  /** No tables yet: there is nothing to back up or upgrade. */
  isEmpty: boolean;
  sizeBytes: number;
}

/** What SQLite finds wrong in the whole database, or in one table and its indexes. */
export function check(db: DatabaseSync, table?: string): string[] {
  try {
    const rows = db.prepare(`PRAGMA quick_check${table ? `("${table}")` : ''}`).all() as Array<{
      quick_check: string;
    }>;
    return rows.map((row) => row.quick_check).filter((line) => line !== 'ok');
  } catch (err) {
    if (!isDamageError(err)) throw err;
    return [(err as Error).message];
  }
}

/** Reads what a database holds, refusing one from a newer Fairuz or from another application. */
export function readDatabaseState(db: DatabaseSync, supportedVersion: number): DatabaseState {
  const readNumber = (pragma: string): number =>
    Number(Object.values(db.prepare(`PRAGMA ${pragma}`).get() ?? {})[0] ?? 0);

  const version = readNumber('user_version');
  // First of all: the version of another application says nothing.
  const isOurs = readNumber('application_id') === APPLICATION_ID;
  if (isOurs && version > supportedVersion) {
    throw new DatabaseStartupError('too_new', {
      detail: `database version ${version}, supported up to ${supportedVersion}`,
    });
  }
  // Damage in the list of tables can hide some of them. SQLite then reports no error, and the next
  // change to the list erases what was hidden.
  const damage = check(db, 'sqlite_schema');
  if (damage.length > 0) {
    throw new DatabaseStartupError('unreadable', {
      detail: `list of tables: ${damage.slice(0, 5).join('\n')}`,
    });
  }
  const isEmpty =
    version === 0 &&
    readNumber('application_id') === 0 &&
    db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").get() === undefined;
  if (!isEmpty && (!isOurs || version < 1)) {
    throw new DatabaseStartupError('unreadable', { detail: 'not a Fairuz database' });
  }
  return { version, isEmpty, sizeBytes: readNumber('page_count') * readNumber('page_size') };
}

/** The tables of every search index there has been, whole or not. */
export const IS_SEARCH_TABLE =
  "(name GLOB 'page_search_v[0-9]*' OR name GLOB 'item_search_v[0-9]*')";

/**
 * Whether these search indexes can be read, changed and dropped, or all that are there when none
 * are named. Takes about 20 ms per 1000 pages.
 */
export function areSearchIndexesSound(db: DatabaseSync, expected?: readonly string[]): boolean {
  const tables = new Set(
    db
      .prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND ${IS_SEARCH_TABLE}`)
      .all()
      .map((row) => String(row.name)),
  );
  const indexes =
    expected ??
    new Set([...tables].map((name) => name.replace(/_(config|content|data|docsize|idx)$/, '')));
  return [...indexes].every((index) => {
    // Where FTS5 keeps an index.
    const parts = ['', '_config', '_content', '_data', '_docsize', '_idx'];
    if (!parts.every((part) => tables.has(index + part))) return false;
    try {
      // For the index FTS5 compares the parts with each other, but it passes over some of them.
      return parts.every((part) => check(db, index + part).length === 0);
    } catch (err) {
      // What FTS5 says about a part that makes no sense to it.
      if (sqliteResultCode(err) === SQLITE_ERROR) return false;
      throw err;
    }
  });
}

export const BACKUP_NAME = /^fairuz-v\d+(-[\w-]+)?\.sqlite$/;

export function backupsDirOf(dbPath: string): string {
  return join(dirname(dbPath), 'backups');
}

function sizeOf(path: string): number {
  return statSync(path, { throwIfNoEntry: false })?.size ?? 0;
}

function hasEntry(dir: string, matches: (name: string) => boolean = () => true): boolean {
  return existsSync(dir) && readdirSync(dir).some(matches);
}

/**
 * What the database file holds, without changing it. Throws a `DatabaseStartupError` for one this
 * version must not open, including an empty one where there clearly used to be data: starting over
 * would hide the loss, and SQLite deletes the `-wal` file of an empty database.
 */
export function inspectDatabaseFile(
  dbPath: string,
  dataDir: string,
  supportedVersion: number,
): DatabaseState {
  let state: DatabaseState = { version: 0, isEmpty: true, sizeBytes: 0 };
  // First, because opening a read-only database leaves a `-shm` file that is read-only too.
  if (existsSync(dbPath)) assertWritable(dbPath);
  // Before the database's own size: another launch may be adding a new database right now, and its
  // `-wal` file comes second.
  const walBytes = sizeOf(`${dbPath}-wal`);
  if (sizeOf(dbPath) === 0) {
    if (walBytes > 0) {
      throw new DatabaseStartupError('unreadable', {
        detail: 'the database file is missing or empty, but its -wal file has data',
      });
    }
  } else {
    const db = openDatabaseForInspection(dbPath);
    try {
      state = readDatabaseState(db, supportedVersion);
    } finally {
      db.close();
    }
  }
  if (!existsSync(dbPath)) return state;

  if (state.isEmpty) {
    const hadData =
      hasEntry(backupsDirOf(dbPath), (name) => BACKUP_NAME.test(name)) ||
      ['pdfs', 'crops', 'drawings'].some((folder) => hasEntry(join(dataDir, 'library', folder)));
    if (hadData) {
      throw new DatabaseStartupError('unreadable', {
        detail: 'the database is empty, but there are backups or library files next to it',
      });
    }
  }
  return state;
}
