import {
  isPartUnderWay,
  isSamePart,
  kindOfStep,
  lineKey,
  manifestOf,
  type NotePage,
  PartWorkSchema,
  type PluginItemType,
  type PluginManifest,
  quizOfPart,
  type ReviewWorkToolInput,
  stepIndexOf,
  stepOfPart,
  type Thread,
  type WorkPart,
  type WorkPlace,
  type WorkPlaceInWindow,
  type WorkRef,
  type WorkState,
  type WorkStep,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import type { FairuzDatabase } from '../db.ts';
import { drawingOf } from '../plugins/plugin-registry.ts';
import { noteForTutor } from '../tools/plugin-item-tools.ts';
import { userError } from '../user-error.ts';
import { ItemParts } from './item-parts.ts';
import { eachOnItsLine } from './note-start.ts';

/** What the tutor is told of a part in the words of what it is a part of. */
export interface PartWords {
  /** What it calls one. */
  called: string;
  /** What this chat works on, and all that says more about it. */
  intro: string;
  /** That it has to say how to go about it, and with what. */
  layOut: string;
  /** Whether it is done, in a word or two. */
  state: string;
  /** Before the names of chats about what belongs together with it. */
  others: string;
}

export interface FoundPart {
  projectId: string;
  part: WorkPart;
  words: PartWords;
  /** What it is a part of names a quiz that is not there any more, and can't take that out itself. */
  isQuizGone?: boolean;
  /** The Skill whose recipe the tutor goes by, and what its own source has to say beside that. */
  skillId: string;
  ownRecipe: string;
}

/** A part, with where the learner is with it. */
export interface PartAtWork extends FoundPart, WorkRef {
  place: WorkPlace | null;
}
/** One that was begun. */
export interface PartInChat extends PartAtWork {
  place: WorkPlace;
}

interface WorkServiceOptions {
  db: FairuzDatabase;
  /** The learner is elsewhere in a part, or the tutor looked at their work. */
  onPlaceSaved?: (place: WorkPlaceInWindow) => void;
  /** A note was made for the learner to work in. */
  onNoteSaved?: (note: NotePage) => void;
  /** Every plugin there is. Without this, ours. */
  plugins?: () => readonly PluginManifest[];
}

/** Whether these are the same step: a part can have others by now, and then the one in place counts. */
const isAt = (a: Pick<WorkPlace, 'at' | 'stepId'>, b: Pick<WorkPlace, 'at' | 'stepId'>): boolean =>
  a.stepId !== null && b.stepId !== null ? a.stepId === b.stepId : a.at === b.at;

/** Every text in what a tool was called with. */
const textsIn = (sent: unknown): string[] => {
  if (typeof sent === 'string') return [sent];
  return typeof sent === 'object' && sent !== null ? Object.values(sent).flatMap(textsIn) : [];
};

/** Named to the tutor with a part; `find_items` finds the others. */
const CHATS_SHOWN = 3;

/**
 * Leads the tutor through what the learner works on, step by step, in a chat of its own:
 * which chat, note and board a part has, which step they are at, and what the tutor thinks of their
 * work. All of it is known without a window.
 */
export class WorkService {
  private readonly db: FairuzDatabase;
  private readonly items: ItemParts;
  private readonly onPlaceSaved?: WorkServiceOptions['onPlaceSaved'];
  private readonly onNoteSaved?: WorkServiceOptions['onNoteSaved'];
  private readonly plugins: () => readonly PluginManifest[];
  /** By chat, the work as the tutor was shown it when its last reply began. */
  private readonly shown = new Map<
    string,
    {
      messageId: string;
      place: WorkPlace;
      step: WorkStep;
      isLaidOut: boolean;
      isAboutStep: boolean;
      /** As it stood before the message was answered for the first time: another answer takes its place. */
      counted: Pick<WorkPlace, 'review' | 'reviews' | 'notRight'>;
    }
  >();

  constructor({ db, onPlaceSaved, onNoteSaved, plugins }: WorkServiceOptions) {
    this.db = db;
    this.onPlaceSaved = onPlaceSaved;
    this.onNoteSaved = onNoteSaved;
    const ours = OUR_PLUGINS.map(manifestOf);
    this.plugins = plugins ?? (() => ours);
    this.items = new ItemParts(db, this.plugins);
  }

  /** What a step that is drawn is done on. Null when it is done on paper. */
  drawing(): PluginItemType | null {
    return drawingOf(this.plugins(), (id) => this.db.isPluginOn(id));
  }

  /** Null once it is gone. Where they were is kept, in case it comes back. */
  find({ source, partId }: WorkRef): PartAtWork | null {
    const found = this.items.find(source.id, partId);
    const place = this.db.work.get(source, partId);
    return found && { ...found, source, partId, place: place && this.asItStands(found, place) };
  }

  /**
   * How their work stands was said of a step that can be gone by now, and is not said of the one in its
   * place.
   */
  private asItStands({ part }: FoundPart, place: WorkPlace): WorkPlace {
    const isThere = stepOfPart(part, place).id === place.stepId;
    return isThere ? place : { ...place, review: null };
  }

  /** The part a chat works on. Null for other chats, and once it is gone: then it is one of those. */
  ofChat({ id }: Pick<Thread, 'id'>): PartInChat | null {
    const saved = this.db.work.ofChat(id);
    const found = saved && this.find(saved);
    return found?.place ? { ...found, place: found.place } : null;
  }

  /** The same, for a reply to `messageId` that begins now. */
  forReply(
    thread: Pick<Thread, 'id'>,
    { messageId, isReplay }: { messageId: string; isReplay: boolean },
  ): PartInChat | null {
    const found = this.ofChat(thread);
    if (!found) return null;
    const { part, place } = found;
    const step = stepOfPart(part, place);
    const last = this.shown.get(thread.id);
    // The message answered last is still about this step when they have not gone on since.
    const isAboutStep =
      !isReplay ||
      (last?.messageId === messageId &&
        last.isAboutStep &&
        last.step.id === step.id &&
        last.place.round === place.round);
    const { isLaidOut } = part;
    const isAnew = isReplay && last?.messageId === messageId && last.place.round === place.round;
    const counted = isAnew ? last.counted : place;
    this.shown.set(thread.id, { messageId, place, step, isLaidOut, isAboutStep, counted });
    return found;
  }

  /** Whether they are done with it, and not at it once more. */
  isOver(ref: WorkRef, projectId: string): boolean {
    const found = this.find(ref);
    if (!found || found.projectId !== projectId) return false;
    return found.part.isDone && !isPartUnderWay(found.part, found.place);
  }

  /** Chats about what belongs together with it that something was said in, the latest first. */
  chatsBeside({ source, partId, part: { group } }: PartAtWork) {
    if (group === null) return [];
    const parts = this.items.list(source.id);
    return this.db.work
      .of(source)
      .flatMap((place) => {
        const part = parts.find(({ id }) => id === place.partId);
        if (!part || part.id === partId || part.group !== group || !place.threadId) return [];
        const chat = this.db.getThread(place.threadId);
        return chat && chat.messageCount > 0 ? [{ chat, part }] : [];
      })
      .toSorted((a, b) => b.chat.updatedAt.localeCompare(a.chat.updatedAt))
      .slice(0, CHATS_SHOWN)
      .map(({ chat, part: { id, title } }) => {
        const state = this.items.find(source.id, id)?.words.state ?? '';
        return { chatId: chat.id, title, state };
      });
  }

  /** What each place is in, where that is there. Those of one item are of one reading of it. */
  private withParts(places: readonly WorkPlace[]): { place: WorkPlace; found: FoundPart | null }[] {
    const finders = new Map<string, (partId: string) => FoundPart | null>();
    return places.map((place) => {
      const { source, partId } = place;
      const find = finders.get(source.id) ?? this.items.finder(source.id);
      finders.set(source.id, find);
      return { place, found: find(partId) };
    });
  }

  private inWindow(place: WorkPlace, found: FoundPart | null): WorkPlaceInWindow {
    return found
      ? { ...this.asItStands(found, place), part: found.part }
      : { ...place, part: null };
  }

  /** All that was begun, in every project. */
  list(): WorkPlaceInWindow[] {
    return this.withParts(this.db.work.list()).map(({ place, found }) =>
      this.inWindow(place, found),
    );
  }

  private save(place: WorkPlace): WorkPlaceInWindow {
    const { source, partId } = place;
    const saved = this.inWindow(this.db.work.save(place), this.items.find(source.id, partId));
    this.onPlaceSaved?.(saved);
    return saved;
  }

  /** The quizzes of what there is to work on in items of plugins, begun or not. */
  quizzesOfItems({ projectId, itemId: only }: { projectId?: string; itemId?: string } = {}): {
    itemId: string;
    partId: string;
    quizId: string;
  }[] {
    const items = only === undefined ? this.db.items.withParts(projectId) : [only];
    return items.flatMap((itemId) => {
      const places = new Map(
        this.db.work.of({ kind: 'plugin_item', id: itemId }).map((place) => [place.partId, place]),
      );
      return this.items.list(itemId).flatMap((part) => {
        const quizId = quizOfPart(part, places.get(part.id) ?? null);
        return quizId === null ? [] : [{ itemId, partId: part.id, quizId }];
      });
    });
  }

  /**
   * Refuses what the tutor names in a call for the quiz of a part and is none, so that it can put that
   * right. One that the call says nothing of was there before, and can have been deleted since: the
   * tutor would hear of something that it did not do, and lose all else that it sent.
   */
  requireQuizzes(projectId: string, parts: readonly WorkPart[], sent: unknown): void {
    const named = new Set(textsIn(sent));
    for (const { quizId } of parts) {
      if (quizId === null || !named.has(quizId)) continue;
      const problem = this.items.whyNoQuiz(projectId, quizId);
      if (problem) throw new Error(problem);
    }
  }

  /** Changes this of a place, and nothing else: what is not said of it now stays as it is saved. */
  private change({ source, partId }: WorkRef, to: Partial<WorkState>): WorkPlaceInWindow {
    return this.save({ ...this.db.work.get(source, partId)!, ...to });
  }

  /** They work on the step there is now, which can be another one than when they went to it. */
  private stepNow({ part, place }: PartInChat): Partial<WorkState> {
    return { at: stepIndexOf(part, place), stepId: stepOfPart(part, place).id };
  }

  /** What can be worked on in an item is something else now: the steps, or that a part is done. */
  itemChanged(itemId: string): void {
    const places = this.db.work.of({ kind: 'plugin_item', id: itemId });
    for (const { place, found } of this.withParts(places)) {
      // Unticked, wherever that was: it is not done once more, it is just not done.
      const isDone = found?.part.isDone;
      const isOver = isDone && !place.again;
      if (place.again && isDone === false) this.change(place, { again: false, doneAt: null });
      else if (isOver && place.doneAt === null) this.change(place, { doneAt: this.now() });
      else if (isDone === false && place.doneAt !== null) this.change(place, { doneAt: null });
      else this.onPlaceSaved?.(this.inWindow(place, found));
    }
  }

  private now(): string {
    return new Date().toISOString();
  }

  /**
   * They were at a part this much longer. Nothing on screen goes by it, so nobody is told. Of a try that
   * is over by now it says nothing any more.
   */
  recordTime({ source, partId, round, seconds }: WorkRef & { round: number; seconds: number }) {
    const place = this.db.work.get(source, partId);
    if (place?.round === round) this.db.work.save({ ...place, seconds: place.seconds + seconds });
  }

  /**
   * Takes the learner to a step: its chat, and the note or board the step is done in. What was deleted
   * meanwhile is made again, or is no longer part of it. The tutor is not needed for any of it.
   */
  open({
    source,
    partId,
    stepId,
    again = false,
  }: WorkRef & {
    /** Where they are when it is left out. */
    stepId?: string;
    /** From the beginning, though it was done. */
    again?: boolean;
  }): { place: WorkPlaceInWindow; thread: Thread } {
    const ref = { source, partId };
    const found = this.find(ref);
    if (!found) {
      throw userError('artifact_not_found', {}, `Nothing to work on: ${partId} in ${source.id}`);
    }
    const { projectId, part, place: last } = found;
    const { steps, title } = part;
    // One that was only ticked off is begun like any other.
    const isAgain = again || (part.isDone && !last);
    // Their first try stays where it is: they do it again on a new page.
    const was = isAgain ? null : last;
    // A done one is looked at as it is: nothing is made for it.
    const isLookedAt = part.isDone && !isAgain && !last?.again;
    const wanted = steps.findIndex(({ id }) => id === stepId);
    // One that is not there any more leaves them where they are.
    const at = wanted >= 0 ? wanted : stepIndexOf(part, was);
    const step = steps[at]!;
    const kept = last?.threadId ? this.db.getThread(last.threadId) : null;
    const thread =
      kept ??
      this.db.createThread({
        projectId,
        scope: 'project',
        title,
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
    const ownQuizId = last?.quizId ?? null;
    const isOwnThere = ownQuizId !== null && !this.items.whyNoQuiz(projectId, ownQuizId);
    const quizId = isOwnThere ? ownQuizId : null;
    // Another one can have been made since, which the item only hears of once it is taken.
    const isQuizGone =
      quizOfPart(part, { quizId }) === null && (found.isQuizGone === true || ownQuizId !== null);
    const isQuiz = (id: string) => steps.some((one) => one.id === id && kindOfStep(one) === 'quiz');
    const newTry = {
      startedAt: this.now(),
      doneAt: null,
      seconds: 0,
      handIns: 0,
      reviews: 0,
      notRight: 0,
    };
    const note = this.db.getNotePage(was?.noteId ?? '');
    const board = this.db.items.get(was?.boardId ?? '');
    const state: WorkState = {
      ...PartWorkSchema.parse(last ?? {}),
      at,
      stepId: step.id,
      noteId: note?.id ?? null,
      boardId: board?.id ?? null,
      quizId,
      countedRunId: isQuizGone ? null : (was?.countedRunId ?? null),
      marks: note && was ? was.marks : [],
      review: was && isAt(was, { at, stepId: step.id }) ? was.review : null,
      // In a new chat it has said nothing yet, and nothing about a quiz it has to make again.
      begun: was && kept ? was.begun.filter((id) => !isQuizGone || !isQuiz(id)) : [],
      finished: was?.finished ?? [],
      ...(was ? {} : newTry),
      ...(isAgain ? { again: part.isDone, round: (last?.round ?? -1) + 1 } : {}),
    };
    const kind = isLookedAt ? null : kindOfStep(step);
    if (kind === 'note' && !note) {
      const startOf = ({ doneIn }: WorkStep) =>
        doneIn && 'note' in doneIn ? doneIn.note.start : '';
      const start = startOf(step) || steps.map(startOf).find(Boolean);
      const markdown = start && eachOnItsLine(start);
      const made = this.db.createNotePage({ projectId, title, markdown });
      this.onNoteSaved?.(made);
      state.noteId = made.id;
    }
    // Without a plugin to draw with it is done on paper. What they drew on before is kept for when
    // its plugin is on again, unless they go on with another one now.
    const canOpen = this.db.items.getShown(projectId, was?.boardId ?? '') !== null;
    const drawing = kind === 'drawing' && !canOpen ? this.drawing() : null;
    if (drawing) state.boardId = this.db.items.create({ ...drawing, projectId, title }).id;
    return {
      place: this.save({ ...state, source, partId, projectId, threadId: thread.id }),
      thread,
    };
  }

  /** A reply is there: the tutor has begun with the step they were at when it was asked for. */
  hasSpoken(thread: Pick<Thread, 'id'>): void {
    const was = this.shown.get(thread.id);
    const now = this.ofChat(thread);
    if (!was || !now || !isSamePart(now.place, was.place)) return;
    const { part, place } = now;
    if (place.round !== was.place.round) return;
    // Where it laid out the steps in this very reply, it has begun with the first of them as well.
    const isNew = !was.isLaidOut && part.isLaidOut && place.at === was.place.at;
    const all = isNew ? [was.step.id, stepOfPart(part, place).id] : [was.step.id];
    const spoken = [...new Set(all)].filter((id) => !place.begun.includes(id));
    if (spoken.length > 0) this.change(place, { begun: [...place.begun, ...spoken] });
  }

  /**
   * The learner said in these items that they are done with them (`finished`), so the step they are at
   * is, where it is done in one of them. They go on from it themselves.
   */
  finishedIn(projectId: string, itemIds: readonly string[]): void {
    if (itemIds.length === 0) return;
    for (const { place, found } of this.withParts(this.db.work.list(projectId))) {
      if (!found || !isPartUnderWay(found.part, place)) continue;
      const { id, doneIn } = stepOfPart(found.part, place);
      const isIt = doneIn && 'itemId' in doneIn && itemIds.includes(doneIn.itemId);
      if (!isIt || place.finished.includes(id)) continue;
      this.change(place, { finished: [...place.finished, id] });
    }
  }

  /**
   * The tutor saved a quiz in a chat: that of the step, when it was asked to make one there. `starting`
   * when that step still waits for one, since this one can't be it. Null where nothing waits for a quiz.
   */
  hasMadeQuiz(thread: Pick<Thread, 'id'>, quizId: string): 'of_step' | 'starting' | null {
    const found = this.ofChat(thread);
    if (!found) return null;
    const { part, place } = found;
    const was = this.shown.get(thread.id);
    const isWaiting = [stepOfPart(part, place), ...(was ? [was.step] : [])].some(
      (step) => kindOfStep(step) === 'quiz' && part.steps.some(({ id }) => id === step.id),
    );
    if (!isWaiting || !isPartUnderWay(part, place) || quizOfPart(part, place)) return null;
    if (this.items.whyNoQuiz(place.projectId, quizId)) return 'starting';
    this.change(place, { quizId });
    return 'of_step';
  }

  /**
   * They are done with a part, which its item says. So they are not at it once more either. Null where
   * they had not begun it.
   */
  finish(ref: WorkRef): WorkPlaceInWindow | null {
    const found = this.find(ref);
    if (!found?.place) return null;
    const { part, place } = found;
    return part.isDone
      ? this.change(ref, { again: false, doneAt: place.doneAt ?? this.now() })
      : this.inWindow(place, found);
  }

  /**
   * The item took in a new sitting of the quiz of a part. Where that is the end of the part and it is
   * done, they are not at it once more either. Null where they had not begun it.
   */
  tookQuiz(ref: WorkRef, runId: string): WorkPlaceInWindow | null {
    const found = this.find(ref);
    if (!found?.place) return null;
    const { steps, isDone } = found.part;
    const quiz = steps.findLastIndex((step) => kindOfStep(step) === 'quiz');
    const isEnd = quiz === -1 || quiz === steps.length - 1;
    const doneAt = found.place.doneAt ?? this.now();
    return this.change(ref, {
      countedRunId: runId,
      ...(isDone && isEnd ? { again: false, doneAt } : {}),
    });
  }

  /** The learner hands in the work of the step they are at. */
  handIn({ threadId }: { threadId: string }): WorkPlaceInWindow {
    const found = this.ofChat({ id: threadId });
    if (!found) throw userError('chat_not_found', {}, `Nothing is worked on in ${threadId}`);
    // Asked for again, as after a reply that failed, it is still the same work.
    const { review, handIns: before } = found.place;
    const handIns = review === 'asked' ? before : before + 1;
    return this.change(found.place, { ...this.stepNow(found), review: 'asked', handIns });
  }

  /** What the tutor thinks of the work of the step they are at, and its marks in their note. */
  review(thread: Pick<Thread, 'id'>, { right, marks }: ReviewWorkToolInput) {
    const found = this.ofChat(thread);
    if (!found) throw new Error('Nothing is worked on in this chat.');
    const { part, place: now } = found;
    const {
      place: was,
      step,
      isAboutStep,
      counted,
    } = this.shown.get(thread.id) ?? {
      place: now,
      step: stepOfPart(part, now),
      isAboutStep: true,
      counted: now,
    };
    // The learner can go on, or begin again, while the tutor is still looking.
    const isSameNote = was.round === now.round && was.noteId === now.noteId;
    const isThere = step.id === stepOfPart(part, now).id;
    const isSameStep = isSameNote && was.boardId === now.boardId && isThere;
    // An answer asked for again can be about work of an earlier step.
    const isAnswer = isSameStep && (isAboutStep || was.review !== null);
    const isOnNote = isSameNote && now.noteId !== null;
    // Without a mark, all is right with the note, if the note is what it looked at.
    const isOfNote = (isAnswer || isAboutStep) && kindOfStep(step) === 'note';
    const hasMarks = isOnNote && (marks.length > 0 || isOfNote);
    if (!isAnswer && !hasMarks) {
      return {
        saved: false,
        note:
          was.round !== now.round
            ? 'They have begun again since: go on with that.'
            : isSameStep
              ? 'This answers an earlier message again, and they have not handed in the step they are at: nothing is set for it.'
              : 'They are at other work since: go on with that.',
      };
    }
    const note = isOnNote ? this.db.getNotePageDetail(now.noteId ?? '') : null;
    // As the tutor reads it, since that is what it copies the lines from.
    const { markdown } = noteForTutor(this.db, note?.notePage.projectId ?? '', note);
    const lines = new Set(markdown.split('\n').map(lineKey));
    const [onLine, missing] = [true, false].map((is) =>
      marks.filter((mark) => lines.has(lineKey(mark.line)) === is),
    ) as [typeof marks, typeof marks];
    // Counted from before this reply, so once for each message, however often that is answered. Without
    // being handed in again it is the same fault.
    const reviews = counted.reviews + 1;
    const notRight = counted.notRight + (right || counted.review === 'open' ? 0 : 1);
    this.change(now, {
      ...(isAnswer
        ? { ...this.stepNow(found), review: right ? 'right' : 'open', reviews, notRight }
        : {}),
      ...(hasMarks ? { marks: onLine } : {}),
    });
    return {
      saved: true,
      marked: onLine.length,
      ...(missing.length > 0
        ? {
            notInTheNote: missing.map((mark) => mark.line),
            note: 'A mark needs one whole line of their note, word for word.',
          }
        : {}),
    };
  }
}
