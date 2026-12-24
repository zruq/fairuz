import type {
  Crop,
  MarginNote,
  MarginNoteOnPage,
  PluginItem,
  PluginMarginNote,
  Resource,
  TutorMarkInput,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import type { LibraryService, PlaceToMark } from '../resources/library-service.ts';

interface MarginNotesOptions {
  db: FairuzDatabase;
  library: LibraryService;
  /** The marks in a file are others now. */
  onMarksChanged?: (projectId: string, resourceId: string) => void;
  /** Which notes are on their pages, and of which item, is something else now. */
  onChanged?: (projectId: string) => void;
}

/** A note that an item of the sidebar has now, of a plugin that is on. */
interface Wanted {
  item: PluginItem;
  note: PluginMarginNote & { text: string };
}

/** What is known of where a note stands. */
interface Standing {
  item_id: string;
  note_id: string;
  place: string;
  crop_id: string | null;
  is_lost: number;
  taken_off: number;
}

/**
 * In `is_lost`, for one at the top of a page that was read since: it stays there until it is known
 * whether its place is on the page now.
 */
const LOOK_AGAIN = 2;

/** A mark in a file, with what is said there. */
interface Mark {
  id: string;
  resource_id: string;
  source: string;
  margin_note_json: string | null;
}

/** A place that was found for a note, `spot` being null where there is no such page. */
interface Found {
  wanted: Wanted;
  spot: Parameters<LibraryService['putPlaceOfNotes']>[1] | null;
  text: string;
  isLost: boolean;
}

const keyOf = (itemId: string, noteId: string) => JSON.stringify([itemId, noteId]);
const placeOf = ({ resourceId, pageNum, at }: PluginMarginNote) =>
  JSON.stringify([resourceId, pageNum, at]);

/**
 * The notes that items of plugins have in the margins of files. An item says which it has, and
 * this puts them on the pages: it looks for their places once, and works out from all items what
 * stands at each. So nothing is told what to take off: a note goes when no item has it any more,
 * whether that is by a change, an undo, a deletion or a plugin that was turned off.
 *
 * A mark belongs to its plugin and not to an item, as two items can have a note on the same words.
 * What the learner wrote beside one keeps it there.
 */
export class MarginNotes {
  private readonly db: FairuzDatabase;
  private readonly library: LibraryService;
  private readonly onMarksChanged?: MarginNotesOptions['onMarksChanged'];
  private readonly onChanged?: MarginNotesOptions['onChanged'];
  /** By project. */
  private readonly atWork = new Map<string, Promise<void>>();
  /** Those that will look at everything, and have not begun. */
  private readonly waiting = new Set<string>();
  private isClosed = false;

  constructor({ db, library, onMarksChanged, onChanged }: MarginNotesOptions) {
    this.db = db;
    this.library = library;
    this.onMarksChanged = onMarksChanged;
    this.onChanged = onChanged;
  }

  /** Puts on the pages what belongs there, once what is being done now is saved. Never rejects. */
  look(projectId: string): Promise<void> {
    const before = this.atWork.get(projectId) ?? Promise.resolve();
    // One that has not begun yet sees all of this too.
    if (this.waiting.has(projectId)) return before;
    this.waiting.add(projectId);
    const mine = before.then(async () => {
      this.waiting.delete(projectId);
      if (this.isClosed) return;
      try {
        await this.bringUpToDate(projectId);
      } catch (err) {
        if (!this.isClosed) console.error('[fairuz] notes could not be put on their pages:', err);
      }
    });
    this.atWork.set(projectId, mine);
    void mine.then(() => {
      if (this.atWork.get(projectId) === mine) this.atWork.delete(projectId);
    });
    return mine;
  }

  /** In every project, as when a plugin was turned on or off. */
  async lookEverywhere(): Promise<void> {
    const projects = this.db.db
      .prepare(
        `SELECT project_id AS id FROM plugin_items WHERE notes IS NOT NULL AND project_id IS NOT NULL
         UNION SELECT project_id FROM crops WHERE plugin_id IS NOT NULL`,
      )
      .all() as Array<{ id: string }>;
    await Promise.all(projects.map(({ id }) => this.look(id)));
  }

  /** A page of a scan was read: what was not found there may be there now, or go on there. */
  pageRead(projectId: string, resourceId: string, pageNum: number): void {
    const { changes } = this.db.db
      .prepare(
        `UPDATE margin_notes SET is_lost = ${LOOK_AGAIN} WHERE is_lost AND taken_off = 0
           AND crop_id IN (SELECT id FROM crops WHERE resource_id = ?1 AND page_num IN (?2, ?2 - 1))`,
      )
      .run(resourceId, pageNum);
    if (Number(changes) > 0) void this.look(projectId);
  }

  async close(): Promise<void> {
    this.isClosed = true;
    await Promise.all(this.atWork.values());
  }

  /** The notes that are on their pages now. */
  list(projectId: string): MarginNoteOnPage[] {
    const marks = new Map(
      this.db.listCrops({ projectId, kind: 'marks' }).map((crop) => [crop.id, crop]),
    );
    const notes = this.standing(projectId).filter(({ cropId }) => marks.has(cropId));
    return notes.map(({ wanted: { item, note }, cropId }) => ({
      itemId: item.id,
      noteId: note.id,
      cropId,
      goesWithItem:
        !marks.get(cropId)!.marginNote?.said &&
        notes.every((other) => other.cropId !== cropId || other.wanted.item.id === item.id),
    }));
  }

  /**
   * The learner took these marks off, put them back, or made them their own. A note that they took off
   * stays off, whatever its item says from then on. Putting a mark back is for what they took off last:
   * a note that went before that had another one in its place since.
   */
  marksChanged(crops: readonly Crop[], to: 'removed' | 'mark' | 'highlight'): void {
    const last = '(SELECT max(taken_off) FROM margin_notes WHERE crop_id = ?1)';
    const set = this.db.db.prepare(
      to === 'mark'
        ? `UPDATE margin_notes SET taken_off = 0 WHERE crop_id = ?1 AND taken_off = ${last}`
        : `UPDATE margin_notes SET taken_off = ${last} + 1 WHERE crop_id = ?1 AND taken_off = 0`,
    );
    const projects = new Set<string>();
    for (const { id, projectId } of crops) {
      const { changes } = set.run(id);
      if (Number(changes) > 0) projects.add(projectId);
    }
    for (const projectId of projects) void this.look(projectId);
  }

  private wanted(projectId: string): Wanted[] {
    const files = new Set(this.db.listResources(projectId).map(({ id }) => id));
    return this.db.items.marginNotes(projectId).flatMap(({ item, notes }) =>
      notes.flatMap(({ text, ...note }) =>
        // A plugin can name any file, and one that was deleted.
        text !== null && files.has(note.resourceId) ? [{ item, note: { ...note, text } }] : [],
      ),
    );
  }

  private known(projectId: string): Map<string, Standing> {
    const rows = this.db.db
      .prepare(
        `SELECT n.item_id, n.note_id, n.place, n.crop_id, n.is_lost, n.taken_off
         FROM margin_notes n JOIN plugin_items i ON i.id = n.item_id WHERE i.project_id = ?`,
      )
      .all(projectId) as unknown as Standing[];
    return new Map(rows.map((row) => [keyOf(row.item_id, row.note_id), row]));
  }

  /** Those that have a place and were not taken off, in the order of the items and their notes. */
  private standing(projectId: string): { wanted: Wanted; cropId: string }[] {
    const known = this.known(projectId);
    return this.wanted(projectId).flatMap((wanted) => {
      const row = known.get(keyOf(wanted.item.id, wanted.note.id));
      return row?.crop_id && !row.taken_off && row.place === placeOf(wanted.note)
        ? [{ wanted, cropId: row.crop_id }]
        : [];
    });
  }

  private async bringUpToDate(projectId: string): Promise<void> {
    const known = this.known(projectId);
    const missing = this.wanted(projectId).filter(({ item, note }) => {
      const row = known.get(keyOf(item.id, note.id));
      if (!row) return true;
      if (row.taken_off) return false;
      return (
        row.place !== placeOf(note) ||
        row.is_lost === LOOK_AGAIN ||
        (row.crop_id !== null && !this.db.getCrop(row.crop_id))
      );
    });
    // What is gone is off its page before anything is looked for.
    this.saveAndSettle(projectId, []);
    // Each file by itself: what happens in one while another is looked through finds it saved.
    for (const [resourceId, notes] of Map.groupBy(missing, ({ note }) => note.resourceId)) {
      const file = this.db.getResource(resourceId);
      const found = file ? await this.findPlaces(file, notes) : [];
      if (this.isClosed) return;
      if (found.length > 0) this.saveAndSettle(projectId, found);
    }
  }

  private saveAndSettle(projectId: string, found: readonly Found[]): void {
    const before = this.marks(projectId);
    this.db.transaction(() => {
      this.save(projectId, found);
      this.settle(projectId);
    });
    // Which note a mark is of, before a mark is seen that can be pressed.
    this.onChanged?.(projectId);
    const files = new Set<string>();
    // By what is saved now, whichever step changed it: one that comes back does so in the first.
    for (const [id, { resource_id, source, margin_note_json }] of this.marks(projectId)) {
      const was = before.get(id);
      if (was?.source !== source || was.margin_note_json !== margin_note_json) {
        files.add(resource_id);
      }
    }
    for (const id of files) this.onMarksChanged?.(projectId, id);
  }

  /** Where items of plugins have notes, or had. */
  private marks(projectId: string): Map<string, Mark> {
    const rows = this.db.db
      .prepare(
        `SELECT id, resource_id, source, margin_note_json FROM crops
         WHERE project_id = ? AND plugin_id IS NOT NULL
           AND source IN ('tutor_mark', 'removed_mark', 'asked')`,
      )
      .all(projectId) as unknown as Mark[];
    return new Map(rows.map((row) => [row.id, row]));
  }

  /**
   * A file that is missing or damaged now can be there the next time. So for what needs it, nothing is
   * found and nothing is kept, and it is looked for again.
   */
  private async findPlaces(file: Resource, notes: readonly Wanted[]): Promise<Found[]> {
    const toFind = notes.filter(({ note: { at } }) => at !== null && !('spot' in at));
    const marks = toFind.map(({ note: { at, pageNum } }) => ({ ...at, pageNum }) as TutorMarkInput);
    try {
      // A word can be there many times. Beside the first is better than at the top.
      const places =
        marks.length > 0 ? await this.library.placesToMark(file, marks, { takesFirst: true }) : [];
      const found: Found[] = [];
      // One after the other: the first that needs a file which can't be read ends it for all.
      for (const wanted of notes) {
        found.push(await this.placeFor(file, wanted, places[toFind.indexOf(wanted)]));
      }
      return found;
    } catch {
      return [];
    }
  }

  private async placeFor(
    file: Resource,
    wanted: Wanted,
    place: PlaceToMark | undefined,
  ): Promise<Found> {
    const { at, pageNum } = wanted.note;
    if (at && 'spot' in at) {
      const spot = { pageNum, spot: at.spot };
      if (await this.library.hasSpot(file, spot)) {
        return { wanted, spot, text: at.words, isLost: false };
      }
    }
    if (place && 'spot' in place) {
      return { wanted, spot: place.spot, text: place.text, isLost: false };
    }
    const head = await this.library.headOfPage(file, pageNum);
    return { wanted, spot: head?.spot ?? null, text: head?.text ?? '', isLost: at !== null };
  }

  /** What was found, for notes that are still there: an item can have been changed meanwhile. */
  private save(projectId: string, found: readonly Found[]): void {
    const now = new Map(
      this.wanted(projectId).map((wanted) => [keyOf(wanted.item.id, wanted.note.id), wanted]),
    );
    const put = this.db.db.prepare(
      `INSERT INTO margin_notes (item_id, note_id, place, crop_id, is_lost) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(item_id, note_id) DO UPDATE SET
         place = excluded.place, crop_id = excluded.crop_id, is_lost = excluded.is_lost`,
    );
    const known = this.known(projectId);
    for (const { wanted, spot, text, isLost } of found) {
      const { item, note } = wanted;
      const place = placeOf(note);
      const key = keyOf(item.id, note.id);
      const still = now.get(key);
      const file = this.db.getResource(note.resourceId);
      if (!file || !still || placeOf(still.note) !== place) continue;
      // The learner took it off while it was looked for. Undo goes by the mark that it had then.
      if (known.get(key)?.taken_off) continue;
      const crop = spot && this.library.putPlaceOfNotes(file, spot, text, item.pluginId);
      put.run(item.id, note.id, place, crop?.id ?? null, Number(isLost));
    }
    // What an item does not have any more is not kept, but for what the learner took off.
    const forget = this.db.db.prepare('DELETE FROM margin_notes WHERE item_id = ? AND note_id = ?');
    const shown = new Set(this.db.items.shown(projectId).map(({ id }) => id));
    for (const [key, { item_id, note_id, taken_off }] of known) {
      if (shown.has(item_id) && !taken_off && !now.has(key)) forget.run(item_id, note_id);
    }
  }

  /** Has each mark say what stands there now, and takes off those with nothing. */
  private settle(projectId: string): void {
    const texts = new Map<string, string[]>();
    for (const { wanted, cropId } of this.standing(projectId)) {
      texts.set(cropId, [...new Set([...(texts.get(cropId) ?? []), wanted.note.text])]);
    }
    const change = this.db.db.prepare(
      'UPDATE crops SET source = ?, margin_note_json = ? WHERE id = ?',
    );
    for (const { id, source, margin_note_json } of this.marks(projectId).values()) {
      const before =
        margin_note_json === null ? null : (JSON.parse(margin_note_json) as MarginNote);
      const text = texts.get(id)?.join('\n\n');
      if (text === undefined && (source !== 'tutor_mark' || before?.said)) continue;
      const after = text === undefined ? before : { text, said: before?.said ?? '' };
      const next = text === undefined ? 'removed_mark' : 'tutor_mark';
      if (next === source && after?.text === before?.text) continue;
      change.run(next, after && JSON.stringify(after), id);
    }
  }
}
