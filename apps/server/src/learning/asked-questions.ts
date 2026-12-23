import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import {
  asResponse,
  type AskedItem,
  type AssessmentItem,
  AssessmentItemSchema,
  rightChoices,
  takesSeveral,
} from '@fairuz/contracts';
import type { Topics } from './topics.ts';

/** A question of a sitting as it is stored: its id in the quiz, and the wording it is asked in. */
export interface AskedRef {
  itemId: string;
  questionId: string;
}

/** What the learner reads of a question. */
const asRead = (item: AssessmentItem) => [
  item.kind,
  item.prompt,
  item.choices.map(({ id, text }) => [id, text]),
  ...(takesSeveral(item) ? ['several'] : []),
];

export const readsTheSame = (a: AssessmentItem, b: AssessmentItem): boolean =>
  JSON.stringify(asRead(a)) === JSON.stringify(asRead(b));

/** The same for a question asked again in the same words, with the same answer counting as right. */
function questionId(projectId: string, item: AssessmentItem): string {
  const key = asResponse(rightChoices(item)) || item.expectedAnswer;
  const asked = [projectId, ...asRead(item), key ?? null, item.rubric ?? null];
  const hash = createHash('sha256').update(JSON.stringify(asked)).digest('hex');
  return `qst_${hash.slice(0, 24)}`;
}

/**
 * What is known about a question, from two copies of it that ask the same. One of them can say
 * less, such as the copy in another quiz.
 */
function bothOf(known: AssessmentItem, item: AssessmentItem): AssessmentItem {
  // A page alone does not say of which file.
  const saysMore = Boolean(known.citation?.resourceId && !item.citation?.resourceId);
  return {
    ...known,
    ...item,
    choices: item.choices.map((choice, i) => ({ ...known.choices[i], ...choice })),
    hints: item.hints.length > 0 ? item.hints : known.hints,
    citation: saysMore ? known.citation : (item.citation ?? known.citation),
    explanation: item.explanation?.trim() ? item.explanation : known.explanation,
  };
}

/**
 * The questions learners were asked, in the words they were asked in. A quiz can be rewritten
 * or deleted; what an answer was given to never changes. Only what is said about a question can:
 * its explanation, its hints, its page.
 */
export class AskedQuestions {
  private readonly db: DatabaseSync;
  private readonly topics: Topics;

  constructor(db: DatabaseSync, topics: Topics) {
    this.db = db;
    this.topics = topics;
  }

  /** Keeps a question as it is asked now, and returns its id. */
  keep(projectId: string, item: AssessmentItem): string {
    const id = questionId(projectId, item);
    if (this.improve(projectId, item)) return id;
    const page = this.pageOf(projectId, item);
    this.db
      .prepare(
        `INSERT INTO asked_questions
           (id, project_id, item_json, topic_id, resource_id, page_num, first_asked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        JSON.stringify(item),
        item.topic ? this.topics.idOf(projectId, item.topic) : null,
        page?.resourceId ?? null,
        page?.pageNum ?? null,
        new Date().toISOString(),
      );
    return id;
  }

  /**
   * Takes over what a quiz says about a question that was asked before. Its topic stays when it has
   * one: the learner may have sorted it. False when it was never asked.
   */
  improve(projectId: string, item: AssessmentItem): boolean {
    const id = questionId(projectId, item);
    const known = this.db
      .prepare('SELECT item_json, topic_id FROM asked_questions WHERE id = ?')
      .get(id) as { item_json: string; topic_id: string | null } | undefined;
    if (!known) return false;
    const page = this.pageOf(projectId, item);
    this.db
      .prepare(
        `UPDATE asked_questions
         SET item_json = ?, topic_id = ?, resource_id = coalesce(?, resource_id),
             page_num = coalesce(?, page_num)
         WHERE id = ?`,
      )
      .run(
        JSON.stringify(bothOf(AssessmentItemSchema.parse(JSON.parse(known.item_json)), item)),
        known.topic_id ?? (item.topic ? this.topics.idOf(projectId, item.topic) : null),
        page?.resourceId ?? null,
        page?.pageNum ?? null,
        id,
      );
    return true;
  }

  /** A question with the name its topic goes by now. */
  get(id: string): AssessmentItem | null {
    const row = this.db
      .prepare(
        `SELECT q.item_json, n.topic FROM asked_questions q
         LEFT JOIN topic_names n ON n.id = q.topic_id WHERE q.id = ?`,
      )
      .get(id) as { item_json: string; topic: string | null } | undefined;
    if (!row) return null;
    return {
      ...AssessmentItemSchema.parse(JSON.parse(row.item_json)),
      topic: row.topic ?? undefined,
    };
  }

  /** The questions of a sitting, with the ids they have in its quiz. */
  of(asked: readonly AskedRef[]): AskedItem[] {
    return asked.flatMap(({ itemId, questionId: id }) => {
      const item = this.get(id);
      return item ? [{ ...item, id: itemId, questionId: id }] : [];
    });
  }

  /** Lets go of questions that nobody answered and that no sitting has. */
  dropUnanswered(projectId: string): void {
    this.db
      .prepare(
        `DELETE FROM asked_questions WHERE project_id = :project
           AND id NOT IN (SELECT question_id FROM attempts WHERE project_id = :project)
           AND id NOT IN (
             SELECT q.value ->> 'questionId' FROM assessment_runs r, json_each(r.asked_json) q
             WHERE r.project_id = :project)`,
      )
      .run({ project: projectId });
  }

  /** The page a question is about, when its file is in the project. */
  private pageOf(projectId: string, { citation }: AssessmentItem) {
    if (!citation?.resourceId) return null;
    const isHere = this.db
      .prepare('SELECT 1 FROM resources WHERE id = ? AND project_id = ?')
      .get(citation.resourceId, projectId);
    return isHere ? { resourceId: citation.resourceId, pageNum: citation.pageNum } : null;
  }
}
