import type { DatabaseSync } from 'node:sqlite';
import {
  type LaterWork,
  type PluginItem,
  type PluginItemContent,
  PluginItemTopicsSchema,
  type PluginMarginNote,
  PluginMarginNotesSchema,
  type WorkPart,
  WorkPartsSchema,
} from '@fairuz/contracts';

/** A version can be as large as an item, so they are not kept forever. */
const KEPT_DAYS = 7;
/** Of all of them together. The newest one is always kept. */
const KEPT_CHARS = 100_000_000;

export type TutorChange = NonNullable<PluginItem['tutorChange']>;

export const readNotes = (json: string | null): PluginMarginNote[] =>
  json === null ? [] : (PluginMarginNotesSchema.safeParse(JSON.parse(json)).data ?? []);
export const writeNotes = (notes: readonly PluginMarginNote[] | undefined): string | null =>
  notes && notes.length > 0 ? JSON.stringify(notes) : null;

export const readTopics = (json: string | null): string[] =>
  json === null ? [] : (PluginItemTopicsSchema.safeParse(JSON.parse(json)).data ?? []);
export const writeTopics = (topics: readonly string[] | undefined): string | null =>
  topics && topics.length > 0 ? JSON.stringify(topics) : null;

export const readParts = (json: string | null): WorkPart[] =>
  json === null ? [] : (WorkPartsSchema.safeParse(JSON.parse(json)).data ?? []);
export const writeParts = (parts: readonly WorkPart[] | undefined): string | null =>
  parts && parts.length > 0 ? JSON.stringify(parts) : null;

/** What a version is made of, by where it is now. JSON null stands for nothing in `since`. */
const CONTENT = {
  item: '(SELECT data, data_version, markdown, notes, topics, parts FROM plugin_items WHERE id = item_id)',
  other: '(SELECT data, data_version, markdown, notes, topics, parts)',
  since:
    "(SELECT nullif(since, 'null'), since_version, since_markdown, since_notes, since_topics, since_parts)",
};
const SINCE = {
  item: "(SELECT coalesce(data, 'null'), data_version, markdown, notes, topics, parts FROM plugin_items WHERE id = item_id)",
  other: "(SELECT coalesce(data, 'null'), data_version, markdown, notes, topics, parts)",
  unknown: '(SELECT NULL, NULL, NULL, NULL, NULL, NULL)',
};

/** The reply that made something of an item, and when. */
interface OfReply {
  thread_id: string | null;
  turn_id: string | null;
  at: string;
}

/** What is known of the two versions, see `ItemVersions`. The reply is the one that changed it last. */
interface Known extends OfReply {
  has_change: number;
  is_alike: number;
  has_since: number;
}

/** The reply that changes an item. Without a `turnId`, every change is one of its own. */
export interface TutorReply {
  threadId?: string | null;
  turnId?: string | null;
  /** The replies that are still in the chat before this one. */
  earlierTurnIds?: readonly string[];
}

/** The versions next to what is about to be saved: which of them it is. */
interface Compared extends Known {
  is_item: number;
  is_other: number;
  is_since: number;
  /** It says the same as the other version, and what is alike with that does not. */
  reads_as_other: number;
}

/** What the tutor has to hear: its change was taken out, or put back. */
export interface TutorChangeNews {
  itemId: string;
  tutorChange: TutorChange;
}

/**
 * The other version of an item, so that what the tutor changed can be undone: how it was before
 * the last reply that changed it, or, once that is back in the item, the version with the change.
 * There is one for each item. The two trade places, so an undo can be undone as well. There is none
 * while only the reply that made the item has changed it: nobody saw it finished before that.
 *
 * The other version can go at any time: with the next reply that changes the item, because it is
 * old, or because all of them are large. So no work of the learner's may be in it alone, unless they
 * were told so at the click that put it there, or a tool took it out. They are told whenever it is
 * not certain that a trade costs nothing, and that is certain in one case only:
 *
 * - **The two are alike:** they differ by the tutor's change and by nothing else. So it is right after
 *   that change, and after trades from there, until something else is saved.
 * - **The learner went on** from a version that is alike with the other one. That is kept as `since`,
 *   and with it a plugin can keep what they did (`ItemKind.carryOver`).
 * - **Anything else is unknown,** also when it looks harmless. One question too many is better than
 *   work that is gone.
 */
export class ItemVersions {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private known(itemId: string): Known | null {
    const row = this.db
      .prepare(
        `SELECT has_change, is_alike, since IS NOT NULL AS has_since, thread_id, turn_id,
                kept_at AS at
         FROM plugin_item_versions WHERE item_id = ?`,
      )
      .get(itemId) as unknown as Known | undefined;
    return row ?? null;
  }

