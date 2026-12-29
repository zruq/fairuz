import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type InkStroke,
  RpcEventEnvelopeSchema,
  RpcResponseSchema,
  type RpcServerEvent,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import WebSocket from 'ws';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { chapter, epub } from './test-epub.ts';
import { textPdf, uploadOf } from './test-pdf.ts';
import { createTestDir, removeTestDir, waitUntil } from './test-support.ts';
import { inkStroke, onLetters } from './testing/ink.ts';

const running: RunningFairuzServer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

async function setUp() {
  const dir = createTestDir('ink-');
  dirs.push(dir);
  const server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
    coalesceMs: 0,
  });
  running.push(server);
  const { db, library } = server;

  /** A window: what it asks for, and what it hears of. */
  const openWindow = async () => {
    const ws = new WebSocket(`${server.wsUrl}?token=${server.sessionToken}`);
    const events: RpcServerEvent[] = [];
    const waiting = new Map<string, (answer: unknown) => void>();
    ws.on('message', (data) => {
      const message: unknown = JSON.parse((data as Buffer).toString('utf8'));
      const event = RpcEventEnvelopeSchema.safeParse(message);
      if (event.success) events.push(event.data.event);
      const response = RpcResponseSchema.safeParse(message);
      if (!response.success) return;
      const { data: answer } = response;
      waiting.get(answer.id)?.(answer.ok ? answer.result : { error: answer.error.code });
    });
    await new Promise((resolve) => ws.once('open', resolve));
    let calls = 0;
    const call = (method: string, params: Record<string, unknown>) =>
      new Promise<unknown>((resolve) => {
        const id = `c${calls++}`;
        waiting.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    return { call, events };
  };
  const { call, events } = await openWindow();

  const projectId = db.createProject({ name: 'Biology' }).id;
  const addPdf = (title = 'Cells') => {
    const sourcePath = join(dir, `${title}.pdf`);
    writeFileSync(sourcePath, textPdf([[`About ${title}.`], ['Second page.'], ['Third page.']]));
    return library.importResource({ projectId, title, sourcePath });
  };
  const addFile = async (fileName: string, bytes: Uint8Array | string) =>
    library.importResource({
      projectId,
      fileName,
      uploadId: await uploadOf(library, Buffer.from(bytes)),
    });
  const file = await addPdf();
  const change = (
    { add = [], remove = [] }: { add?: InkStroke[]; remove?: string[] },
    resourceId = file.id,
  ) => call('ink.change', { resourceId, from: 'window-1', add, remove });
  const list = async (resourceId = file.id) =>
    (await call('ink.list', { resourceId })) as { strokes: InkStroke[] };
  return { db, library, call, events, openWindow, projectId, file, addPdf, addFile, change, list };
}

describe('ink', () => {
  it('comes back as it was drawn, in the order it was drawn', async () => {
    const { change, list } = await setUp();
    const strokes = [
      inkStroke(),
      inkStroke({ kind: 'line', felt: false, color: 'red', pageNum: 2 }),
      inkStroke({ size: 2.5 }),
    ];
    expect(await change({ add: strokes.toReversed() })).toEqual({ saved: true });
    expect(await list()).toEqual({ strokes });
  });

  it('takes the same change twice without doing it twice', async () => {
    const { change, list } = await setUp();
    const [kept, erased] = [inkStroke(), inkStroke()];
    await change({ add: [erased] });
    for (let i = 0; i < 2; i++) {
      expect(await change({ add: [kept], remove: [erased.id] })).toEqual({ saved: true });
    }
    expect((await list()).strokes).toEqual([kept]);
  });

  it('puts an erased stroke back where it was', async () => {
    const { change, list } = await setUp();
    const strokes = [inkStroke(), inkStroke(), inkStroke()];
    await change({ add: strokes });
    await change({ remove: [strokes[1]!.id] });
    expect((await list()).strokes).toEqual([strokes[0], strokes[2]]);
    await change({ add: [strokes[1]!] });
    expect((await list()).strokes).toEqual(strokes);
  });

  it('is refused on a page the file does not have, all of the change or nothing', async () => {
    const { change, list } = await setUp();
    expect(await change({ add: [inkStroke(), inkStroke({ pageNum: 99 })] })).toEqual({
      error: 'page_out_of_range',
    });
    expect((await list()).strokes).toEqual([]);
    expect(await change({ add: [inkStroke()] }, 'gone')).toEqual({ error: 'resource_not_found' });
  });

  it('is taken on a page of a comic, and not on running text', async () => {
    const { addFile, change, list } = await setUp();
    const viewport = '<meta name="viewport" content="width=800, height=600"/>';
    const book = await addFile(
      'Mixed.epub',
      epub({
        files: {
          'text/1.xhtml': chapter('<p>First words.</p>'),
          'text/2.xhtml': chapter('<img src="../img/a.png" alt=""/>', viewport),
          'img/a.png': new Uint8Array([1]),
        },
        spine:
          '<itemref idref="c0"/><itemref idref="c1" properties="rendition:layout-pre-paginated"/>',
      }),
    );
    const onText = inkStroke({ pageNum: 1 });
    const onPage = inkStroke({ pageNum: 2 });
    expect(await change({ add: [onText] }, book.id)).toHaveProperty('error');
    expect(await change({ add: [onPage] }, book.id)).toEqual({ saved: true });
    // The page keeps its shape, and the chapter its lines: neither takes the ink of the other.
    const onPart = (part: number) => onLetters(0, 0, { part, near: null });
    expect(await change({ add: [{ ...onPage, on: onPart(1) }] }, book.id)).toHaveProperty('error');
    expect(await change({ add: [{ ...onPage, on: onPart(0) }] }, book.id)).toHaveProperty('error');
    expect((await list(book.id)).strokes).toEqual([onPage]);
  });

  describe('in running text', () => {
    /** Two chapters. The first is three pages long, and has a picture on the second. */
    const setUpNovel = async () => {
      const kit = await setUp();
      const page = `<p>${'Sing in me, Muse, and tell. '.repeat(90)}</p>`;
      const book = await kit.addFile(
        'Novel.epub',
        epub({
          files: {
            'text/1.xhtml': chapter(`${page}<p><img src="../img/a.png" alt=""/></p>${page}${page}`),
            'text/2.xhtml': chapter('<p>The end.</p>'),
            'img/a.png': new Uint8Array([1]),
          },
        }),
      );
      const { file } = (await kit.library.texts.open(book.id))!;
      expect(file.pageStarts.map(({ part }) => part)).toEqual([0, 0, 0, 1]);
      const add = (...strokes: InkStroke[]) => kit.change({ add: strokes }, book.id);
      const pagesWithInk = () => kit.db.ink.drawnPages(book.id);
      return { ...kit, book, add, pagesWithInk, second: file.pageStarts[1]!, text: file };
    };
    const saved = { saved: true };

    it('comes back with all that its chapter was laid out at', async () => {
      const { add, list, book } = await setUpNovel();
      const strokes = [
        inkStroke({ on: onLetters(10, 14), points: [[-0.2, 41.5, 0.5]] }),
        inkStroke({ on: { in: 'picture', part: 0, picture: 0 }, pageNum: 2, size: 140 }),
        inkStroke({ on: onLetters(2, 2, { part: 1, near: null }), pageNum: 4 }),
      ];
      expect(await add(...strokes)).toEqual(saved);
      expect((await list(book.id)).strokes).toEqual(strokes);
    });

    it('is refused where the book has nothing like that', async () => {
      const { add, list, book, file, change } = await setUpNovel();
      const picture = { in: 'picture', part: 0, picture: 1 } as const;
      for (const [on, pageNum] of [
        [onLetters(0, 9_000_000), 1],
        [onLetters(9, 4), 1],
        [onLetters(4, 9, { near: { at: 9_000_000, x: 0, y: 0 } }), 1],
        [onLetters(0, 4, { part: 7 }), 1],
        [picture, 2],
        // Its page is in another chapter.
        [onLetters(0, 4), 4],
      ] as const) {
        expect(await add(inkStroke({ on, pageNum }))).toHaveProperty('error');
      }
      expect((await list(book.id)).strokes).toEqual([]);
      // A PDF has pages, and nothing else to draw on.
      expect(await change({ add: [inkStroke({ on: onLetters(0, 4) })] }, file.id)).toHaveProperty(
        'error',
      );
    });

    it('is seen on every page it goes over, and listed with the one it began on', async () => {
      const { add, db, book, pagesWithInk, second } = await setUpNovel();
      const over = inkStroke({ on: onLetters(second.at - 5, second.at + 5), pageNum: 2 });
      expect(await add(over)).toEqual(saved);
      expect(pagesWithInk()).toEqual([1, 2]);
      expect(db.ink.onPage(book.id, 1)).toEqual([over]);
      expect(db.ink.onPage(book.id, 2)).toEqual([over]);
      expect(db.ink.onPage(book.id, 3)).toEqual([]);
      expect(db.resourceContents(book.id)).toMatchObject({ drawnPages: 1 });
    });

    it('is found by its chapter', async () => {
      const { add, db, book } = await setUpNovel();
      const [first, picture, last] = [
        inkStroke({ on: onLetters(0, 4) }),
        inkStroke({ on: { in: 'picture', part: 0, picture: 0 }, pageNum: 2 }),
        inkStroke({ on: onLetters(0, 4, { part: 1 }), pageNum: 4 }),
      ];
      await add(first, picture, last);
      expect(db.ink.inPart(book.id, 0)).toEqual([first, picture]);
      expect(db.ink.inPart(book.id, 1)).toEqual([last]);
    });
  });

  it('goes with its file, and with its project', async () => {
    const { db, library, call, change, addPdf, file, projectId } = await setUp();
    const other = await addPdf('Tissue');
    await change({ add: [inkStroke()] });
    await change({ add: [inkStroke()] }, other.id);
    const rows = () =>
      (db.db.prepare('SELECT count(*) AS n FROM ink_strokes').get() as { n: number }).n;
    expect(rows()).toBe(2);
    library.deleteResource(file.id);
    expect(rows()).toBe(1);
    await call('projects.delete', { projectId });
    expect(rows()).toBe(0);
  });

  it('is counted by pages, not by strokes, where its file is deleted', async () => {
    const { db, change, addPdf, file, projectId } = await setUp();
    const other = await addPdf('Tissue');
    await change({ add: [inkStroke(), inkStroke(), inkStroke({ pageNum: 3 })] });
    await change({ add: [inkStroke()] }, other.id);
    expect(db.resourceContents(file.id)).toMatchObject({ drawnPages: 2 });
    expect(db.projectContents(projectId)).toMatchObject({ drawnPages: 3 });
  });

  it('is found by its page', async () => {
    const { db, change, file } = await setUp();
    const stroke = inkStroke({ pageNum: 2 });
    await change({ add: [stroke] });
    expect(db.ink.onPage(file.id, 2)).toEqual([stroke]);
    expect(db.ink.onPage(file.id, 1)).toEqual([]);
    expect(db.ink.drawnPages(file.id)).toEqual([2]);
  });

  it('tells every window what changed, and which one did it', async () => {
    const { openWindow, change, file, projectId } = await setUp();
    const other = await openWindow();
    const inkEvents = () => other.events.filter(({ kind }) => kind === 'ink.changed');
    const stroke = inkStroke();
    await change({ add: [stroke] });
    await change({ remove: [stroke.id] });
    await waitUntil(() => inkEvents().length === 2);
    const where = { kind: 'ink.changed', projectId, resourceId: file.id, from: 'window-1' };
    expect(inkEvents()).toEqual([
      { ...where, add: [stroke], remove: [] },
      { ...where, add: [], remove: [stroke.id] },
    ]);
  });
});
