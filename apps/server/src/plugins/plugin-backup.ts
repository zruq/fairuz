import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { backupsDirOf } from '../database-file.ts';
import type { FairuzDatabase } from '../db.ts';
import { moveIntoPlace, removeLeftover } from '../managed-files.ts';

const KEPT = 3;

/**
 * Copies the database before code of a plugin runs that has not run before: a mistake that
 * deletes something is likelier than an attack. Apart from the backups of updates, so that neither
 * takes the place of the other. Files are not in it, and putting one back is done by hand.
 */
export async function backUpForPlugins(db: FairuzDatabase, dbPath: string): Promise<void> {
  if (dbPath === ':memory:') return;
  const dir = join(backupsDirOf(dbPath), 'before-plugins');
  mkdirSync(dir, { recursive: true });
  // Its name sorts by when it was made.
  const path = join(dir, `fairuz-${new Date().toISOString().replaceAll(':', '-')}.sqlite`);
  const partial = `${path}.partial`;
  try {
    await backup(db.db, partial);
    // Out of WAL mode it is one file that says everything.
    const copy = new DatabaseSync(partial);
    copy.exec('PRAGMA journal_mode = DELETE;');
    copy.close();
    moveIntoPlace(partial, path);
  } catch (err) {
    await removeLeftover(partial);
    throw err;
  }
  const made = readdirSync(dir)
    .filter((name) => name.endsWith('.sqlite'))
    .sort();
  for (const old of made.slice(0, -KEPT)) await removeLeftover(join(dir, old));
}
