import type { DatabaseSync } from 'node:sqlite';
import { type Step, STEPS } from '../schema/steps.ts';

/** Steps that a later version could have: more kinds of them than there are by now. */
export const NEXT_STEPS: readonly [Step, Step] = [
  // New columns, one of them made of what was there.
  (db) => {
    db.exec("ALTER TABLE projects ADD COLUMN color TEXT NOT NULL DEFAULT 'green';");
    db.exec('ALTER TABLE projects ADD COLUMN initial TEXT;');
    const save = db.prepare('UPDATE projects SET initial = ? WHERE id = ?');
    const rows = db.prepare('SELECT id, name FROM projects').all();
    for (const { id, name } of rows) save.run(String(name).slice(0, 1), id!);
    db.exec("UPDATE projects SET purpose = purpose || '!';");
  },
  // A table made anew, as for a constraint that goes. Others point to its rows.
  (db) => rebuild(db, 'crops', (sql) => sql.replace('dpi INTEGER NOT NULL', 'dpi INTEGER')),
];

/** All that a database had by then. */
export const LATER_STEPS: readonly Step[] = [...STEPS, ...NEXT_STEPS];

function rebuild(db: DatabaseSync, table: string, change: (sql: string) => string): void {
  const parts = db
    .prepare('SELECT type, sql FROM sqlite_schema WHERE tbl_name = ? AND sql IS NOT NULL')
    .all(table) as Array<{ type: string; sql: string }>;
  const own = parts.find(({ type }) => type === 'table')!.sql;
  db.exec(change(own).replace(`CREATE TABLE ${table}`, `CREATE TABLE ${table}_new`));
  db.exec(`INSERT INTO ${table}_new SELECT * FROM ${table};`);
  db.exec(`DROP TABLE ${table};`);
  db.exec(`ALTER TABLE ${table}_new RENAME TO ${table};`);
  for (const { type, sql } of parts) if (type === 'index') db.exec(sql);
}
