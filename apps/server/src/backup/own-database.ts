import type { DatabaseSync } from 'node:sqlite';
import { FairuzDatabase, type MANAGED_FILES } from '../db.ts';
import { isSafeName } from './archive.ts';

/** What a database has to be like for Fairuz to open one that somebody else could have made. */

type ManagedFile = (typeof MANAGED_FILES)[number];

/** The folders of the library that the files of each column are in. */
export const LIBRARY_FOLDERS: Record<string, readonly string[]> = {
  // Files with a text of their own are only there as they were added.
  'resources.file_path': ['pdfs', 'originals'],
  'resources.original_path': ['originals'],
  'resources.text_path': ['originals'],
  'crops.image_path': ['crops'],
  'sent_pictures.image_path': ['crops'],
  'drawings.image_path': ['drawings'],
};

const foldersOf = ([table, column]: ManagedFile): string[] =>
  LIBRARY_FOLDERS[`${table}.${column}`]!.map((folder) => `library/${folder}/`);

/** Where one goes that is not in the library yet. */
export const libraryFolder = (file: ManagedFile): string => foldersOf(file)[0]!;

/** Any other path could have Fairuz read a file from elsewhere, and give it to a tutor. */
export function isInPlace(of: ManagedFile, path: unknown): path is string {
  if (typeof path !== 'string' || !isSafeName(path)) return false;
  const folder = foldersOf(of).find((one) => path.startsWith(one));
  return folder !== undefined && !path.slice(folder.length).includes('/');
}

/** What is not as in a new database, or null. */
export function differenceFromOwn(db: DatabaseSync): string | null {
  const own = new FairuzDatabase(':memory:');
  try {
    const [found, expected] = [describeSchema(db), describeSchema(own.db)];
    return (
      found.find((line) => !expected.includes(line)) ??
      expected.find((line) => !found.includes(line)) ??
      null
    );
  } finally {
    own.close();
  }
}

/**
 * Everything in it, by name. Tables by their columns and what these do by themselves, since those of
 * an older version were added one by one; the rest by its words.
 */
export function describeSchema(db: DatabaseSync): string[] {
  const parts = db
    .prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL')
    .all() as Array<{ type: string; name: string; tbl_name: string; sql: string }>;
  return parts
    .filter(({ type, name }) => type !== 'table' || !/^sqlite_(?:sequence|stat\d)$/.test(name))
    .map(({ type, name, tbl_name: table, sql }) => {
      const words = `${type} ${name} on ${table}: ${sql.replaceAll(/\s+/g, ' ')}`;
      if (type !== 'table' || /^CREATE VIRTUAL/i.test(sql)) return words;
      const columns = db
        .prepare(
          'SELECT name, type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(?) ORDER BY name',
        )
        .all(name);
      const links = db
        .prepare(
          `SELECT "from", "table", "to", on_update, on_delete FROM pragma_foreign_key_list(?)
           ORDER BY "from", "table"`,
        )
        .all(name);
      const said = [...columns, ...links].map((one) => Object.values(one).join(' '));
      const { kind } = db
        .prepare(
          `SELECT iif(strict, 'strict', 'loose') || iif(wr, ' without rowid', '') AS kind
           FROM pragma_table_list(?) WHERE schema = 'main'`,
        )
        .get(name) as { kind: string };
      return `${kind} table ${name}: ${said.join(', ')}`;
    })
    .toSorted();
}
