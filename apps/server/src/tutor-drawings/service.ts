import { randomUUID } from 'node:crypto';
import {
  boundsOfDrawing,
  type Drew,
  DrawItemInputSchema,
  type DrawOnPageToolInput,
  type DrawnItem,
  type DrawnPaper,
  inCircle,
  inUnits,
  MAX_DRAWN_ITEMS,
  type NormalizedBBox,
  placesOf,
  REPLY_BEGINS_CHARS,
  type Resource,
  type TutorDrawing,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { type PlaceCounting, toldSize } from '../providers/places-in-pictures.ts';
import type { LibraryService } from '../resources/library-service.ts';
import { LONGEST_LOOK } from '../texts/looks.ts';
import { crowdedLabels, laidOnServer, sheetWidthOf, withDrawings } from './lines.ts';
import { type Look, PlaceFinder } from './places.ts';

/** Which reply draws. */
export interface DrawingScope {
  projectId: string;
  threadId: string;
  turnId: string;
}

/** The learner is to see a drawing now. */
export interface ShownDrawing extends DrawingScope {
  resourceId: string;
  pageNum: number;
  drawingId: string;
  /** They asked for it, so its file is opened for them. */
  asked: boolean;
  /** The drawing on another page that the same reply put right with it. */
  insteadOf: string | null;
}

/** A drawing whose second look is under way: nobody has seen it, and it is saved nowhere. */
interface Waiting {
  drawing: TutorDrawing;
  scope: DrawingScope;
  asked: boolean;
  /** The one before, which it takes the place of. */
  replaces: string | null;
  /** One of the same reply on another page, which it was put right with. */
  insteadOf: string | null;
}

/** What the tutor saw of a drawing, good for one correction in the same reply. */
interface OwnLook {
  look: Look;
  at: number;
  resourceId: string;
  pageNum: number;
}

export interface DrawResult {
  drew?: Drew;
  /** The drawing that is there no longer. */
  takenBack?: string;
  notDrawn?: Array<{ item: number; why: string }>;
  /** Labels that had no room, and the number that stands on the page for each. */
  numbersForLabels?: Array<{ label: string; number: number | null }>;
  /** Items drawn in another way than they were asked for. */
  underlined?: number[];
  /** Of the second look. */
  picture?: { width: number; height: number };
  note: string;
}

const MOST_CHATS = 50;
const NOT_LOOKED_AT =
  'You have not looked at this page as a picture in this chat, so `box` and `point` say nothing here: call render_pdf_page first, and take them from its picture. Or name the words.';
const NO_AIM =
  'Pass the words that are there, or `picture` with the number of a picture in a text.';

/**
 * What the tutor draws on pages. Places in words are exact, and such a drawing is there at
 * once. Places in pixels are looked at once more by the tutor, who can put them right: until it goes
 * on with its reply, the learner sees nothing of it.
 */
export class TutorDrawings {
  private readonly db: FairuzDatabase;
  private readonly library: LibraryService;
  private readonly onShown: (shown: ShownDrawing) => void;
  private readonly onChanged: (projectId: string, resourceId: string) => void;
  /** The pages it looked at, by chat. Gone when Fairuz stops. */
  private readonly looks = new Map<string, Map<string, { look: Look; at: number }>>();
  /** Counts what it looks at, and when that was last in each chat: pixels are of the newest. */
  private clock = 0;
  private readonly lastLook = new Map<string, number>();
  /** By reply: its own drawings that it looked at, those nobody has seen, and what it wrote since. */
  private readonly ownLooks = new Map<string, Map<string, OwnLook>>();
  private readonly waiting = new Map<string, Map<string, Waiting>>();
  private readonly written = new Map<string, number>();

  constructor(options: {
    db: FairuzDatabase;
    library: LibraryService;
    onShown?: (shown: ShownDrawing) => void;
    onChanged?: (projectId: string, resourceId: string) => void;
  }) {
    this.db = options.db;
    this.library = options.library;
    this.onShown = options.onShown ?? (() => {});
    this.onChanged = options.onChanged ?? (() => {});
  }

  /** The tutor gets the picture of a page. */
  async pageSeen(
    threadId: string | null | undefined,
    resource: Resource,
    pageNum: number,
    { width, height }: { width: number; height: number },
  ): Promise<void> {
    if (!threadId) return;
    this.looked(threadId);
    const text = await this.library.fileText(resource);
    // A page of running text is made for the picture only: the learner has other lines.
    if (text && !text.sizeOfPage(pageNum)) return;
    const region = { x: 0, y: 0, width: 1, height: 1 };
    const look: Look = { width, height, region, on: null };
    const looks = this.looks.get(threadId) ?? new Map<string, { look: Look; at: number }>();
    // The chat looked at last goes to the end, and the first one is forgotten.
    this.looks.delete(threadId);
    this.looks.set(threadId, looks);
    looks.set(pageKey(resource.id, pageNum), { look, at: this.clock });
    const [oldest] = this.looks.keys();
    if (this.looks.size > MOST_CHATS && oldest !== undefined) {
      this.looks.delete(oldest);
      this.lastLook.delete(oldest);
    }
  }

  /** The tutor gets a picture of something. Returns when. */
  looked(threadId: string): number {
    this.clock += 1;
    this.lastLook.set(threadId, this.clock);
    return this.clock;
  }

  /** What the pixels of a call are of, or why there can be none. */
  private async lookFor(
    { threadId }: DrawingScope,
    resource: Resource,
    { pageNum, cropId }: DrawOnPageToolInput,
    places: PlaceCounting | null,
    own: OwnLook | undefined,
  ): Promise<Look | { missing: string }> {
    if (!places) return { missing: NO_AIM };
    if (cropId) {
      const crop = this.db.getCrop(cropId);
      const isOfPage = crop?.resourceId === resource.id && crop.pageNum === pageNum;
      if (!crop || !isOfPage || !this.wasSeen(threadId, cropId)) {
        return {
          missing: 'You have not looked at such a part of this page: check cropId and pageNum.',
        };
      }
      const look = await this.library.lookOfCapture(crop);
      if (look === 'changed') {
        return {
          missing:
            'Something was drawn there since you looked at that picture: look at it again with crop_region, and pass the new cropId.',
        };
      }
      if (!look) {
        return {
          missing: 'Places in that picture say nothing, since it shows words: name them instead.',
        };
      }
      return tooLarge(look, places) ?? look;
    }
    const page = this.looks.get(threadId)?.get(pageKey(resource.id, pageNum));
    // The one it looked at later.
    if (own && own.at > (page?.at ?? 0)) return own.look;
    if (page) return tooLarge(page.look, places) ?? page.look;
    const text = await this.library.fileText(resource);
    if (!text || text.sizeOfPage(pageNum)) return { missing: NOT_LOOKED_AT };
    return {
      missing:
        'This page is running text, which the learner has other lines of: name the words. For a picture in it, look at that by itself with crop_region and pass the cropId.',
    };
  }

  /** The tutor made it to look at, or got it with a message of this chat. */
  private wasSeen(threadId: string, cropId: string): boolean {
    if (this.db.getCrop(cropId)?.threadId === threadId) return true;
    return this.db.listMessages(threadId).some(({ captureIds }) => captureIds.includes(cropId));
  }

  /**
   * Draws, or takes a drawing back when there is nothing to draw. `look`: where to find the picture
   * for a second look, when one is needed. `beforeLook` throws when the tutor may look at no more:
   * nothing is drawn then that it could not look at again.
   */
  async draw(
    scope: DrawingScope,
    resource: Resource,
    input: DrawOnPageToolInput,
    {
      places,
      beforeLook,
      signal,
    }: { places: PlaceCounting | null; beforeLook?: () => void; signal?: AbortSignal },
  ): Promise<{ result: DrawResult; look?: { imagePath: string; width: number; height: number } }> {
    const { pageNum } = input;
    const instead = this.meant(scope, input.instead ?? '');
    if (pageNum > resource.pageCount) throw new Error('The file has no such page.');
    if (input.items.length === 0) return { result: this.takeBack(scope, instead) };
    const waiting = this.waiting.get(scope.turnId)?.get(instead);
    const seen = this.ownLooks.get(scope.turnId)?.get(instead);
    // On another page it is another drawing.
    const own = seen?.resourceId === resource.id && seen.pageNum === pageNum ? seen : undefined;
    const earlier = this.ownDrawing(scope, instead);
    /** In the same reply on the same page it stays the same drawing. */
    const isSame =
      own !== undefined ||
      (earlier?.resourceId === resource.id &&
        earlier.pageNum === pageNum &&
        this.db.tutorDrawings.turnOf(earlier.id) === scope.turnId);
    const asked = input.asked === true || waiting?.asked === true || earlier?.state === 'kept';

    const { items: found, ...placed } = await this.placed(scope, resource, input, places, own);
    const { aimedAt, look: seenIn, ...said } = placed;
    const papers = await this.papersFor(resource, pageNum, found, instead);
    const numbersForLabels = numbersInstead(found, papers);
    // Words alone, with neither room nor a number for them, are nothing.
    const items = found.filter((item) => item.kind !== 'label' || item.label || item.number);
    // Stopped while the places were looked for.
    if (signal?.aborted) throw new Error('This reply is over, so nothing was drawn.');
    if (items.length === 0) {
      // What nobody has seen yet was to be put right, so it is not right.
      const gone = waiting ? this.takeBack(scope, instead) : {};
      const isThere = !waiting && earlier !== null && earlier.state !== 'removed';
      const note = isThere
        ? 'Nothing new was drawn. The drawing from before is still there as it was.'
        : 'Nothing was drawn. Do not speak of a drawing.';
      return { result: { ...gone, ...said, note } };
    }
    const drawing: TutorDrawing = {
      id: isSame ? instead : `drawing_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
      resourceId: resource.id,
      pageNum,
      threadId: scope.threadId,
      state: asked ? 'kept' : 'pointed',
      items,
      papers,
      createdAt: new Date().toISOString(),
    };
    const replaces = isSame || waiting ? (waiting?.replaces ?? null) : (earlier?.id ?? null);
    const isOfThisReply =
      waiting !== undefined ||
      (earlier !== null && this.db.tutorDrawings.turnOf(earlier.id) === scope.turnId);
    const insteadOf = isOfThisReply && !isSame ? instead : null;
    const one: Waiting = { drawing, scope, asked, replaces, insteadOf };
    const told = {
      drew: {
        resourceId: resource.id,
        pageNum,
        drawingId: drawing.id,
        numbers: items.flatMap(({ number }) => number ?? []),
      },
      // On another page: the one before is no longer what this reply drew.
      ...(insteadOf ? { takenBack: insteadOf } : {}),
      ...said,
      ...(numbersForLabels.length > 0 ? { numbersForLabels } : {}),
    };
    // Put right in pixels of the second look, and of nothing it looked at since.
    const isPutRight =
      own !== undefined && seenIn === own.look && own.at === this.lastLook.get(scope.threadId);
    if (aimedAt === undefined || isPutRight) {
      this.forgetWaiting(scope.turnId, instead);
      this.show(one);
      return { result: { ...told, note: SHOWN_NOTE } };
    }
    beforeLook?.();
    const look = await this.enlarged(resource, drawing, paperFor(papers, aimedAt));
    if (signal?.aborted) throw new Error('This reply is over, so nothing was drawn.');
    this.forgetWaiting(scope.turnId, instead);
    const { width, height, region } = look;
    const ownLooks = this.ownLooks.get(scope.turnId) ?? new Map<string, OwnLook>();
    const itsLook = {
      look: { width, height, region, on: aimedAt },
      at: this.looked(scope.threadId),
      resourceId: resource.id,
      pageNum,
    };
    this.ownLooks.set(scope.turnId, ownLooks.set(drawing.id, itsLook));
    const others = this.waiting.get(scope.turnId) ?? new Map<string, Waiting>();
    this.waiting.set(scope.turnId, others.set(drawing.id, one));
    this.written.delete(scope.turnId);
    const size = toldSize(places, look);
    return {
      look,
      result: { ...told, ...(size ? { picture: size } : {}), note: lookNote(drawing.id, size) },
    };
  }

  /** One nobody has seen is put right, or is not to be. Its look was good for that. */
  private forgetWaiting(turnId: string, drawingId: string): boolean {
    this.ownLooks.get(turnId)?.delete(drawingId);
    return this.waiting.get(turnId)?.delete(drawingId) ?? false;
  }

  /** The items of a call that have a place. */
  private async placed(
    scope: DrawingScope,
    resource: Resource,
    input: DrawOnPageToolInput,
    places: PlaceCounting | null,
    own: OwnLook | undefined,
  ) {
    const notDrawn: Array<{ item: number; why: string }> = [];
    const read = input.items.flatMap((item, i) => {
      if (i >= MAX_DRAWN_ITEMS) {
        notDrawn.push({ item: i + 1, why: `At most ${MAX_DRAWN_ITEMS} at once.` });
        return [];
      }
      const { success, data, error } = DrawItemInputSchema.safeParse(item);
      if (success) return [{ number: i + 1, input: data }];
      const [issue] = error.issues;
      const where = issue?.path.join('.');
      notDrawn.push({ item: i + 1, why: `${where ? `${where}: ` : ''}${issue?.message}` });
      return [];
    });
    const look = await this.lookFor(scope, resource, input, places, own);
    const finder = await PlaceFinder.on(
      this.library,
      { resource, pageNum: input.pageNum },
      'missing' in look ? look : { ...look, places: places! },
      read.map((item) => item.input),
    );
    const items: DrawnItem[] = [];
    const underlined: number[] = [];
    const numbers = new Set<number>();
    /** What was aimed at, or undefined when nothing was. */
    let aimedAt: Look['on'] | undefined;
    for (const { number, input: wanted } of read) {
      const found = await finder.item(wanted);
      if ('problem' in found) {
        notDrawn.push({ item: number, why: found.problem });
        continue;
      }
      if (found.isAimed && !('missing' in look)) aimedAt = look.on;
      if (found.item.kind === 'underline' && wanted.draw !== 'underline') underlined.push(number);
      // A number stands for one thing.
      if (found.item.number !== undefined) {
        if (numbers.has(found.item.number)) delete found.item.number;
        else numbers.add(found.item.number);
      }
      items.push(found.item);
    }
    notDrawn.sort((a, b) => a.item - b.item);
    return {
      items,
      aimedAt,
      look,
      ...(notDrawn.length > 0 ? { notDrawn } : {}),
      ...(underlined.length > 0 ? { underlined } : {}),
    };
  }

  /**
   * What the items are on that keeps its shape. What the tutor drew there before counts as printed,
   * but for the one it replaces.
   */
  private async papersFor(
    resource: Resource,
    pageNum: number,
    items: readonly DrawnItem[],
    replaced: string,
  ): Promise<DrawnPaper[]> {
    const places = items.flatMap(placesOf);
    const pictures = new Map(
      places.flatMap((place) =>
        place.in === 'picture'
          ? [[`${place.part}:${place.picture}`, { part: place.part, picture: place.picture }]]
          : [],
      ),
    );
    const isOnPage = places.some(
      (place) => place.in === 'page' || (place.in === 'words' && place.spot.in === 'page'),
    );
    const before = this.db.tutorDrawings
      .keptOn(resource.id, pageNum)
      .filter(({ id }) => id !== replaced);
    return Promise.all(
      [...(isOnPage ? [null] : []), ...pictures.values()].map(async (picture) =>
        withDrawings(await this.library.paperOf(resource, pageNum, picture), before),
      ),
    );
  }

  /** What is drawn, with a little of what is around it, for lists. Null when it is on words only. */
  async smallPicture(id: string): Promise<string | null> {
    const drawing = this.db.tutorDrawings.get(id);
    const resource = drawing && this.db.getResource(drawing.resourceId);
    const paper = drawing?.papers[0];
    if (!drawing || !resource || !paper) return null;
    const { imagePath } = await this.enlarged(resource, drawing, paper);
    return imagePath;
  }

  /** The part of a page, or the picture, that a drawing is on, with its lines. */
  private enlarged(
    resource: Resource,
    { pageNum, items }: TutorDrawing,
    paper: DrawnPaper,
  ): ReturnType<LibraryService['pictureOfDrawing']> {
    const laid = laidOnServer(items, paper);
    const width = sheetWidthOf(paper);
    const region = regionAround(laid, width, width * paper.aspect);
    const lines = inUnits(laid, width);
    return this.library.pictureOfDrawing(resource, pageNum, paper, lines, region);
  }

  /** A drawing of this chat, which can be changed on the learner's wish. */
  private ownDrawing({ threadId }: DrawingScope, id: string): TutorDrawing | null {
    const drawing = this.db.tutorDrawings.get(id);
    return drawing?.threadId === threadId ? drawing : null;
  }

  private takeBack(scope: DrawingScope, id: string): DrawResult {
    const wasWaiting = this.forgetWaiting(scope.turnId, id);
    const shown = this.ownDrawing(scope, id);
    if (!wasWaiting && !shown) throw new Error('Pass the items to draw.');
    if (shown && this.db.tutorDrawings.turnOf(id) === scope.turnId) {
      // Of this very reply: it has no row to be brought back from, and what it replaced is back.
      this.forgotten(scope.projectId, this.db.tutorDrawings.undo(id));
    } else if (shown) {
      this.db.tutorDrawings.change([id], 'removed');
      this.onChanged(scope.projectId, shown.resourceId);
    }
    return {
      takenBack: id,
      note: 'It is not on the page now. Do not speak of a drawing that is there.',
    };
  }

  /** Which drawing a name is for now: one can have been drawn anew, or is about to be. */
  private meant({ turnId }: DrawingScope, id: string): string {
    for (const [waitingId, { replaces }] of this.waiting.get(turnId) ?? []) {
      if (id && replaces === id) return waitingId;
    }
    return this.waiting.get(turnId)?.has(id) ? id : this.db.tutorDrawings.newestOf(id);
  }

  private show({ drawing, scope, asked, replaces, insteadOf }: Waiting): void {
    const { id: drawingId, resourceId, pageNum } = drawing;
    const before = replaces ? this.db.tutorDrawings.get(replaces) : null;
    this.db.transaction(() => {
      if (replaces) this.db.tutorDrawings.replace(replaces);
      this.db.tutorDrawings.save(drawing, scope.turnId, replaces);
    });
    this.forgotten(scope.projectId, [...new Set([resourceId, before?.resourceId ?? resourceId])]);
    this.onShown({ ...scope, resourceId, pageNum, drawingId, asked, insteadOf });
  }

  /** The tutor writes. A short remark can still come before a correction. */
  writes(turnId: string, text: string): void {
    if (!this.waiting.get(turnId)?.size) return;
    const written = (this.written.get(turnId) ?? 0) + text.length;
    this.written.set(turnId, written);
    if (written >= REPLY_BEGINS_CHARS) this.goesOn(turnId);
  }

  /** The tutor has nothing to put right: its reply is there. */
  goesOn(turnId: string): void {
    const waiting = this.waiting.get(turnId);
    if (!waiting) return;
    this.waiting.delete(turnId);
    for (const one of waiting.values()) {
      try {
        this.show(one);
      } catch (err) {
        // Its file or its chat is gone.
        console.error('[fairuz] a drawing could not be saved:', err);
      }
    }
  }

  /** The reply is over. What it did not go on from is not drawn. */
  giveUp(turnId: string): void {
    this.waiting.delete(turnId);
    this.ownLooks.delete(turnId);
    this.written.delete(turnId);
  }

  /** Whether a drawing of a reply came to be. */
  isThere(id: string): boolean {
    return this.db.tutorDrawings.get(id) !== null;
  }

  /** What is on the pages of these files is another now. */
  forgotten(projectId: string, resourceIds: readonly string[]): void {
    for (const resourceId of resourceIds) this.onChanged(projectId, resourceId);
  }
}

const pageKey = (resourceId: string, pageNum: number) => `page:${resourceId}:${pageNum}`;

const paperFor = (papers: readonly DrawnPaper[], on: DrawnPaper['picture']): DrawnPaper =>
  papers.find(({ picture }) => picture?.part === on?.part && picture?.picture === on?.picture)!;

const tooLarge = ({ width, height }: Look, places: PlaceCounting): { missing: string } | null =>
  places.in === 'pixels' && Math.max(width, height) > LONGEST_LOOK
    ? {
        missing: `That picture is more than ${LONGEST_LOOK} pixels long, and may have reached you smaller. Look at the page with render_pdf_page, or at a part of it with a lower dpi.`,
      }
    : null;

/** Labels with no empty place beside them become numbers, whose words the reply says. */
function numbersInstead(items: DrawnItem[], papers: readonly DrawnPaper[]) {
  const crowded = new Set(papers.flatMap((paper) => crowdedLabels(items, paper)));
  const used = new Set(items.flatMap(({ number }) => number ?? []));
  const free = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((number) => !used.has(number));
  return items.flatMap((item, i) => {
    // Under words there is no room for more of them.
    if (!item.label || !(crowded.has(i) || item.kind === 'underline')) return [];
    const { label } = item;
    delete item.label;
    item.number ??= free.shift();
    if (item.number === undefined) delete item.number;
    return [{ label, number: item.number ?? null }];
  });
}

/** Paper around a drawing in the second look, and how much of the page that shows at least. */
const ROOM = 0.35;
const LEAST = 0.42;
/** The part of the page to look at: the drawing with what is around it. */
function regionAround(
  laid: Parameters<typeof boundsOfDrawing>[0],
  width: number,
  height: number,
): NormalizedBBox {
  const bounds = boundsOfDrawing(laid) ?? { x: 0, y: 0, width, height };
  const side = (from: number, size: number, all: number) => {
    const wide = Math.min(all, Math.max(size * (1 + 2 * ROOM), all * LEAST));
    const start = Math.max(0, Math.min(all - wide, from + size / 2 - wide / 2));
    return { start: start / all, size: wide / all };
  };
  // As much of the height as of the width, in pixels: a page is higher than wide.
  const across = side(bounds.x, bounds.width, width);
  const down = side(bounds.y, bounds.height, height);
  return { x: across.start, y: down.start, width: across.size, height: down.size };
}

const NUMBERS_NOTE = `Write a number of the drawing as ${inCircle(1)}, ${inCircle(2)} in your reply: pointing at it there lights it up on the page.`;
const SHOWN_NOTE = `The learner sees it on the page now. Do not describe where it is. Do not say that those under \`notDrawn\` are there. ${NUMBERS_NOTE}`;

const lookNote = (id: string, size: { width: number; height: number } | null): string =>
  `This picture shows the place with what you drew, in turquoise. Your labels and numbers are not in it, and a small cross is where words stand alone. The learner does not see it yet. Look closely whether each line is exactly where it belongs. If it all is, go on with your reply: they see it as soon as you do. If something is off, put it right before you write anything: call draw_on_page once more with instead="${id}" and all the items again. Places are then in this picture${size ? `, which is ${size.width} × ${size.height} pixels` : ''}. With items=[] nothing is drawn. Do not say that those under \`notDrawn\` are there. ${NUMBERS_NOTE}`;
