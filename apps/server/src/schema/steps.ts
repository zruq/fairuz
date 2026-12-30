import type { DatabaseSync } from 'node:sqlite';

/**
 * One change to what is stored. It runs once, inside the transaction of the upgrade, with foreign
 * keys off: a table can be made anew without losing the rows that point to it, but nothing goes along
 * with a row that is deleted either.
 */
export type Step = (db: DatabaseSync) => void;

/**
 * What changed after the first version, in order. The version of a database is 1 and the number of
 * steps it has had. A new one gets the first version and then every step as well, so both come to the
 * same.
 *
 * Add a step for any change to stored data: tables and columns, and also the shape of stored JSON,
 * because an older version must never open what it cannot read. For each:
 *
 * - **It imports nothing of the app.** What the app does today can be something else when the step
 *   runs, years later. Write out what it needs, and take only `node:` modules.
 * - **Never edit one that is on `main`**, nor the first version: databases that had it will not have
 *   it again. Correct it with another step.
 * - **It loses nothing that people have.** What was saved in the old shape goes into the new one. Only what
 *   Fairuz can make again may go, such as an index for the search. A test upgrades a database with
 *   something in it.
 * - New tables are `STRICT`, and a foreign key has an index.
 * - A new place for the id of a drawing goes into `isDrawingReferenced` and `sweepUnreferencedDrawings`
 *   (`db.ts`), and one for the id of a passage into `forgetRemovedCrops`. What they don't find anywhere
 *   is deleted.
 * - When `topicKey` makes another key of a name, a step makes those in `topics` anew, or a topic that is
 *   known is not found and gets a second row.
 * - When search reduces texts in another way, its indexes get new names (`search-index.ts`), and a
 *   step drops those from before. That can leave the `_content` table of one behind, which SQLite
 *   protects until `PRAGMA writable_schema = RESET`, and then lets go with another `DROP TABLE`.
 * - When pages are read in another way, a step sets `pages_read` to 0 for the files to read again.
 *   Their old text can be found until then.
 */
export const STEPS: readonly Step[] = [
  // Questions can have pictures in their text, as `fairuz-drawing:`. Nothing that was saved before is
  // different. But a version from before would erase the pictures after a day, as nothing it knows of
  // needs them.
  () => {},
  // What is drawn as an answer in a sitting of a quiz, as its plugin saves it.
  (db) => {
    db.exec(`
      CREATE TABLE answer_sketches (
        run_id TEXT NOT NULL REFERENCES assessment_runs(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL,
        plugin_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        data TEXT NOT NULL,
        data_version INTEGER NOT NULL,
        -- The picture of just this, which the answer had then. Null until there is one.
        drawing_id TEXT,
        PRIMARY KEY (run_id, item_id)
      ) STRICT;
    `);
  },
];

/** The version of a database that has had all of these. */
export const versionWith = (steps: readonly Step[]): number => 1 + steps.length;
