import { DatabaseSync } from 'node:sqlite';
import type { PluginItem, PluginItemContent } from '@fairuz/contracts';
import { PluginItemStore } from '../../../../server/src/plugin-items/item-store.ts';
import { FIRST_VERSION } from '../../../../server/src/schema/first-version.ts';

/**
 * What the server keeps of items, for tests of the window: its own code on a database of its own.
 * What becomes of the learner's work is decided there and here together, and a second copy of
 * those rules would only show that the copy is right.
 */
export class ServerItems {
  readonly store: PluginItemStore;
  private readonly db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });

  constructor() {
    this.db.exec(FIRST_VERSION);
    // Nothing else of the server is asked for here: no note, project or picture.
    const app = { db: this.db, transaction: <T>(write: () => T) => write() };
    this.store = new PluginItemStore(app as never);
  }

  close(): void {
    this.db.close();
  }

  /** There from the start, or saved somewhere else. */
  set(id: string, data: string): void {
    this.db
      .prepare('UPDATE plugin_items SET data = ?, data_version = 1, markdown = ? WHERE id = ?')
      .run(data, data, id);
  }

  get(id: string): string | undefined {
    return this.store.get(id) ? (this.store.saved(id).data ?? undefined) : undefined;
  }

  add({ id, pluginId, kind, projectId, title }: PluginItem, content?: PluginItemContent): void {
    this.db
      .prepare(
        `INSERT INTO plugin_items (id, plugin_id, kind, project_id, title, data, data_version,
           markdown, data_updated_at, created_at, updated_at, notes)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?9, ?10)`,
      )
      .run(
        id,
        pluginId,
        kind,
        projectId,
        title,
        content?.data ?? null,
        content?.dataVersion ?? null,
        content?.markdown ?? null,
        new Date().toISOString(),
        content?.notes ? JSON.stringify(content.notes) : null,
      );
    if (content?.parts) this.store.renewParts(id, content.parts, new Date().toISOString());
  }

  /** As after a week. */
  forgetVersions(): void {
    this.store.versions.prune(new Date('2099-01-01'));
  }
}