  /** Where the tutor's change is; null when nothing is kept of before. */
  tutorChange(itemId: string): TutorChange | null {
    const known = this.known(itemId);
    return known && (known.has_change ? 'out' : 'in');
  }

  /**
   * Whether something was made in this reply, or in one that this takes the place of: a reply that is
   * made again starts from an item that has what the first one did to it.
   */
  private isSameReply(
    last: OfReply,
    { threadId = null, turnId = null, earlierTurnIds }: TutorReply,
  ): boolean {
    if (last.turn_id === null || last.thread_id !== threadId) return false;
    if (last.turn_id === turnId) return true;
    if (!threadId || earlierTurnIds?.includes(last.turn_id) !== false) return false;
    // It is gone from the chat. Another reply can have taken its place already.
    const next = this.db
      .prepare(
        `SELECT 1 FROM messages
         WHERE thread_id = ? AND turn_id IS NOT ? AND turn_id IS NOT NULL AND created_at > ?`,
      )
      .get(threadId, turnId, last.at);
    return next === undefined;
  }

  /** The version from before this reply, where the item still has what the reply changed so far. */
  private knownOfReply(itemId: string, reply: TutorReply): Known | null {
    const known = this.known(itemId);
    return known && !known.has_change && this.isSameReply(known, reply) ? known : null;
  }

  /**
   * What the learner did between two changes of one reply, for the version from before it. Null when
   * they did nothing, or it is not known what they went on from.
   */
  workInReply(itemId: string, reply: TutorReply): LaterWork | null {
    return this.knownOfReply(itemId, reply)?.has_since ? this.laterWork(itemId) : null;
  }

  /**
   * Before the tutor changes an item. What is kept is how it was before this reply, whatever number
   * of changes that makes. `before` is that with what the learner did in between, or says that this
   * can't be put there: then the two are not alike any more, so Undo asks first.
   */
  beforeTutor(
    itemId: string,
    reply: TutorReply,
    before: PluginItemContent | 'as_it_was' = 'as_it_was',
  ): void {
    const { threadId = null, turnId = null } = reply;
    const known = this.knownOfReply(itemId, reply);
    if (!known) {
      if (this.isMadeBy(itemId, reply)) {
        this.db
          .prepare('UPDATE plugin_items SET made_turn_id = ? WHERE id = ?')
          .run(turnId, itemId);
        return;
      }
      this.keep(itemId);
    } else if (!known.is_alike) {
      if (before !== 'as_it_was') this.putOther(itemId, before);
      this.set(itemId, { since: 'unknown', isAlike: before !== 'as_it_was' });
    }
    this.db
      .prepare(
        `UPDATE plugin_item_versions SET thread_id = ?, turn_id = ?, kept_at = ?
         WHERE item_id = ?`,
      )
      .run(threadId, turnId, new Date().toISOString(), itemId);
    this.prune();
  }

  /** Before the learner's work is saved. */
  beforeLearner(itemId: string, saved: Partial<PluginItemContent>): void {
    const was = this.compare(itemId, saved);
    if (!was || was.is_item) return;
    if (was.is_other || was.reads_as_other) {
      // A view with an undo of its own took the tutor's change out, or put it back. The other version
      // is in the item now, so what was alike with it takes its place. Not all that is in an item is
      // in its Markdown, such as a line drawn by hand: where only that is the same, what differs
      // counts as work the learner did in what is back now.
      const isKnown = was.is_alike || was.has_since;
      this.set(itemId, {
        other: was.has_since ? 'since' : 'item',
        since: isKnown && !was.is_other ? 'other' : 'unknown',
        isAlike: Boolean(isKnown && was.is_other),
        hasTraded: true,
      });
    } else if (was.is_alike) this.set(itemId, { since: 'item', isAlike: false });
    // They took back all they did since.
    else if (was.is_since) this.set(itemId, { since: 'unknown', isAlike: true });
  }

  /** What is needed to keep what the learner did since. Null when a trade costs none of it. */
  laterWork(itemId: string): LaterWork | null {
    const row = this.db
      .prepare(
        `SELECT i.data, v.since, v.data AS other, i.data_version, v.since_version,
                v.data_version AS other_version
         FROM plugin_item_versions v JOIN plugin_items i ON i.id = v.item_id
         -- What has nothing in it has nothing to lose.
         WHERE v.item_id = ? AND NOT v.is_alike AND i.data IS NOT NULL`,
      )
      .get(itemId) as unknown as
      | (Pick<LaterWork, 'data' | 'since' | 'other'> & {
          data_version: number | null;
          since_version: number | null;
          other_version: number | null;
        })
      | undefined;
    if (!row) return null;
    const { data, since, other, data_version, since_version, other_version } = row;
    return {
      data,
      since,
      other,
      versions: { data: data_version, since: since_version, other: other_version },
    };
  }

