import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  collectNoteItemRefsFromJson,
  isItemOf,
  isPluginOn,
  type LaterWork,
  linkedPluginItems,
  nextDefaultTitle,
  OWN_DATA_KIND,
  type PluginItem,
  type PluginItemContent,
  type PluginItemType,
  type PluginMarginNote,
  type ProjectContents,
  type SetTutorChangeInput,
  type WorkPart,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { userError } from '../user-error.ts';
import {
  ItemVersions,
  readNotes,
  readParts,
  readTopics,
  type TutorReply,
  writeNotes,
  writeParts,
  writeTopics,
} from './item-versions.ts';

/** Items in a note that are in none anymore are kept this long, for undo and for a paste. */
const ORPHAN_RETENTION_DAYS = 7;

interface ItemRow {
  id: string;
  plugin_id: string;
  kind: string;
  project_id: string | null;
  title: string;
  in_note: number;
  note_page_id: string | null;
  orphaned_at: string | null;
  data_version: number | null;
  notes: string | null;
  image_drawing_id: string | null;
  image_stale: number;
  created_at: string;
  updated_at: string;
  learner_updated_at: string | null;
  other_has_change: number | null;
  made_in_thread_id: string | null;
}

/** What an item holds, as its plugin made it. */
interface Saved {
  data: string | null;
  dataVersion: number | null;
  markdown: string | null;
  notes?: PluginMarginNote[];
  topics?: string[];
  parts?: WorkPart[];
  imageDrawingId: string | null;
  imageStale: boolean;
}

const NOTHING_SAVED: Saved = {
  data: null,
  dataVersion: null,
  markdown: null,
  imageDrawingId: null,
  imageStale: false,
};

/** Who changes an item. What the tutor does is not the learner's work. */
type By = 'learner' | 'tutor';

export interface ItemPatch {
  title?: string;
  data?: string;
  dataVersion?: number;
  markdown?: string | null;
  notes?: PluginMarginNote[];
  topics?: string[];
  parts?: WorkPart[];
  isEmpty?: boolean;
  imageDrawingId?: string | null;
  basedOnUpdatedAt?: string;
}

/** A note as it is saved: one that the tutor wrote is only Markdown until somebody opens it. */
interface SavedText {
  content_json: string | null;
  markdown: string;
}
const itemsIn = ({ content_json, markdown }: SavedText): string[] =>
  content_json === null
    ? linkedPluginItems(markdown)
    : collectNoteItemRefsFromJson(content_json).map((ref) => ref.itemId);

// Never `data` or `markdown`: a list of items must stay small.
const COLUMNS = `id, plugin_id, kind, project_id, title, in_note, note_page_id, orphaned_at, data_version, notes, image_drawing_id, image_stale, created_at, updated_at, learner_updated_at,
   (SELECT has_change FROM plugin_item_versions WHERE item_id = plugin_items.id) AS other_has_change,
   (SELECT id FROM threads WHERE id = plugin_items.made_thread_id) AS made_in_thread_id`;

const newItemId = () => `pi_${randomUUID().replaceAll('-', '').slice(0, 12)}`;

const toItem = (row: ItemRow): PluginItem => ({
  id: row.id,
  pluginId: row.plugin_id,
  kind: row.kind,
  projectId: row.project_id,
  title: row.title,
  inNote: row.in_note === 1,
  notePageId: row.note_page_id,
  dataVersion: row.data_version,
  signs: readNotes(row.notes).flatMap(({ text, ...sign }) => (text === null ? [sign] : [])),
  imageDrawingId: row.image_drawing_id,
  imageStale: row.image_stale === 1,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  learnerUpdatedAt: row.learner_updated_at,
  tutorChange: row.other_has_change === null ? null : row.other_has_change ? 'out' : 'in',
  madeInThreadId: row.made_in_thread_id,
});

/**
 * What plugins save. The same rules for every kind of item: nothing here looks inside `data`
 * or knows what a plugin is called.
 */
export class PluginItemStore {
  private readonly app: FairuzDatabase;
  /** Items in notes went to another note or to none, or came back. */
  onMoved: ((projectId: string) => void) | null = null;
  /** What items have in the margins of a project's files is something else now. */
  onNotes: ((projectId: string) => void) | null = null;
  /** What can be worked on in an item is something else now. */
  onParts: ((itemId: string) => void) | null = null;

