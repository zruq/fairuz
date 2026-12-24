import {
  type Artifact,
  dayOf,
  isRecalled,
  type LogMistakeToolInput,
  isByHeart,
  type Mistake,
  MISTAKE_MAX_POINTS,
  MISTAKE_QUIZ_SKILL_ID,
  type MistakePayload,
  MistakePayloadSchema,
  type MistakePoint,
  type MistakeRecall,
  type MistakeToDo,
  type SentMistakePoint,
  type SentMistakeToDo,
  type TutorMarkInput,
  type UpdateMistakeToolInput,
  withSaid,
  withTry,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import type { LibraryService } from '../resources/library-service.ts';
import { whyNot } from '../tools/mark-tools.ts';
import { userError } from '../user-error.ts';
import { summarizeRun } from '../workflows/quiz-results.ts';

/** What the page of a mistake says, if `artifact` is one. Only `MistakeService` makes and changes them. */
export const mistakeOf = (artifact: Artifact | null | undefined): MistakePayload | null =>
  artifact?.primitive === 'mistake' ? artifact.payload : null;

/** A point as the tutor is told of it. */
const pointForTutor = ({ id, said, right, clearedAt, recall }: MistakePoint) => ({
  id,
  ...(said.length > 0 ? { said: said.map(({ words, at }) => ({ words, at })) } : {}),
  right,
  // Whole, as it is sent: an update puts another in its place.
  ...(recall ? { recall } : {}),
  ...(clearedAt ? { clearedAt } : {}),
});

/** A page as the tutor is told of it. */
export const pageForTutor = ({ points, toDo, words }: MistakePayload) => ({
  points: points.map(pointForTutor),
  ...(toDo.length > 0 ? { toDo: toDo.map(toDoForTutor) } : {}),
  ...(words ? { inTheirWords: words } : {}),
});

/** What they can do about it as the tutor sends it, so that it can be sent again. */
function toDoForTutor(thing: MistakeToDo): SentMistakeToDo {
  switch (thing.kind) {
    case 'aid':
      return { what: thing.what, recipe: thing.skillId };
    case 'item':
      return { what: thing.what, itemId: thing.item.id };
    case 'read': {
      const { kind: _kind, ...place } = thing;
      return place;
    }
  }
}

/** Something the tutor sent for the page, and why the learner can't be shown it. */
export interface NotShown {
  what: string;
  why: string;
}

export interface MistakeWithPage {
  mistake: Mistake;
  artifact: Artifact;
}

/** Between two days there can be a few minutes only. */
const A_NIGHT_MS = 6 * 60 * 60 * 1000;

interface MistakeServiceOptions {
  db: FairuzDatabase;
  library: LibraryService;
  /** Whether a study aid can be asked for now. */
  hasAid?: (skillId: string) => boolean;
  onMistakeSaved?: (mistake: Mistake) => void;
  onArtifactSaved?: (artifact: Artifact) => void;
}

/** The mistakes the tutor flags, each with a page to work on. */
export class MistakeService {
  private readonly db: FairuzDatabase;
  private readonly library: LibraryService;
  private readonly hasAid: (skillId: string) => boolean;
  private readonly onMistakeSaved?: (mistake: Mistake) => void;
  private readonly onArtifactSaved?: (artifact: Artifact) => void;

  constructor({
    db,
    library,
    hasAid = () => false,
    onMistakeSaved,
    onArtifactSaved,
  }: MistakeServiceOptions) {
    this.db = db;
    this.library = library;
    this.hasAid = hasAid;
    this.onMistakeSaved = onMistakeSaved;
    this.onArtifactSaved = onArtifactSaved;
  }

  list(projectId: string): Mistake[] {
    const quizzes = Map.groupBy(
      this.db.listQuizzesOfMistakes(projectId),
      ({ mistakeId }) => mistakeId,
    );
    return this.db.listMistakes({ projectId }).map((mistake) => ({
      ...mistake,
      lastQuiz: this.lastOf(projectId, quizzes.get(mistake.id) ?? []),
    }));
  }

  private lastOf(
    projectId: string,
    quizzes: ReadonlyArray<{ artifactId: string }>,
  ): Mistake['lastQuiz'] {
    const taken = quizzes.flatMap(({ artifactId }) => {
      const [run] = this.db.listAssessmentRuns(artifactId, 'submitted');
      const attempts = run ? this.db.listAttempts({ projectId, runId: run.id }) : [];
      const summary = run && summarizeRun(run, attempts);
      return summary ? [{ artifactId, ...summary }] : [];
    });
    const last = taken.toSorted((a, b) => b.submittedAt.localeCompare(a.submittedAt))[0];
    if (!last) return null;
    const { artifactId, correct, total, submittedAt } = last;
    return { artifactId, correct, total, submittedAt };
  }

  /** One with its page, for the learner. */
  get(mistakeId: string): MistakeWithPage & { payload: MistakePayload } {
    const mistake = this.db.getMistake(mistakeId);
    const artifact = mistake && this.db.getArtifact(mistake.artifactId);
    const payload = mistakeOf(artifact);
    if (!mistake || !artifact || !payload) {
      throw userError('mistake_not_found', {}, `Mistake not found: ${mistakeId}`);
    }
    return { mistake, artifact, payload };
  }

  async log(
    { projectId, threadId }: { projectId: string; threadId?: string | null },
    { errorType, topic, points: sent, toDo: sentToDo }: LogMistakeToolInput,
  ): Promise<MistakeWithPage & { notShown: NotShown[] }> {
    const notShown: NotShown[] = [];
    const points = await this.inTheirFiles(projectId, sent, notShown);
    const toDo = await this.toDoInProject(projectId, sentToDo, notShown);
    const contents = { points: withPoints([], points, new Date().toISOString()), toDo };
    const made = this.db.createMistake({ projectId, threadId, errorType, topic, contents });
    this.onArtifactSaved?.(made.artifact);
    this.onMistakeSaved?.(made.mistake);
    return { ...made, notShown };
  }

  /** What the tutor changes on a page, and whether it is over. What the learner did stays. */
  async change(
    projectId: string,
    { mistakeId, resolved, topic, points: sent, toDo: sentToDo }: UpdateMistakeToolInput,
  ): Promise<MistakeWithPage & { notShown: NotShown[] }> {
    const known = this.db.getMistake(mistakeId);
    if (known?.projectId !== projectId) {
      throw new Error(`Mistake not found in project: ${mistakeId}`);
    }
    const notShown: NotShown[] = [];
    const points = sent && (await this.inTheirFiles(projectId, sent, notShown));
    const toDo = sentToDo && (await this.toDoInProject(projectId, sentToDo, notShown));
    /** Something went wrong about it again, or something else did. */
    let cameUp = false;
    if (points || toDo) {
      // Nothing waits from here on: meanwhile the learner can have tried something, or the tutor
      // changed something else.
      this.savePage(mistakeId, (payload) => {
        const before = new Map(payload.points.map((point) => [point.id, point]));
        const after = withPoints(payload.points, points ?? [], new Date().toISOString());
        const saidAgain = new Set(points?.flatMap(({ id, said }) => (id && said ? [id] : [])));
        cameUp = after.some(
          ({ id, clearedAt }) =>
            !clearedAt && (saidAgain.has(id) || before.get(id)?.clearedAt !== null),
        );
        return {
          ...payload,
          points: after,
          ...(toDo && { toDo }),
          // Their words had all of it right, and say nothing about this. They stay to go on from.
          ...(cameUp && payload.check?.isUnderstood && { check: null }),
        };
      });
    }
    if (topic && topic !== known.topic) {
      this.db.renameMistake(known, topic);
      const renamed = this.get(mistakeId);
      this.onArtifactSaved?.(renamed.artifact);
      this.onMistakeSaved?.(renamed.mistake);
    }
    const isOver = resolved ?? (cameUp ? false : undefined);
    if (isOver !== undefined) this.set(mistakeId, isOver, 'tutor');
    return { ...this.withPage(mistakeId), notShown };
  }

  /** Puts one away, or takes it up again. */
  set(mistakeId: string, resolved: boolean, by: 'learner' | 'tutor'): Mistake {
    const { mistake: before, payload } = this.get(mistakeId);
    if (before.resolved === resolved) return before;
    if (!resolved && payload.points.length > 0 && !payload.points.some(isOpen)) {
      // With nothing open on its page there would be nothing to do about it. Their words stay.
      this.savePage(mistakeId, (page) => ({
        ...page,
        points: page.points.map((point) => ({ ...point, clearedAt: null })),
        ...(page.check?.isUnderstood && { check: null }),
      }));
    }
    const mistake = this.db.updateMistake({ mistakeId, resolved }, by)!;
    this.onMistakeSaved?.(mistake);
    return mistake;
  }

  /**
   * What the learner wrote for something to know by heart. Nobody has to be asked whether it is
   * right. They know it once it is right on a later day than they last saw the answer, and when that
   * goes for all there is on the page, the mistake is over.
   */
  recall(
    { mistakeId, pointId, answer }: { mistakeId: string; pointId: string; answer: string },
    now = new Date(),
  ): MistakeWithPage {
    const { mistake, payload } = this.get(mistakeId);
    const point = payload.points.find(({ id }) => id === pointId);
    if (!point || !isByHeart(point)) {
      throw new Error(`Nothing to know by heart: ${pointId} of ${mistakeId}`);
    }
    const isRight = isRecalled(point.recall, answer);
    // The answer was before them when it was flagged, went wrong again or came back, with each try,
    // and in what a quiz about it showed at the end.
    const lastQuiz = this.lastOf(
      mistake.projectId,
      this.db
        .listQuizzesOfMistakes(mistake.projectId)
        .filter((quiz) => quiz.mistakeId === mistakeId),
    );
    const seenAt = [
      point.addedAt,
      point.said.at(-1)?.at ?? 0,
      mistake.updatedAt,
      point.tries.at(-1)?.at ?? 0,
      lastQuiz?.submittedAt ?? 0,
    ];
    const seen = new Date(Math.max(...seenAt.map((at) => +new Date(at))));
    const isLater = dayOf(seen) < dayOf(now) && +now - +seen >= A_NIGHT_MS;
    const at = now.toISOString();
    const isKnown = isRight && isLater;
    const isOver = isKnown && !mistake.resolved;
    const { artifact } = this.savePage(mistakeId, (before) => ({
      ...before,
      points: before.points.map((one) =>
        one.id === pointId
          ? {
              ...withTry(one, { at, answer, isRight, isOver }),
              ...(isKnown && { clearedAt: one.clearedAt ?? at }),
              // They know it no longer.
              ...(!isRight && { clearedAt: null }),
            }
          : one,
      ),
    }));
    // An idea among them is judged by the tutor.
    const { points } = mistakeOf(artifact)!;
    if (isOver && points.every((one) => isByHeart(one) && one.clearedAt)) {
      this.set(mistakeId, true, 'learner');
    }
    if (!isRight) this.set(mistakeId, false, 'learner');
    return this.withPage(mistakeId);
  }

  private withPage(mistakeId: string): MistakeWithPage {
    const { mistake, artifact } = this.get(mistakeId);
    return { mistake, artifact };
  }

  /** Changes a page as it is now: something else can have changed it meanwhile. */
  savePage(
    mistakeId: string,
    change: (payload: MistakePayload) => MistakePayload,
  ): MistakeWithPage {
    const { mistake, artifact, payload } = this.get(mistakeId);
    const next = MistakePayloadSchema.parse(change(payload));
    const saved = this.db.updateArtifact({ artifactId: artifact.id, payload: next })!;
    this.onArtifactSaved?.(saved);
    return { mistake, artifact: saved };
  }

  /** What the tutor sends of points, with the places the learner can be shown. */
  private async inTheirFiles<T extends SentMistakePoint>(
    projectId: string,
    points: readonly T[],
    notShown: NotShown[],
  ): Promise<T[]> {
    const checked: T[] = [];
    for (const point of points) {
      const { recall } = point;
      checked.push(
        recall
          ? { ...point, recall: await this.recallInItsFile(projectId, recall, notShown) }
          : point,
      );
    }
    return checked;
  }

  /** `words` are covered there, so a place that does not have them is left out. */
  private async recallInItsFile(
    projectId: string,
    recall: MistakeRecall,
    notShown: NotShown[],
  ): Promise<MistakeRecall> {
    const { place } = recall;
    if (!place) return { ...recall, place: null };
    const { resourceId, pageNum, words } = place;
    const found = await this.look(
      projectId,
      resourceId,
      { pageNum, firstWords: words },
      `recall.place of “${recall.ask}”`,
      notShown,
    );
    return { ...recall, place: found === 'words' ? place : null };
  }

  /**
   * Leaves out what can't be shown: pages and items that are not there, and words that are not on
   * their page. A mistake is flagged in passing, so it is saved with what is right and the tutor
   * hears the rest.
   */
  private async toDoInProject(
    projectId: string,
    sent: readonly SentMistakeToDo[],
    notShown: NotShown[],
  ): Promise<MistakeToDo[]> {
    const kept: MistakeToDo[] = [];
    for (const { what, recipe, itemId, resourceId, pageNum, firstWords, lastWords } of sent) {
      if (itemId) {
        const artifact = this.db.getArtifact(itemId);
        const item = artifact ?? this.db.items.get(itemId);
        if (item?.projectId === projectId) {
          kept.push({
            kind: 'item',
            what,
            item: { kind: artifact ? 'artifact' : 'plugin_item', id: itemId },
          });
        } else notShown.push({ what, why: 'Its itemId is nothing in this project.' });
        continue;
      }
      if (recipe) {
        if (recipe === MISTAKE_QUIZ_SKILL_ID) {
          notShown.push({ what, why: 'A quiz is on every page of a mistake already.' });
        } else if (this.hasAid(recipe)) kept.push({ kind: 'aid', what, skillId: recipe });
        else notShown.push({ what, why: 'There is no such recipe.' });
        continue;
      }
      if (!resourceId || !pageNum) {
        notShown.push({
          what,
          why: 'It needs a resourceId with a pageNum, a recipe, or an itemId.',
        });
        continue;
      }
      const place = { kind: 'read' as const, what, resourceId, pageNum };
      if (!firstWords) {
        const file = this.fileOf(projectId, resourceId);
        if (file && pageNum <= file.pageCount) kept.push(place);
        else notShown.push({ what, why: 'There is no such page in this project.' });
        continue;
      }
      const mark = { pageNum, firstWords, lastWords };
      const found = await this.look(projectId, resourceId, mark, what, notShown);
      if (found === 'words') kept.push({ ...place, firstWords, lastWords });
      if (found === 'page') kept.push(place);
    }
    return kept;
  }

  private fileOf(projectId: string, resourceId: string) {
    const file = this.db.getResource(resourceId);
    return file?.projectId === projectId ? file : null;
  }

  /** Whether a file has the words where the tutor says. `page`: the page is there and they are not. */
  private async look(
    projectId: string,
    resourceId: string,
    mark: TutorMarkInput,
    what: string,
    notShown: NotShown[],
  ): Promise<'words' | 'page' | null> {
    const file = this.fileOf(projectId, resourceId);
    if (!file) {
      notShown.push({ what, why: 'Its resourceId is not a file of this project.' });
      return null;
    }
    // One that is missing or damaged can't be checked, and may be back tomorrow.
    const [problem] = await this.library.whyNotFound(file, [mark]).catch(() => [null]);
    // The place of something to know by heart may well have it more than once.
    if (!problem || problem.status === 'repeated') return 'words';
    notShown.push({ what, why: whyNot(problem) });
    return problem.status === 'no_page' ? null : 'page';
  }
}

const isOpen = ({ clearedAt }: MistakePoint) => clearedAt === null;

/**
 * The points as the tutor's changes leave them. A new one comes first, and those that were cleared
 * up go to the end then. Else each keeps its place, so that nothing moves under the learner.
 */
export function withPoints(
  before: readonly MistakePoint[],
  sent: readonly SentMistakePoint[],
  at: string,
): MistakePoint[] {
  let points = [...before];
  const added: MistakePoint[] = [];
  for (const { id, said, right, cleared, recall } of sent) {
    if (!id) {
      const last = Math.max(0, ...[...before, ...added].map((one) => Number(one.id.slice(1)) || 0));
      added.push({
        id: `p${last + 1}`,
        said: said ? [{ words: said, at }] : [],
        right: right!,
        addedAt: at,
        clearedAt: cleared ? at : null,
        recall: recall ?? null,
        tries: [],
      });
      continue;
    }
    if (points.every((point) => point.id !== id)) {
      const ids = points.map((point) => point.id).join(', ');
      throw new Error(`There is no point ${id}. Those of this mistake: ${ids}.`);
    }
    points = points.map((point) => {
      if (point.id !== id) return point;
      // Something they say that is wrong opens it again by itself.
      const isCleared = cleared ?? (said ? false : !isOpen(point));
      return {
        ...(said ? withSaid(point, said, at) : point),
        ...(right && { right }),
        ...(recall && { recall }),
        clearedAt: isCleared ? (point.clearedAt ?? at) : null,
      };
    });
  }
  if (before.length + added.length > MISTAKE_MAX_POINTS) {
    throw new Error(
      `A mistake holds ${MISTAKE_MAX_POINTS} points at most. Flag what is about another idea as a mistake of its own.`,
    );
  }
  if (added.length === 0) return points;
  return [...added, ...points.filter(isOpen), ...points.filter((point) => !isOpen(point))];
}
