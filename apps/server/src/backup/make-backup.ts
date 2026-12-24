import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { statfs } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';
import type { BackupAbout } from '@fairuz/contracts';
import { isDiskFullError } from '../database-file.ts';
import { findDataDamage } from '../database-startup.ts';
import { FairuzDatabase, MANAGED_FILES } from '../db.ts';
import {
  moveIntoPlace,
  removeLeftover,
  removeLeftoverSoon,
  removeWithRetry,
  renameWithRetry,
} from '../managed-files.ts';
import { type FairuzStoragePaths, resolveStoredPath } from '../paths.ts';
import { partsOf } from '../plugins/plugin-files.ts';
import type { LibraryService } from '../resources/library-service.ts';
import { mergeIndex, SEARCH_INDEXES } from '../search/search-index.ts';
import { UserFacingError, userError } from '../user-error.ts';
import { APP_VERSION } from '../version.ts';
import { Archive, isSafeName, type NewEntry, writeArchive } from './archive.ts';
import { differenceFromOwn, isInPlace, libraryFolder } from './own-database.ts';

export const ABOUT_FILE = 'backup.json';
export const DATABASE_FILE = 'fairuz.sqlite';
export const PROFILE_FILE = 'profile.md';

export interface BackupJob {
  signal?: AbortSignal;
  /** From 0 to 1. */
  onProgress?: (fraction: number) => void;
}

/**
 * Saves everything of the learner's to one zip file while the app goes on. It is written
 * beside its place, read through, and only then gets its name, so that a file with that name is
 * always a whole one.
 */
export async function makeBackup(
  {
    db,
    library,
    paths,
    target,
  }: {
    db: FairuzDatabase;
    library: Pick<LibraryService, 'holdFiles'>;
    paths: FairuzStoragePaths;
    target: string;
  },
  { signal, onProgress }: BackupJob = {},
): Promise<BackupAbout> {
  const workDir = workDirOf(paths.dataDir);
  const partial = join(dirname(target), `.${basename(target)}.${randomBytes(4).toString('hex')}`);
  const copy = join(workDir, DATABASE_FILE);
  const release = library.holdFiles();
  let total = 0;
  let isDone = false;
  try {
    // With the half of a zip that could not be removed when the last one was stopped.
    clearCutOff(paths.dataDir);
    await removeWithRetry(workDir);
    mkdirSync(workDir, { recursive: true });
    writeFileSync(join(workDir, UNFINISHED), JSON.stringify(partial));
    await backup(db.db, copy);
    signal?.throwIfAborted();
    const { files, missing, projects } = await prepareCopy(copy, paths.dataDir, signal);
    const others = [...ofProfile(paths), ...ofPlugins(paths, missing)];
    const about: BackupAbout = {
      format: 1,
      app: APP_VERSION,
      database: FairuzDatabase.SCHEMA_VERSION,
      madeAt: new Date().toISOString(),
      projects,
      missing,
    };
    const entries: NewEntry[] = [
      { name: ABOUT_FILE, from: Buffer.from(`${JSON.stringify(about, null, 2)}\n`) },
      { name: DATABASE_FILE, from: copy },
      ...others,
      ...files,
    ];
    total = entries.reduce((sum, { from }) => sum + sizeOf(from), 0);
    await requireSpace(dirname(target), total);

    // Written, then read through: half of the way each.
    let done = 0;
    const onBytes = (bytes: number) => onProgress?.(Math.min(1, (done += bytes) / (total * 2)));
    await writeArchive(partial, entries, { signal, onBytes });
    done = total;
    const archive = await Archive.open(partial);
    try {
      for (const { name } of entries) await archive.check(name, { signal, onBytes });
    } finally {
      archive.close();
    }
    moveIntoPlace(partial, target);
    isDone = true;
    return about;
  } catch (err) {
    throw isDiskFullError(err) ? noSpaceFor(total) : err;
  } finally {
    release();
    const isClosing = signal?.reason === APP_CLOSED;
    const isCutOff = isClosing && !isDone;
    if (!isCutOff) setOver(workDir);
    if (isClosing) {
      // Nobody waits for this any more. The next start removes what stays.
      removeLeftoverSoon(partial);
      removeLeftoverSoon(isCutOff ? copy : workDir);
    } else {
      // The note of where the zip is stays as long as that.
      const isZipGone = await removeLeftover(partial);
      await removeLeftover(isZipGone ? workDir : copy);
    }
  }
}

/** Why a backup is stopped when the learner did not ask for it. */
export const APP_CLOSED = Symbol('the app closed');
/** In the folder for the work: where the zip is that is being written. */
const UNFINISHED = 'unfinished.json';
/** The same once it was stopped or has failed, which they know. */
const OVER = 'over.json';
const workDirOf = (dataDir: string) => join(dataDir, 'backing-up');

function setOver(workDir: string): void {
  try {
    renameWithRetry(join(workDir, UNFINISHED), join(workDir, OVER));
  } catch {
    // It never got as far as a note, or is over already.
  }
}

