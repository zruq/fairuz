import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DRAWN_ON_PAPER,
  type DrawnItem,
  type LaidItem,
  type PxBox,
  PAINTED_FILE,
  type PaintWork,
  type Resource,
  type Shares,
} from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import type { PagePainter } from './documents/laid-out.ts';
import { resolveStoragePaths } from './paths.ts';
import { encodeRgbaToPng } from './pdf/png-encoder.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { PIXELS, placesCountedBy } from './providers/places-in-pictures.ts';
import { attachmentText } from './providers/types.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { chapter, epub } from './test-epub.ts';
import { drawnPdf } from './test-pdf.ts';
import { createTestDir, removeTestDir } from './test-support.ts';
import { inkStroke, pixelAt } from './testing/ink.ts';
import { FairuzToolExecutor, type OpenItemRequest } from './tools/tool-handlers.ts';
import { laidOnServer } from './tutor-drawings/lines.ts';
import type { DrawResult } from './tutor-drawings/service.ts';

let dir: string;
let db: FairuzDatabase;
let library: LibraryService;
let executor: FairuzToolExecutor;
let projectId: string;
let threadId: string;
let shown: OpenItemRequest[];
let works: PaintWork[];
/** The files that the windows were told of. */
const changed: string[] = [];
/** The HTML that was painted. */
let painted: string[];

beforeEach(() => {
  dir = createTestDir('tutor-drawings-');
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  db = new FairuzDatabase(paths.dbPath);
  projectId = db.createProject({ name: 'Biology' }).id;
  threadId = addChat();
  shown = [];
  works = [];
  painted = [];
  const painter: PagePainter = async ({ folder, files, work }) => {
    if (work.kind === 'look') return work.sources.map(() => []);
    works.push(work);
    painted.push(readFileSync(join(folder, files[work.source]!.name), 'utf8'));
    const white = new Uint8Array(300 * 200 * 4).fill(255);
    writeFileSync(join(folder, PAINTED_FILE), await encodeRgbaToPng(white, 300, 200));
    return [];
  };
  library = new LibraryService(db, paths, new PdfiumService(), { painter });
  library.texts.useSecret('secret');
  executor = new FairuzToolExecutor({
    db,
    paths,
    library,
    profile: new ProfileService(paths.profilePath),
    onItemOpenRequested: (request) => shown.push(request),
    onTutorDrawingsChanged: (_, resourceId) => changed.push(resourceId),
  });
});
afterEach(async () => {
  await library.close();
  db.close();
  removeTestDir(dir);
});