  constructor(app: FairuzDatabase) {
    this.app = app;
  }

  get versions(): ItemVersions {
    return new ItemVersions(this.db);
  }

  private get db(): DatabaseSync {
    return this.app.db;
  }

  /** Oldest first, without those in no note anymore. */
  list(
    projectId: string,
    options: { type?: PluginItemType; inNote?: boolean; includeOrphaned?: boolean } = {},
  ): PluginItem[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM plugin_items
         WHERE project_id = ? ${options.includeOrphaned ? '' : 'AND orphaned_at IS NULL'}
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(projectId) as unknown as ItemRow[];
    return rows
      .map(toItem)
      .filter(
        (item) =>
          (options.inNote === undefined || item.inNote === options.inNote) &&
          (!options.type || isItemOf(item, options.type)),
      );
  }

  /** The items of the sidebar: not those in notes, nor of plugins that are off. */
  shown(projectId: string): PluginItem[] {
    const { plugins } = this.app.getAppSettings();
    return this.list(projectId, { inNote: false }).filter((item) =>
      isPluginOn(plugins, item.pluginId),
    );
  }

  /** Those the learner worked on, dated by that. What the tutor did in one is not their work. */
  shownWorkedOn(projectId: string): PluginItem[] {
    return this.shown(projectId).flatMap((item) =>
      item.learnerUpdatedAt ? { ...item, updatedAt: item.learnerUpdatedAt } : [],
    );
  }

  /** An item of this project, unless its plugin is off. */
  getShown(projectId: string, itemId: string): PluginItem | null {
    const item = this.get(itemId);
    return item?.projectId === projectId && this.app.isPluginOn(item.pluginId) ? item : null;
  }

