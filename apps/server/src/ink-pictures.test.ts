import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  INK_ON_PAPER,
  type InkStroke,
  PagePainterRequestSchema,
  type PaintWork,
  PAINTED_FILE,
  type Resource,
} from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import type { PagePainter } from './documents/laid-out.ts';
import { resolveStoragePaths } from './paths.ts';
import { encodeRgbaToPng } from './pdf/png-encoder.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { chapter, epub } from './test-epub.ts';
import { textPdf, uploadOf } from './test-pdf.ts';
import { createTestDir, removeTestDir } from './test-support.ts';
import { CHAPTER_LAYOUT, inkStroke, onLetters, pixelAt } from './testing/ink.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

let dir: string;
let db: FairuzDatabase;
let library: LibraryService;
let projectId: string;
let paths: ReturnType<typeof resolveStoragePaths>;
/** The HTML the desktop app was asked to draw, how, and with which files beside it. */
let painted: string[];
let works: PaintWork[];
let beside: string[][];

beforeEach(() => {
  dir = createTestDir('ink-pictures-');
  paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  db = new FairuzDatabase(paths.dbPath);
  projectId = db.createProject({ name: 'Biology' }).id;
  painted = [];
  works = [];
  beside = [];
  const painter: PagePainter = async ({ folder, files, work }) => {
    if (work.kind === 'look') return work.sources.map(() => []);
    painted.push(readFileSync(join(folder, files[work.source]!.name), 'utf8'));
    works.push(work);
    beside.push(Object.keys(files));
    writeFileSync(join(folder, PAINTED_FILE), await encodeRgbaToPng(new Uint8Array(16), 2, 2));
    return [];
  };
  library = new LibraryService(db, paths, new PdfiumService(), { painter });
  library.texts.useSecret('secret');
});
afterEach(async () => {
  await library.close();
  db.close();
  removeTestDir(dir);
});

const PAGES = [['A cell is the smallest living thing.'], ['Second page.']];
const addPdf = async (attributes = '', project = projectId): Promise<Resource> => {
  const sourcePath = join(dir, 'cells.pdf');
  writeFileSync(sourcePath, textPdf(PAGES, attributes));
  return library.importResource({ projectId: project, title: 'Cells', sourcePath });
};
const draw = (file: Resource, ...strokes: InkStroke[]) =>
  library.changeInk(file.id, { add: strokes, remove: [] });
const tool = async (name: string, input: object, project = projectId) => {
  const profile = new ProfileService(paths.profilePath);
  const { output, isError } = await new FairuzToolExecutor({ db, library, paths, profile }).execute(
    { projectId: project },
    name,
    input,
  );
  if (isError) throw new Error(JSON.stringify(output));
  return output as Record<string, unknown>;
};
/** The picture of a page as the tutor gets it. */
const seen = async (file: Resource, pageNum = 1) =>
  readFileSync((await library.renderPagePicture(file.id, pageNum, 72)).imagePath);
const rgb = (hex: string) =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
/** Whether a point has this color, within what smoothing its edge does to it. */
const has = (png: Buffer, x: number, y: number, hex: string) =>
  pixelAt(png, x, y).every((value, i) => Math.abs(value - rgb(hex)[i]!) < 24);