const addChat = () =>
  db.createThread({
    projectId,
    scope: 'project',
    title: 'Chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  }).id;

/** Pages of 600 × 800 points: 1 has a paragraph and a figure with a label, 2 is full of print. */
async function addBook(): Promise<Resource> {
  const sourcePath = join(dir, 'cells.pdf');
  const paragraph = [
    'Every plant is made of cells, and each of them has its parts and',
    'its work to do. The nucleus holds the plans of the whole plant, and',
    'the wall keeps the cell in shape when it is full of water.',
  ];
  writeFileSync(
    sourcePath,
    drawnPdf([
      {
        words: [
          ...paragraph.map((line, i): [number, number, string] => [60, 700 - i * 16, line]),
          [400, 420, 'chloroplast'],
        ],
        // A cell: four thin sides.
        strokes: [
          [200, 300, 160, 2],
          [200, 400, 160, 2],
          [200, 300, 2, 100],
          [360, 300, 2, 100],
        ],
      },
      {
        words: Array.from({ length: 65 }, (_, i): [number, number, string] => [
          10,
          785 - i * 12,
          'words and words and words and words and words and words and words and words and words and words',
        ]),
      },
    ]),
  );
  return library.importResource({ projectId, title: 'Cells', sourcePath });
}

const call = async (tool: string, input: object, scope: object = {}) => {
  const { output, isError, images } = await executor.execute(
    { projectId, threadId, turnId: 't1', places: PIXELS, ...scope },
    tool,
    input,
  );
  if (isError) throw new Error((output as { error: string }).error);
  return { output: output as Record<string, unknown>, images: images ?? [] };
};
const draw = async (
  file: Resource,
  items: unknown[],
  more: Record<string, unknown> = {},
  scope: object = {},
) => {
  const input = { resourceId: file.id, pageNum: 1, items, ...more };
  const { output, images } = await call('draw_on_page', input, scope);
  return { ...(output as unknown as DrawResult), image: images[0]?.imagePath };
};
const look = (file: Resource, pageNum = 1) =>
  call('render_pdf_page', { resourceId: file.id, pageNum });
const saved = (file: Resource) => db.tutorDrawings.list(file.id);
const boxOf = (item: DrawnItem | undefined): Shares | null =>
  item && 'on' in item && item.on.in !== 'words' ? item.on.box : null;
/** The cell on page 1, in pixels of a page of 1200 × 1600. */
const CELL = [400, 796, 724, 1000];

describe('drawing by pixels', () => {
  it('needs a look at the page first, and says how large its picture is', async () => {
    const book = await addBook();
    const { notDrawn, drew } = await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
    expect(drew).toBeUndefined();
    expect(notDrawn).toEqual([{ item: 1, why: expect.stringContaining('render_pdf_page') }]);
    const { output } = await look(book);
    expect(output.pages).toMatchObject([{ pageNum: 1, width: 1200, height: 1600 }]);
    // Another chat has not looked.
    const other = await draw(
      book,
      [{ draw: 'ring', on: { box: CELL } }],
      {},
      { threadId: addChat() },
    );
    expect(other.drew).toBeUndefined();
  });

  it('is looked at once more before the learner sees it', async () => {
    const book = await addBook();
    await look(book);
    const { drew, picture, image, note } = await draw(book, [
      { draw: 'ring', on: { box: CELL }, label: 'Cell', number: 1 },
    ]);
    expect(drew).toMatchObject({ resourceId: book.id, pageNum: 1, numbers: [1] });
    expect(note).toContain(`instead="${drew!.drawingId}"`);
    const png = readFileSync(image!);
    expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual(picture);
    expect(saved(book)).toEqual([]);
    expect(shown).toEqual([]);

    executor.drawings.goesOn('t1');
    const [drawing] = saved(book);
    expect(drawing).toMatchObject({ id: drew!.drawingId, state: 'pointed', threadId });
    const box = boxOf(drawing!.items[0]);
    expect(box!.x).toBeCloseTo(400 / 1200);
    expect(box!.y).toBeCloseTo(796 / 1600);
    expect(box!.width).toBeCloseTo(324 / 1200);
    expect(shown).toEqual([
      {
        projectId,
        threadId,
        turnId: 't1',
        item: { kind: 'pdf', id: book.id, page: 1, drawing: drew!.drawingId },
        beside: true,
        onlyIfShown: true,
      },
    ]);
  });

  it('shows the tutor its line round the thing, in the picture for the second look', async () => {
    const book = await addBook();
    await look(book);
    const { image, picture } = await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
    const png = readFileSync(image!);
    const { width, height } = picture!;
    const turquoise = [1, 3, 5].map((at) => Number.parseInt(DRAWN_ON_PAPER.slice(at, at + 2), 16));
    const isLine = (x: number, y: number) =>
      pixelAt(png, x / width, y / height).every((value, i) => Math.abs(value - turquoise[i]!) < 30);
    const middle = Math.round(height / 2);
    const across = Array.from({ length: width }, (_, x) => x).filter((x) => isLine(x, middle));
    // Once on its left and once on its right, about as far from the middle.
    expect(across.length).toBeGreaterThan(2);
    const [left, right] = [across[0]!, across.at(-1)!];
    expect(left).toBeGreaterThan(20);
    expect(Math.abs(left + right - width)).toBeLessThan(30);
  });

  it('can be put right once, in pixels of that picture', async () => {
    const book = await addBook();
    await look(book);
    // Too far to the right by half of it.
    const wrong = await draw(book, [{ draw: 'ring', on: { box: [560, 796, 884, 1000] } }]);
    const { width, height } = wrong.picture!;
    const right = await draw(
      book,
      [{ draw: 'ring', on: { box: [0, height * 0.4, width / 2, height * 0.6] } }],
      { instead: wrong.drew!.drawingId },
    );
    expect(right.image).toBeUndefined();
    expect(right.drew!.drawingId).toBe(wrong.drew!.drawingId);
    const [drawing, ...others] = saved(book);
    expect(others).toEqual([]);
    const box = boxOf(drawing!.items[0])!;
    // The picture showed the part around it, whose middle is that of what was drawn.
    expect(box.x + box.width).toBeCloseTo((560 + 884) / 2 / 1200, 2);
    expect(box.y + box.height / 2).toBeCloseTo((796 + 1000) / 2 / 1600, 2);
    expect(shown).toHaveLength(1);
    // What was wrong does not come back with the reply.
    executor.drawings.goesOn('t1');
    expect(saved(book)).toEqual([drawing]);
    expect(shown).toHaveLength(1);
  });

  it('can be put right in pixels of a closer look', async () => {
    const book = await addBook();
    await look(book);
    const wrong = await draw(book, [{ draw: 'ring', on: { box: [560, 796, 884, 1000] } }]);
    const { output } = await call('crop_region', {
      resourceId: book.id,
      pageNum: 1,
      bbox: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 },
      dpi: 144,
    });
    const { drew, image } = await draw(book, [{ draw: 'ring', on: { box: [0, 0, 300, 200] } }], {
      instead: wrong.drew!.drawingId,
      cropId: output.cropId,
    });
    expect(drew!.drawingId).toBe(wrong.drew!.drawingId);
    // Aimed at in another picture, it is looked at again like any other.
    expect(image).toBeDefined();
    expect(saved(book)).toEqual([]);
    executor.drawings.goesOn('t1');
    expect(boxOf(saved(book)[0]!.items[0])).toEqual({
      x: 0.25,
      y: 0.5,
      width: 0.25,
      height: 0.125,
    });
  });

  it('goes by the picture that was looked at last', async () => {
    const book = await addBook();
    await look(book);
    const wrong = await draw(book, [{ draw: 'ring', on: { box: [560, 796, 884, 1000] } }]);
    const instead = wrong.drew!.drawingId;
    // It takes another look at the page before it puts that right, in pixels of the page.
    await look(book);
    const right = await draw(book, [{ draw: 'ring', on: { box: CELL } }], { instead });
    expect(right.drew!.drawingId).toBe(instead);
    expect(right.image).toBeDefined();
    expect(saved(book)).toEqual([]);
    executor.drawings.goesOn('t1');
    expect(boxOf(saved(book)[0]!.items[0])!.x).toBeCloseTo(400 / 1200);
  });

  it('is another drawing on another page, which is looked at by itself', async () => {
    const book = await addBook();
    await look(book);
    const { drew: first } = await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
    const more = { instead: first!.drawingId, pageNum: 2 };
    const arrow = [{ draw: 'arrow', to: { point: [1190, 1590] } }];
    // The first is not right, and there is nothing in its place yet.
    const vain = await draw(book, arrow, more);
    expect(vain.drew).toBeUndefined();
    expect(vain.takenBack).toBe(first!.drawingId);
    await look(book, 2);
    const second = await draw(book, arrow, more);
    expect(second.image).toBeDefined();
    executor.drawings.goesOn('t1');
    expect(saved(book)).toMatchObject([{ id: second.drew!.drawingId, pageNum: 2 }]);
  });

  it('waits for the reply, and not only for a remark before a correction', async () => {
    const book = await addBook();
    await look(book);
    await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
    executor.drawings.writes('t1', 'That is a little off, let me put it right.');
    expect(saved(book)).toEqual([]);
    executor.drawings.writes(
      't1',
      'The cell is the smallest thing that lives by itself. '.repeat(2),
    );
    expect(saved(book)).toHaveLength(1);
  });

  it('counts only what the tutor looked at itself, and not a helper of it', async () => {
    const book = await addBook();
    const input = { resourceId: book.id, pageNum: 1 };
    await call('render_pdf_page', input, { tools: new Set(['render_pdf_page']) });
    const { drew } = await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
    expect(drew).toBeUndefined();
  });

  it('is not drawn once the reply is stopped, by words either', async () => {
    const book = await addBook();
    const stop = new AbortController();
    const items = [{ draw: 'ring', on: { firstWords: 'chloroplast' } }];
    const drawing = draw(book, items, {}, { signal: stop.signal });
    stop.abort();
    await expect(drawing).rejects.toThrow('over');
    expect(saved(book)).toEqual([]);
    expect(shown).toEqual([]);
  });

  it('keeps its words clear of what was drawn there before', async () => {
    const book = await addBook();
    const items = [{ draw: 'ring', on: { firstWords: 'chloroplast' }, label: 'makes sugar' }];
    await draw(book, items, { asked: true });
    await draw(book, [{ ...items[0], label: 'is green' }], { asked: true });
    const boxes = saved(book).map(({ items: drawn, papers }) => {
      const [{ label }] = laidOnServer(drawn, papers[0]!) as [LaidItem];
      return label!.box;
    });
    const [a, b] = boxes as [PxBox, PxBox];
    const isApart =
      a.x + a.width <= b.x ||
      b.x + b.width <= a.x ||
      a.y + a.height <= b.y ||
      b.y + b.height <= a.y;
    expect(isApart).toBe(true);
  });

  it('is never seen when it is taken back or the reply is stopped', async () => {
    const book = await addBook();
    await look(book);
    const { drew } = await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
    await draw(book, [], { instead: drew!.drawingId });
    executor.drawings.goesOn('t1');
    await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
    executor.releaseTurnBudget('t1');
    executor.drawings.goesOn('t1');
    expect(saved(book)).toEqual([]);
    expect(shown).toEqual([]);
  });

  it('takes pixels of a part of the page that was looked at', async () => {
    const book = await addBook();
    const { output } = await call('crop_region', {
      resourceId: book.id,
      pageNum: 1,
      bbox: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 },
      dpi: 144,
    });
    expect(output).toMatchObject({ width: 600, height: 400 });
    const item = { draw: 'arrow', to: { point: [300, 200] } };
    const { drew } = await draw(book, [item], { cropId: output.cropId });
    expect(drew).toBeDefined();
    executor.drawings.goesOn('t1');
    const [arrow] = saved(book)[0]!.items;
    expect(arrow).toMatchObject({
      kind: 'arrow',
      from: null,
      to: { in: 'page', box: { x: 0.5, y: 0.625, width: 0, height: 0 } },
    });
    const elsewhere = await draw(book, [item], { cropId: output.cropId, pageNum: 2 });
    expect(elsewhere.notDrawn![0]!.why).toContain('cropId');
  });

  it('refuses what is outside of the picture, and draws the rest', async () => {
    const book = await addBook();
    await look(book);
    const { drew, notDrawn } = await draw(book, [
      { draw: 'ring', on: { box: [1300, 100, 1500, 200] } },
      { draw: 'circle', on: { box: CELL } },
      { draw: 'ring', on: { box: CELL } },
    ]);
    expect(drew).toBeDefined();
    expect(notDrawn!.map(({ item }) => item)).toEqual([1, 2]);
    expect(notDrawn![0]!.why).toContain('1200 × 1600');
  });
});

