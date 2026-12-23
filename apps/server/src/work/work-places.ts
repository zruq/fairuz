import type { DatabaseSync } from 'node:sqlite';
import {
  type WorkPlace,
  WorkPlaceSchema,
  type WorkSource,
  WorkStateSchema,
} from '@fairuz/contracts';

/**
 * Where the learner is with what they work on with the tutor. A row goes with what it is a part of.
 * Without its chat it stays: the note and the step are still theirs, and get a new chat.
 */
interface PlaceRow {
  project_id: string;
  item_id: string;
  part_id: string;
  thread_id: string | null;
  state_json: string;
}

function placeOf(row: PlaceRow): WorkPlace {
  const source: WorkSource = { kind: 'plugin_item', id: row.item_id };
  return WorkPlaceSchema.parse({
    ...(JSON.parse(row.state_json) as object),
    source,
    partId: row.part_id,
    projectId: row.project_id,
    threadId: row.thread_id,
  });
}

export class WorkPlaces {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private read(where: string, ...values: string[]): WorkPlace[] {
    const rows = this.db
      .prepare(`SELECT * FROM work_places WHERE ${where} ORDER BY rowid`)
      .all(...values) as unknown as PlaceRow[];
    return rows.map(placeOf);
  }

  /** Those of a project, or of all of them. */
  list(projectId?: string): WorkPlace[] {
    return projectId === undefined ? this.read('TRUE') : this.read('project_id = ?', projectId);
  }

  /** All that was begun of an item. */
  of({ id }: WorkSource): WorkPlace[] {
    return this.read('item_id = ?', id);
  }

  get({ id }: WorkSource, partId: string): WorkPlace | null {
    return this.read('item_id = ? AND part_id = ?', id, partId)[0] ?? null;
  }

  ofChat(threadId: string): WorkPlace | null {
    return this.read('thread_id = ?', threadId)[0] ?? null;
  }

  save(place: WorkPlace): WorkPlace {
    const { source, partId, projectId, threadId } = place;
    this.db
      .prepare(
        `INSERT INTO work_places (project_id, item_id, part_id, thread_id, state_json)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (item_id, part_id) DO UPDATE SET
           thread_id = excluded.thread_id, state_json = excluded.state_json`,
      )
      .run(projectId, source.id, partId, threadId, JSON.stringify(WorkStateSchema.parse(place)));
    return this.get(source, partId)!;
  }
}
