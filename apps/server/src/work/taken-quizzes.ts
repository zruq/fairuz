import type { DatabaseSync } from 'node:sqlite';
import {
  type Attempt,
  dayOf,
  type QuizScore,
  QuizScoreSchema,
  type TakenQuiz,
  type WorkPlaceInWindow,
  type WorkRef,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import type { WorkService } from './work-service.ts';

/** How a quiz went: its latest sitting with every question, once all of that is marked. */
export interface Sitting {
  runId: string;
  day: string;
  /** Null when it says nothing: some of it could not be marked. */
  score: QuizScore | null;
}

/** Going over the missed questions again is practice, and says little. */
export function latestSitting(db: FairuzDatabase, quizId: string, today: string): Sitting | null {
  const quiz = db.getArtifact(quizId);
  if (quiz?.primitive !== 'assessment') return null;
  const run = db
    .listAssessmentRuns(quizId, 'submitted')
    .find((r) => r.itemIds === null && r.submittedAt);
  if (!run?.submittedAt) return null;
  const attempts = db.listAttempts({ projectId: quiz.projectId, runId: run.id });
  // Answers are saved one by one, and written ones are marked later.
  if (attempts.length < run.items.length) return null;
  if (attempts.some((a) => a.grading?.status === 'pending')) return null;
  const marked = attempts.filter((a) => a.isCorrect !== null);
  // Marking can be tried again, which ends up here again.
  const failed = attempts.some((a) => a.grading?.status === 'failed');
  const saysNothing = failed || marked.length === 0;
  const taken = dayOf(new Date(run.submittedAt));
  return {
    runId: run.id,
    day: taken < today ? taken : today,
    score: saysNothing
      ? null
      : { right: marked.filter((a) => a.isCorrect).length, total: marked.length },
  };
}

interface TakenQuizzesOptions {
  db: FairuzDatabase;
  work: WorkService;
  /** The learner's calendar day. */
  today: () => string;
  /** Some wait for a window, in which the plugins run. */
  onWaiting?: () => void;
}

/**
 * The quizzes of what is worked on in items of plugins. What a quiz makes of an item is for its
 * plugin to say, and that runs in the window only: so a result waits here until one has saved what came
 * of it. Each sitting counts once, whatever the learner does afterwards, such as taking a tick off.
 */
export class TakenQuizzes {
  private readonly db: FairuzDatabase;
  private readonly rows: DatabaseSync;
  private readonly work: WorkService;
  private readonly today: () => string;
  private readonly onWaiting?: () => void;

  constructor({ db, work, today, onWaiting }: TakenQuizzesOptions) {
    this.db = db;
    this.rows = db.db;
    this.work = work;
    this.today = today;
    this.onWaiting = onWaiting;
  }

  private counted(itemId: string, partId: string): Pick<Sitting, 'runId' | 'score'> | null {
    const row = this.rows
      .prepare(
        `SELECT run_id AS runId, score_json AS score FROM counted_quizzes
         WHERE item_id = ? AND part_id = ?`,
      )
      .get(itemId, partId) as { runId: string; score: string } | undefined;
    if (!row) return null;
    return {
      runId: row.runId,
      score: QuizScoreSchema.nullable().parse(JSON.parse(row.score)),
    };
  }

  /** Those that no window has made anything of yet, or whose marks are different by now. */
  waiting(of: { projectId?: string; itemId?: string; quizId?: string } = {}): TakenQuiz[] {
    return this.work.quizzesOfItems(of).flatMap(({ itemId, partId, quizId }) => {
      if (of.quizId !== undefined && of.quizId !== quizId) return [];
      const sitting = latestSitting(this.db, quizId, this.today());
      if (!sitting) return [];
      const counted = this.counted(itemId, partId);
      const before = counted?.runId === sitting.runId ? { score: counted.score } : null;
      const isSame = JSON.stringify(before?.score) === JSON.stringify(sitting.score);
      return before && isSame ? [] : [{ itemId, partId, quizId, ...sitting, before }];
    });
  }

  /** Has a window see to those that wait. */
  look(of: Parameters<TakenQuizzes['waiting']>[0] = {}): void {
    if (this.waiting(of).length > 0) this.onWaiting?.();
  }

  /** Called for every marked answer; it acts once the whole sitting is marked. */
  hasMarked({ projectId, artifactId: quizId }: Pick<Attempt, 'projectId' | 'artifactId'>): void {
    this.look({ projectId, quizId });
  }

  /** An item can have a quiz by now that was taken before. */
  itemChanged(itemId: string): void {
    this.look({ itemId });
  }

  /** A copy of an item has what came of them as well. */
  copied(from: string, to: string): void {
    this.rows
      .prepare(
        `INSERT INTO counted_quizzes (item_id, part_id, run_id, score_json)
         SELECT ?, part_id, run_id, score_json FROM counted_quizzes WHERE item_id = ?`,
      )
      .run(to, from);
  }

  /** What came of these is saved in the item. Gives where the learner is with them, if they began. */
  count(
    itemId: string,
    quizzes: readonly Pick<TakenQuiz, 'partId' | 'runId' | 'score'>[],
  ): WorkPlaceInWindow[] {
    if (!this.db.items.get(itemId)) return [];
    const save = this.rows.prepare(
      `INSERT INTO counted_quizzes (item_id, part_id, run_id, score_json) VALUES (?, ?, ?, ?)
       ON CONFLICT (item_id, part_id)
       DO UPDATE SET run_id = excluded.run_id, score_json = excluded.score_json`,
    );
    return quizzes.flatMap(({ partId, runId, score }) => {
      const isNew = this.counted(itemId, partId)?.runId !== runId;
      save.run(itemId, partId, runId, JSON.stringify(score));
      const place = isNew ? this.work.tookQuiz({ source: sourceOf(itemId), partId }, runId) : null;
      return place ? [place] : [];
    });
  }
}

const sourceOf = (id: string): WorkRef['source'] => ({ kind: 'plugin_item', id });