describe('drawing by words', () => {
  it('is there at once, without a second look, and an AI that sees no pictures can do it', async () => {
    const book = await addBook();
    const on = { firstWords: 'chloroplast' };
    const { drew, image } = await draw(book, [{ draw: 'ring', on }], {}, { places: null });
    expect(image).toBeUndefined();
    const [drawing] = saved(book);
    // The label of a figure has room round it.
    expect(drawing).toMatchObject({ id: drew!.drawingId, items: [{ kind: 'ring' }] });
    expect(shown).toHaveLength(1);
  });

  it('draws only a line and a number between lines of text', async () => {
    const book = await addBook();
    const nucleus = { firstWords: 'The nucleus holds the plans' };
    const { underlined, numbersForLabels, notDrawn, drew } = await draw(book, [
      { draw: 'ring', on: nucleus, label: 'the core' },
      { draw: 'arrow', from: { firstWords: 'chloroplast' }, to: nucleus },
    ]);
    expect(underlined).toEqual([1]);
    expect(numbersForLabels).toEqual([{ label: 'the core', number: 1 }]);
    expect(notDrawn).toEqual([{ item: 2, why: expect.stringContaining('Underline') }]);
    expect(drew!.numbers).toEqual([1]);
    const [item] = saved(book)[0]!.items;
    expect(item).toMatchObject({ kind: 'underline', number: 1 });
    expect(item).not.toHaveProperty('label');
  });

  it('underlines the words when an area over running text is named in pixels', async () => {
    const book = await addBook();
    await look(book);
    // The second line of the paragraph.
    const { underlined } = await draw(book, [{ draw: 'ring', on: { box: [120, 206, 700, 236] } }]);
    expect(underlined).toEqual([1]);
    executor.drawings.goesOn('t1');
    const [item] = saved(book)[0]!.items;
    const spot = item && 'on' in item && item.on.in === 'words' ? item.on.spot : null;
    expect(spot).toMatchObject({ in: 'page', boxes: [expect.anything()] });
    // For lists, screen readers, and the side its number goes on.
    expect(item).toMatchObject({
      on: { text: expect.stringContaining('nucleus holds the plans') },
    });
  });

  it('says which words are not there', async () => {
    const book = await addBook();
    const { notDrawn, note } = await draw(book, [
      { draw: 'underline', on: { firstWords: 'mitochondria' } },
    ]);
    expect(notDrawn![0]!.why).toContain('not found');
    expect(note).toContain('Nothing was drawn');
    expect(saved(book)).toEqual([]);
  });

  it('gives a label a number on a page with no room for words', async () => {
    const book = await addBook();
    await look(book, 2);
    const items = [{ draw: 'label', on: { point: [600, 800] }, label: 'Too long to fit' }];
    const { numbersForLabels } = await draw(book, items, { pageNum: 2 });
    expect(numbersForLabels).toEqual([{ label: 'Too long to fit', number: 1 }]);
  });
});