describe('the picture of a page', () => {
  it('has the ink on it, and all else as it was', async () => {
    const file = await addPdf();
    const clean = await seen(file);
    await draw(file, inkStroke({ color: 'blue' }));
    const inked = await seen(file);
    expect(has(clean, 0.5, 0.5, '#ffffff')).toBe(true);
    expect(has(inked, 0.5, 0.5, INK_ON_PAPER.blue)).toBe(true);
    // The words are in the upper part, where nothing was drawn.
    const top = (png: Buffer) =>
      Array.from({ length: 300 }, (_, i) => pixelAt(png, 0.1 + (i % 100) / 200, 0.1 + i / 6000));
    expect(top(inked)).toEqual(top(clean));
    expect(top(clean).some(([red]) => red < 128)).toBe(true);
    expect(
      (await seen(file, 2)).equals(
        readFileSync((await library.renderCachedPagePng(file.id, 2, 72)).imagePath),
      ),
    ).toBe(true);
  });

  it('has what was tidied, and every ink in its color', async () => {
    const file = await addPdf();
    const across = (y: number) =>
      [
        [0.2, y, 0.5],
        [0.8, y, 0.5],
      ] as InkStroke['points'];
    await draw(
      file,
      inkStroke({ kind: 'line', color: 'red', points: across(0.4) }),
      inkStroke({ kind: 'line', color: 'yellow', points: across(0.6) }),
    );
    const png = await seen(file);
    expect(has(png, 0.5, 0.4, INK_ON_PAPER.red)).toBe(true);
    expect(has(png, 0.5, 0.6, INK_ON_PAPER.yellow)).toBe(true);
  });

  it.each(['/Rotate 90', '/Rotate 180', '/Rotate 270', '/CropBox [100 100 400 500]'])(
    'has it where the learner sees it on a page with %s',
    async (attributes) => {
      const file = await addPdf(attributes);
      const points = [
        [0.1, 0.2, 0.5],
        [0.3, 0.2, 0.5],
      ] as InkStroke['points'];
      await draw(file, inkStroke({ kind: 'line', color: 'red', points }));
      const png = await seen(file);
      expect(has(png, 0.2, 0.2, INK_ON_PAPER.red)).toBe(true);
      for (const [x, y] of [
        [0.8, 0.2],
        [0.2, 0.8],
        [0.8, 0.8],
      ] as const) {
        expect(has(png, x, y, INK_ON_PAPER.red)).toBe(false);
      }
    },
  );

  it('shows the ink as it is now, and what is out of date goes at the next start', async () => {
    const file = await addPdf();
    const [first, second] = [inkStroke(), inkStroke({ color: 'red' })];
    await draw(file, first);
    const before = await library.renderPagePicture(file.id, 1, 72);
    expect((await library.renderPagePicture(file.id, 1, 72)).imagePath).toBe(before.imagePath);
    await library.changeInk(file.id, { add: [second], remove: [first.id] });
    const after = await library.renderPagePicture(file.id, 1, 72);
    expect(after.imagePath).not.toBe(before.imagePath);
    expect(has(readFileSync(after.imagePath), 0.5, 0.5, INK_ON_PAPER.red)).toBe(true);
    library.removeAbandonedFiles();
    expect([before, after].map(({ imagePath }) => existsSync(imagePath))).toEqual([false, false]);
  });

  it('keeps two projects with the same file apart', async () => {
    const other = db.createProject({ name: 'Chemistry' }).id;
    const [mine, theirs] = [await addPdf(), await addPdf('', other)];
    expect(theirs.sha256).toBe(mine.sha256);
    await draw(mine, inkStroke());
    expect(has(await seen(mine), 0.5, 0.5, INK_ON_PAPER.blue)).toBe(true);
    expect(has(await seen(theirs), 0.5, 0.5, '#ffffff')).toBe(true);
  });

  it('is clean where it stands for the file', async () => {
    const file = await addPdf();
    await draw(file, inkStroke());
    expect(has((await library.renderCachedPagePng(file.id, 1, 72)).png, 0.5, 0.5, '#ffffff')).toBe(
      true,
    );
  });

  it('goes with the file, also while another project has the same', async () => {
    const other = db.createProject({ name: 'Chemistry' }).id;
    const [mine] = [await addPdf(), await addPdf('', other)];
    await draw(mine, inkStroke());
    await seen(mine);
    const inked = () => readdirSync(paths.cropsDir).filter((name) => name.startsWith('ink_'));
    expect(inked()).toHaveLength(1);
    library.deleteResource(mine.id);
    expect(inked()).toEqual([]);
  });

  it('has it on a page of a comic', async () => {
    const viewport = '<meta name="viewport" content="width=800, height=600"/>';
    const comic = await library.importResource({
      projectId,
      fileName: 'Comic.epub',
      uploadId: await uploadOf(
        library,
        Buffer.from(
          epub({
            files: {
              'text/1.xhtml': chapter('<img src="../img/a.png" alt=""/>', viewport),
              'img/a.png': new Uint8Array([1]),
            },
            spine: '<itemref idref="c0" properties="rendition:layout-pre-paginated"/>',
          }),
        ),
      ),
    });
    await library.renderPagePicture(comic.id, 1, 72);
    await draw(comic, inkStroke({ color: 'violet' }), inkStroke({ kind: 'line', color: 'pink' }));
    await library.renderPagePicture(comic.id, 1, 72);
    const [clean, inked] = painted;
    expect(clean).not.toContain('<svg');
    const svg = /<svg[^>]*>.*?<\/svg>(?=<\/body>)/su.exec(inked!)![0];
    expect(svg).toContain('viewBox="0 0 1000 750"');
    expect(svg).toMatch(/width: ?800px !important; ?height: ?600px !important/);
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg).toContain(`fill: ${INK_ON_PAPER.violet} !important`);
    expect(svg).toContain(`stroke: ${INK_ON_PAPER.pink} !important`);
  });
});