  get(itemId: string): PluginItem | null {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM plugin_items WHERE id = ?`).get(itemId) as
      | ItemRow
      | undefined;
    return row ? toItem(row) : null;
  }

  /** What was saved with it; both null when there is nothing. */
  saved(itemId: string): { data: string | null; markdown: string | null } {
    const row = this.db
      .prepare('SELECT data, markdown FROM plugin_items WHERE id = ?')
      .get(itemId) as { data: string | null; markdown: string | null } | undefined;
    return { data: row?.data ?? null, markdown: row?.markdown ?? null };
  }

  private savedNotes(itemId: string): { projectId: string | null; notes: string | null } | null {
    const row = this.db
      .prepare('SELECT project_id AS projectId, notes FROM plugin_items WHERE id = ?')
      .get(itemId);
    return (row as { projectId: string | null; notes: string | null } | undefined) ?? null;
  }

  private notesOf(itemId: string): PluginMarginNote[] {
    return readNotes(this.savedNotes(itemId)?.notes ?? null);
  }

  /** What the items of the sidebar have in the margins of its files, the oldest item first. */
  marginNotes(projectId: string): { item: PluginItem; notes: PluginMarginNote[] }[] {
    return this.shown(projectId).flatMap((item) => {
      const notes = this.notesOf(item.id).filter(({ text }) => text !== null);
      return notes.length > 0 ? [{ item, notes }] : [];
    });
  }

  private topicsOf(itemId: string): string[] {
    const row = this.db.prepare('SELECT topics FROM plugin_items WHERE id = ?').get(itemId);
    return readTopics((row as { topics: string | null } | undefined)?.topics ?? null);
  }

  private savedParts(itemId: string): string | null {
    const row = this.db.prepare('SELECT parts FROM plugin_items WHERE id = ?').get(itemId);
    return (row as { parts: string | null } | undefined)?.parts ?? null;
  }

  /** What of it can be worked on with the tutor, as its plugin said when it was saved. */
  partsOf(itemId: string): WorkPart[] {
    return readParts(this.savedParts(itemId));
  }

  /**
   * The same of what is in it already, as its plugin says now. Nobody changed the item, so it is as old
   * as it was, and there is nothing to undo.
   */
  renewParts(itemId: string, now: readonly WorkPart[], basedOnUpdatedAt: string): void {
    const parts = writeParts(now);
    if (parts === this.savedParts(itemId) || this.hasNewerDataThan(basedOnUpdatedAt, itemId))
      return;
    this.db.prepare('UPDATE plugin_items SET parts = ? WHERE id = ?').run(parts, itemId);
    this.onParts?.(itemId);
  }

  /** The ideas that what is in the sidebar is about, each once, those of the last changed first. */
  topicsNamed(projectId: string): string[] {
    const items = this.shown(projectId).toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return [...new Set(items.flatMap(({ id }) => this.topicsOf(id)))];
  }

  isOrphaned(itemId: string): boolean {
    const row = this.db.prepare('SELECT orphaned_at FROM plugin_items WHERE id = ?').get(itemId) as
      | { orphaned_at: string | null }
      | undefined;
    return !!row?.orphaned_at;
  }

  /** The project's item of this kind that changed last, not counting those in notes. */
  latest(projectId: string, type: PluginItemType): PluginItem | null {
    return (
      this.list(projectId, { type, inNote: false })
        .toReversed()
        .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
    );
  }

  /**
   * Those that replies of a chat made, with the reply, also one that is gone. Not those in notes, nor
   * what a plugin keeps for itself.
   */
  madeIn(threadId: string): { item: PluginItem; turnId: string }[] {
    const rows = this.db
      .prepare(
        `SELECT id, made_turn_id AS turnId FROM plugin_items
         WHERE made_thread_id = ? AND made_turn_id IS NOT NULL AND in_note = 0 AND kind <> ?
         ORDER BY rowid`,
      )
      .all(threadId, OWN_DATA_KIND) as { id: string; turnId: string }[];
    return rows.map(({ id, turnId }) => ({ item: this.require(id), turnId }));
  }

  /** The ids of those with something to work on, which those in notes have not. */
  withParts(projectId?: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT id FROM plugin_items
         WHERE parts IS NOT NULL AND in_note = 0 AND project_id IS coalesce(?, project_id)
         ORDER BY rowid`,
      )
      .all(projectId ?? null) as { id: string }[];
    return rows.map(({ id }) => id);
  }

  /** Whether a project has one of a plugin, in the sidebar or in a note. */
  isAnyOf(projectId: string, pluginId: string): boolean {
    const row = this.db
      .prepare('SELECT 1 FROM plugin_items WHERE project_id = ? AND plugin_id = ?')
      .get(projectId, pluginId);
    return row !== undefined;
  }

  /** As the sidebar counts them: not those in notes. */
  counts(projectId: string): ProjectContents['pluginItems'] {
    return this.db
      .prepare(
        `SELECT plugin_id AS pluginId, kind, count(*) AS count FROM plugin_items
         WHERE project_id = ? AND in_note = 0 GROUP BY plugin_id, kind ORDER BY min(rowid)`,
      )
      .all(projectId)
      .map((row) => ({ ...row }) as ProjectContents['pluginItems'][number]);
  }

  private insert(
    item: PluginItemType & {
      id: string;
      projectId: string | null;
      title: string;
      notePageId: string | null;
    },
    saved: Saved,
    /** The reply that makes it, if one does. */
    reply: TutorReply | null = null,
  ): PluginItem {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO plugin_items
           (id, plugin_id, kind, project_id, title, in_note, note_page_id, orphaned_at,
            data, data_version, markdown, notes, topics, parts, data_updated_at, image_drawing_id,
            image_stale, created_at, updated_at, learner_updated_at, made_thread_id, made_turn_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        item.id,
        item.pluginId,
        item.kind,
        item.projectId,
        item.title,
        item.notePageId ? 1 : 0,
        item.notePageId,
        saved.data,
        saved.dataVersion,
        saved.markdown,
        writeNotes(saved.notes),
        writeTopics(saved.topics),
        writeParts(saved.parts),
        now,
        saved.imageDrawingId,
        saved.imageStale ? 1 : 0,
        now,
        now,
        reply ? null : now,
        reply?.threadId ?? null,
        reply?.turnId ?? null,
      );
    if (item.projectId && saved.notes?.length) this.onNotes?.(item.projectId);
    return this.require(item.id);
  }

  private require(itemId: string): PluginItem {
    const item = this.get(itemId);
    if (!item) throw userError('plugin_item_not_found', {}, `Item not found: ${itemId}`);
    return item;
  }

  /** What a copy starts with. The files of pictures are shared, but each project has its own row. */
  private copyOfSaved(source: PluginItem, projectId: string | null): Saved {
    return {
      ...this.saved(source.id),
      dataVersion: source.dataVersion,
      notes: this.notesOf(source.id),
      topics: this.topicsOf(source.id),
      parts: this.partsOf(source.id),
      imageStale: source.imageStale,
      imageDrawingId:
        source.imageDrawingId && projectId
          ? this.drawingInProject(source.imageDrawingId, projectId)
          : null,
    };
  }

  private drawingInProject(drawingId: string, projectId: string): string | null {
    const drawing = this.app.getDrawing(drawingId);
    if (!drawing || drawing.projectId === projectId) return drawing?.id ?? null;
    return this.app.insertDrawing({
      projectId,
      kind: 'ink',
      mimeType: drawing.mimeType,
      imagePath: drawing.imagePath,
      width: drawing.width,
      height: drawing.height,
    }).id;
  }

  private titleFor(
    projectId: string,
    type: PluginItemType,
    { title, numbered }: { title: string; numbered?: boolean },
  ): string {
    if (!numbered) return title;
    const taken = this.list(projectId, { type, inNote: false }).map((item) => item.title);
    return nextDefaultTitle(title, new Set(taken));
  }

  private requireProject(projectId: string): void {
    if (!this.app.getProject(projectId)) {
      throw userError('project_not_found', {}, `Project not found: ${projectId}`);
    }
  }

  /** Makes an item, for the learner unless a `reply` of the tutor's makes it. */
  create(
    input: PluginItemType & {
      projectId: string;
      title: string;
      numbered?: boolean;
      content?: PluginItemContent;
    },
    reply: TutorReply | null = null,
  ): PluginItem {
    this.requireProject(input.projectId);
    const { pluginId, kind, projectId, content } = input;
    const title = this.titleFor(projectId, input, input);
    const item = { id: newItemId(), pluginId, kind, projectId, title, notePageId: null };
    const saved = content ? { ...NOTHING_SAVED, ...content, imageStale: true } : NOTHING_SAVED;
    return this.insert(item, saved, reply);
  }

  /** What a plugin keeps for itself. Null until something is saved. */
  ownData(pluginId: string): PluginItem | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM plugin_items WHERE plugin_id = ? AND kind = ?`)
      .get(pluginId, OWN_DATA_KIND) as ItemRow | undefined;
    return row ? toItem(row) : null;
  }

  saveOwnData(pluginId: string, content: PluginItemContent): PluginItem {
    const own = this.ownData(pluginId);
    return own ? this.update(own.id, content)!.item : this.createOwnData(pluginId, content);
  }

  createOwnData(
    pluginId: string,
    content: PluginItemContent,
    reply: TutorReply | null = null,
  ): PluginItem {
    const type = { pluginId, kind: OWN_DATA_KIND };
    return this.insert(
      { ...type, id: newItemId(), projectId: null, title: OWN_DATA_KIND, notePageId: null },
      // It never has a picture, so there is none to make.
      { ...NOTHING_SAVED, ...content },
      reply,
    );
  }

  /** An item of the tutor's in a note. The caller puts its place in the note. */
  createInNoteByTutor(
    input: PluginItemType & { projectId: string; notePageId: string; title: string },
    { content, reply = {} }: { content: PluginItemContent; reply?: TutorReply },
  ): PluginItem {
    const saved = { ...NOTHING_SAVED, ...content, imageStale: true };
    return this.insert({ ...input, id: newItemId() }, saved, reply);
  }

  /**
   * Saves what the tutor made of an item, after what the learner did last in it. When they did that
   * after an earlier change of the same reply, it has to go into the version from before that reply as
   * well. So this returns what is needed for that, and saves nothing of the tutor's until `before`
   * says what becomes of it.
   */
  changeByTutor(
    itemId: string,
    {
      learner,
      content,
      reply = {},
      before,
    }: {
      learner?: PluginItemContent;
      content: PluginItemContent;
      reply?: TutorReply;
      before?: PluginItemContent | 'as_it_was';
    },
  ): { item: PluginItem } | { later: LaterWork } {
    this.require(itemId);
    return this.app.transaction(() => {
      if (learner) this.saveOfLearner(itemId, learner);
      const later = before ? null : this.versions.workInReply(itemId, reply);
      if (later) return { later };
      this.versions.beforeTutor(itemId, reply, before);
      this.saveData(itemId, content, 'tutor');
      return { item: this.require(itemId) };
    });
  }

  /**
   * Takes out what the tutor changed, or puts it back. Neither is work of the learner's. Unless it is
   * certain that this costs none of theirs, nothing is changed until `later` says what becomes of it,
   * and this returns what is needed to keep it.
   */
  setTutorChange({
    itemId,
    tutorChange,
    later,
  }: SetTutorChangeInput): { item: PluginItem } | { later: LaterWork } {
    this.require(itemId);
    return this.app.transaction(() => {
      if (this.versions.tutorChange(itemId) === tutorChange) return { item: this.require(itemId) };
      const work = this.versions.laterWork(itemId);
      if (work && !later) return { later: work };
      const kept = work && later !== 'goes' ? later : undefined;
      const other = this.versions.trade(itemId, { carried: kept !== undefined });
      if (!other) throw userError('tutor_change_gone', {}, `Nothing is kept of ${itemId}`);
      this.saveData(itemId, kept ?? other, 'tutor');
      return { item: this.require(itemId) };
    });
  }

  /** The learner discards what they did in an item, and with it something the tutor changed. */
  discard(itemId: string, content: PluginItemContent | null): PluginItem {
    this.require(itemId);
    return this.app.transaction(() => {
      this.versions.beforeDiscard(itemId, content ?? { isEmpty: true });
      this.saveData(itemId, content ?? {}, 'learner');
      return this.require(itemId);
    });
  }

  /**
   * The caller proposes the id. One that is there already is returned when it is this note's own, or
   * in no note anymore: it was cut out of one, or removed and brought back. One of another project
   * was pasted from there, and the note gets a copy with an id of its own.
   */
  createInNote(
    input: PluginItemType & {
      id: string;
      projectId: string;
      notePageId: string;
      title: string;
      copyOf?: string;
    },
  ): PluginItem {
    const { id, pluginId, kind, projectId, notePageId, title } = input;
    this.requireProject(projectId);
    if (this.app.getNotePage(notePageId)?.projectId !== projectId) {
      throw userError('note_not_found', {}, `Note page not found in project: ${notePageId}`);
    }
    const existing = this.get(id);
    if (existing && existing.projectId !== projectId && isItemOf(existing, input)) {
      return this.claimInNote({ itemId: id, notePageId, title }).item;
    }
    if (existing) {
      const isSame =
        existing.inNote && existing.projectId === projectId && isItemOf(existing, input);
      if (isSame && this.isOrphaned(id)) this.giveToNote(id, notePageId);
      else if (!isSame || existing.notePageId !== notePageId) {
        throw new Error(`Another item has this ID: ${id}`);
      }
      return this.require(id);
    }
    return this.app.transaction(() => {
      let saved = NOTHING_SAVED;
      if (input.copyOf) {
        const source = this.require(input.copyOf);
        if (!isItemOf(source, input)) throw new Error('An item is copied to one of the same kind');
        saved = this.copyOfSaved(source, projectId);
      }
      return this.insert({ id, pluginId, kind, projectId, title, notePageId }, saved);
    });
  }

  /**
   * Another note page in the project that shows the item, or that the tutor put it in while nobody
   * had it open. Safety net so that an item shown in two notes (e.g. a paste whose copy was never
   * made) is handed over instead of being deleted while still visible somewhere.
   */
  private noteShowing(
    projectId: string | null,
    itemId: string,
    exceptNotePageId: string | null,
  ): string | null {
    const rows = this.db
      .prepare(
        `SELECT id, content_json, markdown FROM note_pages
         WHERE project_id IS ? AND id IS NOT ?
           AND (content_json LIKE ? OR (content_json IS NULL AND markdown LIKE ?))`,
      )
      .all(projectId, exceptNotePageId, `%${itemId}%`, `%${itemId}%`) as unknown as Array<
      { id: string } & SavedText
    >;
    const showing = rows.find((row) => itemsIn(row).includes(itemId));
    return showing?.id ?? this.noteAwaiting(projectId, itemId, exceptNotePageId);
  }

  /** The note page where a block with the item waits to be put in, if any. */
  private noteAwaiting(
    projectId: string | null,
    itemId: string,
    exceptNotePageId: string | null,
  ): string | null {
    const rows = this.db
      .prepare(
        `SELECT note_page_id, markdown FROM note_additions
         WHERE status = 'pending' AND project_id IS ? AND markdown LIKE ? AND note_page_id IS NOT ?`,
      )
      .all(projectId, `%${itemId}%`, exceptNotePageId) as Array<{
      note_page_id: string;
      markdown: string;
    }>;
    return (
      rows.find((row) => linkedPluginItems(row.markdown).includes(itemId))?.note_page_id ?? null
    );
  }

  private noteShows(notePageId: string, itemId: string): boolean {
    const row = this.db
      .prepare('SELECT content_json, markdown FROM note_pages WHERE id = ?')
      .get(notePageId) as SavedText | undefined;
    return row !== undefined && itemsIn(row).includes(itemId);
  }

  private giveToNote(itemId: string, notePageId: string): void {
    this.db
      .prepare('UPDATE plugin_items SET note_page_id = ?, orphaned_at = NULL WHERE id = ?')
      .run(notePageId, itemId);
  }

  private leaveInNone(itemId: string, since = new Date().toISOString()): void {
    this.db.prepare('UPDATE plugin_items SET orphaned_at = ? WHERE id = ?').run(since, itemId);
  }

  /**
   * Makes the item the note's own: moves it when it is in no note, or when the note it was in does
   * not show it anymore. Copies it when that note still does, when it was never in a note, and
   * between projects.
   */
  claimInNote(input: { itemId: string; notePageId: string; title: string }): {
    item: PluginItem;
    cloned: boolean;
  } {
    const note = this.app.getNotePage(input.notePageId);
    if (!note) throw userError('note_not_found', {}, `Note page not found: ${input.notePageId}`);
    const source = this.require(input.itemId);
    const isInProject = source.inNote && source.projectId === note.projectId;

    if (isInProject && source.notePageId === note.id) {
      this.giveToNote(source.id, note.id);
      return { item: this.require(source.id), cloned: false };
    }
    return this.app.transaction(() => {
      if (isInProject && !(source.notePageId && this.noteShows(source.notePageId, source.id))) {
        this.giveToNote(source.id, note.id);
        this.touch(source.id);
        return { item: this.require(source.id), cloned: false };
      }
      const { pluginId, kind } = source;
      const item = this.insert(
        {
          id: newItemId(),
          pluginId,
          kind,
          projectId: note.projectId,
          title: source.inNote ? source.title : input.title,
          notePageId: note.id,
        },
        this.copyOfSaved(source, note.projectId),
      );
      return { item, cloned: true };
    });
  }

  /** Copies any item, usually one in a note, into the sidebar. */
  copy(input: { itemId: string; title: string; numbered?: boolean }): PluginItem {
    const source = this.require(input.itemId);
    const { pluginId, kind, projectId } = source;
    if (!projectId) throw userError('plugin_item_not_found', {}, `In no project: ${source.id}`);
    const title = this.titleFor(projectId, source, input);
    return this.insert(
      { id: newItemId(), pluginId, kind, projectId, title, notePageId: null },
      this.copyOfSaved(source, projectId),
    );
  }

  private touch(itemId: string, now = new Date().toISOString(), by: By = 'learner'): void {
    this.db
      .prepare(
        `UPDATE plugin_items SET updated_at = ?1, learner_updated_at = coalesce(?2, learner_updated_at)
         WHERE id = ?3`,
      )
      .run(now, by === 'learner' ? now : null, itemId);
  }

  private saveOfLearner(itemId: string, saved: Partial<PluginItemContent>): void {
    this.versions.beforeLearner(itemId, saved);
    this.saveData(itemId, saved, 'learner');
  }

  private saveData(itemId: string, saved: Partial<PluginItemContent>, by: By): void {
    const now = new Date().toISOString();
    const before = this.savedNotes(itemId);
    const hadParts = this.savedParts(itemId);
    const notes = writeNotes(saved.notes);
    const parts = writeParts(saved.parts);
    this.db
      .prepare(
        `UPDATE plugin_items
         SET data = ?, data_version = ?, markdown = ?, notes = ?, topics = ?, parts = ?,
             image_stale = 1, data_updated_at = ?
         WHERE id = ?`,
      )
      .run(
        saved.data ?? null,
        saved.dataVersion ?? null,
        saved.markdown ?? null,
        notes,
        writeTopics(saved.topics),
        parts,
        now,
        itemId,
      );
    this.touch(itemId, now, by);
    if (before?.projectId && before.notes !== notes) this.onNotes?.(before.projectId);
    if (hadParts !== parts) this.onParts?.(itemId);
  }

  /** Whether its data was saved after the item looked like this. A new title does not count. */
  private hasNewerDataThan(updatedAt: string, itemId: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM plugin_items WHERE id = ? AND data_updated_at > ?')
      .get(itemId, updatedAt);
  }

  /**
   * Saves what changed. Null when there is no such item. `unusedFiles` are pictures that nothing
   * needs anymore.
   */
  update(itemId: string, patch: ItemPatch): { item: PluginItem; unusedFiles: string[] } | null {
    const current = this.get(itemId);
    if (!current) return null;
    const { title, imageDrawingId } = patch;
    if (imageDrawingId && this.app.getDrawing(imageDrawingId)?.projectId !== current.projectId) {
      throw userError('drawing_not_found', {}, `Drawing not found in project: ${imageDrawingId}`);
    }

    const unusedFile = this.app.transaction(() => {
      let unusedDrawingId: string | null = null;
      if (title !== undefined) {
        this.db.prepare('UPDATE plugin_items SET title = ? WHERE id = ?').run(title, itemId);
      }
      const { data, dataVersion, markdown, notes, topics, parts, isEmpty } = patch;
      if (data !== undefined) {
        const saved = { data, dataVersion, markdown, notes, topics, parts, isEmpty };
        this.saveOfLearner(itemId, saved);
      } else if (title !== undefined) {
        // A picture on its own does not count as a change, or opening an old item would make it the
        // newest one.
        this.touch(itemId);
      }

      const isOutdated =
        patch.data === undefined &&
        patch.basedOnUpdatedAt !== undefined &&
        this.hasNewerDataThan(patch.basedOnUpdatedAt, itemId);
      if (isOutdated) {
        if (imageDrawingId !== current.imageDrawingId) unusedDrawingId = imageDrawingId ?? null;
      } else if (imageDrawingId !== undefined) {
        this.db
          .prepare('UPDATE plugin_items SET image_drawing_id = ?, image_stale = 0 WHERE id = ?')
          .run(imageDrawingId, itemId);
        if (imageDrawingId !== current.imageDrawingId) unusedDrawingId = current.imageDrawingId;
      }
      return unusedDrawingId ? this.app.deleteDrawingIfUnreferenced(unusedDrawingId) : null;
    });
    return { item: this.require(itemId), unusedFiles: unusedFile ? [unusedFile] : [] };
  }

  delete(itemId: string): boolean {
    const before = this.savedNotes(itemId);
    const result = this.db.prepare('DELETE FROM plugin_items WHERE id = ?').run(itemId);
    if (before?.projectId && before.notes) this.onNotes?.(before.projectId);
    return Number(result.changes) > 0;
  }

  /** Of one plugin over all projects, as their sidebars have them. */
  ofPlugin(pluginId: string): PluginItem[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM plugin_items
         WHERE plugin_id = ? AND in_note = 0 AND project_id IS NOT NULL
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(pluginId) as unknown as ItemRow[];
    return rows.map(toItem);
  }

  /** Everywhere, also in notes. */
  countOf(pluginId: string): number {
    const row = this.db
      .prepare('SELECT count(*) AS count FROM plugin_items WHERE plugin_id = ?')
      .get(pluginId);
    return Number(row?.count ?? 0);
  }

  /** The same for each kind, the oldest first. */
  countsOf(pluginId: string): { kind: string; count: number }[] {
    return this.db
      .prepare(
        `SELECT kind, count(*) AS count FROM plugin_items
         WHERE plugin_id = ? GROUP BY kind ORDER BY min(rowid)`,
      )
      .all(pluginId)
      .map((row) => ({ kind: String(row.kind), count: Number(row.count) }));
  }

  /** Their pictures go with the next sweep. */
  deleteAllOf(pluginId: string): void {
    this.db.prepare('DELETE FROM plugin_items WHERE plugin_id = ?').run(pluginId);
  }

  // --- Items in notes ---

  /**
   * Follows what a note shows now, in the same transaction as saving the note. An item the note
   * shows becomes its own, unless another note still shows it (the window makes a copy then). One it
   * does not show anymore goes to a note that does, or is marked as being in none. What still waits
   * to be put in the note counts as shown.
   */
  followNote(notePageId: string): void {
    const note = this.app.getNotePage(notePageId);
    if (!note) return;
    const text = this.db
      .prepare('SELECT content_json, markdown FROM note_pages WHERE id = ?')
      .get(notePageId) as unknown as SavedText;
    const shown = new Set([
      ...itemsIn(text),
      ...this.app
        .listNoteAdditions(notePageId, { status: 'pending' })
        .flatMap((addition) => linkedPluginItems(addition.markdown)),
    ]);
    const own = this.db
      .prepare('SELECT id, orphaned_at FROM plugin_items WHERE note_page_id = ? AND in_note = 1')
      .all(notePageId) as Array<{ id: string; orphaned_at: string | null }>;

    let hasMoved = false;
    for (const { id, orphaned_at } of own) {
      if (shown.has(id) === !orphaned_at) continue;
      hasMoved = true;
      const heir = shown.has(id) ? notePageId : this.noteShowing(note.projectId, id, notePageId);
      if (heir) this.giveToNote(id, heir);
      else this.leaveInNone(id);
    }

    const ownIds = new Set(own.map((item) => item.id));
    for (const id of shown) {
      if (ownIds.has(id)) continue;
      const item = this.get(id);
      if (!item?.inNote || item.projectId !== note.projectId) continue;
      if (item.notePageId && this.noteShows(item.notePageId, id)) continue;
      hasMoved = true;
      this.giveToNote(id, notePageId);
    }
    if (hasMoved) this.onMoved?.(note.projectId);
  }

  /** Before a note is deleted: its items go to notes that still show them, or are left in none. */
  leaveNote(notePageId: string): void {
    const own = this.db
      .prepare('SELECT id, project_id FROM plugin_items WHERE note_page_id = ? AND in_note = 1')
      .all(notePageId) as Array<{ id: string; project_id: string | null }>;
    const now = new Date().toISOString();
    for (const { id, project_id } of own) {
      const heir = this.noteShowing(project_id, id, notePageId);
      if (heir) this.giveToNote(id, heir);
      else {
        this.db
          .prepare(
            `UPDATE plugin_items
             SET orphaned_at = COALESCE(orphaned_at, ?), note_page_id = NULL WHERE id = ?`,
          )
          .run(now, id);
      }
      if (project_id) this.onMoved?.(project_id);
    }
  }

  /**
   * Deletes the items made in a note that have been in none for a week. Where the note went with its
   * highlight nothing says since when: the week starts at the first sweep. Those of the sidebar are
   * never touched.
   */
  sweepOrphans(options: { now?: Date } = {}): number {
    const now = options.now ?? new Date();
    const cutoff = new Date(
      now.getTime() - ORPHAN_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();
    const candidates = this.db
      .prepare(
        `SELECT id, project_id, orphaned_at FROM plugin_items
         WHERE in_note = 1
           AND (orphaned_at < ? OR (note_page_id IS NULL AND orphaned_at IS NULL))`,
      )
      .all(cutoff) as Array<{ id: string; project_id: string | null; orphaned_at: string | null }>;
    return this.app.transaction(() => {
      let deleted = 0;
      for (const { id, project_id, orphaned_at } of candidates) {
        // Never one that a note still shows: that note gets it instead.
        const heir = this.noteShowing(project_id, id, null);
        if (heir) this.giveToNote(id, heir);
        else if (!orphaned_at) this.leaveInNone(id, now.toISOString());
        else if (this.delete(id)) deleted += 1;
      }
      return deleted;
    });
  }
}