/** Whichever model draws, it means the same cell and the same corner of it, in its own way. */
describe('a place in a picture', () => {
  const GEMINI = placesCountedBy('gemini-4-neon-high');
  const OLD_CLAUDE = placesCountedBy('claude-sonnet-4-6');
  const THE_CELL = { x: 400 / 1200, y: 796 / 1600, width: 324 / 1200, height: 204 / 1600 };

  const expectTheCell = (file: Resource) => {
    const box = boxOf(saved(file)[0]!.items[0])!;
    for (const side of ['x', 'y', 'width', 'height'] as const) {
      expect(box[side]).toBeCloseTo(THE_CELL[side], 2);
    }
  };

  it('is from 0 to 1000 and y first for Gemini, which is told no pixels', async () => {
    const book = await addBook();
    const scope = { places: GEMINI };
    const { output } = await call('render_pdf_page', { resourceId: book.id, pageNum: 1 }, scope);
    expect((output.pages as object[])[0]).not.toHaveProperty('width');
    const items = [
      { draw: 'ring', on: { box: [497.5, 333, 625, 603] } },
      { draw: 'arrow', to: { point: [497.5, 333] } },
      {
        draw: 'curve',
        through: [
          [497.5, 333],
          [625, 603],
        ],
      },
      { draw: 'ring', on: { box: [497.5, 333, 1700, 603] } },
    ];
    const { image, note, notDrawn, ...rest } = await draw(book, items, {}, scope);
    // It gets the second look as well.
    expect(image).toBeDefined();
    expect(rest).not.toHaveProperty('picture');
    expect(note).not.toContain('pixels');
    expect(notDrawn).toEqual([{ item: 4, why: expect.stringContaining('0 to 1000') }]);
    executor.drawings.goesOn('t1');
    expectTheCell(book);
    const [, arrow, curve] = saved(book)[0]!.items;
    const corner = { x: expect.closeTo(0.333, 3), y: expect.closeTo(0.4975, 3) };
    expect(arrow).toMatchObject({ to: { box: corner } });
    expect(curve).toMatchObject({ through: [{ box: corner }, {}] });
  });

  it('is put right in the second look in the same way', async () => {
    const book = await addBook();
    const scope = { places: GEMINI };
    await call('render_pdf_page', { resourceId: book.id, pageNum: 1 }, scope);
    const wrong = await draw(
      book,
      [{ draw: 'ring', on: { box: [100, 100, 200, 300] } }],
      {},
      scope,
    );
    const more = { instead: wrong.drew!.drawingId };
    const right = await draw(book, [{ draw: 'ring', on: { box: [0, 0, 500, 1000] } }], more, scope);
    expect(right.image).toBeUndefined();
    // The upper half of what the second look showed, and not its left half.
    const box = boxOf(saved(book)[0]!.items[0])!;
    expect(box.width).toBeGreaterThan(0.4);
    expect(box.height).toBeCloseTo(box.width / 2, 2);
  });

  it('is of the smaller picture that an older Claude gets, whose size it is told', async () => {
    const book = await addBook();
    const scope = { places: OLD_CLAUDE };
    const { output } = await call('render_pdf_page', { resourceId: book.id, pageNum: 1 }, scope);
    const [{ width, height }] = output.pages as [{ width: number; height: number }];
    expect(width).toBeLessThan(1000);
    const box = [
      (400 * width) / 1200,
      (796 * height) / 1600,
      (724 * width) / 1200,
      (1000 * height) / 1600,
    ];
    await draw(book, [{ draw: 'ring', on: { box } }], {}, scope);
    executor.drawings.goesOn('t1');
    expectTheCell(book);
  });

  it('is described in the way of each model', async () => {
    const describedFor = async (places: object | null) => {
      const tools = await executor.toolsFor({
        projectId,
        threadId,
        places: places as typeof PIXELS,
      });
      return JSON.stringify(tools.find(({ name }) => name === 'draw_on_page'));
    };
    expect(await describedFor(PIXELS)).toMatch(/\[left, top, right, bottom\].*pixels/);
    expect(await describedFor(GEMINI)).toMatch(/\[ymin, xmin, ymax, xmax\].*normalized to 0-1000/);
    expect(await describedFor(GEMINI)).not.toMatch(/pixel/);
    expect(await describedFor(null)).not.toMatch(/pixel|cropId|curve|0-1000/);
  });
});

