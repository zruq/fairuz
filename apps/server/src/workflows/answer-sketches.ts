import type { DatabaseSync } from 'node:sqlite';
import {
  type AnswerSketch,
  type AssessmentRun,
  picturesInAnswer,
  type RunSketches,
} from '@fairuz/contracts';

/** Which sketch it is: an answer can have several. */
export interface SketchPlace {
  runId: string;
  itemId: string;
  sketchId: string;
}

/**
 * What was drawn in the answers of a sitting, so that nothing of it is lost and they can go on with it.
 * It is apart from the answers: those are saved all together on every change, and a drawing is large.
 */
export class AnswerSketches {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  of(runId: string): RunSketches {
    const rows = this.db
      .prepare(
        `SELECT item_id AS itemId, sketch_id AS sketchId, drawing_id AS drawingId
         FROM answer_sketches WHERE run_id = ?`,
      )
      .all(runId) as Array<{ itemId: string; sketchId: string; drawingId: string | null }>;
    const sketches: RunSketches = {};
    for (const { itemId, sketchId, drawingId } of rows) {
      (sketches[itemId] ??= {})[sketchId] = { drawingId };
    }
    return sketches;
  }

  get({ runId, itemId, sketchId }: SketchPlace): AnswerSketch | null {
    const row = this.db
      .prepare(
        `SELECT plugin_id AS pluginId, kind, data, data_version AS dataVersion
         FROM answer_sketches WHERE run_id = ? AND item_id = ? AND sketch_id = ?`,
      )
      .get(runId, itemId, sketchId) as AnswerSketch | undefined;
    return row ?? null;
  }

  /** There is no picture of it from then on. Null when nothing is left on the canvas. */
  save({ runId, itemId, sketchId }: SketchPlace, sketch: AnswerSketch | null): void {
    if (!sketch) {
      this.db
        .prepare('DELETE FROM answer_sketches WHERE run_id = ? AND item_id = ? AND sketch_id = ?')
        .run(runId, itemId, sketchId);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO answer_sketches
           (run_id, item_id, sketch_id, plugin_id, kind, data, data_version)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (run_id, item_id, sketch_id) DO UPDATE SET
           plugin_id = excluded.plugin_id, kind = excluded.kind, data = excluded.data,
           data_version = excluded.data_version, drawing_id = NULL`,
      )
      .run(runId, itemId, sketchId, sketch.pluginId, sketch.kind, sketch.data, sketch.dataVersion);
  }

  pictured({ runId, itemId, sketchId }: SketchPlace, drawingId: string): void {
    this.db
      .prepare(
        `UPDATE answer_sketches SET drawing_id = ?
         WHERE run_id = ? AND item_id = ? AND sketch_id = ?`,
      )
      .run(drawingId, runId, itemId, sketchId);
  }

  /**
   * For answers that were handed in. Their pictures are all that is needed then, so only a sketch that
   * no picture could be made of stays. What they took out of an answer goes.
   */
  handedIn({ id, answers }: Pick<AssessmentRun, 'id' | 'answers'>): void {
    for (const [itemId, sketches] of Object.entries(this.of(id))) {
      const inText = new Set(
        picturesInAnswer(answers[itemId]?.response ?? '').map((p) => p.sketchId),
      );
      for (const [sketchId, { drawingId }] of Object.entries(sketches)) {
        if (drawingId || !inText.has(sketchId)) this.save({ runId: id, itemId, sketchId }, null);
      }
    }
  }
}
