import type { DatabaseSync } from 'node:sqlite';
import { type DrawingState, type TutorDrawing, TutorDrawingSchema } from '@fairuz/contracts';

interface DrawingRow {
  id: string;
  resource_id: string;
  page_num: number;
  thread_id: string | null;
  state: string;
  items_json: string;
  papers_json: string;
  created_at: string;
}

interface GoneRow {
  resource_id: string;
  replaces: string | null;
}

/** What the tutor drew on pages, a row for each drawing. */
export class TutorDrawingStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  get(id: string): TutorDrawing | null {
    return this.read('id = ?', id)[0] ?? null;
  }

  /** All of a file, also those that are not to be seen now: a reply can show them again. */
  list(resourceId: string): TutorDrawing[] {
    return this.read('resource_id = ?', resourceId);
  }

  /** Those that stay on a page. */
  keptOn(resourceId: string, pageNum: number): TutorDrawing[] {
    return this.read("resource_id = ? AND page_num = ? AND state = 'kept'", resourceId, pageNum);
  }

  /** The pages with some that stay. */
  keptPages(resourceId: string): number[] {
    const rows = this.db
      .prepare(
        "SELECT DISTINCT page_num FROM tutor_drawings WHERE resource_id = ? AND state = 'kept' ORDER BY page_num",
      )
      .all(resourceId) as Array<{ page_num: number }>;
    return rows.map(({ page_num }) => page_num);
  }

  /** The reply it is of, while it is not the learner's. */
  turnOf(id: string): string | null {
    const row = this.db.prepare('SELECT turn_id FROM tutor_drawings WHERE id = ?').get(id) as
      | { turn_id: string | null }
      | undefined;
    return row?.turn_id ?? null;
  }

  /** Another one takes its place. */
  replace(id: string): void {
    this.db
      .prepare(
        "UPDATE tutor_drawings SET state_before = state, state = 'replaced' WHERE id = ? AND state != 'replaced'",
      )
      .run(id);
  }

  /** The one that stands for a drawing now, after it was drawn anew. */
  newestOf(id: string): string {
    const next = this.db.prepare(
      'SELECT id FROM tutor_drawings WHERE replaces = ? ORDER BY created_at DESC, id LIMIT 1',
    );
    const seen = new Set([id]);
    let newest = id;
    for (;;) {
      const row = next.get(newest) as { id: string } | undefined;
      if (!row || seen.has(row.id)) return newest;
      seen.add(row.id);
      newest = row.id;
    }
  }

  /** It never was, and what it had replaced is there again. Returns the files that changed. */
  undo(id: string): string[] {
    const rows = this.db
      .prepare('DELETE FROM tutor_drawings WHERE id = ? RETURNING resource_id, replaces')
      .all(id) as unknown as GoneRow[];
    return this.restoredFor(rows);
  }

  private restoredFor(gone: readonly GoneRow[]): string[] {
    const restore = this.db.prepare(
      "UPDATE tutor_drawings SET state = state_before WHERE id = ? AND state = 'replaced' RETURNING resource_id",
    );
    const files = new Set(gone.map(({ resource_id }) => resource_id));
    for (const { replaces } of gone) {
      const back = replaces ? (restore.all(replaces) as unknown as GoneRow[]) : [];
      for (const { resource_id } of back) files.add(resource_id);
    }
    return [...files];
  }

  /** One that is there already gets what was drawn in its place. */
  save(drawing: TutorDrawing, turnId: string | null, replaces: string | null): void {
    const { id, resourceId, pageNum, threadId, state, items, papers, createdAt } = drawing;
    this.db
      .prepare(
        `INSERT INTO tutor_drawings (
           id, resource_id, page_num, thread_id, turn_id, state, replaces, items_json, papers_json,
           created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           page_num = excluded.page_num, state = excluded.state, items_json = excluded.items_json,
           papers_json = excluded.papers_json`,
      )
      .run(
        id,
        resourceId,
        pageNum,
        threadId,
        turnId,
        state,
        replaces,
        JSON.stringify(items),
        JSON.stringify(papers),
        createdAt,
      );
  }

  /** Returns those that changed. One that is kept is the learner's now, and not its reply's. */
  change(ids: readonly string[], to: DrawingState): TutorDrawing[] {
    const change = this.db.prepare(
      `UPDATE tutor_drawings SET state = ?${to === 'kept' ? ', turn_id = NULL' : ''}
       WHERE id = ? AND state != ?`,
    );
    return ids.flatMap((id) => {
      const { changes } = change.run(to, id, to);
      return Number(changes) > 0 ? (this.get(id) ?? []) : [];
    });
  }

  /** A chat is deleted. What only pointed at something has nothing left to be shown from. */
  forgetChat(threadId: string): void {
    this.db
      .prepare("DELETE FROM tutor_drawings WHERE thread_id = ? AND state != 'kept'")
      .run(threadId);
  }

  /**
   * Replies are redone or taken back, with what they drew. What that had replaced is there again.
   * Returns the files it was in.
   */
  forgetReplies(threadId: string, turnIds: readonly string[]): string[] {
    const forget = this.db.prepare(
      'DELETE FROM tutor_drawings WHERE thread_id = ? AND turn_id = ? RETURNING resource_id, replaces',
    );
    const rows = turnIds.flatMap((turnId) => forget.all(threadId, turnId) as unknown as GoneRow[]);
    return this.restoredFor(rows);
  }

  private read(where: string, ...values: Array<string | number>): TutorDrawing[] {
    const rows = this.db
      .prepare(`SELECT * FROM tutor_drawings WHERE ${where} ORDER BY created_at, id`)
      .all(...values) as unknown as DrawingRow[];
    // One that is damaged must not keep the others from being shown.
    return rows.flatMap((row) => TutorDrawingSchema.safeParse(drawingOf(row)).data ?? []);
  }
}

function drawingOf(row: DrawingRow): unknown {
  try {
    return {
      id: row.id,
      resourceId: row.resource_id,
      pageNum: row.page_num,
      threadId: row.thread_id,
      state: row.state,
      items: JSON.parse(row.items_json) as unknown,
      papers: JSON.parse(row.papers_json) as unknown,
      createdAt: row.created_at,
    };
  } catch {
    // It is left out.
    return null;
  }
}