describe('an AI that sees no pictures', () => {
  it('is told of no places in them, and gets nowhere with them', async () => {
    const book = await addBook();
    await look(book);
    const { drew, notDrawn } = await draw(
      book,
      [{ draw: 'ring', on: { box: CELL } }],
      {},
      { places: null },
    );
    expect(drew).toBeUndefined();
    expect(notDrawn).toHaveLength(1);
  });
});

describe('a drawing that was asked for', () => {
  const ring = [{ draw: 'ring', on: { firstWords: 'chloroplast' }, label: 'here' }];

  /** What became of each drawing, by its id. */
  const statesIn = (file: Resource) =>
    Object.fromEntries(saved(file).map(({ id, state }) => [id, state]));
  const NOT_THERE = [{ draw: 'ring', on: { firstWords: 'mitochondria' } }];

  it('is there again when the reply that drew it anew breaks off, and is asked for again', async () => {
    const book = await addBook();
    const { drew: first } = await draw(book, ring, { asked: true }, { turnId: 't0' });
    const more = { instead: first!.drawingId };
    db.insertMessage({ threadId, role: 'user', content: 'Better!', turnId: 't1' });
    // It was stopped before it wrote anything, so there is no message of it.
    await draw(book, ring, more);
    const question = db.listMessages(threadId)[0]!;
    const { drawnOn } = db.rewindThreadToMessage({
      threadId,
      messageId: question.id,
      turnId: 't2',
    });
    expect(drawnOn).toEqual([book.id]);
    expect(statesIn(book)).toEqual({ [first!.drawingId]: 'kept' });
  });

  it('is not lost to a correction that finds nothing, or that is taken back', async () => {
    const book = await addBook();
    const { drew: first } = await draw(book, ring, { asked: true }, { turnId: 't0' });
    const { drew: second } = await draw(book, ring, { instead: first!.drawingId });
    const failed = await draw(book, NOT_THERE, { instead: second!.drawingId });
    expect(failed.takenBack).toBeUndefined();
    expect(failed.note).toContain('still there');
    expect(statesIn(book)).toEqual({
      [first!.drawingId]: 'replaced',
      [second!.drawingId]: 'kept',
    });
    expect((await draw(book, [], { instead: second!.drawingId })).takenBack).toBe(
      second!.drawingId,
    );
    expect(statesIn(book)).toEqual({ [first!.drawingId]: 'kept' });
  });

  it('is one drawing, by whichever of its names it is drawn anew', async () => {
    const book = await addBook();
    const { drew: first } = await draw(book, ring, { asked: true }, { turnId: 't0' });
    const instead = first!.drawingId;
    const { drew: second } = await draw(book, ring, { instead });
    // A third reply still calls it by its first name.
    const { drew: third } = await draw(book, ring, { instead }, { turnId: 't2' });
    expect(statesIn(book)).toEqual({
      [instead]: 'replaced',
      [second!.drawingId]: 'replaced',
      [third!.drawingId]: 'kept',
    });
    db.tutorDrawings.forgetReplies(threadId, ['t2']);
    expect(statesIn(book)).toEqual({ [instead]: 'replaced', [second!.drawingId]: 'kept' });
    // The same while nobody has seen the new one.
    const scope = { turnId: 't3' };
    await look(book);
    const aimed = [{ draw: 'ring', on: { box: CELL } }];
    const { drew: fourth } = await draw(book, aimed, { instead: second!.drawingId }, scope);
    const right = await draw(book, ring, { instead: second!.drawingId }, scope);
    expect(right.drew!.drawingId).toBe(fourth!.drawingId);
    executor.drawings.goesOn('t3');
    expect(Object.values(statesIn(book)).filter((state) => state === 'kept')).toHaveLength(1);
  });

  it('says of both files that they changed when it moves from one to the other', async () => {
    const [one, other] = [await addBook(), await addBook()];
    const { drew: first } = await draw(one, ring, { asked: true }, { turnId: 't0' });
    changed.splice(0);
    await draw(other, ring, { instead: first!.drawingId });
    expect(changed.toSorted()).toEqual([one.id, other.id].toSorted());
    expect(db.tutorDrawings.forgetReplies(threadId, ['t1']).toSorted()).toEqual(
      [one.id, other.id].toSorted(),
    );
  });

  it('says which one it was put right with, when that is on another page', async () => {
    const book = await addBook();
    const { drew: first } = await draw(book, ring, { asked: true });
    await look(book, 2);
    const arrow = [{ draw: 'arrow', to: { point: [600, 800] } }];
    const more = { instead: first!.drawingId, pageNum: 2, asked: true };
    expect((await draw(book, arrow, more)).takenBack).toBe(first!.drawingId);
    executor.drawings.goesOn('t1');
    expect(shown.at(-1)).toMatchObject({ insteadOf: first!.drawingId, item: { page: 2 } });
  });

  it('stays, and the tutor sees it and knows that it is its own', async () => {
    const book = await addBook();
    const before = await look(book);
    expect(before.output).not.toHaveProperty('yourDrawings');
    const clean = readFileSync(before.images[0]!.imagePath);
    const { drew } = await draw(book, ring, { asked: true });
    expect(shown[0]).toMatchObject({ onlyIfShown: false });
    const after = await look(book);
    expect(after.output.yourDrawings).toContain(drew!.drawingId);
    expect(after.output.yourDrawings).toContain('saying "here"');
    expect(readFileSync(after.images[0]!.imagePath).equals(clean)).toBe(false);
    const { output } = await call('read_pdf_page', { resourceId: book.id, pageNum: 1 });
    expect(output.yourDrawings).toContain('ring');
    // A part of the page has it too, where it goes over that.
    const part = async (y: number) => {
      const bbox = { x: 0.5, y, width: 0.4, height: 0.2 };
      const input = { resourceId: book.id, pageNum: 1, bbox, dpi: 72 };
      const { images } = await call('crop_region', input);
      return readFileSync(images[0]!.imagePath);
    };
    const [over, beside] = [await part(0.4), await part(0.75)];
    db.tutorDrawings.change([drew!.drawingId], 'removed');
    expect((await part(0.4)).equals(over)).toBe(false);
    expect((await part(0.75)).equals(beside)).toBe(true);
    // One that only points is not there anymore by the next question.
    db.tutorDrawings.change([drew!.drawingId], 'pointed');
    expect((await look(book)).output).not.toHaveProperty('yourDrawings');
  });

  it('outlives its chat, and one that only pointed does not', async () => {
    const book = await addBook();
    const { drew: kept } = await draw(book, ring, { asked: true });
    await draw(book, ring);
    expect(saved(book)).toHaveLength(2);
    db.deleteThread(threadId);
    expect(saved(book)).toMatchObject([{ id: kept!.drawingId, threadId: null, state: 'kept' }]);
    db.deleteResource(book.id);
    expect(saved(book)).toEqual([]);
  });

  it('goes with a reply that is redone, unless the learner kept it themselves', async () => {
    const book = await addBook();
    db.insertMessage({ threadId, role: 'user', content: 'Draw!', turnId: 't0' });
    const asked = db.listMessages(threadId)[0]!;
    db.insertMessage({ threadId, role: 'assistant', content: 'There.', turnId: 't1' });
    const { drew: byReply } = await draw(book, ring, { asked: true });
    const { drew: pointed } = await draw(book, ring);
    db.tutorDrawings.change([pointed!.drawingId], 'kept');
    const { drawnOn } = db.rewindThreadToMessage({
      threadId,
      messageId: asked.id,
      turnId: 't2',
    });
    expect(drawnOn).toEqual([book.id]);
    expect(saved(book).map(({ id }) => id)).toEqual([pointed!.drawingId]);
    expect(byReply).toBeDefined();
  });

  it('can be drawn anew or taken off by the tutor, and only in its own chat', async () => {
    const book = await addBook();
    const { drew: first } = await draw(book, ring, { asked: true });
    // In the same reply it stays the same drawing.
    const again = await draw(book, ring, { instead: first!.drawingId });
    expect(again.drew!.drawingId).toBe(first!.drawingId);
    expect(saved(book)).toMatchObject([{ id: first!.drawingId, state: 'kept' }]);
    // In a later one it is another, and the first is there again when that is redone.
    const { drew: second } = await draw(
      book,
      ring,
      { instead: first!.drawingId },
      { turnId: 't2' },
    );
    const states = () => Object.fromEntries(saved(book).map(({ id, state }) => [id, state]));
    expect(states()).toEqual({ [first!.drawingId]: 'replaced', [second!.drawingId]: 'kept' });
    expect(db.tutorDrawings.forgetReplies(threadId, ['t2'])).toEqual([book.id]);
    expect(states()).toEqual({ [first!.drawingId]: 'kept' });

    const other = { threadId: addChat() };
    await expect(draw(book, [], { instead: first!.drawingId }, other)).rejects.toThrow('items');
    // Taken off by a later reply, it can be brought back under its own.
    await draw(book, [], { instead: first!.drawingId }, { turnId: 't3' });
    expect(states()).toEqual({ [first!.drawingId]: 'removed' });
  });
});