describe('a picture of running text', () => {
  /** A chapter of three pages, with a picture on the first and one on the second. */
  const addNovel = async () => {
    const page = `<p>${'Sing in me, Muse, and tell. '.repeat(90)}</p>`;
    const picture = '<p><img src="../img/a.png" alt=""/></p>';
    const novel = epub({
      files: {
        'text/1.xhtml': chapter(
          picture + page + picture + page + page,
          '<link rel="stylesheet" href="../a.css"/>',
        ),
        'a.css': 'p { min-height: 50vh; margin: 1em }',
        'img/a.png': new Uint8Array([1]),
      },
    });
    const book = await library.importResource({
      projectId,
      fileName: 'Novel.epub',
      uploadId: await uploadOf(library, Buffer.from(novel)),
    });
    const { file } = (await library.texts.open(book.id))!;
    return { book, file };
  };
  const lastWork = () => works.at(-1)!;

  it('is of the page alone while nobody drew on it', async () => {
    const { book } = await addNovel();
    await draw(book, inkStroke({ on: onLetters(0, 9) }));
    await library.renderPagePicture(book.id, 3, 72);
    expect(lastWork().chapter).toBeUndefined();
    expect(lastWork().ink).toEqual([]);
    expect(painted.at(-1)).not.toContain('--fairuz-width');
  });

  it('is a piece of the whole chapter, laid out as when somebody drew in it', async () => {
    const { book, file } = await addNovel();
    const layout = { ...CHAPTER_LAYOUT, size: 24, width: 731.5, density: 1.25 };
    const at = file.pageStarts[1]!.at + 40;
    const near = { at, x: 0.25, y: 3.5 };
    await draw(
      book,
      inkStroke({ pageNum: 2, on: onLetters(at, at + 9, { layout, near }) }),
      inkStroke({ pageNum: 2, on: { in: 'picture', part: 0, picture: 1 }, color: 'red' }),
    );
    await library.renderPagePicture(book.id, 2, 96);

    const { start, end, pictures } = file.extentOf(2)!;
    expect(lastWork().chapter).toEqual({
      width: 731.5,
      density: 1.25,
      unit: 24 * 42,
      start,
      end,
      pictures,
      room: 10 * 1.5,
    });
    // Letters are as large as in a picture without ink.
    expect(lastWork().scale).toBeCloseTo(16 / 24);
    const html = painted.at(-1)!;
    expect(html).toContain('--fairuz-width: 731.5px');
    expect(html).toContain('--fairuz-zoom: 1.500');
    // All of it: where a line breaks depends on what is before it.
    expect(html.match(/Sing in me/g)).toHaveLength(270);
    const [onChapter, onPicture] = lastWork().ink!;
    expect(onChapter).toMatchObject({ picture: null, near });
    expect(onChapter!.paths).toContain(`fill: ${INK_ON_PAPER.blue} !important`);
    expect(onPicture).toMatchObject({ picture: 1, near: null });
    expect(onPicture!.paths).toContain(`fill: ${INK_ON_PAPER.red} !important`);
  });

  it('has the fonts and the styles of the window beside it', async () => {
    const { book } = await addNovel();
    await draw(book, inkStroke({ on: onLetters(0, 9) }));
    await library.renderPagePicture(book.id, 1, 72);
    const fonts = beside.at(-1)!.filter((path) => path.startsWith('fairuz/fonts/'));
    expect(fonts).toContain('fairuz/fonts/literata-latin-opsz-normal.woff2');
    expect(fonts).toContain('fairuz/fonts/noto-naskh-arabic-arabic-wght-normal.woff2');
    expect(fonts.some((path) => path.includes('onest'))).toBe(false);
    for (const path of fonts) expect(painted.at(-1)).toContain(`url('/${path}')`);
  });

  it('has the learner’s highlights where they are asked for', async () => {
    const { book, file } = await addNovel();
    const { part, start } = file.extentOf(2)!;
    const mark = async (from: number, to: number) => {
      const spot = { in: 'text' as const, part, start: from, end: to };
      await library.createCapture({
        projectId,
        resourceId: book.id,
        pageNum: file.pageOf(spot),
        spot,
        captureKind: 'text_highlight',
        extractedText: 'words',
        dpi: 144,
        createNewThread: false,
      });
    };
    const page = async (pageNum: number) => {
      await library.renderCachedPagePng(book.id, pageNum, 96, { withMarks: true });
      return painted.at(-1)!;
    };
    const marked = (html: string) =>
      [...html.matchAll(/<span style="background: #ffe48a[^"]*">([^<]*)<\/span>/g)].map(
        ([, words]) => words,
      );
    expect(marked(await page(2))).toEqual([]);
    // From the last three letters of the page before to the seventh of this one.
    await mark(start - 3, start + 7);
    const letters = (words: string) => words.replace(/\s/g, '');
    const withMarks = await page(2);
    const [here] = marked(withMarks);
    expect(letters(here!)).toHaveLength(7);
    const [before] = marked(await page(1));
    expect(letters(before!)).toHaveLength(3);
    // The words are the same with and without, and so is what the tutor looks at.
    const words = (html: string) => html.replace(/<style>.*?<\/style>|<[^>]*>/gsu, '');
    await library.renderPagePicture(book.id, 2, 72);
    expect(marked(painted.at(-1)!)).toEqual([]);
    expect(words(painted.at(-1)!)).toBe(words(withMarks));
  });

  it('leaves the text as it is when all of the ink is on its pictures', async () => {
    const { book } = await addNovel();
    await draw(book, inkStroke({ pageNum: 2, on: { in: 'picture', part: 0, picture: 1 } }));
    await library.renderPagePicture(book.id, 2, 72);
    expect(lastWork().chapter).toBeUndefined();
    // The first of those that are left on the page.
    expect(lastWork().ink).toMatchObject([{ picture: 0, near: null }]);
  });

  it('keeps what was drawn in one go together, and each go by itself', async () => {
    const { book } = await addNovel();
    const line = (y: number) => [[0.1, y, 0.5] as const, [0.2, y, 0.5] as const];
    const strokeAt = (y: number, letter: number) =>
      inkStroke({
        points: line(y).map((point) => [...point]),
        on: onLetters(letter, letter + 2, { near: { at: letter, x: 0.1, y } }),
      });
    await draw(book, strokeAt(0.1, 5), strokeAt(0.12, 40), strokeAt(0.9, 400));
    await library.renderPagePicture(book.id, 1, 72);
    expect(lastWork().ink!.map(({ near }) => near?.at)).toEqual([5, 400]);
  });

  it('goes with the letter of a drawing that began on the page before', async () => {
    const { book, file } = await addNovel();
    const { at } = file.pageStarts[1]!;
    const near = { at: at - 9, x: 0.2, y: 0.5 };
    await draw(
      book,
      inkStroke({ on: onLetters(at - 9, at - 2, { near }) }),
      inkStroke({ pageNum: 2, on: onLetters(at + 60, at + 70), color: 'red' }),
    );
    await library.renderPagePicture(book.id, 2, 72);
    expect(lastWork().ink).toMatchObject([{ near }]);
    // Only what is on this page is drawn.
    expect(lastWork().ink![0]!.paths.match(/<path/g)).toHaveLength(1);
  });

  it('goes by the first stroke when two windows began a chapter at once', async () => {
    const { book } = await addNovel();
    const layout = { ...CHAPTER_LAYOUT, width: 500 };
    await draw(
      book,
      inkStroke({ on: onLetters(0, 9) }),
      inkStroke({ on: onLetters(20, 30, { layout }) }),
    );
    await library.renderPagePicture(book.id, 1, 72);
    expect(lastWork().chapter?.width).toBe(CHAPTER_LAYOUT.width);
  });

  describe('for a passage', () => {
    const passage = (start: number, end: number, picture?: number) =>
      ({ in: 'text', part: 0, start, end, ...(picture === undefined ? {} : { picture }) }) as const;
    const capture = async (book: Resource, spot: ReturnType<typeof passage>) => {
      const { crop } = await library.createCapture({
        projectId,
        resourceId: book.id,
        pageNum: 1,
        spot,
        captureKind: spot.picture === undefined ? 'text_highlight' : 'crop',
        extractedText: 'Sing',
        dpi: 144,
        createNewThread: false,
      });
      return crop;
    };

    it('goes with one only when ink is on its words', async () => {
      const { book } = await addNovel();
      await draw(book, inkStroke({ on: onLetters(100, 120) }));
      expect((await capture(book, passage(130, 160))).imagePath).toBeNull();
      expect((await capture(book, passage(60, 100))).imagePath).toBeNull();
      expect(works).toEqual([]);
      expect((await capture(book, passage(110, 160))).imagePath).toContain('inked_');
      expect(lastWork().chapter).toMatchObject({ start: 110, end: 160, room: 9 });
    });

    it('is something the desktop app can draw, at any size of the text', async () => {
      const { book, file } = await addNovel();
      for (const [i, size] of [8, 14, 15, 64].entries()) {
        const { at } = file.pageStarts[2]!;
        await library.changeInk(book.id, { add: [], remove: ['one'] });
        const layout = { ...CHAPTER_LAYOUT, size };
        await draw(book, inkStroke({ id: 'one', on: onLetters(0, at, { layout }) }));
        expect((await capture(book, passage(10 * i, 10 * i + 5))).imagePath).not.toBeNull();
        const request = { kind: 'page_painter.request', id: 'a', folder: '/a', files: {} };
        const { error } = PagePainterRequestSchema.safeParse({ ...request, work: lastWork() });
        expect(error).toBeUndefined();
      }
    });

    it('still goes to a chat when its file is gone', async () => {
      const { book } = await addNovel();
      const crop = await capture(book, passage(10, 20));
      await draw(book, inkStroke({ on: onLetters(0, 30) }));
      const chat = db.createThread({
        projectId,
        resourceId: null,
        scope: 'project',
        title: 'Chat',
        pageNum: null,
        pinned: false,
      });
      library.texts.close();
      rmSync(book.filePath);
      await library.attachCapture(crop, chat.id);
      expect(db.listCrops({ projectId, threadId: chat.id })).toMatchObject([{ id: crop.id }]);
    });

    it('goes with one for ink on a picture between its words', async () => {
      const { book, file } = await addNovel();
      await draw(book, inkStroke({ pageNum: 2, on: { in: 'picture', part: 0, picture: 1 } }));
      const [, at] = file.parts[0]!.pictures;
      expect((await capture(book, passage(at! - 30, at! - 5))).imagePath).toBeNull();
      expect((await capture(book, passage(at! - 5, at! + 5))).imagePath).not.toBeNull();
      expect(lastWork().ink).toMatchObject([{ picture: 0 }]);
    });

    it('shows what was drawn on a picture, or over it', async () => {
      const { book, file } = await addNovel();
      const [first, at] = file.parts[0]!.pictures as [number, number];
      const onFirst = inkStroke({ on: { in: 'picture', part: 0, picture: 0 } });
      await draw(book, onFirst);
      const clean = await capture(book, passage(at, at, 1));
      expect(lastWork().ink).toEqual([]);
      const inked = await capture(book, passage(first, first, 0));
      expect(lastWork().ink).toMatchObject([{ picture: 0 }]);
      expect(inked.imagePath).not.toBe(clean.imagePath);

      await draw(book, inkStroke({ pageNum: 2, on: onLetters(at - 4, at + 4) }));
      await capture(book, passage(at, at, 1));
      expect(lastWork().chapter).toMatchObject({ start: at, end: at, pictures: [1, 2] });
    });
  });
});

describe('what the tutor is told', () => {
  it('gets the ink with a part of a page, at the same place', async () => {
    const file = await addPdf();
    await draw(file, inkStroke());
    const bbox = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };
    await tool('crop_region', { resourceId: file.id, pageNum: 1, bbox, dpi: 144 });
    const inked = readdirSync(paths.cropsDir).filter((name) => name.startsWith('inked_'));
    expect(inked).toHaveLength(1);
    const png = readFileSync(join(paths.cropsDir, inked[0]!));
    expect(has(png, 0.5, 0.5, INK_ON_PAPER.blue)).toBe(true);
    expect(has(png, 0.5, 0.1, '#ffffff')).toBe(true);
  });

  it('hears which pages were drawn on, without being sent them', async () => {
    const file = await addPdf();
    const drawings = async (pageNum: number) =>
      (await tool('read_pdf_page', { resourceId: file.id, pageNum }))['drawings'];
    expect(await drawings(2)).toBeUndefined();
    await draw(file, inkStroke({ pageNum: 2 }));
    expect(await drawings(1)).toBeUndefined();
    expect(await drawings(2)).toMatch(/drew on PDF page 2\..*render_pdf_page/);
  });
});
