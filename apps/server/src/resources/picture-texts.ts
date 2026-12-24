import type { NormalizedBBox, Resource } from '@fairuz/contracts';
import { setImmediate as pause } from 'node:timers/promises';
import type { FairuzDatabase } from '../db.ts';
import { type PageKind, PageSorter } from '../page-reader/page-kinds.ts';
import {
  FileNotReadableError,
  type PictureReader,
  ReaderBrokenError,
  ReaderEndedError,
} from '../page-reader/page-reader.ts';
import type { ReadRequest, ReadWith } from '../page-reader/protocol.ts';
import {
  agreementOf,
  charsOf,
  isMostlyArabic,
  type SeenPage,
  textIn,
  unclearLines,
  withArabicLines,
} from '../page-reader/seen-page.ts';
import type { SeenChars } from '../pdf/pdfium-service.ts';

/** Below this a page is a drawing, handwriting or a script the reader does not know. */
const PAGE_MIN = 60;
/** More unclear lines than this are read as a page. */
const MOST_LINES = 20;
/** After so many pages in a row that cannot be read, each is only read once, for every script. */
const FRUITLESS_PAGES = 3;
/** So many clear words are compared before the text of a kind of page is called right or wrong. */
const ENOUGH_WORDS = 25;
/** With fewer on all the pages that were looked at, there is nothing to say about it. */
const SOME_WORDS = 10;
/** Right text has nearly all the words that can be seen where it stands, and wrong text none. */
const SAME_TEXT = 0.5;
/** Which pages of a kind are looked at, until there are enough words. */
const SAMPLE_PLACES = [0.5, 0.25, 0.75, 0.1, 0.9, 0.6];
/** After so many kinds of page with the right text, one after the other, the rest has it too. */
const RIGHT_KINDS = 8;
/** Pages in a row that never came to an end: the file is made that way. */
const FAILED_IN_A_ROW = 5;
/** The process ending with one page after the other is not the pages' fault, up to a point. */
const ENDED_IN_A_ROW = 3;
const MOST_FORGIVEN = 3;
/** So many pages that fail while a kind of page is judged leave that for later. */
const FAILED_SAMPLES = 2;
/** When something outside was in the way, this is how long it gets to pass. */
const TRY_AGAIN_MS = 10 * 60_000;
const PAGES_AT_A_TIME = 200;
/** The server has other things to do in between. */
const PAGES_BEFORE_PAUSE = 20;

interface Sources {
  db: FairuzDatabase;
  reader: PictureReader;
  /** `pageNum`: one that has a text now. Without it, only what is known of the file has changed. */
  onRead: (resource: Resource, pageNum?: number) => void;
}

/** How the reading of a file went so far, since the app was started. */
interface Course {
  /** The last page was mostly Arabic, so the next one most likely is. */
  isArabic: boolean;
  /** Pages in a row with something on them that could not be read. */
  fruitless: number;
  failed: number;
  /** Pages in a row with which the process ended, and how often they were forgiven that. */
  ended: number[];
  forgiven: number;
  /** When that was last counted: a bad moment is one, however often the file is tried in it. */
  forgivenAt: number;
  /** While it is being decided which pages to read. */
  kinds: Kinds | null;
  /** Kinds of page in a row whose text is right. */
  right: number;
}

interface Kinds {
  /** Still to be judged, the largest first. */
  kinds: PageKind[];
  littleText: ReadonlySet<number>;
  /** Pages with no text, or nothing but a stamp. */
  without: number[];
}

/** Errors that are not about a page. */
const isAboutMore = (err: unknown) =>
  err instanceof FileNotReadableError || err instanceof ReaderBrokenError;

/**
 * Reads the text of pages from their picture, in the background: those the file has no text
 * for, and those whose text is not what they show. The page the learner is on goes first. Nothing
 * leaves the computer.
 */
export class PictureTexts {
  private readonly sources: Sources;
  private running: Promise<void> | null = null;
  private again = false;
  private closed = false;
  /** Files that cannot be opened, until something wakes the reading. */
  private readonly away = new Set<string>();
  private readonly courses = new Map<string, Course>();
  private later: NodeJS.Timeout | undefined;

  constructor(sources: Sources) {
    this.sources = sources;
  }

  /** Something changed that may leave pages to read. */
  wake(): void {
    if (this.closed) return;
    clearTimeout(this.later);
    this.away.clear();
    this.again = this.running !== null;
    if (this.again) return;
    let isBroken = false;
    this.running = this.readAll()
      .catch((err: unknown) => {
        isBroken = true;
        console.warn('[fairuz] reading pictures of pages failed:', err);
      })
      .finally(() => {
        this.running = null;
        if (this.again) this.wake();
        else if ((isBroken || this.away.size > 0) && !this.closed) {
          this.later = setTimeout(() => this.wake(), TRY_AGAIN_MS);
          this.later.unref();
        }
      });
  }

