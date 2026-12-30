import {
  compareStarts,
  type Crop,
  type GuidedMove,
  type GuidedPart,
  type GuidedPartInput,
  type GuidedReading,
  type GuideReadingToolInput,
  hasOwnText,
  type PageSpot,
  type PartEnd,
  type Placed,
  placeIn,
  type Resource,
  startOfPlace,
  type Thread,
  type TutorMarkInput,
  type WaitingNote,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import type { LibraryService } from '../resources/library-service.ts';
import { markOf, NEEDS_A_PLACE, whyNot } from '../tools/mark-tools.ts';
import { userError } from '../user-error.ts';

interface GuidedReadingServiceOptions {
  db: FairuzDatabase;
  library: LibraryService;
  onSaved?: (reading: GuidedReading) => void;
  onMarksChanged?: (projectId: string, resourceId: string) => void;
}

/** What the tutor asked for that is not in the file as it wrote it. */
export interface NotFound {
  what: string;
  why: string;
}

/** An end that is only said by how far down the page it is stands on a line this high. */
const LINE_HEIGHT = 0.02;
/** For the reply that a reading begins in. */
const AT_THE_START = { place: placeIn({ at: 0, stage: 'reading' }), hadBegun: false };
/** A passage in the last line of a part still belongs to it. */
const SAME_LINE = 0.01;

/** Something read together with the tutor, part by part: where the learner is, and its notes. */
export class GuidedReadingService {
  private readonly db: FairuzDatabase;
  private readonly library: LibraryService;
  private readonly onSaved?: (reading: GuidedReading) => void;
  private readonly onMarksChanged?: (projectId: string, resourceId: string) => void;
  /** Where the learner was when the last reply was asked for, by chat. */
  private readonly askedAt = new Map<string, { place: string; hadBegun: boolean }>();
  /** The chats they have gone on in since then. */
  private readonly movedOn = new Set<string>();

  constructor({ db, library, onSaved, onMarksChanged }: GuidedReadingServiceOptions) {
    this.db = db;
    this.library = library;
    this.onSaved = onSaved;
    this.onMarksChanged = onMarksChanged;
  }

  list(projectId: string): GuidedReading[] {
    return this.db.listGuidedReadings(projectId);
  }

  ofChat({ id }: Pick<Thread, 'id'>): GuidedReading | null {
    return this.db.getGuidedReading(id);
  }

  /** The same, for a reply that begins now. */
  forReply(thread: Pick<Thread, 'id'>): GuidedReading | null {
    this.movedOn.delete(thread.id);
    const reading = this.ofChat(thread);
    if (reading) {
      const place = placeIn(reading);
      this.askedAt.set(thread.id, { place, hadBegun: reading.spoken.includes(place) });
    } else this.askedAt.delete(thread.id);
    return reading;
  }

  /**
   * Whether the learner has gone on since a reply was last asked for. Until then, a question that
   * got none waits for them to try it again.
   */
  hasMovedOn({ id }: Pick<Thread, 'id'>): boolean {
    return this.movedOn.has(id);
  }

  /** A reply is there: the tutor has spoken at the place they were at when it was asked for. */
  hasSpoken(
    thread: Pick<Thread, 'id'>,
    { replyId, toWords }: { replyId: string; toWords: boolean },
  ): void {
    const reading = this.ofChat(thread);
    if (!reading) return;
    const { place, hadBegun } = this.askedAt.get(thread.id) ?? AT_THE_START;
    // Only something said after the question was asked can be an answer to it.
    const isAnswer = toWords && hadBegun && reading.stage === 'asked' && placeIn(reading) === place;
    // What closes it is the first reply at the end, or the one in place of it when it is gone: it
    // was made again, or the chat was taken up again from before it.
    const isClosing =
      place === 'end' &&
      reading.stage === 'done' &&
      (!reading.spoken.includes(place) ||
        !this.db.listMessages(thread.id).some(({ id }) => id === reading.closedIn));
    if (reading.spoken.includes(place) && !isAnswer && !isClosing) return;
    this.save({
      ...reading,
      spoken: [...new Set([...reading.spoken, place])],
      stage: isAnswer ? 'answered' : reading.stage,
      closedIn: isClosing ? replyId : reading.closedIn,
    });
  }

  /** Begins a reading in a chat, or changes the one it has. */
  async guide(
    {
      projectId,
      threadId,
      messageId,
    }: {
      projectId: string;
      threadId: string;
      /** The learner's message that is being answered. */
      messageId?: string;
    },
    input: GuideReadingToolInput,
  ): Promise<{
    reading: GuidedReading;
    /** It begins, or goes on with parts that are new: their pages are to be opened. */
    begins: boolean;
    notFound: NotFound[];
  }> {
    const before = this.db.getGuidedReading(threadId);
    // Without parts it says nothing, and without a reading there is none to go on from.
    const isNew = input.parts.length > 0 && (!input.fromPart || !before);
    if (!before && !isNew) {
      throw new Error(
        'Nothing is read together in this chat yet: begin with resourceId, title and parts.',
      );
    }
    const file = this.fileOf(projectId, input.resourceId ?? (isNew ? null : before?.resourceId));
    if (!isNew && before && file.id !== before.resourceId) {
      throw new Error('This chat reads another file: begin a new reading with title and parts.');
    }
    if (isNew && !input.title) throw new Error('A new reading needs a title: what is read.');
    for (const { title, toPage } of input.parts) {
      if (toPage > file.pageCount) {
        throw new Error(
          `${JSON.stringify(title)} ends on page ${toPage}, and the file has ${file.pageCount}.`,
        );
      }
    }

    const notFound: NotFound[] = [];
    const parts = await this.partsOf(file, input.parts, notFound);
    const ends = await this.endsOf(
      file,
      input.ends.map((end) => ({
        ...end,
        page: (before && !isNew ? before.parts : parts)[end.part - 1]?.to,
      })),
      (i) => `the end of part ${input.ends[i]!.part}`,
      notFound,
    );
    const notes = await this.notesOf(file, input.notes, notFound);

    // The learner can have gone on meanwhile.
    if (!this.db.getThread(threadId)) throw new Error('This chat was deleted.');
    const now = this.db.getGuidedReading(threadId);
    let reading: GuidedReading;
    let goesOn = false;
    /** What was said at its pages in this reply already. */
    let comments: Crop[] = [];
    if (isNew) {
      reading = {
        threadId,
        projectId,
        resourceId: file.id,
        title: input.title!,
        parts,
        at: 0,
        reached: 0,
        stage: 'reading',
        spoken: [],
        closedIn: null,
        madeFor: messageId ?? null,
        offers: input.offers,
        next: input.next ?? null,
        usedAt: new Date().toISOString(),
      };
      // It begins with this reply. What it was asked for at was somewhere in the one before.
      this.askedAt.set(threadId, AT_THE_START);
      this.movedOn.delete(threadId);
      // Put right in the same reply. Notes that come with it again are not to be there twice.
      if (now?.madeFor && now.madeFor === messageId) {
        if (input.notes.length > 0) this.removeNotes(now);
        else comments = this.commentsOf(now.parts, file);
      }
    } else {
      if (!now) throw new Error('What was read here is gone: its file was removed.');
      // Right after the last one, when it says more than there are.
      const from =
        parts.length > 0
          ? Math.min((input.fromPart ?? Infinity) - 1, now.parts.length)
          : now.parts.length;
      if (parts.length > 0 && from <= now.reached) {
        throw new Error(
          `They have been in part ${now.reached + 1} already: only the parts after it can be made anew.`,
        );
      }
      // What was said there stays on its pages. So does what waits, unless it was sent again.
      const replaced = parts.length > 0 ? now.parts.slice(from) : [];
      comments = this.commentsOf(replaced, file);
      if (input.notes.length === 0) {
        notes.push(
          ...replaced.flatMap(({ waiting }) => waiting.map((note) => ({ note, at: null }))),
        );
      }
      reading = {
        ...now,
        parts: [...now.parts.slice(0, from), ...parts],
        ...(input.offers.length > 0 ? { offers: input.offers } : {}),
        ...(input.next ? { next: input.next } : {}),
      };
      // They had read it all, and there is more now: they are at the first of the new parts.
      if (now.stage === 'done' && parts.length > 0) {
        const spoken = now.spoken.filter((place) => place !== 'end');
        reading = { ...reading, at: from, reached: from, stage: 'reading', spoken, closedIn: null };
        this.askedAt.set(threadId, { place: placeIn(reading), hadBegun: false });
        this.movedOn.delete(threadId);
        goesOn = true;
      }
    }
    reading = {
      ...reading,
      parts: reading.parts.map((part, i) => {
        const end = ends.findLast((_, n) => input.ends[n]!.part === i + 1);
        return end ? { ...part, end } : part;
      }),
    };
    const reached = Math.min(reading.reached, reading.parts.length - 1);
    for (const { note, at: place } of notes) {
      const at = partOfNote(reading.parts, { ...note, at: place }, reached);
      reading.parts[at] = {
        ...reading.parts[at]!,
        waiting: [...reading.parts[at]!.waiting, note],
      };
    }
    for (const { noteId, words } of input.keepAnswers) {
      const kept = this.db.getCrop(noteId);
      const isOurs = reading.parts.some(({ noteIds }) => noteIds.includes(noteId));
      if (kept?.marginNote && isOurs) {
        this.db.setMarginNote(noteId, { ...kept.marginNote, said: words });
        this.onMarksChanged?.(projectId, file.id);
      } else notFound.push({ what: `noteId ${noteId}`, why: 'There is no such note here.' });
    }
    const begins = isNew || goesOn;
    reading = this.withNotesOnPages(file, withComments(reading, comments));
    return { reading: this.save(reading), begins, notFound };
  }

  /** The tutor wrote new comments in this chat: those on what is read together in it belong to that. */
  commented(threadId: string, crops: readonly Crop[]): void {
    const reading = this.db.getGuidedReading(threadId);
    const own = crops.filter(({ resourceId }) => resourceId === reading?.resourceId);
    if (reading && own.length > 0) this.save(withComments(reading, own));
  }

  /**
   * The learner goes on. `from` is the place they were at in the window: when something already took
   * them further, such as scrolling past an end while the button was pressed, it is not done twice.
   */
  go({ threadId, from, move }: { threadId: string; from: string; move: GuidedMove }) {
    const reading = this.db.getGuidedReading(threadId);
    if (!reading) throw userError('chat_not_found', {}, `Nothing is read together in ${threadId}`);
    const gone = this.moved(reading, from, move);
    if (gone !== reading) this.movedOn.add(threadId);
    return gone;
  }

  /** The same reading when there is nowhere to go. */
  private moved(reading: GuidedReading, from: string, move: GuidedMove): GuidedReading {
    const usedAt = new Date().toISOString();
    if (move === 'resume') return this.save({ ...reading, usedAt });
    const last = reading.parts.length - 1;
    if (typeof move === 'object') {
      return this.enter({ ...reading, usedAt }, Math.min(move.part, last));
    }
    if (from !== placeIn(reading) || reading.stage === 'done') return reading;
    const { at, stage, spoken, parts } = reading;
    // The question stands until they answer it or skip it.
    if (move === 'past' && stage === 'asked') return reading;
    if (move === 'on') {
      const isToAsk = parts[at]!.question && stage === 'reading';
      if (isToAsk && !spoken.includes(placeIn({ at, stage: 'asked' }))) {
        return this.save({ ...reading, stage: 'asked', usedAt });
      }
      if (at === last) return this.save({ ...reading, stage: 'done', usedAt });
    }
    return at === last ? reading : this.enter({ ...reading, usedAt }, at + 1);
  }

  private enter(reading: GuidedReading, at: number): GuidedReading {
    const file = this.db.getResource(reading.resourceId);
    const reached = Math.max(reading.reached, at);
    const next: GuidedReading = { ...reading, at, reached, stage: 'reading' };
    return this.save(file ? this.withNotesOnPages(file, next) : next);
  }

  /** The notes of the parts they have reached go to their pages. */
  private withNotesOnPages(file: Resource, reading: GuidedReading): GuidedReading {
    let hasPut = false;
    const parts = this.db.transaction(() =>
      reading.parts.map((part, i): GuidedPart => {
        if (i > reading.reached || part.waiting.length === 0) return part;
        hasPut = true;
        const ids = part.waiting.map(
          ({ passage, text, pageNum, spot }) =>
            this.library.putNote(file, { pageNum, spot }, passage, text).id,
        );
        return { ...part, waiting: [], noteIds: [...new Set([...part.noteIds, ...ids])] };
      }),
    );
    if (hasPut) this.onMarksChanged?.(reading.projectId, reading.resourceId);
    return { ...reading, parts };
  }

  /** Those on the pages of a file that belong to these parts. */
  private commentsOf(parts: readonly GuidedPart[], { id }: Resource): Crop[] {
    return this.db
      .listShownCrops(parts.flatMap(({ noteIds }) => noteIds))
      .filter(({ resourceId }) => resourceId === id);
  }

  private removeNotes({ parts, projectId, resourceId }: GuidedReading): void {
    const ids = parts.flatMap(({ noteIds }) => noteIds);
    if (this.db.changeMarks(ids, 'removed').length > 0) {
      this.onMarksChanged?.(projectId, resourceId);
    }
  }

  private save(reading: GuidedReading): GuidedReading {
    this.db.saveGuidedReading(reading);
    this.onSaved?.(reading);
    return reading;
  }

  private fileOf(projectId: string, resourceId: string | null | undefined): Resource {
    const files = this.db.listResources(projectId);
    const file = resourceId
      ? files.find(({ id }) => id === resourceId)
      : files.length === 1
        ? files[0]
        : undefined;
    if (!file) {
      throw new Error(
        resourceId ? `Resource not found in project: ${resourceId}` : 'Say which file: resourceId.',
      );
    }
    return file;
  }

  private async partsOf(
    file: Resource,
    sent: readonly GuidedPartInput[],
    notFound: NotFound[],
  ): Promise<GuidedPart[]> {
    const ends = await this.endsOf(
      file,
      sent.map(({ lastWords, endsAt, toPage }) => ({ lastWords, endsAt, page: toPage })),
      (i) => `the end of ${JSON.stringify(sent[i]!.title)}`,
      notFound,
    );
    return sent.map(({ title, fromPage, toPage, lookFor, question }, i) => ({
      title,
      from: fromPage,
      to: toPage,
      lookFor,
      question: question ?? '',
      end: ends[i] ?? null,
      waiting: [],
      noteIds: [],
    }));
  }

  private async endsOf(
    file: Resource,
    sent: readonly { lastWords?: string; endsAt?: number | null; page: number | undefined }[],
    nameOf: (index: number) => string,
    notFound: NotFound[],
  ): Promise<Array<PartEnd | null>> {
    const marks = sent.map(({ lastWords, endsAt, page }): TutorMarkInput | null => {
      if (!page) return null;
      if (lastWords) return { pageNum: page, firstWords: lastWords };
      // How far down a page is says nothing where every window lays it out anew.
      if (typeof endsAt !== 'number' || hasOwnText(file.kind)) return null;
      const y = Math.max(0, endsAt - LINE_HEIGHT);
      return { pageNum: page, bbox: { x: 0.1, y, width: 0.8, height: LINE_HEIGHT } };
    });
    const asked = marks.flatMap((mark) => mark ?? []);
    const places = asked.length > 0 ? await this.library.placesToMark(file, asked) : [];
    return marks.map((mark, i) => {
      const place = mark && places[asked.indexOf(mark)];
      if (!place) return null;
      if ('problem' in place) {
        const { problem } = place;
        // More words before the end change nothing about where it is.
        const why = problem.status === 'repeated' ? REPEATED_END : whyNot(problem);
        notFound.push({ what: nameOf(i), why });
        return null;
      }
      const { text: quote, at } = place;
      return { ...place.spot, quote, at };
    });
  }

  private async notesOf(
    file: Resource,
    sent: GuideReadingToolInput['notes'],
    notFound: NotFound[],
  ): Promise<Array<{ note: WaitingNote; at: number | null }>> {
    const marks = sent.map(markOf);
    const asked = marks.flatMap((mark) => mark ?? []);
    const places = asked.length > 0 ? await this.library.placesToMark(file, asked) : [];
    return marks.flatMap((mark, i) => {
      const { pageNum, firstWords, note: text } = sent[i]!;
      const what = `the note on page ${pageNum}${firstWords ? ` at ${JSON.stringify(firstWords)}` : ''}`;
      const place = mark && places[asked.indexOf(mark)];
      if (!place) {
        notFound.push({ what, why: NEEDS_A_PLACE });
        return [];
      }
      if ('problem' in place) {
        notFound.push({ what, why: whyNot(place.problem) });
        return [];
      }
      return [{ note: { ...place.spot, passage: place.text, text }, at: place.at }];
    });
  }
}

const bottomOf = (boxes: readonly { y: number; height: number }[]): number =>
  Math.max(...boxes.map(({ y, height }) => y + height));

const boxesOf = ({ bbox, boxes }: PageSpot) => (boxes.length > 0 ? boxes : [bbox]);

const REPEATED_END =
  'Its last words are there more than once on the page: take more of the words before them as well.';

/** With comments that stand on its pages, each in its part, and each once. */
function withComments(reading: GuidedReading, crops: readonly Crop[]): GuidedReading {
  if (crops.length === 0) return reading;
  const known = new Set(reading.parts.flatMap(({ noteIds }) => noteIds));
  const added = crops
    .filter(({ id }) => !known.has(id))
    .map(({ id, pageNum, spot }) => ({
      id,
      part: partOfNote(reading.parts, { pageNum, spot, at: null }, reading.reached),
    }));
  return {
    ...reading,
    parts: reading.parts.map((part, i) => ({
      ...part,
      noteIds: [
        ...new Set([...part.noteIds, ...added.flatMap((one) => (one.part === i ? one.id : []))]),
      ],
    })),
  };
}

/** The part a note is in. One outside them all goes with the part they are at. */
export function partOfNote(
  parts: readonly GuidedPart[],
  { pageNum, spot, at: before }: Placed & { at: number | null },
  fallback: number,
): number {
  const at = parts.findIndex(({ from, to, end }) => {
    if (pageNum < from || pageNum > to) return false;
    if (pageNum < to || !end?.spot) return true;
    if (spot.in === 'text' || end.spot.in === 'text') {
      const last = end.spot.in === 'text' && { part: end.spot.part, at: end.spot.end - 1 };
      return last && spot.in === 'text' && compareStarts(startOfPlace(spot), last) <= 0;
    }
    // By the order of reading: on a page with columns, what is higher up can come later.
    if (before !== null && end.at !== null) return before <= end.at + end.quote.length;
    return bottomOf([spot.bbox]) <= bottomOf(boxesOf(end.spot)) + SAME_LINE;
  });
  return at >= 0 ? at : fallback;
}