describe('a text', () => {
  async function addNovel(): Promise<Resource> {
    const sourcePath = join(dir, 'novel.epub');
    const words = 'It was a bright cold day in April, and the clocks were striking.';
    const book = epub({
      files: {
        'text/one.xhtml': chapter(
          `<p>${words}</p><p><img src="../img/a.png" alt="A clock"/></p><p>Then</p><p><img src="../img/a.png" alt="Another"/></p>`,
        ),
        'img/a.png': await encodeRgbaToPng(new Uint8Array(300 * 200 * 4).fill(255), 300, 200),
      },
      manifest: '<item id="a" href="img/a.png" media-type="image/png"/>',
    });
    writeFileSync(sourcePath, book);
    return library.importResource({ projectId, title: 'Novel', sourcePath });
  }

  it('is drawn on by its letters', async () => {
    const novel = await addNovel();
    const items = [{ draw: 'ring', on: { firstWords: 'the clocks were striking' }, number: 3 }];
    await draw(novel, items);
    const [drawing] = saved(novel);
    expect(drawing!.papers).toEqual([]);
    expect(drawing!.items).toMatchObject([
      { kind: 'underline', number: 3, on: { in: 'words', spot: { in: 'text', part: 0 } } },
    ]);
  });

  it('has its pictures drawn on as a whole, or in pixels of one that was looked at', async () => {
    const novel = await addNovel();
    await draw(novel, [{ draw: 'ring', on: { picture: 1 } }], {}, { places: null });
    expect(saved(novel)[0]!.items).toMatchObject([
      { kind: 'frame', on: { in: 'picture', part: 0, picture: 0, box: { width: 1 } } },
    ]);
    // The page as a picture has other lines than the learner's.
    await look(novel);
    const on = { point: [150, 50] };
    const { notDrawn } = await draw(novel, [{ draw: 'tick', on }]);
    expect(notDrawn![0]!.why).toContain('crop_region');

    const { output } = await call('crop_region', {
      resourceId: novel.id,
      pageNum: 1,
      picture: 1,
    });
    expect(output).toMatchObject({ width: 300, height: 200 });
    // Nothing of the book's page is around it, whose size would count as the picture's.
    expect(painted.at(-1)).toMatch(/html, body \{[^}]* height: auto !important;/);
    const { picture } = await draw(novel, [{ draw: 'tick', on }], { cropId: output.cropId });
    expect(picture).toEqual({ width: 300, height: 200 });
    expect(works.at(-1)!.ink).toMatchObject([{ picture: 0, near: null }]);
    // With all of another picture framed as well, the look is still at the one that was aimed at.
    const other = { draw: 'tick', on: { point: [60, 150] } };
    const both = [{ draw: 'frame', on: { picture: 2 } }, other];
    await draw(novel, both, { cropId: output.cropId });
    const [only, ...others] = works.at(-1)!.ink!;
    expect(others).toEqual([]);
    // The tick, near the left, and no frame around all of it.
    expect(only!.bounds.right).toBeLessThan(300);
    executor.drawings.goesOn('t1');
    expect(saved(novel).at(1)!.items).toMatchObject([
      { kind: 'tick', on: { in: 'picture', picture: 0, box: { x: 0.5, y: 0.25, width: 0 } } },
    ]);
  });
});