  /** The reading goes on from there at the next start. */
  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.later);
    await this.sources.reader.close();
    await this.running;
  }

  private async readAll(): Promise<void> {
    const { db } = this.sources;
    while (!this.closed) {
      const next = db.nextPictureToRead(this.away);
      const resource = next && db.getResource(next.resourceId);
      if (!resource) return;
      try {
        if (next.pageNum === null) await this.plan(resource);
        else await this.readPage(resource, next.pageNum);
      } catch (err) {
        if (this.closed) return;
        // Without its parts it can read nothing, and no page is to blame.
        if (!(err instanceof FileNotReadableError)) throw err;
        console.warn(`[fairuz] the pictures of ${resource.id} cannot be read now:`, err);
        this.away.add(resource.id);
      }
      // Whatever was found out about it was about the file as it was.
      if (!this.isStill(resource)) this.courses.delete(keyOf(resource));
    }
  }

  private courseOf(resource: Resource): Course {
    const key = keyOf(resource);
    const course = this.courses.get(key) ?? {
      isArabic: false,
      fruitless: 0,
      failed: 0,
      ended: [],
      forgiven: 0,
      forgivenAt: Number.NEGATIVE_INFINITY,
      kinds: null,
      right: 0,
    };
    this.courses.set(key, course);
    return course;
  }

  /**
   * A page as well as it can be read. Lines that are unclear are read once more for Arabic, which
   * takes longer; so is the whole page when there are many.
   */
  private async see(resource: Resource, pageNum: number, onlyPictures: boolean): Promise<SeenPage> {
    const course = this.courseOf(resource);
    const file = { path: resource.filePath, sha256: resource.sha256 };
    const read = (readWith: ReadWith, areas?: ReadRequest['areas']) =>
      this.sources.reader.read(file, { pageNum, onlyPictures, readWith, ...(areas && { areas }) });
    let seen: SeenPage;
    if (course.isArabic || course.fruitless >= FRUITLESS_PAGES) seen = await read('both');
    else {
      seen = await read('latin');
      const unclear = unclearLines(seen);
      if (
        unclear.length > MOST_LINES ||
        (unclear.length > 3 && unclear.length > seen.raw.length / 2)
      ) {
        const again = await read('both');
        if (again.confidence > seen.confidence) seen = again;
      } else if (unclear.length > 0) {
        seen = withArabicLines(seen, unclear, await read('both', unclear));
      }
    }
    if (seen.confidence >= PAGE_MIN) course.isArabic = isMostlyArabic(seen);
    return seen;
  }

  /**
   * Decides which pages are to be read, one kind of page at a time: those with no text or little,
   * for what is in their pictures, and those whose text is wrong. The kind the learner is looking at
   * comes first, and is read before the others are looked at.
   */
  private async plan(resource: Resource): Promise<void> {
    const { db, onRead } = this.sources;
    const course = this.courseOf(resource);
    const isNew = course.kinds === null;
    const { kinds, littleText, without } = (course.kinds ??= await this.sort(resource));
    if (!this.isStill(resource)) return;
    const save = (pages: { wrong?: number[]; adding: number[] }) => {
      const isDone = kinds.length === 0;
      // The same version can come back later, without a plan.
      if (isDone) course.kinds = null;
      db.planPictures(resource.id, { ...pages, isDone });
      onRead(resource);
    };
    if (isNew && without.length > 0) return save({ adding: without });
    const here = db.getResource(resource.id)?.lastPage ?? 1;
    const adding: number[] = [];
    let wrong: number[] = [];
    // Kinds that need not be looked at are settled on the way to one that does.
    for (let isDecided = false; !isDecided && kinds.length > 0;) {
      const at = Math.max(
        0,
        kinds.findIndex(({ pageNums }) => pageNums.includes(here)),
      );
      const kind = kinds[at]!;
      isDecided = !kind.isForeign && course.right < RIGHT_KINDS;
      if (isDecided && (await this.isWrong(resource, kind))) {
        course.right = 0;
        wrong = kind.pageNums;
      } else {
        if (isDecided) course.right++;
        adding.push(...kind.pageNums.filter((pageNum) => littleText.has(pageNum)));
      }
      // Only now: when the file goes away while a kind is looked at, that is still to be done.
      kinds.splice(at, 1);
    }
    if (!this.isStill(resource)) return;
    save({ wrong, adding });
  }

  /** The pages of a file by kind, but for those that have a plan from before the app was closed. */
  private async sort(resource: Resource): Promise<Kinds> {
    const { db } = this.sources;
    const sorter = new PageSorter();
    const planned = db.listPlannedPictures(resource.id);
    const without = new Set(Array.from({ length: resource.pageCount }, (_, i) => i + 1));
    for (const pageNum of planned) without.delete(pageNum);
    for (let after = 0; ;) {
      const pages = db.listPageTextStarts(resource.id, after, PAGES_AT_A_TIME);
      const last = pages.at(-1);
      if (!last) break;
      for (const [i, { pageNum, start, length }] of pages.entries()) {
        if (!planned.has(pageNum)) sorter.add(pageNum, start, length);
        without.delete(pageNum);
        if (i % PAGES_BEFORE_PAUSE === 0) await pause();
      }
      after = last.pageNum;
    }
    const { kinds, stamped, littleText } = await sorter.sorted();
    return { kinds, littleText, without: [...without, ...stamped] };
  }

  /** Whether the text of pages of one kind is not what they show. */
  private async isWrong(resource: Resource, { withText }: PageKind): Promise<boolean> {
    const { db } = this.sources;
    const samples = new Set(
      SAMPLE_PLACES.flatMap((place) => withText[Math.floor(place * withText.length)] ?? []),
    );
    const course = this.courseOf(resource);
    const all = { clear: 0, found: 0 };
    let failed = 0;
    for (const pageNum of samples) {
      const seen = await this.see(resource, pageNum, false).catch((err: unknown) => {
        if (this.closed || isAboutMore(err)) throw err;
        // One page can be damaged. With more, nothing would be known, and it is decided for good.
        if (++failed >= FAILED_SAMPLES && this.forgives(course)) {
          throw new FileNotReadableError('Its pages cannot be compared with its text');
        }
        return null;
      });
      if (!seen) continue;
      const text = db.getPageText(resource.id, pageNum) ?? '';
      const { clear, found } = await agreementOf(seen, text);
      all.clear += clear;
      all.found += found;
      if (all.clear >= ENOUGH_WORDS) break;
    }
    return all.clear >= SOME_WORDS && all.found < all.clear * SAME_TEXT;
  }

  /** Whether what goes wrong again and again is still not blamed on the pages. */
  private forgives(course: Course): boolean {
    if (course.forgiven >= MOST_FORGIVEN) return false;
    const now = performance.now();
    if (now - course.forgivenAt >= TRY_AGAIN_MS) {
      course.forgiven++;
      course.forgivenAt = now;
    }
    return true;
  }

  private async readPage(resource: Resource, pageNum: number): Promise<void> {
    const { db, onRead } = this.sources;
    const course = this.courseOf(resource);
    let seen: SeenPage;
    try {
      seen = await this.see(resource, pageNum, db.isAddedTo(resource.id, pageNum));
    } catch (err) {
      if (this.closed || isAboutMore(err)) throw err;
      if (!this.isStill(resource)) return;
      console.warn(`[fairuz] page ${pageNum} of ${resource.id} could not be read:`, err);
      this.failed(resource, course, pageNum, err instanceof ReaderEndedError);
      return;
    }
    course.failed = 0;
    course.ended = [];
    if (!this.isStill(resource)) return;
    const isRead = seen.confidence >= PAGE_MIN && seen.lines.length > 0;
    db.saveReadPage(resource.id, pageNum, isRead ? seen.lines : []);
    onRead(resource, isRead ? pageNum : undefined);
    if (isRead) course.fruitless = 0;
    else if (seen.raw.length > 0) course.fruitless++;
  }

  private failed(resource: Resource, course: Course, pageNum: number, hasEnded: boolean): void {
    const { db, onRead } = this.sources;
    db.failedToRead(resource.id, pageNum);
    if (hasEnded) {
      course.ended.push(pageNum);
      if (course.ended.length < ENDED_IN_A_ROW) return onRead(resource);
      const { ended } = course;
      course.ended = [];
      if (this.forgives(course)) {
        db.forgivePages(resource.id, ended);
        throw new FileNotReadableError('The process that reads pages keeps ending');
      }
    }
    if (++course.failed >= FAILED_IN_A_ROW) db.giveUpPictures(resource.id);
    onRead(resource);
  }

  /** Not deleted or replaced by another version meanwhile. */
  private isStill({ id, sha256 }: Resource): boolean {
    return !this.closed && this.sources.db.getResource(id)?.sha256 === sha256;
  }
}

const keyOf = ({ id, sha256 }: Resource) => `${id} ${sha256}`;

/** What was read from the pictures of a file's pages, for whoever looks for something on them. */
export function seenIn(db: FairuzDatabase, resourceId: string) {
  const pageOf = (pageNum: number) => db.getReadPages(resourceId, [pageNum])[0] ?? null;
  const chars: SeenChars = (pageNum) => {
    const page = pageOf(pageNum);
    return page && { chars: charsOf(page.lines), adds: page.adds };
  };
  /** `stored`: what the file has there. */
  const text = async (pageNum: number, area: NormalizedBBox, stored: () => Promise<string>) => {
    const page = pageOf(pageNum);
    if (!page) return stored();
    const read = textIn(page.lines, area);
    return page.adds ? `${await stored()}\n${read}`.trim() : read;
  };
  return { chars, text };
}
