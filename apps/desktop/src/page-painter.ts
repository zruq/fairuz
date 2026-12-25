/// <reference lib="dom" />
import type { ChildProcess } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type ChapterPiece,
  type LaidOutFiles,
  PAINTED_FILE,
  type PagePainterReply,
  type PagePainterRequest,
  PagePainterRequestSchema,
  type PaintWork,
  type Stretch,
} from '@fairuz/contracts';
import type { NativeImage, WebContents } from 'electron';
import { withBookWindow } from './book-window.ts';
import { drawOnPictures, showPiece } from './chapter-piece.ts';
import { serveLayoutJobs } from './layout-jobs.ts';
import { unseenText } from './unseen-text.ts';

/** Before it has been measured. */
const FIRST_HEIGHT = 600;
/** For a picture that does not say how wide it is. */
const FIRST_WIDTH = 460;
/** The picture can come out empty when the computer is busy. */
const TRIES = 3;
const PAUSE_MS = 80;
/** Chromium shows nothing smaller. */
const LEAST_ZOOM = 0.25;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the window shows, from its top left corner. */
async function capture(contents: WebContents, width: number, height: number): Promise<NativeImage> {
  let failure: unknown = new Error('The picture came out empty');
  for (let i = 0; i < TRIES; i++) {
    await pause(PAUSE_MS * i);
    try {
      const taken = await contents.capturePage({ x: 0, y: 0, width, height }, { stayHidden: true });
      const { width: gotWide, height: gotTall } = taken.getSize();
      if (gotWide >= width - 1 && gotTall >= height - 1) return taken;
    } catch (err) {
      failure = err;
    }
  }
  throw failure;
}

/** As large as was asked for, unless it gets too long: then smaller, but never below `least`. */
const scaleFor = (
  { scale, longest, least }: Pick<PaintWork, 'scale' | 'longest' | 'least'>,
  width: number,
  height: number,
): number => Math.min(scale, Math.max(longest / Math.max(width, height), least));

async function paint(book: LaidOutFiles, work: PaintWork): Promise<void> {
  const image = await (work.chapter ? pieceOf(book, work, work.chapter) : wholeOf(book, work));
  await writeFile(join(book.folder, PAINTED_FILE), image.toPNG());
}

const pieceOf = (book: LaidOutFiles, work: PaintWork, chapter: ChapterPiece) =>
  withBookWindow(book, { isPainted: true }, async (page) => {
    page.window.setContentSize(work.width, FIRST_HEIGHT);
    return page.inFrame(work.source, async (contents) => {
      const size = await showPiece(page, chapter, work.ink ?? [], (width, height) =>
        scaleFor(work, width, height),
      );
      const wide = Math.max(1, Math.round(size.width));
      const tall = Math.max(1, Math.round(Math.min(size.height, work.longest)));
      page.window.setContentSize(wide, tall);
      return capture(contents, wide, tall);
    });
  });

const wholeOf = (book: LaidOutFiles, { source, width, longest, ink = [], ...most }: PaintWork) =>
  withBookWindow(book, { isPainted: true }, async (page) => {
    const { window, at, call } = page;
    window.setContentSize(width, FIRST_HEIGHT);
    return at(source, async (contents) => {
      const size = await call((room) => {
        // Scrollbars would be drawn over a small picture.
        document.documentElement.style.setProperty('overflow', 'hidden', 'important');
        const { body } = document;
        // A drawing can have a shape and no size: it is as wide as there is room.
        if (body.getBoundingClientRect().width < 1) {
          body.style.setProperty('width', `${room}px`, 'important');
        }
        const { width: wide, height: tall } = body.getBoundingClientRect();
        return { width: Math.ceil(wide), height: Math.ceil(tall) };
      }, FIRST_WIDTH);
      if (size.width < 1 || size.height < 1) throw new Error('There is nothing to draw');
      const zoom = scaleFor({ ...most, longest }, size.width, size.height);
      const drawnAt = Math.max(zoom, LEAST_ZOOM);
      contents.setZoomFactor(drawnAt);
      const wide = Math.ceil(size.width * drawnAt);
      const tall = Math.ceil(Math.min(size.height, longest / zoom) * drawnAt);
      window.setContentSize(wide, tall);
      await drawOnPictures(page, ink);
      const taken = await capture(contents, wide, tall);
      if (zoom === drawnAt) return taken;
      return taken.resize({ width: Math.max(1, Math.round(size.width * zoom)), quality: 'best' });
    });
  });

/** About what the window has beside the chat. */
const LOOKED_AT = { width: 640, height: 900 };
/** After so many parts of a book that stopped the window, the others are not looked at. */
const MOST_FAILURES = 3;

async function look(
  book: LaidOutFiles,
  sources: readonly string[],
): Promise<Array<Stretch[] | null>> {
  const unseen: Array<Stretch[] | null> = [];
  let failures = 0;
  while (unseen.length < sources.length && failures < MOST_FAILURES) {
    try {
      // Pictures take most of the time, and say nothing about the text.
      await withBookWindow(book, { isPainted: true, withPictures: false }, async (window) => {
        const { at, call } = window;
        window.window.setContentSize(LOOKED_AT.width, LOOKED_AT.height);
        for (const source of sources.slice(unseen.length)) {
          unseen.push(await at(source, () => call(unseenText)));
        }
      });
    } catch (err) {
      // One part says nothing about the others. They get another window.
      console.warn('[fairuz] could not look for hidden text in a part:', err);
      unseen.push(null);
      failures += 1;
    }
  }
  return sources.map((_, i) => unseen[i] ?? null);
}

/** Draws and looks for the local server. */
export const servePagePainter = (server: ChildProcess): void =>
  serveLayoutJobs<PagePainterRequest, Pick<PagePainterReply, 'unseen'>>(server, {
    request: 'page_painter.request',
    reply: 'page_painter.reply',
    schema: PagePainterRequestSchema,
    run: async ({ work, ...book }) => {
      if (work.kind === 'look') return { unseen: await look(book, work.sources) };
      await paint(book, work);
      return { unseen: [] };
    },
  });