/** Two pages of a fixed size, each with a picture. */
async function addComic(): Promise<Resource> {
  const sourcePath = join(dir, 'comic.epub');
  const head = '<meta name="viewport" content="width=600, height=2400"/>';
  const page = (name: string) =>
    chapter(`<p>Page ${name}</p><img src="../img/a.png" alt="A figure"/>`, head);
  writeFileSync(
    sourcePath,
    epub({
      files: {
        'text/one.xhtml': page('one'),
        'text/two.xhtml': page('two'),
        'img/a.png': await encodeRgbaToPng(new Uint8Array(300 * 200 * 4).fill(255), 300, 200),
      },
      manifest: '<item id="a" href="img/a.png" media-type="image/png"/>',
      spine:
        '<itemref idref="c0" properties="rendition:layout-pre-paginated"/><itemref idref="c1"/>',
    }),
  );
  return library.importResource({ projectId, title: 'Comic', sourcePath });
}

it('draws on a picture in a page of a fixed size where that picture is', async () => {
  const comic = await addComic();
  expect((await library.fileText(comic))!.sizeOfPage(1)).toEqual({ width: 600, height: 2400 });
  await draw(comic, [{ draw: 'ring', on: { picture: 1 } }], { asked: true });
  await look(comic);
  // Not over all of the page.
  expect(works.at(-1)).toMatchObject({ longest: 2000, ink: [{ picture: 0 }] });
});

