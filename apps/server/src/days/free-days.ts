import type { DatabaseSync } from 'node:sqlite';

/** A day that the learner keeps free. */
export interface FreeDay {
  day: string;
  /** What it came with. Null once the learner keeps it free themselves, or says so elsewhere. */
  cameWith: string | null;
}

/** The days that the learner keeps free. They are in no plan, and hold for every project. */
export class FreeDays {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** In order. Those that have passed stay: work that made room for one goes by it (`planNow`). */
  list(): FreeDay[] {
    const rows = this.db
      .prepare('SELECT day, came_with FROM free_days ORDER BY day')
      .all() as Array<{ day: string; came_with: string | null }>;
    return rows.map(({ day, came_with: cameWith }) => ({ day, cameWith }));
  }

  /** These are all of them. */
  save(days: readonly FreeDay[]): void {
    this.db.exec('DELETE FROM free_days');
    const add = this.db.prepare('INSERT INTO free_days (day, came_with) VALUES (?, ?)');
    for (const { day, cameWith } of days) add.run(day, cameWith);
  }
}
