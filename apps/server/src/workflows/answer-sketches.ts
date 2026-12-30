import type { DatabaseSync } from 'node:sqlite';
import type { AnswerSketch, RunSketches } from '@fairuz/contracts';

/**
 * What was drawn as an answer in a sitting, so that nothing of it is lost and they can go on with it.
 * It is apart from the answers: those are saved all together on every change, and a drawing is large.
 */
export class AnswerSketches {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  of(runId: string): RunSketches {
    const rows = this.db
      .prepare('SELECT item_id, drawing_id FROM answer_sketches WHERE run_id = ?')
      .all(runId) as Array<{ item_id: string; drawing_id: string | null }>;
    return Object.fromEntries(
      rows.map(({ item_id, drawing_id }) => [item_id, { drawingId: drawing_id }]),
    );
  }

  get(runId: string, itemId: string): AnswerSketch | null {
    const row = this.db
      .prepare(
        `SELECT plugin_id AS pluginId, kind, data, data_version AS dataVersion
         FROM answer_sketches WHERE run_id = ? AND item_id = ?`,
      )
      .get(runId, itemId) as AnswerSketch | undefined;
    return row ?? null;
  }

  /** There is no picture of it from then on. Null when nothing is left on the canvas. */
  save(runId: string, itemId: string, sketch: AnswerSketch | null): void {
    if (!sketch) {
      this.db
        .prepare('DELETE FROM answer_sketches WHERE run_id = ? AND item_id = ?')
        .run(runId, itemId);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO answer_sketches (run_id, item_id, plugin_id, kind, data, data_version)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (run_id, item_id) DO UPDATE SET
           plugin_id = excluded.plugin_id, kind = excluded.kind, data = excluded.data,
           data_version = excluded.data_version, drawing_id = NULL`,
      )
      .run(runId, itemId, sketch.pluginId, sketch.kind, sketch.data, sketch.dataVersion);
  }

  pictured(runId: string, itemId: string, drawingId: string): void {
    this.db
      .prepare('UPDATE answer_sketches SET drawing_id = ? WHERE run_id = ? AND item_id = ?')
      .run(drawingId, runId, itemId);
  }

  /**
   * For answers that were handed in. Their pictures are all that is needed then, so only a sketch that
   * no picture could be made of stays.
   */
  forgetPictured(runId: string): void {
    this.db
      .prepare('DELETE FROM answer_sketches WHERE run_id = ? AND drawing_id IS NOT NULL')
      .run(runId);
  }
}