it('asks for another look at a picture that would show more by now', async () => {
  const comic = await addComic();
  const { output } = await call('crop_region', { resourceId: comic.id, pageNum: 1, picture: 1 });
  const tick = [{ draw: 'tick', on: { point: [150, 50] } }];
  expect((await draw(comic, tick, { cropId: output.cropId })).drew).toBeDefined();
  // Now something is on the page around it, and a picture of it is one of all of the page.
  await look(comic);
  await draw(comic, [{ draw: 'ring', on: { box: [10, 10, 60, 60] } }], { asked: true });
  executor.drawings.goesOn('t1');
  const { notDrawn } = await draw(comic, tick, { cropId: output.cropId });
  expect(notDrawn![0]!.why).toContain('look at it again');
});

it('shows the ink of the learner in the second look', async () => {
  const book = await addBook();
  await look(book);
  const { image: clean } = await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
  const points = [
    [0.4, 0.55, 0.5],
    [0.5, 0.55, 0.5],
  ] as Array<[number, number, number]>;
  await library.changeInk(book.id, { add: [inkStroke({ points })], remove: [] });
  await look(book);
  const { image: inked } = await draw(book, [{ draw: 'ring', on: { box: CELL } }]);
  expect(readFileSync(inked!).equals(readFileSync(clean!))).toBe(false);
});

it('tells the tutor how large a picture is that the learner sends', async () => {
  const imagePath = join(dir, 'sent.png');
  writeFileSync(imagePath, await encodeRgbaToPng(new Uint8Array(30 * 20 * 4), 30, 20));
  const sent = {
    id: 'crop_1',
    resourceTitle: 'Cells',
    pageNum: 1,
    captureKind: 'crop' as const,
    extractedText: '',
    imagePath,
    name: 'the area from p. 1 of “Cells” (cropId=crop_1)',
  };
  const said = (more: object, model?: string) =>
    attachmentText({ ...sent, ...more }, true, placesCountedBy(model));
  expect(said({})).toContain('(30 × 20 pixels)');
  expect(said({ extractedText: 'A cell' })).toContain('(30 × 20 pixels)');
  expect(said({ imagePath: join(dir, 'gone.png') })).not.toContain('×');
  // Its places are the same in a picture of any size.
  expect(said({}, 'gemini-4-neon')).not.toContain('×');
});
