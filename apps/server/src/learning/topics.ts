import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import {
  type MergedTopic,
  type MistakePayload,
  OPTIONAL_MARKS,
  type Topic,
  type TopicRecord,
} from '@fairuz/contracts';

/** Models write any of these, also within one reply: “Euler’s” is “Euler's”, and f′ is f'. */
const APOSTROPHES = /[‘’ʼ′`´]/gu;
/** With as much room on both sides it joins two words; “at -1” and “0-” have a sign. */
const JOINING_DASH = /(?<=[\p{L}\p{N}\p{M}])(?:\p{Pd}+|[\s_]+\p{Pd}+[\s_]+)(?=[\p{L}\p{N}])/gu;
const AT_THE_ENDS = /^[\s"“”«».,:;]+|[\s"“”«».,:;]+$/gu;
/** “ℓ^p” is not “L^p”, but would be folded into it. Kept as a character that nobody types. */
const SCRIPT_L = 'ℓ';
const KEPT_L = '\u{E000}';
/** Strikes a sign through: “P ≠ NP” is not “P = NP”. */
const STRUCK_THROUGH = '\u0338';

/**
 * The same for two spellings of one name. Unlike what search compares, signs count: “C” is not
 * “C++”.
 */
export function topicKey(name: string): string {
  const key = name
    .replaceAll('″', '′′')
    .replace(APOSTROPHES, "'")
    .replaceAll(SCRIPT_L, KEPT_L)
    .normalize('NFKD')
    // Upper case first, so that "ß" equals "SS".
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKD')
    .replace(OPTIONAL_MARKS, (mark) => (mark === STRUCK_THROUGH ? mark : ''))
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    .replaceAll('ى', 'ي')
    .replaceAll('ة', 'ه')
    .replace(JOINING_DASH, ' ')
    .replace(/[\p{Pd}−]/gu, '-')
    .replace(/[\s_]+/gu, ' ')
    .replace(AT_THE_ENDS, '')
    .replace(/^'(.+)'$/u, '$1')
    .replaceAll(KEPT_L, SCRIPT_L);
  return key || name.trim();
}

/** How the answers to the questions on one topic went. */
export interface TopicStanding {
  topic: string;
  answered: number;
  correct: number;
  /** Of those, without a hint, a question to the tutor or a guess, and on how many days. */
  rightAlone: number;
  daysRightAlone: number;
  lastAnsweredAt: string;
}

/**
 * What the questions of a project are about. Models name one idea in several ways, so a row
 * is a name, and `same_as` is the name it was merged into. Questions keep the name they were
 * written with: a merge is one link and changes nothing else, so taking it back is exact, in any
 * order. The view `topic_names` has the topic each name belongs to.
 */
export class Topics {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** The id of a name, or null when nothing goes by it yet. */
  find(projectId: string, name: string): string | null {
    const row = this.db
      .prepare('SELECT id FROM topics WHERE project_id = ? AND key = ?')
      .get(projectId, topicKey(name)) as { id: string } | undefined;
    return row?.id ?? null;
  }

  /** The id of a name, which is new to the project or known in this or another spelling. */
  idOf(projectId: string, name: string): string {
    const known = this.find(projectId, name);
    if (known) return known;
    const id = `top_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    this.db
      .prepare('INSERT INTO topics (id, project_id, name, key, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, projectId, name.trim(), topicKey(name), new Date().toISOString());
    return id;
  }

  /** What a chat is about, beside what it was about before. Whether that is new. */
  addToChat(projectId: string, threadId: string, names: readonly string[]): boolean {
    const add = this.db.prepare(
      'INSERT OR IGNORE INTO thread_topics (thread_id, topic_id) VALUES (?, ?)',
    );
    const added = names.map((name) => add.run(threadId, this.idOf(projectId, name)));
    return added.some(({ changes }) => Number(changes) > 0);
  }

  /** Up to when a chat was read for what it is about, and at how many messages of the learner's. */
  readingOfChat(threadId: string): { readAt: string; count: number } {
    const row = this.db
      .prepare(
        `SELECT coalesce(topics_read_at, '') AS readAt, topics_read_count AS count
         FROM threads WHERE id = ?`,
      )
      .get(threadId) as { readAt: string; count: number } | undefined;
    return row ?? { readAt: '', count: 0 };
  }

  setReadingOfChat(threadId: string, readAt: string, count: number): void {
    this.db
      .prepare('UPDATE threads SET topics_read_at = ?, topics_read_count = ? WHERE id = ?')
      .run(readAt, count, threadId);
  }

  /** A message says something else now: what comes after this moment counts as not read. */
  readAgainFrom(threadId: string, moment: string): void {
    this.db
      .prepare('UPDATE threads SET topics_read_at = min(topics_read_at, ?) WHERE id = ?')
      .run(moment, threadId);
  }

  /** What the topic of a name is called, or null when nothing goes by it yet. */
  mainName(projectId: string, name: string): string | null {
    const id = this.find(projectId, name);
    const row = id && this.db.prepare('SELECT topic FROM topic_names WHERE id = ?').get(id);
    return row ? (row as { topic: string }).topic : null;
  }

  /**
   * The names of those that came up last, in a quiz, a chat or a mistake. `knownTopics` has those of
   * what plugins saved as well.
   */
  usedLately(projectId: string, limit: number): string[] {
    const rows = this.db
      .prepare(
        `SELECT t.name FROM topics t
         WHERE t.project_id = ? AND t.same_as IS NULL
         ORDER BY max(t.created_at,
           coalesce((SELECT max(q.first_asked_at) FROM asked_questions q WHERE q.topic_id = t.id), ''),
           coalesce((SELECT max(c.updated_at) FROM thread_topics about
             JOIN threads c ON c.id = about.thread_id WHERE about.topic_id = t.id), '')) DESC
         LIMIT ?`,
      )
      .all(projectId, limit) as unknown as { name: string }[];
    return rows.map(({ name }) => name);
  }

  /**
   * What the learner did on ideas, in the order they are asked for, and null where that is nothing.
   * What stands under any name of a topic counts for all of them.
   */
  records(projectId: string, names: readonly string[]): (TopicRecord | null)[] {
    const topics = this.list(projectId);
    const topicOf = new Map(
      topics.flatMap((topic) => [topic, ...topic.otherNames].map(({ id }) => [id, topic.id])),
    );
    const byKey = new Map(
      topics.flatMap((topic) =>
        [topic, ...topic.otherNames].map(({ name }) => [topicKey(name), topic]),
      ),
    );
    const wanted = names.map((name) => byKey.get(topicKey(name)));
    if (!wanted.some(Boolean)) return names.map(() => null);
    const byTopic = <Row extends { topicId: string }>(sql: string) =>
      Map.groupBy(this.db.prepare(sql).all(projectId) as unknown as Row[], ({ topicId }) =>
        topicOf.get(topicId),
      );
    // “I don’t know yet” is an answer that is not right. A question that was left blank is none.
    const answers = byTopic<{ topicId: string; isCorrect: number; answeredAt: string }>(
      `SELECT q.topic_id AS topicId, a.is_correct AS isCorrect, a.created_at AS answeredAt
       FROM attempts a JOIN asked_questions q ON q.id = a.question_id
       WHERE a.project_id = ? AND q.topic_id IS NOT NULL AND a.is_correct IS NOT NULL
         AND (a.said_unknown = 1 OR a.response_text <> '' OR a.drawing_id IS NOT NULL)
       ORDER BY a.created_at, a.rowid`,
    );
    const mistakes = byTopic<{
      topicId: string;
      artifactId: string;
      title: string;
      payload: string;
    }>(
      `SELECT m.topic_id AS topicId, m.artifact_id AS artifactId, page.title,
              page.payload_json AS payload
       FROM mistakes m JOIN artifacts page ON page.id = m.artifact_id
       WHERE m.project_id = ? AND m.topic_id IS NOT NULL AND m.resolved = 0
       ORDER BY m.updated_at DESC`,
    );
    const chats = byTopic<{ topicId: string } & TopicRecord['chats'][number]>(
      `SELECT about.topic_id AS topicId, t.id, t.title, t.scope, t.resource_id AS resourceId,
              t.page_num AS pageNum
       FROM thread_topics about JOIN threads t ON t.id = about.thread_id
       WHERE t.project_id = ? ORDER BY t.updated_at DESC, t.rowid DESC`,
    );
    return wanted.map((topic) => {
      if (!topic) return null;
      const [answered, wrong, about] = [answers, mistakes, chats].map(
        (rows) => rows.get(topic.id) ?? [],
      ) as [
        NonNullable<ReturnType<typeof answers.get>>,
        NonNullable<ReturnType<typeof mistakes.get>>,
        NonNullable<ReturnType<typeof chats.get>>,
      ];
      if (answered.length + wrong.length + about.length === 0) return null;
      return {
        name: topic.name,
        answers: answered.map(({ isCorrect, answeredAt }) => ({
          isRight: isCorrect === 1,
          answeredAt,
        })),
        mistakes: wrong.map(({ artifactId, title, payload }) => ({
          artifactId,
          title,
          said: saidLast(payload),
        })),
        // Two names of one topic can both be on a chat.
        chats: [...new Map(about.map(({ topicId: _of, ...chat }) => [chat.id, chat])).values()],
      };
    });
  }

  /** The topics of a project by name, each with its other names. */
  list(projectId: string): Topic[] {
    const names = this.db
      .prepare(
        `SELECT t.id, t.name, t.same_as AS sameAs, n.topic_id AS topicId
         FROM topics t JOIN topic_names n ON n.id = t.id
         WHERE t.project_id = ? ORDER BY t.name COLLATE NOCASE`,
      )
      .all(projectId) as Array<{ id: string; name: string; sameAs: string; topicId: string }>;
    return names
      .filter(({ id, topicId }) => id === topicId)
      .map((topic) => ({
        id: topic.id,
        name: topic.name,
        otherNames: names
          .filter(({ id, topicId }) => topicId === topic.id && id !== topic.id)
          .map(({ id, name, sameAs }) => ({ id, name, sameAs })),
      }));
  }

  /**
   * Makes one topic another name of a second one. It hangs on the name it was given, so that it goes
   * along when that name becomes a topic of its own again. When they are one already, this returns
   * what made them so; null for one name twice.
   */
  merge(projectId: string, topicId: string, intoId: string): MergedTopic | null {
    const topic = this.topicOf(projectId, topicId);
    const into = this.topicOf(projectId, intoId);
    if (topic.id === into.id) {
      if (topicId === intoId) return null;
      const [topicUp, intoUp] = [this.wayUp(topicId), this.wayUp(intoId)];
      // A merge into a name hangs on it. Two that were merged into a third have none between them.
      const link =
        topicUp.find(({ sameAs }) => sameAs === intoId) ??
        intoUp.find(({ sameAs }) => sameAs === topicId) ??
        topicUp[0]!;
      return { topicId: link.id, name: link.name, intoId: link.sameAs!, into: into.name };
    }
    this.db.prepare('UPDATE topics SET same_as = ? WHERE id = ?').run(intoId, topic.id);
    return { topicId: topic.id, name: topic.name, intoId, into: into.name };
  }

  /** Makes a name a topic of its own again, with the names that were merged into it. */
  separate(projectId: string, topicId: string): void {
    this.db
      .prepare('UPDATE topics SET same_as = NULL WHERE id = ? AND project_id = ?')
      .run(topicId, projectId);
  }

  /**
   * How the answers went by topic, the weakest first: by what they got right by themselves, since with
   * help much looks known that is not. “I don’t know yet” counts as not known; a question that
   * was left blank says nothing.
   */
  standing(projectId: string, limit: number): TopicStanding[] {
    return this.db
      .prepare(
        `SELECT n.topic, count(*) AS answered, sum(a.is_correct) AS correct,
                sum(a.alone) AS rightAlone,
                count(DISTINCT CASE WHEN a.alone THEN date(a.created_at, 'localtime') END)
                  AS daysRightAlone,
                max(a.created_at) AS lastAnsweredAt
         FROM (
           SELECT *, is_correct = 1 AND hints_used = 0 AND asked_tutor = 0
             AND confidence IS NOT 'guess' AS alone
           FROM attempts
         ) a
         JOIN asked_questions q ON q.id = a.question_id
         JOIN topic_names n ON n.id = q.topic_id
         WHERE a.project_id = ? AND a.is_correct IS NOT NULL
           AND (a.said_unknown = 1 OR a.response_text <> '' OR a.drawing_id IS NOT NULL)
         GROUP BY n.topic_id
         ORDER BY avg(a.alone), answered DESC, n.topic
         LIMIT ?`,
      )
      .all(projectId, limit) as unknown as TopicStanding[];
  }

  /** A name and those it was merged into, up to the topic. */
  private wayUp(id: string): Array<{ id: string; name: string; sameAs: string | null }> {
    const row = this.db
      .prepare('SELECT id, name, same_as AS sameAs FROM topics WHERE id = ?')
      .get(id) as { id: string; name: string; sameAs: string | null };
    return row.sameAs ? [row, ...this.wayUp(row.sameAs)] : [row];
  }

  private topicOf(projectId: string, id: string): { id: string; name: string } {
    const row = this.db
      .prepare(
        `SELECT n.topic_id AS id, n.topic AS name
         FROM topic_names n JOIN topics t ON t.id = n.id WHERE t.id = ? AND t.project_id = ?`,
      )
      .get(id, projectId) as { id: string; name: string } | undefined;
    if (!row) throw new Error(`Topic not found in project: ${id}`);
    return row;
  }
}

/** What the learner said last of what they still get wrong, from the page of a mistake. */
function saidLast(payloadJson: string): string | null {
  const page = JSON.parse(payloadJson) as Partial<MistakePayload>;
  const said = (page.points ?? [])
    .filter(({ clearedAt }) => !clearedAt)
    .flatMap((point) => point.said ?? [])
    .toSorted((a, b) => a.at.localeCompare(b.at));
  return said.at(-1)?.words ?? null;
}