  /**
   * Keeps what is in the item and returns the other version, for the item. Null without one. With
   * `carried`, the caller puts it there with what the learner did since, so they are alike again.
   */
  trade(itemId: string, { carried = false } = {}): Partial<PluginItemContent> | null {
    const known = this.known(itemId);
    if (!known) return null;
    const { data, dataVersion, markdown, notes, topics, parts } = this.db
      .prepare(
        `SELECT data, data_version AS dataVersion, markdown, notes, topics, parts
         FROM plugin_item_versions WHERE item_id = ?`,
      )
      .get(itemId) as {
      data: string | null;
      dataVersion: number | null;
      markdown: string | null;
      notes: string | null;
      topics: string | null;
      parts: string | null;
    };
    this.set(itemId, {
      other: 'item',
      since: 'unknown',
      isAlike: (carried ? known.has_since : known.is_alike) === 1,
      hasTraded: true,
    });
    return data === null || dataVersion === null
      ? {}
      : {
          data,
          dataVersion,
          markdown,
          notes: readNotes(notes),
          topics: readTopics(topics),
          parts: readParts(parts),
        };
  }

  /**
   * Before the learner discards what they did, and with it something the tutor changed. What was in
   * the item is the other version then, so all of it can come back. What they go back to can hold work
   * they deleted since, so the two are alike only when they were, and it is the other version itself.
   */
  beforeDiscard(itemId: string, content: Partial<PluginItemContent>): void {
    const was = this.compare(itemId, content);
    if (!was) {
      this.keep(itemId);
      this.set(itemId, { since: 'unknown', isAlike: false, hasTraded: true });
    } else if (was.is_item) return;
    else if (was.is_other || was.reads_as_other || !was.has_change) {
      const isAlike = was.is_other === 1 && was.is_alike === 1;
      this.set(itemId, { other: 'item', since: 'unknown', isAlike, hasTraded: true });
    } else {
      // The tutor's change is out already, and stays there.
      this.set(itemId, { since: 'unknown', isAlike: was.is_since === 1 });
    }
    this.prune();
  }

  private compare(itemId: string, saved: Partial<PluginItemContent>): Compared | null {
    // One without data that is saved as an empty one has nothing new in it.
    const row = this.db
      .prepare(
        `SELECT v.has_change, v.is_alike, v.since IS NOT NULL AS has_since,
                i.data IS ?1 OR (i.data IS NULL AND ?2) AS is_item,
                v.data IS ?1 OR (v.data IS NULL AND ?2) AS is_other,
                coalesce(v.since = coalesce(?1, 'null') OR (v.since = 'null' AND ?2), 0) AS is_since,
                coalesce(v.markdown = ?3 AND
                  iif(v.since IS NULL, i.markdown, v.since_markdown) IS NOT v.markdown, 0)
                  AS reads_as_other
         FROM plugin_item_versions v JOIN plugin_items i ON i.id = v.item_id
         WHERE v.item_id = ?4`,
      )
      .get(saved.data ?? null, saved.isEmpty ? 1 : 0, saved.markdown ?? null, itemId);
    return (row as unknown as Compared | undefined) ?? null;
  }

  /** The one place that changes what is known. The caller changes the item. */
  private set(
    itemId: string,
    {
      other = 'other',
      since,
      isAlike,
      hasTraded = false,
    }: {
      other?: keyof typeof CONTENT;
      since: keyof typeof SINCE;
      isAlike: boolean;
      /** The tutor's change is in the other one of the two from now on. */
      hasTraded?: boolean;
    },
  ): void {
    this.db
      .prepare(
        `UPDATE plugin_item_versions
         SET (data, data_version, markdown, notes, topics, parts) = ${CONTENT[other]},
             (since, since_version, since_markdown, since_notes, since_topics, since_parts) =
               ${SINCE[since]},
             is_alike = ?1, has_change = iif(?2, NOT has_change, has_change),
             kept_at = iif(?2, ?3, kept_at)
         WHERE item_id = ?4`,
      )
      .run(Number(isAlike), Number(hasTraded), new Date().toISOString(), itemId);
    this.measure(itemId);
  }

