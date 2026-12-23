import type { DatabaseSync } from 'node:sqlite';
import { type PluginJson, PluginJsonSchema } from '@fairuz/contracts';

export interface PluginRow {
  id: string;
  /** What they want. One with other files than they said yes to does not run all the same. */
  isOn: boolean;
  agreedFiles: string | null;
  toldFiles: string | null;
  isOwn: boolean;
  away: string | null;
  ran: string | null;
  backedUpAt: string | null;
  /** Null when this Fairuz can't read it any more. */
  json: PluginJson | null;
}

/** In the settings, but none of them: whether added plugins ran in a window that is still open. */
export const PLUGINS_RUNNING = 'addedPluginsRunning';

const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

export class PluginRows {
  private readonly app: { db: DatabaseSync };

  constructor(app: { db: DatabaseSync }) {
    this.app = app;
  }

  list(): PluginRow[] {
    return this.app.db
      .prepare('SELECT * FROM plugins ORDER BY id')
      .all()
      .map((row) => ({
        id: String(row.id),
        isOn: row.is_on === 1,
        agreedFiles: textOrNull(row.agreed_files),
        toldFiles: textOrNull(row.told_files),
        isOwn: row.is_own === 1,
        away: textOrNull(row.away),
        ran: textOrNull(row.ran),
        backedUpAt: textOrNull(row.backed_up_at),
        json: PluginJsonSchema.safeParse(JSON.parse(String(row.json))).data ?? null,
      }));
  }

  get(id: string): PluginRow | null {
    return this.list().find((row) => row.id === id) ?? null;
  }

  /** Keeps its `plugin.json`. A new one is off. */
  save(json: PluginJson): void {
    this.app.db
      .prepare(
        `INSERT INTO plugins (id, json) VALUES (?1, ?2)
         ON CONFLICT(id) DO UPDATE SET json = ?2 WHERE json <> ?2`,
      )
      .run(json.id, JSON.stringify(json));
  }

  set(id: string, change: Partial<Omit<PluginRow, 'id' | 'json'>>): void {
    const values = {
      is_on: change.isOn === undefined ? undefined : Number(change.isOn),
      agreed_files: change.agreedFiles,
      told_files: change.toldFiles,
      is_own: change.isOwn === undefined ? undefined : Number(change.isOwn),
      away: change.away,
      ran: change.ran,
      backed_up_at: change.backedUpAt,
    };
    for (const [column, value] of Object.entries(values)) {
      if (value === undefined) continue;
      this.app.db.prepare(`UPDATE plugins SET ${column} = ? WHERE id = ?`).run(value, id);
    }
  }

  remove(id: string): void {
    this.app.db.prepare('DELETE FROM plugins WHERE id = ?').run(id);
  }

  wereRunning(): boolean {
    const row = this.app.db
      .prepare('SELECT 1 FROM app_settings WHERE key = ?')
      .get(PLUGINS_RUNNING);
    return row !== undefined;
  }

  setRunning(isRunning: boolean): void {
    this.app.db
      .prepare(
        isRunning
          ? `INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, '1')`
          : 'DELETE FROM app_settings WHERE key = ?',
      )
      .run(PLUGINS_RUNNING);
  }
}
