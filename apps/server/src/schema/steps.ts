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
  // The pictures of an answer are in its text, each on a line, so there can be several. Before, it had one,
  // under the text. A sketch says which one it is, for as long as they can go on with it.
  (db) => {
    const line = (alt: string, drawingId: string, sketchId?: string) =>
      `![${alt}](fairuz-drawing:${drawingId}${sketchId ? `#${sketchId}` : ''})`;
    const under = (text: string, picture: string) =>
      text.trim() ? `${text.trimEnd()}\n\n${picture}` : picture;
    const kindOf = db.prepare('SELECT kind FROM drawings WHERE id = ?');
    const altOf = (drawingId: string) =>
      kindOf.get(drawingId)?.kind === 'ink' ? 'sketch' : 'image';

    const saveAttempt = db.prepare('UPDATE attempts SET response_text = ? WHERE id = ?');
    const attempts = db
      .prepare('SELECT id, response_text, drawing_id FROM attempts WHERE drawing_id IS NOT NULL')
      .all() as Array<{ id: string; response_text: string; drawing_id: string }>;
    for (const { id, response_text, drawing_id } of attempts) {
      saveAttempt.run(under(response_text, line(altOf(drawing_id), drawing_id)), id);
    }
    db.exec('DROP INDEX idx_attempts_drawing; ALTER TABLE attempts DROP COLUMN drawing_id;');

    const sketchOf = db.prepare(
      'SELECT drawing_id FROM answer_sketches WHERE run_id = ? AND item_id = ?',
    );
    const saveRun = db.prepare('UPDATE assessment_runs SET answers_json = ? WHERE id = ?');
    const runs = db.prepare('SELECT id, status, answers_json FROM assessment_runs').all() as Array<{
      id: string;
      status: string;
      answers_json: string;
    }>;
    for (const { id, status, answers_json } of runs) {
      let answers: Record<string, { response?: string; drawingId?: string | null }>;
      try {
        answers = JSON.parse(answers_json) ?? {};
      } catch {
        // Nothing could read it before either.
        continue;
      }
      const isOpen = status === 'in_progress';
      const items = db.prepare('SELECT item_id FROM answer_sketches WHERE run_id = ?').all(id);
      // Drawn just before Fairuz ended, there is a sketch without any answer.
      if (isOpen) for (const { item_id } of items) answers[String(item_id)] ??= {};
      for (const [itemId, answer] of Object.entries(answers)) {
        if (!answer || typeof answer !== 'object') continue;
        const { drawingId } = answer;
        delete answer.drawingId;
        const sketch = isOpen
          ? (sketchOf.get(id, itemId) as { drawing_id: string | null } | undefined)
          : undefined;
        // Without a picture of its own, they drew more since. One that was taken out stays out.
        const isSketch = sketch && (sketch.drawing_id === null || sketch.drawing_id === drawingId);
        if (isSketch) {
          answer.response = under(answer.response ?? '', line('sketch', drawingId ?? '', 'sk_1'));
        } else if (drawingId) {
          answer.response = under(answer.response ?? '', line(altOf(drawingId), drawingId));
        }
      }
      saveRun.run(JSON.stringify(answers), id);
    }

    db.exec(`
      CREATE TABLE sketches_in_answers (
        run_id TEXT NOT NULL REFERENCES assessment_runs(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL,
        sketch_id TEXT NOT NULL,
        plugin_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        data TEXT NOT NULL,
        data_version INTEGER NOT NULL,
        -- The picture of just this, which the answer had then. Null until there is one.
        drawing_id TEXT,
        PRIMARY KEY (run_id, item_id, sketch_id)
      ) STRICT;
      INSERT INTO sketches_in_answers
        SELECT run_id, item_id, 'sk_1', plugin_id, kind, data, data_version, drawing_id
        FROM answer_sketches;
      DROP TABLE answer_sketches;
      ALTER TABLE sketches_in_answers RENAME TO answer_sketches;
    `);
  },
  // The replies that marked a passage, by their turns as a JSON list: made again, they take that back. Null
  // for those from before, and for what no reply made. What each said there is in `margin_note_json`.
  (db) => {
    db.exec('ALTER TABLE crops ADD COLUMN made_in TEXT;');
  },
];

/** The version of a database that has had all of these. */
export const versionWith = (steps: readonly Step[]): number => 1 + steps.length;
