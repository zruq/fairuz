import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Resource, RpcServerEvent } from '@fairuz/contracts';
import { RpcEventEnvelopeSchema, RpcResponseSchema } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import WebSocket from 'ws';
import type { PdfiumService } from './pdf/pdfium-service.ts';
import type { ProviderAdapter, ProviderTurnResult } from './providers/types.ts';
import { searchProject } from './search/project-search.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { textPdf } from './test-pdf.ts';
import type { UserFacingError } from './user-error.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';

/** Answers nothing until it is stopped, or released. */
function silentAdapter() {
  const lanes: string[] = [];
  const cancelled: string[] = [];
  const release: Array<() => void> = [];
  const adapter: ProviderAdapter = {
    id: 'opencode',
    displayName: 'Silent',
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: false,
      mcp: false,
      modelSelection: true,
      permissionModes: ['app_tools_only'],
    },
    probe: () =>
      Promise.resolve({
        providerId: 'opencode',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    listModels: () =>
      Promise.resolve({
        providerId: 'opencode',
        models: [],
        defaultModelId: null,
        supportsCustomModel: true,
      }),
    startTurn: (request) => {
      const lane = request.lane ?? 'chat';
      lanes.push(lane);
      let finish: (result: ProviderTurnResult) => void = () => {};
      const done = new Promise<ProviderTurnResult>((resolve) => (finish = resolve));
      release.push(() => finish({ finalText: 'Done.', stopReason: 'end_turn' }));
      return Promise.resolve({
        turnId: request.turnId,
        done,
        cancel: () => {
          cancelled.push(lane);
          finish({ finalText: 'Half an ans', stopReason: 'cancelled' });
          return Promise.resolve();
        },
      });
    },
  };
  return { adapter, lanes, cancelled, release };
}

const running: RunningFairuzServer[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function setUp() {
  const base = join(process.cwd(), '.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'removal-'));
  dirs.push(dir);
  const provider = silentAdapter();
  const server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
    coalesceMs: 0,
    adapterOverrides: { opencode: provider.adapter },
  });
  running.push(server);
  const { db, library } = server;

  const ws = new WebSocket(`${server.wsUrl}?token=${server.sessionToken}`);
  const events: RpcServerEvent[] = [];
  const waiting = new Map<string, (answer: unknown) => void>();
  ws.on('message', (data) => {
    // oxlint-disable-next-line typescript/no-base-to-string -- text frames
    const message: unknown = JSON.parse(data.toString());
    const event = RpcEventEnvelopeSchema.safeParse(message);
    if (event.success) events.push(event.data.event);
    const response = RpcResponseSchema.safeParse(message);
    if (response.success) {
      waiting.get(response.data.id)?.(
        response.data.ok ? response.data.result : { error: response.data.error.code },
      );
    }
  });
  await new Promise((resolve) => ws.once('open', resolve));
  let calls = 0;
  const call = (method: string, params: Record<string, unknown>) =>
    new Promise<unknown>((resolve) => {
      const id = `c${calls++}`;
      waiting.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  const addProject = (name: string) => db.createProject({ name }).id;
  const source = (name: string, bytes: Buffer) => {
    const path = join(dir, name);
    writeFileSync(path, bytes);
    return path;
  };
  const addPdf = (projectId: string, word: string) =>
    library.importResource({
      projectId,
      title: word,
      sourcePath: source(`${word}.pdf`, textPdf([[`About ${word}.`], ['Second page.']])),
    });
  /** An area someone drew around, which is kept as a picture. */
  const highlight = async (pdf: Resource) => {
    const { crop, thread } = await library.createCapture({
      projectId: pdf.projectId,
      resourceId: pdf.id,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.2 }, boxes: [] },
      captureKind: 'crop',
      dpi: 72,
      createNewThread: true,
    });
    return { crop, thread: thread! };
  };
  const chat = (projectId: string) =>
    db.createThread({
      projectId,
      scope: 'project',
      title: 'A chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
  const filesIn = (path: string) => (existsSync(path) ? readdirSync(path) : []);
  const kept = () => ({
    pdfs: filesIn(server.paths.pdfsDir).length,
    originals: filesIn(server.paths.originalsDir).length,
    pictures: filesIn(server.paths.cropsDir).length,
  });
  const rows = (table: string) =>
    (db.db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

  return {
    server,
    db,
    library,
    provider,
    events,
    call,
    kept,
    rows,
    addProject,
    addPdf,
    highlight,
    chat,
    source,
  };
}

describe('deleting a project', () => {
  it('takes everything in it along, and keeps the files another project has too', async () => {
    const t = await setUp();
    const [kept, gone] = [t.addProject('Kept'), t.addProject('Gone')];
    await t.addPdf(kept, 'shared');
    const before = { pages: t.rows('page_search_v3'), items: t.rows('item_search_v3') };

    const shared = await t.addPdf(gone, 'shared');
    const own = await t.addPdf(gone, 'own');
    await t.library.importResource({
      projectId: gone,
      sourcePath: t.source('text.txt', Buffer.from('Some text.')),
    });
    const { crop } = await t.highlight(own);
    await t.library.renderCachedPagePng(own.id, 1, 72);
    await t.library.renderCachedPagePng(shared.id, 1, 72);
    t.db.ensureNotePageForCrop({ cropId: crop.id });
    t.db.items.create({ ...WHITEBOARD_ITEM, projectId: gone, title: 'Whiteboard' });
    t.db.insertMessage({ threadId: t.chat(gone).id, role: 'user', content: 'zygote' });
    // Of a text there is the file itself and what was read of it, and no PDF.
    expect(t.kept()).toEqual({ pdfs: 2, originals: 2, pictures: 3 });

    expect(await t.call('projects.contents', { projectId: gone })).toEqual({
      contents: {
        files: 3,
        chats: 2,
        notes: 0,
        comments: 1,
        highlights: 1,
        drawnPages: 0,
        savedItems: 0,
        pluginItems: [{ ...WHITEBOARD_ITEM, count: 1 }],
      },
    });
    expect(await t.call('projects.delete', { projectId: gone })).toEqual({ projectId: gone });

    expect(t.events).toContainEqual({ kind: 'project.deleted', projectId: gone });
    expect(t.db.listProjects().map(({ id }) => id)).toEqual([kept]);
    // The page of the shared PDF was pictured for the project that is left as well.
    expect(t.kept()).toEqual({ pdfs: 1, originals: 0, pictures: 1 });
    expect(existsSync(join(t.server.paths.workspacesDir, gone))).toBe(false);
    for (const table of ['crops', 'note_pages', 'threads', 'messages', 'plugin_items']) {
      expect([table, t.rows(table)]).toEqual([table, 0]);
    }
    expect({ pages: t.rows('page_search_v3'), items: t.rows('item_search_v3') }).toEqual(before);
    expect(searchProject(t.db, kept, 'shared').pages).toHaveLength(1);

    await t.call('projects.delete', { projectId: kept });
    expect(t.kept()).toEqual({ pdfs: 0, originals: 0, pictures: 0 });
    expect(await t.call('projects.delete', { projectId: kept })).toEqual({
      error: 'project_not_found',
    });
  });

  it('never erases a file outside its own folders', async () => {
    const t = await setUp();
    const projectId = t.addProject('Linked');
    const { id } = await t.addPdf(projectId, 'linked');
    // As a PDF is stored that was linked before version 19.
    const outside = join(t.server.paths.dataDir, 'my-own.pdf');
    writeFileSync(outside, 'mine');
    t.server.db.db.prepare('UPDATE resources SET file_path = ? WHERE id = ?').run(outside, id);
    await t.call('projects.delete', { projectId });
    expect(existsSync(outside)).toBe(true);
  });

  it('stops what runs in it, and nothing else', async () => {
    const t = await setUp();
    const [other, gone] = [t.addProject('Other'), t.addProject('Gone')];
    const send = (projectId: string) =>
      t.server.providers.sendMessage({
        threadId: t.chat(projectId).id,
        content: 'Explain.',
        providerId: 'opencode',
        captureIds: [],
      });
    const generate = (projectId: string) =>
      t.server.providers
        .runTextGeneration({ projectId, providerId: 'opencode', systemPrompt: '', prompt: 'Go' })
        .then(
          ({ text }) => text,
          (err: UserFacingError) => err.notice.code,
        );
    await send(other);
    await send(gone);
    const [othersText, goneText] = [generate(other), generate(gone)];
    await expect.poll(() => t.provider.lanes.length).toBe(4);

    await t.call('projects.delete', { projectId: gone });
    expect(t.provider.cancelled).toHaveLength(2);
    // What was written so far is not taken for an answer.
    expect(await goneText).toBe('project_not_found');
    expect(await generate(gone)).toBe('project_not_found');
    expect(t.provider.lanes).toHaveLength(4);

    for (const release of t.provider.release) release();
    expect(await othersText).toBe('Done.');
    await expect.poll(() => t.rows('messages')).toBe(2);
  });

  it('refuses a file that was still being added, and leaves nothing of it', async () => {
    const t = await setUp();
    const projectId = t.addProject('Gone');
    // Its pages are read until the project is gone.
    const { promise: isGone, resolve: goOn } = Promise.withResolvers<void>();
    const pdfium = t.library['pdfium' as never] as PdfiumService;
    const inspect = pdfium.inspectPdf.bind(pdfium);
    const reading = vi.spyOn(pdfium, 'inspectPdf').mockImplementation(async (...args) => {
      await isGone;
      return inspect(...args);
    });
    const adding = t.addPdf(projectId, 'late').then(
      () => 'added',
      (err: UserFacingError) => err.notice.code,
    );
    await expect.poll(() => reading.mock.calls.length).toBe(1);
    await t.call('projects.delete', { projectId });
    goOn();
    expect(await adding).toBe('project_not_found');
    expect(t.kept()).toEqual({ pdfs: 0, originals: 0, pictures: 0 });
  });
});

describe('removing a file', () => {
  it('takes its highlights and their notes along, and keeps the chats about it', async () => {
    const t = await setUp();
    const projectId = t.addProject('Course');
    const removed = await t.addPdf(projectId, 'removed');
    const left = await t.addPdf(projectId, 'left');
    const { crop, thread } = await t.highlight(removed);
    const other = await t.highlight(left);
    t.db.ensureNotePageForCrop({ cropId: crop.id });
    const { notePage } = t.db.ensureNotePageForCrop({ cropId: other.crop.id });

    expect(await t.call('resources.contents', { resourceId: removed.id })).toEqual({
      contents: { highlights: 1, comments: 1, drawnPages: 0 },
    });
    await t.call('resources.delete', { resourceId: removed.id });

    expect(t.events).toContainEqual({
      kind: 'resource.deleted',
      projectId,
      resourceId: removed.id,
    });
    expect(t.db.listResources(projectId).map(({ id }) => id)).toEqual([left.id]);
    expect(t.db.listCrops({ projectId }).map(({ id }) => id)).toEqual([other.crop.id]);
    expect(t.db.listNotePages(projectId).map(({ id }) => id)).toEqual([notePage.id]);
    expect(t.db.getThread(thread.id)).toMatchObject({
      scope: 'project',
      resourceId: null,
      pageNum: null,
    });
    expect(t.kept()).toEqual({ pdfs: 1, originals: 0, pictures: 1 });
    expect(searchProject(t.db, projectId, 'removed').pages).toEqual([]);
    expect(await t.call('resources.delete', { resourceId: removed.id })).toEqual({
      error: 'resource_not_found',
    });
  });
});

describe('renaming', () => {
  it('changes the name and not the place in the list', async () => {
    const t = await setUp();
    const older = t.addProject('Older');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const newer = t.addProject('Newer');
    const first = await t.addPdf(older, 'first');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await t.addPdf(older, 'second');
    const projectOrder = t.db.listProjects().map(({ id }) => id);

    expect(
      await t.call('projects.update', { projectId: older, name: '  الكيمياء ' }),
    ).toMatchObject({ project: { id: older, name: 'الكيمياء' } });
    await t.call('resources.rename', { resourceId: first.id, title: 'Chapter one' });

    expect(t.db.listProjects().map(({ id }) => id)).toEqual(projectOrder);
    expect(projectOrder).toContain(newer);
    expect(t.db.listResources(older).map(({ id, title }) => [id, title])).toEqual([
      [second.id, 'second'],
      [first.id, 'Chapter one'],
    ]);
    expect(t.events.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['project.updated', 'resource.updated']),
    );
    expect(searchProject(t.db, older, 'chapter').pdfs).toEqual([first.id]);
    expect(await t.call('projects.update', { projectId: older, name: '   ' })).toHaveProperty(
      'error',
    );
  });
});
