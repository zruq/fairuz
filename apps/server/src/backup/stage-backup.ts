import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type BackupAbout, BackupAboutSchema } from '@fairuz/contracts';
import { isDiskFullError } from '../database-file.ts';
import { DatabaseStartupError, openDatabase } from '../database-startup.ts';
import { FairuzDatabase, MANAGED_FILES } from '../db.ts';
import { removeLeftover, removeWithRetry, syncFolder } from '../managed-files.ts';
import { PLUGINS_RUNNING } from '../plugins/plugin-rows.ts';
import { UserFacingError, userError } from '../user-error.ts';
import { Archive, ArchiveError } from './archive.ts';
import {
  ABOUT_FILE,
  type BackupJob,
  DATABASE_FILE,
  noSpaceFor,
  PROFILE_FILE,
  requireSpace,
} from './make-backup.ts';
import { differenceFromOwn, isInPlace, LIBRARY_FOLDERS } from './own-database.ts';
import { stagedDir } from './swap-data.ts';

/** The row of `app_settings` with the date of the last backup. */
export const LAST_BACKUP = 'lastBackupAt';

const MOST_ABOUT_BYTES = 10_000_000;
/** The rest of the way is the database, which can need an upgrade. */
const UNPACKING = 0.9;

const damaged = (what: string) => userError('backup_damaged', {}, `Damaged backup: ${what}`);

/**
 * What the backup says of itself, or null for a file that is none. One can come from anybody, so
 * nothing in it is taken for true before `stageBackup` has looked at it.
 */
export async function lookAtBackup(path: string): Promise<BackupAbout | null> {
  let archive: Archive | undefined;
  try {
    archive = await Archive.open(path);
    return await readAbout(archive);
  } catch (err) {
    if (err instanceof ArchiveError) return null;
    throw err;
  } finally {
    archive?.close();
  }
}

async function readAbout(archive: Archive): Promise<BackupAbout | null> {
  if (!archive.sizes.has(ABOUT_FILE) || !archive.sizes.has(DATABASE_FILE)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse((await archive.read(ABOUT_FILE, MOST_ABOUT_BYTES)).toString('utf8'));
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
  const { format } = (raw ?? {}) as { format?: unknown };
  const { data } = BackupAboutSchema.safeParse(raw);
  const isNewer =
    (typeof format === 'number' && format > 1) ||
    (data !== undefined && data.database > FairuzDatabase.SCHEMA_VERSION);
  if (isNewer) throw userError('backup_too_new', {}, `From a newer Fairuz: ${String(data?.app)}`);
  return data ?? null;
}

/**
 * Unpacks a backup beside the data that is in use, and makes sure that Fairuz can start with it. What
 * is there now is not touched: `useStaged` has the two change places at the next start. Resolves with
 * how many projects are in it.
 */
export async function stageBackup(
  { path, dataDir }: { path: string; dataDir: string },
  { signal, onProgress }: BackupJob = {},
): Promise<{ projects: number }> {
  const staged = stagedDir(dataDir);
  await removeWithRetry(dirname(staged));
  let archive: Archive | undefined;
  let total = 0;
  try {
    archive = await Archive.open(path);
    const about = await readAbout(archive);
    if (!about) throw userError('backup_not_one', {}, `${path} is no backup of Fairuz`);

    const names = [...archive.sizes.keys()].filter(isOurs);
    total = names.reduce((sum, name) => sum + archive!.sizes.get(name)!, 0);
    await requireSpace(dataDir, total);
    let done = 0;
    const onBytes = (bytes: number) =>
      onProgress?.(Math.min(UNPACKING, ((done += bytes) / total) * UNPACKING));
    for (const name of names) {
      const to = join(staged, name);
      mkdirSync(dirname(to), { recursive: true });
      await archive.extract(name, to, { signal, onBytes });
    }
    for (const folder of new Set(names.map((name) => dirname(join(staged, name))))) {
      syncFolder(folder);
    }
    const projects = await prepareDatabase({ staged, about, names: new Set(names) });
    // The copy that an upgrade makes first.
    await removeLeftover(join(staged, 'backups'));
    signal?.throwIfAborted();
    return { projects };
  } catch (err) {
    await removeLeftover(dirname(staged));
    throw toBackupError(err, total);
  } finally {
    archive?.close();
  }
}

/** What Fairuz puts into a backup. Anything else in the zip stays there. */
function isOurs(name: string): boolean {
  if (name === DATABASE_FILE || name === PROFILE_FILE) return true;
  const [top, folder, ...rest] = name.split('/');
  if (top === 'plugins') return rest.length > 0;
  return (
    top === 'library' &&
    rest.length === 1 &&
    Object.values(LIBRARY_FOLDERS).flat().includes(folder!)
  );
}

/** Opens it as at a start, with the upgrades from an older version, and makes it one for here. */
async function prepareDatabase({
  staged,
  about,
  names,
}: {
  staged: string;
  about: BackupAbout;
  names: ReadonlySet<string>;
}): Promise<number> {
  const db = await openDatabase(join(staged, DATABASE_FILE), { dataDir: staged });
  try {
    const difference = differenceFromOwn(db.db);
    if (difference) throw damaged(`its tables differ: ${difference}`);
    const known = new Set([...names, ...about.missing]);
    for (const file of MANAGED_FILES) {
      const [table, column] = file;
      const rows = db.db
        .prepare(`SELECT DISTINCT ${column} AS path FROM ${table} WHERE ${column} IS NOT NULL`)
        .all();
      for (const { path } of rows) {
        if (!isInPlace(file, path) || !known.has(path)) throw damaged(String(path));
      }
    }
    // An upgrade can let go of files. Only those that came out of this backup are here.
    for (const name of names) {
      const path = join(staged, name);
      if (name.startsWith('library/') && !db.isFileUsed(path)) await removeLeftover(path);
    }
    db.transaction(() => {
      // What an AI keeps of a chat can be from after the backup, or on another computer: each chat
      // starts over with all that is in it.
      db.db.exec('UPDATE threads SET provider_session_id = NULL;');
      // They are code, and the backup can be somebody else's.
      db.db.exec(
        `UPDATE plugins SET is_on = 0, agreed_files = NULL, told_files = NULL, is_own = 0,
           away = NULL, ran = NULL;`,
      );
      // Else the next start asks about plugins that ran on another day.
      db.setOwnRow(PLUGINS_RUNNING, null);
      db.setOwnRow(LAST_BACKUP, about.madeAt);
    });
    db.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    return db.listProjectNames().length;
  } finally {
    db.close();
  }
}

function toBackupError(err: unknown, bytes: number): unknown {
  if (err instanceof UserFacingError) return err;
  const reason = err instanceof DatabaseStartupError ? err.reason : null;
  if (isDiskFullError(err) || reason === 'disk_full') return noSpaceFor(bytes);
  const { message, code } = err as NodeJS.ErrnoException;
  if (reason === 'too_new') return userError('backup_too_new', {}, message);
  const isItsFault =
    err instanceof ArchiveError ||
    reason === 'unreadable' ||
    reason === 'migration_failed' ||
    code === 'ERR_SQLITE_ERROR';
  return isItsFault ? damaged(message) : err;
}