/** The half of a zip that the note names, unless there is none. */
function halfZipOf(workDir: string): string | null {
  try {
    const note = existsSync(join(workDir, UNFINISHED)) ? UNFINISHED : OVER;
    const path: unknown = JSON.parse(readFileSync(join(workDir, note), 'utf8'));
    // Only a name as given above, in case the file is not ours.
    const isOurs = typeof path === 'string' && /^\..+\.[0-9a-f]{8}$/.test(basename(path));
    return isOurs ? path : null;
  } catch {
    // It was cut off before that.
    return null;
  }
}

/** Whether the last backup was cut off by the end of the app. Removes what there is of it. */
export function clearCutOff(dataDir: string): boolean {
  const workDir = workDirOf(dataDir);
  if (!existsSync(workDir)) return false;
  const isCutOff = existsSync(join(workDir, UNFINISHED));
  try {
    // They are told now, and not again when the zip can't be removed yet.
    setOver(workDir);
    const zip = halfZipOf(workDir);
    if (zip) rmSync(zip, { force: true });
    rmSync(workDir, { recursive: true, force: true });
  } catch (err) {
    // Fairuz starts all the same, and tries again the next time.
    console.warn('[fairuz] could not remove what is left of a backup:', err);
  }
  return isCutOff;
}

/** Makes the copy of the database one that can go anywhere, and says which files go with it. */
async function prepareCopy(
  copyPath: string,
  dataDir: string,
  signal?: AbortSignal,
): Promise<{ files: NewEntry[]; missing: string[]; projects: number }> {
  const copy = new DatabaseSync(copyPath);
  try {
    // One file that says everything, and nothing left in it of what is taken out.
    copy.exec('PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON;');
    const difference = differenceFromOwn(copy);
    if (difference) throw new Error(`It could not be restored: ${difference}`);
    const [damage] = findDataDamage(copy);
    if (damage) throw new Error(`The database is damaged: ${damage}`);

    const files = new Map<string, string>();
    const missing: string[] = [];
    for (const file of MANAGED_FILES) {
      const [table, column] = file;
      const rows = copy
        .prepare(`SELECT DISTINCT ${column} AS path FROM ${table} WHERE ${column} IS NOT NULL`)
        .all() as Array<{ path: string }>;
      for (const { path } of rows) {
        let name = path;
        if (!isInPlace(file, path)) {
          // Only the library goes along, so a file that lies elsewhere is a copy there.
          name = `${libraryFolder(file)}${nameOfCopy(copy, path)}`;
          copy.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`).run(name, path);
        }
        const from = resolveStoredPath(dataDir, path);
        if (existsSync(from)) files.set(name, from);
        else missing.push(name);
      }
    }
    await forgetDeletedWords(copy, signal);
    // Pages that nothing uses any more can still have in them what was there.
    copy.exec('PRAGMA incremental_vacuum;');
    const { projects } = copy.prepare('SELECT count(*) AS projects FROM projects').get() as {
      projects: number;
    };
    return {
      files: [...files].map(([name, from]) => ({ name, from, isPacked: true })),
      missing: [...new Set(missing)],
      projects,
    };
  } finally {
    copy.close();
  }
}

/** The search only notes that a text is gone. Its words are there until all parts are one again. */
async function forgetDeletedWords(copy: DatabaseSync, signal?: AbortSignal): Promise<void> {
  for (const index of SEARCH_INDEXES) {
    if (!copy.prepare('SELECT 1 FROM sqlite_schema WHERE name = ?').get(index)) continue;
    await mergeIndex(copy, index, async () => {
      await setImmediate();
      signal?.throwIfAborted();
      return true;
    });
  }
}

function nameOfCopy(copy: DatabaseSync, path: string): string {
  const row = copy.prepare('SELECT sha256 FROM resources WHERE file_path = ?').get(path) as
    | { sha256: string }
    | undefined;
  const digest = row?.sha256 ?? createHash('sha256').update(path).digest('hex');
  return `${digest}${row ? '.pdf' : extname(path)}`;
}

const ofProfile = ({ profilePath }: FairuzStoragePaths): NewEntry[] =>
  existsSync(profilePath) ? [{ name: PROFILE_FILE, from: readFileSync(profilePath) }] : [];

function ofPlugins({ pluginsDir }: FairuzStoragePaths, missing: string[]): NewEntry[] {
  const ids = existsSync(pluginsDir) ? readdirSync(pluginsDir) : [];
  return ids.flatMap((id) =>
    partsOf(join(pluginsDir, id)).flatMap((part) => {
      const name = `plugins/${id}/${part}`;
      if (isSafeName(name)) return [{ name, from: join(pluginsDir, id, part) }];
      missing.push(name);
      return [];
    }),
  );
}

const sizeOf = (from: string | Buffer): number =>
  typeof from === 'string' ? statSync(from).size : from.byteLength;

const SPARE_BYTES = 16 * 1024 * 1024;

export async function requireSpace(folder: string, bytes: number): Promise<void> {
  const disk = await statfs(folder).catch(() => null);
  // Some file systems do not say. Writing is then the test.
  if (!disk || disk.bavail * disk.bsize > bytes + SPARE_BYTES) return;
  throw noSpaceFor(bytes);
}

/** `bytes` is all that has to fit, not what is missing. */
export function noSpaceFor(bytes: number): UserFacingError {
  const neededGb = Math.max(0.1, Math.ceil((bytes / 1024 ** 3) * 10) / 10);
  return userError('backup_no_space', { neededGb }, `${bytes} bytes do not fit`);
}