  /** Whether this reply made the item, and the learner did nothing in it since. */
  private isMadeBy(itemId: string, reply: TutorReply): boolean {
    const made = this.db
      .prepare(
        `SELECT made_thread_id AS thread_id, made_turn_id AS turn_id, created_at AS at
         FROM plugin_items WHERE id = ? AND learner_updated_at IS NULL`,
      )
      .get(itemId) as unknown as OfReply | undefined;
    return made !== undefined && this.isSameReply(made, reply);
  }

  private putOther(
    itemId: string,
    { data, dataVersion, markdown, notes, topics, parts }: PluginItemContent,
  ): void {
    this.db
      .prepare(
        `UPDATE plugin_item_versions SET data = ?, data_version = ?, markdown = ?, notes = ?,
           topics = ?, parts = ?
         WHERE item_id = ?`,
      )
      .run(
        data,
        dataVersion,
        markdown,
        writeNotes(notes),
        writeTopics(topics),
        writeParts(parts),
        itemId,
      );
  }

  /** What is in the item now, before the tutor changes it. */
  private keep(itemId: string): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO plugin_item_versions
           (item_id, has_change, is_alike, kept_at, size, data, data_version, markdown, notes, topics,
            parts)
         SELECT id, 0, 1, ?, 0, data, data_version, markdown, notes, topics, parts
         FROM plugin_items WHERE id = ?`,
      )
      .run(new Date().toISOString(), itemId);
    this.measure(itemId);
  }

  private measure(itemId: string): void {
    this.db
      .prepare(
        `UPDATE plugin_item_versions
         SET size = coalesce(length(data), 0) + coalesce(length(markdown), 0) +
               coalesce(length(since), 0) + coalesce(length(since_markdown), 0)
         WHERE item_id = ?`,
      )
      .run(itemId);
  }

  /** Forgets those that are old, and the oldest when all of them together are large. */
  prune(now = new Date()): void {
    const cutoff = new Date(now.getTime() - KEPT_DAYS * 24 * 60 * 60 * 1000).toISOString();
    this.db
      .prepare(
        `DELETE FROM plugin_item_versions
         WHERE kept_at < ? OR item_id IN (
           SELECT item_id FROM (
             SELECT item_id, sum(size) OVER newest AS total, row_number() OVER newest AS place
             FROM plugin_item_versions
             WINDOW newest AS (ORDER BY kept_at DESC, rowid DESC ROWS UNBOUNDED PRECEDING))
           WHERE total > ? AND place > 1)`,
      )
      .run(cutoff, KEPT_CHARS);
  }

  /**
   * Where a change made in this chat is not where the tutor thinks. It knows what it was told with
   * the messages that are still in the chat, `before` the one that goes out now.
   */
  news(threadId: string, before: readonly string[]): TutorChangeNews[] {
    const rows = this.db
      .prepare(
        `SELECT item_id, has_change, told_out, told_with FROM plugin_item_versions
         WHERE thread_id = ? ORDER BY kept_at`,
      )
      .all(threadId) as Array<{
      item_id: string;
      has_change: number;
      told_out: number;
      told_with: string | null;
    }>;
    return rows.flatMap((row) => {
      const knowsItIsOut = before.includes(row.told_with ?? '') && row.told_out === 1;
      const isOut = row.has_change === 1;
      if (isOut === knowsItIsOut) return [];
      return { itemId: row.item_id, tutorChange: isOut ? 'out' : 'in' };
    });
  }

  /** Kept with the message too, for a session that starts from the messages so far. */
  told(news: readonly TutorChangeNews[], messageId: string): void {
    this.db
      .prepare('UPDATE messages SET tutor_changes_json = ? WHERE id = ?')
      .run(JSON.stringify(news), messageId);
    const tell = this.db.prepare(
      'UPDATE plugin_item_versions SET told_out = ?, told_with = ? WHERE item_id = ?',
    );
    for (const { itemId, tutorChange } of news) {
      tell.run(tutorChange === 'out' ? 1 : 0, messageId, itemId);
    }
  }

  /** What the tutor was told with each message of a chat. */
  toldIn(threadId: string): Map<string, TutorChangeNews[]> {
    const rows = this.db
      .prepare(
        "SELECT id, tutor_changes_json FROM messages WHERE thread_id = ? AND tutor_changes_json != '[]'",
      )
      .all(threadId) as Array<{ id: string; tutor_changes_json: string }>;
    return new Map(
      rows.map((row) => [row.id, JSON.parse(row.tutor_changes_json) as TutorChangeNews[]]),
    );
  }
}
