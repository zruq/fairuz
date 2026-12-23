import type { DatabaseSync } from 'node:sqlite';
import { type InkChange, type InkStroke, InkStrokeSchema } from '@fairuz/contracts';

interface StrokeRow {
  id: string;
  page_num: number;
  kind: string;
  color: string;
  size: number;
  felt: number;
  points_json: string;
  created_at: string;
  on_json: string | null;
}

/** The first and the last page that a stroke touches. In running text it can go over several. */
export type InkPages = readonly [first: number, last: number];

/** What the learner drew on the pages of their files, a row for each stroke. */
export class InkStore {
  private readonly db: DatabaseSync;
  private readonly transaction: <T>(write: () => T) => T;

  constructor(db: DatabaseSync, transaction: <T>(write: () => T) => T) {
    this.db = db;
    this.transaction = transaction;
  }

  /** All that is on a file, the first stroke first. */
  list(resourceId: string): InkStroke[] {
    return this.read('resource_id = ?', resourceId);
  }

  /** All that can be seen on a page, also of strokes that began on another. */
  onPage(resourceId: string, pageNum: number): InkStroke[] {
    const touches = 'resource_id = ? AND first_page <= ? AND last_page >= ?';
    return this.read(touches, resourceId, pageNum, pageNum);
  }

  /** On a part of a text: on its lines, and on the pictures in it. */
  inPart(resourceId: string, part: number): InkStroke[] {
    return this.read("resource_id = ? AND json_extract(on_json, '$.part') = ?", resourceId, part);
  }

  /** The pages that have ink to be seen on them. */
  drawnPages(resourceId: string): number[] {
    const rows = this.db
      .prepare('SELECT DISTINCT first_page, last_page FROM ink_strokes WHERE resource_id = ?')
      .all(resourceId) as Array<{ first_page: number; last_page: number }>;
    const pages = new Set<number>();
    for (const { first_page: first, last_page: last } of rows) {
      for (let page = first; page <= last; page++) pages.add(page);
    }
    return [...pages].sort((a, b) => a - b);
  }

  /**
   * Adds and erases, all of it or nothing. The same change can come twice, when the window never
   * heard that the first one was saved.
   */
  change(
    resourceId: string,
    { add, remove }: InkChange,
    pagesOf: (stroke: InkStroke) => InkPages,
  ): void {
    this.transaction(() => {
      const erase = this.db.prepare('DELETE FROM ink_strokes WHERE resource_id = ? AND id = ?');
      for (const id of remove) erase.run(resourceId, id);
      const draw = this.db.prepare(
        `INSERT INTO ink_strokes (
           id, resource_id, page_num, kind, color, size, felt, points_json, created_at,
           on_json, first_page, last_page
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           kind = excluded.kind, size = excluded.size, points_json = excluded.points_json,
           page_num = excluded.page_num, on_json = excluded.on_json,
           first_page = excluded.first_page, last_page = excluded.last_page
           WHERE resource_id = excluded.resource_id`,
      );
      for (const stroke of add) {
        const { id, pageNum, on, kind, color, size, felt, points, createdAt } = stroke;
        const isFelt = felt ? 1 : 0;
        const saved = JSON.stringify(points);
        const place = on && JSON.stringify(on);
        const pages = pagesOf(stroke);
        // prettier-ignore
        draw.run(
          id, resourceId, pageNum, kind, color, size, isFelt, saved, createdAt, place, ...pages,
        );
      }
    });
  }

  private read(where: string, ...values: Array<string | number>): InkStroke[] {
    const rows = this.db
      .prepare(`SELECT * FROM ink_strokes WHERE ${where} ORDER BY created_at, id`)
      .all(...values) as unknown as StrokeRow[];
    // One that is damaged must not keep the others from being shown.
    return rows.flatMap((row) => InkStrokeSchema.safeParse(strokeOf(row)).data ?? []);
  }
}

function strokeOf(row: StrokeRow): unknown {
  let points: unknown = null;
  let on: unknown = null;
  try {
    points = JSON.parse(row.points_json);
    on = row.on_json === null ? null : JSON.parse(row.on_json);
  } catch {
    // It is left out.
    points = null;
  }
  return {
    id: row.id,
    pageNum: row.page_num,
    on,
    kind: row.kind,
    color: row.color,
    size: row.size,
    felt: row.felt === 1,
    points,
    createdAt: row.created_at,
  };
}
