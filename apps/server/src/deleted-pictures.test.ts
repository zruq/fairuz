import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import type { Crop, CropsCreateResult, Resource, Thread } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { textPdf } from './test-pdf.ts';
import { callRpc, createTestDir, removeTestDir, waitUntil } from './test-support.ts';
import { inkStroke } from './testing/ink.ts';

let dir: string;
let server: RunningFairuzServer;
let projectId: string;
let file: Resource;

const start = async () => {
  server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
  });
};
const restart = async () => {
  await server.close();
  await start();
};

const addTo = async (project: string) => {
  const sourcePath = join(dir, 'cells.pdf');
  writeFileSync(sourcePath, textPdf([['A cell is the smallest living thing.'], ['More.']]));
  return server.library.importResource({ projectId: project, title: 'Cells', sourcePath });
};

beforeEach(async () => {
  dir = createTestDir('deleted-pictures-');
  await start();
  projectId = server.db.createProject({ name: 'Biology' }).id;
  file = await addTo(projectId);
});
afterEach(async () => {
  await server.close();
  removeTestDir(dir);
});

const AREA = { x: 0.1, y: 0.1, width: 0.5, height: 0.2 };
/** An area drawn around by the learner, as the window asks for it. */
const area = async (of = file, more: Record<string, unknown> = {}) => {
  const { crop, thread } = await callRpc<CropsCreateResult>(server, 'crops.create', {
    projectId: of.projectId,
    resourceId: of.id,
    pageNum: 1,
    spot: { in: 'page', bbox: AREA, boxes: [] },
    captureKind: 'crop',
    dpi: 72,
    createNewThread: false,
    ...more,
  });
  return { crop, thread: thread as Thread, picture: crop.imagePath! };
};
const remove = ({ id }: Crop) => callRpc(server, 'crops.delete', { cropId: id });
const pictures = () => readdirSync(server.paths.cropsDir).sort();
const newChat = () =>
  server.db.createThread({
    projectId,
    scope: 'project',
    title: 'Chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  }).id;
const askAbout = (threadId: string, crop: Crop) => {
  server.db.insertMessage({
    threadId,
    role: 'user',
    content: 'Why?',
    captureIds: [crop.id],
    sentPictures: new Map([[crop.id, crop.imagePath]]),
  });
  server.db.unqueueCaptures(threadId, [crop.id]);
};

describe('the picture of a highlight', () => {
  it('goes with it at once', async () => {
    const { crop, picture } = await area();
    expect(basename(picture)).toMatch(/^render_/);
    expect(existsSync(picture)).toBe(true);
    await remove(crop);
    expect(pictures()).toEqual([]);
    // Undo makes it again.
    expect(existsSync((await area()).picture)).toBe(true);
  });

  it('stays while another project has the same', async () => {
    const theirs = await addTo(server.db.createProject({ name: 'Chemistry' }).id);
    const [mine, other] = [await area(), await area(theirs)];
    expect(other.picture).toBe(mine.picture);
    await remove(mine.crop);
    expect(existsSync(mine.picture)).toBe(true);
    await callRpc(server, 'projects.delete', { projectId });
    await restart();
    expect(existsSync(mine.picture)).toBe(true);
    await remove(other.crop);
    expect(pictures()).toEqual([]);
  });

  it('stays while a message box has it, or a message that was sent', async () => {
    const { crop, picture } = await area();
    const chat = newChat();
    await callRpc(server, 'crops.attachToThread', { cropId: crop.id, threadId: chat });
    await remove(crop);
    await restart();
    expect(server.db.listQueuedCaptureIds(chat)).toEqual([crop.id]);
    expect(existsSync(picture)).toBe(true);
    askAbout(chat, crop);
    await restart();
    expect(existsSync(picture)).toBe(true);
  });

  it('stays while a note shows a copy of it', async () => {
    const { crop, picture } = await area();
    const { id: notePageId } = server.db.createNotePage({
      projectId,
      title: 'Mine',
      markdown: `![Cells](fairuz-crop:${crop.id})`,
    });
    await remove(crop);
    await restart();
    expect(server.db.listCrops({ projectId })).toEqual([]);
    const url = `${server.httpUrl}/crops/${crop.id}.png?token=${server.sessionToken}`;
    expect((await fetch(url)).status).toBe(200);
    await callRpc(server, 'notePages.delete', { notePageId });
    await restart();
    expect(existsSync(picture)).toBe(false);
  });

  it('waits for a backup that is being made', async () => {
    const { crop, picture } = await area();
    const release = server.library.holdFiles();
    await remove(crop);
    expect(existsSync(picture)).toBe(true);
    release();
    expect(existsSync(picture)).toBe(false);
  });

  it('is not left when it is done only after the highlight is gone', async () => {
    const { crop } = await area();
    await server.library.changeInk(file.id, {
      add: [inkStroke({ points: [[0.2, 0.2, 0.5]] })],
      remove: [],
    });
    const making = server.library.attachCapture(crop, newChat());
    server.db.removeHighlight(crop.id);
    await making.catch(() => {});
    expect(pictures().filter((name) => name.startsWith('inked_'))).toEqual([]);
  });
});

describe('a chat that is deleted', () => {
  it('takes along what was asked about in it, at the next start', async () => {
    const { crop, thread, picture } = await area(file, { createNewThread: true });
    askAbout(thread.id, crop);
    await callRpc(server, 'threads.delete', { threadId: thread.id });
    // Until then it can be put back.
    expect(existsSync(picture)).toBe(true);
    await restart();
    expect(server.db.getCrop(crop.id)).toBeNull();
    expect(pictures()).toEqual([]);
  });

  it('takes along what the tutor looked at in it', async () => {
    const chats = [newChat(), newChat()];
    const look = (threadId: string) =>
      server.library.createCapture(
        {
          projectId,
          resourceId: file.id,
          pageNum: 1,
          spot: { in: 'page', bbox: AREA, boxes: [] },
          captureKind: 'crop',
          dpi: 72,
          createNewThread: false,
          threadId,
        },
        { byTutor: true },
      );
    const { crop } = await look(chats[0]!);
    await look(chats[1]!);
    await callRpc(server, 'threads.delete', { threadId: chats[0] });
    await restart();
    expect(existsSync(crop.imagePath!)).toBe(true);
    await callRpc(server, 'threads.delete', { threadId: chats[1] });
    await restart();
    expect(server.db.getCrop(crop.id)).toBeNull();
    expect(pictures()).toEqual([]);
  });
});

describe('a start', () => {
  it('erases pictures that nothing names, and nothing else', async () => {
    const { picture } = await area();
    const page = await server.library.renderCachedPagePng(file.id, 1, 72);
    const { cropsDir, pdfsDir } = server.paths;
    const id = 'a'.repeat(24);
    const leftOver = [
      `render_${id}.png`,
      `text_${id}.png`,
      `inked_${id}.png`,
      `manifest_${id}_p1_72.png`,
      `manifest_${id}_p1_72.jpg`,
      `render_${id}.png.0123456789ab.partial`,
    ];
    const notOurs = ['holiday.png', 'render_mine.png', `render_${id}.png.txt`];
    for (const name of [...leftOver, ...notOurs]) writeFileSync(join(cropsDir, name), 'x');
    const pdfs = readdirSync(pdfsDir);
    await restart();
    expect(pictures()).toEqual([basename(picture), basename(page.imagePath), ...notOurs].sort());
    expect(readdirSync(pdfsDir)).toEqual(pdfs);
  });

  it('keeps the picture a message was sent with, after another took its place', async () => {
    const { crop, thread, picture } = await area(file, { createNewThread: true });
    askAbout(thread.id, crop);
    const stroke = inkStroke({ points: [[0.2, 0.2, 0.5]] });
    await server.library.changeInk(file.id, { add: [stroke], remove: [] });
    await callRpc(server, 'crops.attachToThread', { cropId: crop.id, threadId: thread.id });
    const newer = server.db.getCrop(crop.id)!.imagePath!;
    expect(newer).not.toBe(picture);
    await restart();
    expect([picture, newer].map((path) => existsSync(path))).toEqual([true, true]);
  });
});

describe('the copies that a CLI gets', () => {
  const workspace = () => join(server.paths.workspacesDir, projectId);
  const copy = (folder: string, name: string) => {
    mkdirSync(join(workspace(), folder), { recursive: true });
    const path = join(workspace(), folder, name);
    writeFileSync(path, 'x');
    return path;
  };

  it('go with a highlight and with a file at once', async () => {
    const other = await addTo(projectId);
    const [mine, left] = [await area(), await area(other)];
    const ofMine = [copy('crops', `${mine.crop.id}.png`), copy('crops', `${mine.crop.id}_old.png`)];
    const [ofLeft, page, otherPage] = [
      copy('crops', `${left.crop.id}.png`),
      copy('crops', `page_${other.id}_p1_110.png`),
      copy('crops', `page_${file.id}_p1_110.png`),
    ];
    await remove(mine.crop);
    expect(ofMine.map((path) => existsSync(path))).toEqual([false, false]);
    expect([ofLeft, page, otherPage].map((path) => existsSync(path))).toEqual([true, true, true]);
    await callRpc(server, 'resources.delete', { resourceId: other.id });
    expect([ofLeft, page, otherPage].map((path) => existsSync(path))).toEqual([false, false, true]);
  });

  it('are only looked for in the workspace of the project', async () => {
    // As a backup from somebody else could have them.
    const { crop } = await area();
    server.db.db.exec(`
      PRAGMA foreign_keys = OFF;
      UPDATE projects SET id = '../theirs';
      UPDATE resources SET project_id = '../theirs';
      UPDATE crops SET project_id = '../theirs', id = 'wheat';
      PRAGMA foreign_keys = ON;
    `);
    const theirs = join(dir, 'theirs', 'crops');
    mkdirSync(theirs, { recursive: true });
    writeFileSync(join(theirs, 'wheat.csv'), 'x');
    server.library.removeHighlight({ ...crop, id: 'wheat', projectId: '../theirs' });
    expect(server.db.getCrop('wheat')).toBeNull();
    server.library.deleteResource(file.id);
    expect(readdirSync(theirs)).toEqual(['wheat.csv']);
  });

  it('go at a start, but not what the CLI wrote, nor what a link leads to', async () => {
    const outside = join(dir, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'mine.png'), 'x');
    const gone = [copy('crops', 'page_x_p1_110.png'), copy('.', 'CONTEXT.md')];
    symlinkSync(outside, join(workspace(), 'drawings'));
    const written = copy('scratch', 'plot.png');
    await restart();
    expect(gone.map((path) => existsSync(path))).toEqual([false, false]);
    expect(existsSync(written)).toBe(true);
    expect(existsSync(join(outside, 'mine.png'))).toBe(true);
  });
});

describe('the words of what is deleted', () => {
  /** In the file of the database, or beside it. The search has them in small letters. */
  const isOnDisk = (word: string) =>
    ['', '-wal']
      .map((end) => join(dir, `fairuz.sqlite${end}`))
      .some((path) => existsSync(path) && readFileSync(path).toString('latin1').includes(word));
  const addBook = async (word: string) => {
    const sourcePath = join(dir, 'book.txt');
    writeFileSync(sourcePath, `All about ${word}.`);
    return server.library.importResource({ projectId, title: 'Book', sourcePath });
  };
  const search = (query: string) =>
    callRpc<{ pages: unknown[] }>(server, 'search.project', { projectId, query });

  it('leave the search at once with a file, and what is left can still be found', async () => {
    const [gone] = [await addBook('zanzibar'), await addBook('timbuktu')];
    expect((await search('zanzibar')).pages).toHaveLength(1);
    await callRpc(server, 'resources.delete', { resourceId: gone.id });
    await waitUntil(() => !server.db.search.hasDeletedWords());
    server.db.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    expect([isOnDisk('anzibar'), isOnDisk('imbuktu')]).toEqual([false, true]);
    expect((await search('timbuktu')).pages).toHaveLength(1);
    expect((await search('zanzibar')).pages).toEqual([]);
  });

  it('leave the search too when they are deleted while others are being taken out', async () => {
    const { db } = server.db;
    const [book, last] = [await addBook('timbuktu'), await addBook('zanzibar')];
    const words = Array.from({ length: 350 }, (_, i) => `w${(i * i).toString(36)}`);
    db.exec('BEGIN');
    const add = db.prepare(
      'INSERT INTO page_texts (resource_id, page_num, content) VALUES (?, ?, ?)',
    );
    for (let i = 2; i < 3000; i++) {
      add.run(book.id, i, words.map((word) => `${word}${(i * 7) % 997}`).join(' '));
    }
    db.exec('COMMIT');
    db.prepare('DELETE FROM page_texts WHERE resource_id = ? AND page_num < 60').run(book.id);
    let steps = 0;
    await server.db.search.forgetDeletedWords(() => Promise.resolve(++steps < 2));
    expect(steps).toBe(2);
    db.prepare('DELETE FROM page_texts WHERE resource_id = ?').run(last.id);
    await server.db.search.forgetDeletedWords(() => Promise.resolve(true));
    expect(server.db.search.hasDeletedWords()).toBe(false);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    expect(isOnDisk('anzibar')).toBe(false);
  });

  it('are not taken out without end while pages go on changing', async () => {
    const { id } = await addBook('zanzibar');
    let steps = 0;
    const change = () => server.db.upsertPageText(id, 1, `All about it, ${steps}.`);
    change();
    await server.db.search.forgetDeletedWords(() => {
      if (++steps % 2 === 0) change();
      return Promise.resolve(steps < 100);
    });
    expect(steps).toBeLessThan(20);
  });

  it('leave the search after the next start with a chat', async () => {
    const chat = newChat();
    server.db.insertMessage({ threadId: chat, role: 'user', content: 'Where is Zanzibar?' });
    await callRpc(server, 'threads.delete', { threadId: chat });
    await restart();
    await waitUntil(() => !server.db.search.hasDeletedWords());
    await server.close();
    expect(isOnDisk('anzibar')).toBe(false);
    await start();
  });
});
