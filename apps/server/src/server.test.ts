import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  dayOf,
  AppSettingsResultSchema,
  ArtifactMutationResultSchema,
  ArtifactsListResultSchema,
  CropsCreateResultSchema,
  CropsDetachResultSchema,
  CropsDeleteResultSchema,
  CropsChangeMarksResultSchema,
  CropsListResultSchema,
  DrawingMutationResultSchema,
  EnsureNotePageForCropResultSchema,
  ExportMarkdownResultSchema,
  HealthPingResultSchema,
  MistakeMutationResultSchema,
  MistakesListResultSchema,
  NotePageDetailResultSchema,
  NotePageMutationResultSchema,
  NotePagesDeleteResultSchema,
  NotePagesListResultSchema,
  SuggestNoteForCropResultSchema,
  PluginToolSavedSchema,
  PluginItemDetailSchema,
  PluginItemResultSchema,
  PluginItemsListResultSchema,
  ProfileResultSchema,
  ProjectsCreateResultSchema,
  ProjectsListResultSchema,
  ProviderModelsResultSchema,
  ResourceManifestResultSchema,
  ResourceMutationResultSchema,
  ResourceReadingTextResultSchema,
  UPLOAD_PATH,
  UploadResultSchema,
  ResourcesListResultSchema,
  RpcEventEnvelopeSchema,
  type RpcResponse,
  RpcResponseSchema,
  type RpcServerEvent,
  SkillsListResultSchema,
  ThreadDeleteResultSchema,
  ThreadDetailResultSchema,
  ThreadTurnRestartResultSchema,
  ThreadsListResultSchema,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import WebSocket, { type RawData } from 'ws';
import type { TryJob } from './interactive/tryer.ts';
import { assertNotInTmp } from './paths.ts';
import { detectScriptDirection, PdfiumService } from './pdf/pdfium-service.ts';
import {
  createFairuzServer,
  type FairuzServerOptions,
  type RunningFairuzServer,
} from './server.ts';
import { SkillLoader } from './skills/skill-loader.ts';
import { uploadOf } from './test-pdf.ts';
import { normalizeTutorNote, pickNearbyText } from './workflows/note-service.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';
import { standInAdapter } from './testing/stand-in.ts';

function rawDataToUtf8(data: RawData): string {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data).toString('utf8');
}

function escapePdfString(text: string): string {
  return text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
}

/**
 * Generates a valid minimal multi-page PDF 1.4 buffer with real text and a PDF Outline/TOC
 * so PDFium WASM parses pages, text, bookmarks, and renders crisp HiDPI PNG crops.
 */
export function buildMinimalPdf(pages: string[], outlineTitle = 'Chapter 1: Overview'): Buffer {
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  // Reserve IDs: 1 = Catalog, 2 = Pages, 3 = Font, 4 = Outlines, 5 = First Bookmark
  addObj(''); // 1
  addObj(''); // 2
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
  addObj(''); // 4 Outlines
  addObj(''); // 5 Bookmark 1

  const pageIds: number[] = [];
  for (const text of pages) {
    const stream = `BT\n/F1 14 Tf\n54 720 Td\n(${escapePdfString(text)}) Tj\nET\n`;
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream`,
    );
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  const firstPageId = pageIds[0] ?? 6;
  objects[0] = '<< /Type /Catalog /Pages 2 0 R /Outlines 4 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  objects[3] = '<< /Type /Outlines /First 5 0 R /Last 5 0 R /Count 1 >>';
  objects[4] = `<< /Title (${escapePdfString(outlineTitle)}) /Parent 4 0 R /Dest [${firstPageId} 0 R /Fit] >>`;

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'ascii')];
  const offsets: number[] = [0];
  let byteOffset = chunks[0]?.byteLength ?? 0;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteOffset);
    const part = Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'utf8');
    chunks.push(part);
    byteOffset += part.byteLength;
  }

  const xrefOffset = byteOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref + trailer, 'ascii'));
  return Buffer.concat(chunks);
}

interface TestWsClient {
  ws: WebSocket;
  nextMessage: () => Promise<unknown>;
  rpc: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
}

function connectWs(url: string, headers?: Record<string, string>): Promise<TestWsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const queue: unknown[] = [];
    const waiters: Array<(msg: unknown) => void> = [];
    /** Those of `rpc` that wait for their answer. What a test sends itself is answered in the queue. */
    const calls = new Map<string, (answer: RpcResponse) => void>();
    let callSeq = 1;

    ws.on('message', (data) => {
      const parsed: unknown = JSON.parse(rawDataToUtf8(data));
      const answer = RpcResponseSchema.safeParse(parsed);
      const answered = answer.success ? calls.get(answer.data.id) : undefined;
      if (answer.success && answered) {
        // What came before it is not what a test looks for after the call.
        queue.length = 0;
        answered(answer.data);
        return;
      }
      const waiter = waiters.shift();
      if (waiter) {
        waiter(parsed);
      } else {
        queue.push(parsed);
      }
    });

    const nextMessage = (): Promise<unknown> => {
      if (queue.length > 0) {
        return Promise.resolve(queue.shift());
      }
      return new Promise((res, rej) => {
        waiters.push(res);
        ws.once('error', rej);
      });
    };

    const rpc = async (method: string, params: Record<string, unknown> = {}): Promise<unknown> => {
      const id = `req_${callSeq++}`;
      const answer = await new Promise<RpcResponse>((answered) => {
        calls.set(id, answered);
        ws.send(JSON.stringify({ id, method, params }));
      });
      calls.delete(id);
      if (!answer.ok) throw new Error(`${answer.error.code}: ${answer.error.message}`);
      return answer.result;
    };

    ws.once('open', () => resolve({ ws, nextMessage, rpc }));
    ws.once('error', reject);
  });
}

function createSafeTestDir(prefix: string): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}

describe('@fairuz/server', () => {
  const testDirs: string[] = [];
  const servers: RunningFairuzServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) await server.close();
    }
    while (testDirs.length > 0) {
      const dir = testDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  async function startTestServer(options: Partial<FairuzServerOptions> = {}) {
    const dir = createSafeTestDir('server-');
    testDirs.push(dir);
    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
      coalesceMs: 0,
      ...options,
    });
    servers.push(server);
    return { server, dir };
  }

  it('sets LibreOffice up when asked, saying how far it is, and stops when asked', async () => {
    const { server } = await startTestServer({
      officeOptions: {
        installed: () => [],
        fetchImpl: (_address, init) =>
          new Promise((_, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('Stopped')));
          }),
      },
    });
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`);
    await client.nextMessage();
    expect(await client.rpc('office.status')).toMatchObject({
      state: { phase: 'missing', isOwn: false },
    });
    client.ws.send(JSON.stringify({ id: 'setup', method: 'office.setUp', params: {} }));
    expect(await client.nextMessage()).toMatchObject({
      event: { kind: 'office.updated', state: { phase: 'downloading', fraction: 0 } },
    });
    client.ws.send(JSON.stringify({ id: 'stop', method: 'office.stopSetup', params: {} }));
    const answers = [];
    while (answers.length < 3) answers.push(await client.nextMessage());
    expect(answers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'setup',
          error: expect.objectContaining({ code: 'setup_install_stopped' }),
        }),
        expect.objectContaining({
          id: 'stop',
          result: { state: expect.objectContaining({ phase: 'missing' }) },
        }),
      ]),
    );
    client.ws.close();
  });

  it('takes a file over HTTP before it is imported', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`);
    await client.nextMessage();
    const project = server.db.createProject({ name: 'Uploads' });
    const send = (body: Buffer, headers: Record<string, string>) =>
      fetch(`${server.httpUrl}${UPLOAD_PATH}`, { method: 'POST', body, headers });
    const authorization = `Bearer ${server.sessionToken}`;
    const origin = 'http://127.0.0.1:5173';

    expect((await send(Buffer.from('x'), {})).status).toBe(401);
    expect(
      (await send(Buffer.from('x'), { authorization, origin: 'https://evil.example' })).status,
    ).toBe(403);
    expect(
      await client
        .rpc('resources.import', {
          projectId: project.id,
          uploadId: `up_${'0'.repeat(32)}`,
        })
        .catch((err: unknown) => String(err)),
    ).toMatch(/upload/i);

    const sent = await send(buildMinimalPdf(['A page.']), { authorization, origin });
    expect(sent.headers.get('access-control-allow-origin')).toBe(origin);
    const { uploadId } = UploadResultSchema.parse(await sent.json());
    const { resource } = ResourceMutationResultSchema.parse(
      await client.rpc('resources.import', {
        projectId: project.id,
        fileName: 'Lecture.pdf',
        uploadId,
      }),
    );
    expect(resource).toMatchObject({ title: 'Lecture', kind: 'pdf', pageCount: 1 });
    client.ws.close();
  });

  it('refuses to keep the database, the library or workspaces in /tmp', async () => {
    expect(() => assertNotInTmp(join(tmpdir(), 'fairuz-bad'), 'SQLite database')).toThrow(/\/tmp/);
    await expect(
      createFairuzServer({
        dbPath: join(tmpdir(), 'fairuz-refused.sqlite'),
      }),
    ).rejects.toThrow(/\/tmp/);
  });

  it('serves the text of a file to its frame, by an address that opens nothing else', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`);
    await client.nextMessage();
    const { id: projectId } = server.db.createProject({ name: 'Biology' });
    const { id: resourceId } = await server.library.importResource({
      projectId,
      uploadId: await uploadOf(server.library, Buffer.from('# Cells\n\nSmall.\n')),
      fileName: 'cells.md',
    });
    const { text } = ResourceReadingTextResultSchema.parse(
      await client.rpc('resources.readingText', { resourceId }),
    );
    expect(await client.rpc('resources.findInText', { resourceId, query: 'small' })).toEqual({
      places: [{ part: 0, start: 5, end: 10 }],
      more: false,
    });

    const get = (path: string, headers = {}) => fetch(`${server.httpUrl}${path}`, { headers });
    const part = await get(`${text!.root}parts/0`);
    expect(part.status).toBe(200);
    expect(part.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(part.headers.get('x-content-type-options')).toBe('nosniff');
    expect(((await part.json()) as { body: string }).body).toContain('Small.');

    const evil = { origin: 'https://evil.example' };
    expect((await get(`${text!.root}parts/0`, evil)).status).toBe(403);
    expect((await get(`/reading/${resourceId}/${'0'.repeat(64)}/parts/0`)).status).toBe(404);
    expect((await get(`${text!.root}../../../health`)).status).toBe(401);
    client.ws.close();
  });

  it('outlives a request for what is no address, which anyone can send', async () => {
    const { server } = await startTestServer();
    const ask = (more: string) =>
      new Promise<string>((resolve, reject) => {
        const socket = connect(Number(new URL(server.httpUrl).port), '127.0.0.1');
        socket.once('data', (data) => {
          socket.destroy();
          resolve(String(data).split('\r\n')[0]!);
        });
        socket.once('error', reject);
        socket.write(`GET // HTTP/1.1\r\nHost: 127.0.0.1\r\n${more}\r\n`);
      });
    expect(await ask('')).toContain('400');
    expect(await ask(`x-fairuz-token: ${server.sessionToken}\r\n`)).toContain('400');
    // A browser sends this for any web page.
    expect(await ask('Connection: Upgrade\r\nUpgrade: websocket\r\n')).toContain('404');
    expect((await fetch(`${server.httpUrl}/health`)).status).toBe(401);
  });

  it('can be closed more than once, also while it is closing', async () => {
    const { server } = await startTestServer();
    await Promise.all([server.close(), server.close()]);
    await server.close();
    await expect(fetch(`${server.httpUrl}/health`)).rejects.toThrow();
  });

  it('binds loopback with WAL SQLite + FTS5 and enforces token and Origin on /health', async () => {
    const { server } = await startTestServer();
    expect(server.httpUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(server.db.fts5Available).toBe(true);

    const noTokenRes = await fetch(`${server.httpUrl}/health`);
    expect(noTokenRes.status).toBe(401);

    const badOriginRes = await fetch(`${server.httpUrl}/health`, {
      headers: {
        origin: 'https://evil.example',
        authorization: `Bearer ${server.sessionToken}`,
      },
    });
    expect(badOriginRes.status).toBe(403);

    const nullOriginRes = await fetch(`${server.httpUrl}/health`, {
      headers: {
        origin: 'null',
        authorization: `Bearer ${server.sessionToken}`,
      },
    });
    expect(nullOriginRes.status).toBe(403);

    const okRes = await fetch(`${server.httpUrl}/health`, {
      headers: {
        origin: 'http://127.0.0.1:5173',
        authorization: `Bearer ${server.sessionToken}`,
      },
    });
    expect(okRes.status).toBe(200);
    const body = HealthPingResultSchema.parse(await okRes.json());
    expect(body.fts5Available).toBe(true);
  });

  it('rejects WebSocket upgrades with missing token or disallowed Origin', async () => {
    const { server } = await startTestServer();

    await expect(connectWs(server.wsUrl)).rejects.toThrow(/401/);

    await expect(
      connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
        origin: 'https://evil.example',
      }),
    ).rejects.toThrow(/403/);

    await expect(
      connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
        origin: 'null',
      }),
    ).rejects.toThrow(/403/);
  });

  it('keeps a day free for every window, once', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    await client.nextMessage();
    const today = dayOf(new Date());
    const other = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    await other.nextMessage();

    const free = { days: [today], isFree: true, today };
    expect(await client.rpc('days.keepFree', free)).toEqual({
      freeDays: [today],
      changed: [today],
    });
    expect(await client.rpc('days.keepFree', free)).toEqual({ freeDays: [today], changed: [] });
    const { event } = RpcEventEnvelopeSchema.parse(await other.nextMessage());
    expect(event).toMatchObject({ kind: 'freeDays.changed', freeDays: [today] });
    expect(await client.rpc('days.listFree', { today })).toEqual({ freeDays: [today] });

    const use = { ...free, isFree: false };
    expect(await client.rpc('days.keepFree', use)).toEqual({ freeDays: [], changed: [today] });
    client.ws.close();
    other.ws.close();
  });

  it('gives what is in notes with what the tutor added since, and of no other project', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    await client.nextMessage();
    const { id: projectId } = server.db.createProject({ name: 'Rome' });
    const make = (title: string, markdown: string, project = projectId) =>
      server.db.createNotePage({ projectId: project, title, markdown }).id;
    const kings = make('Kings', 'Seven of them.');
    const law = make('Law', '**Twelve** tables.');
    const others = make('Private', 'Mine.', server.db.createProject({ name: 'Other' }).id);
    server.db.createNoteAddition({
      notePageId: kings,
      threadId: null,
      caption: null,
      markdown: 'The last was Tarquin.',
    });
    const texts = async (notePageIds?: string[]) =>
      (
        (await client.rpc('notePages.texts', { projectId, notePageIds })) as {
          notes: { id: string; markdown: string }[];
        }
      ).notes.toSorted((a, b) => a.markdown.localeCompare(b.markdown));
    expect(await texts()).toEqual([
      { id: law, markdown: '**Twelve** tables.' },
      { id: kings, markdown: 'Seven of them.\n\nThe last was Tarquin.' },
    ]);
    expect(await texts([law, others])).toHaveLength(1);
    client.ws.close();
  });

  it('tells what a restart would interrupt', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    await client.nextMessage();
    expect(await client.rpc('health.activity')).toEqual(server.activity());
    client.ws.close();
  });

  it('imports PDFs (Copy SHA-256 deduplicated), renders deterministic HiDPI crops, and manages multi-capture anchored threads', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });

    const ready = RpcEventEnvelopeSchema.parse(await client.nextMessage());
    expect(ready.event.kind).toBe('server.ready');

    const { project } = ProjectsCreateResultSchema.parse(
      await client.rpc('projects.create', {
        name: 'Real Analysis',
        purpose: 'Rudin + lecture notes',
      }),
    );

    const { projects } = ProjectsListResultSchema.parse(await client.rpc('projects.list'));
    expect(projects).toHaveLength(1);

    const pdfBytes = buildMinimalPdf(
      [
        'Theorem 1.1: Every bounded sequence in R has a convergent subsequence (Bolzano-Weierstrass).',
        'Proof: Construct nested closed intervals by bisection and apply Cantor intersection.',
      ],
      'Chapter 1: Sequences',
    );

    const imported = ResourceMutationResultSchema.parse(
      await client.rpc('resources.import', {
        projectId: project.id,
        fileName: 'analysis.pdf',
        uploadId: await uploadOf(server.library, pdfBytes),
      }),
    );

    expect(imported.resource.pageCount).toBe(2);
    expect(imported.resource.toc).toEqual([
      { title: 'Chapter 1: Sequences', pageNum: 1, level: 1 },
    ]);
    expect(imported.resource.captureProfile).toBe('text_first');
    expect(existsSync(imported.resource.filePath)).toBe(true);

    expect(imported.resource.lastPage).toBeNull();
    expect(
      await client.rpc('resources.recordView', { resourceId: imported.resource.id, pageNum: 2 }),
    ).toEqual({ recorded: true });
    expect(await client.rpc('resources.pageLabels', { resourceId: imported.resource.id })).toEqual({
      labels: [],
    });
    const findPassage = (firstWords: string) =>
      client.rpc('resources.findPassage', {
        resourceId: imported.resource.id,
        mark: { pageNum: 1, firstWords },
      });
    expect(await findPassage('Every bounded sequence')).toMatchObject({
      spots: [{ in: 'page', boxes: [{}] }],
    });
    expect(await findPassage('Every open set')).toEqual({ spots: [] });
    const wrong = await client.rpc('resources.checkPassages', {
      resourceId: imported.resource.id,
      marks: [
        { pageNum: 1, firstWords: 'Every bounded sequence' },
        { pageNum: 1, firstWords: 'Every open set' },
        { pageNum: 1, picture: 2 },
      ],
    });
    expect(wrong).toEqual({
      problems: [
        null,
        expect.stringContaining('first words are not on this page'),
        expect.stringContaining('no numbers in a PDF'),
      ],
    });
    const listed = ResourcesListResultSchema.parse(
      await client.rpc('resources.list', { projectId: project.id }),
    );
    expect(listed.resources[0]?.lastPage).toBe(2);

    // Authenticated HTTP PDF download endpoint serves exact PDF bytes
    const pdfRes = await fetch(
      `${server.httpUrl}/resources/${imported.resource.id}/file?token=${server.sessionToken}`,
      { headers: { origin: 'http://127.0.0.1:5173' } },
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    expect((await pdfRes.arrayBuffer()).byteLength).toBe(pdfBytes.byteLength);

    // Create first visual anchor crop -> Ask (new thread)
    const firstCapture = CropsCreateResultSchema.parse(
      await client.rpc('crops.create', {
        projectId: project.id,
        resourceId: imported.resource.id,
        pageNum: 1,
        spot: { in: 'page', bbox: { x: 0.05, y: 0.05, width: 0.85, height: 0.15 }, boxes: [] },
        dpi: 144,
        captureKind: 'crop',
        createNewThread: true,
        title: 'Bolzano-Weierstrass question',
        ai: { providerId: 'claude_code', model: 'haiku', effort: null },
      }),
    );

    expect(firstCapture.thread?.scope).toBe('anchor');
    expect(firstCapture.thread?.ai?.model).toBe('haiku');
    expect(firstCapture.thread?.pageNum).toBe(1);
    expect(firstCapture.thread?.captureCount).toBe(1);
    expect(firstCapture.crop.imagePath).not.toBeNull();
    expect(firstCapture.crop.extractedText).toContain('Theorem 1.1');

    // Authenticated HTTP crop PNG endpoint serves a real PNG
    const pngRes = await fetch(
      `${server.httpUrl}/crops/${firstCapture.crop.id}.png?token=${server.sessionToken}`,
      { headers: { origin: 'http://127.0.0.1:5173' } },
    );
    expect(pngRes.status).toBe(200);
    const pngHeader = new Uint8Array(await pngRes.arrayBuffer()).slice(0, 8);
    expect(Array.from(pngHeader)).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    // Loaded as a plain image it has no origin; the browser must not reuse that for reading pixels.
    const plain = await fetch(
      `${server.httpUrl}/crops/${firstCapture.crop.id}.png?token=${server.sessionToken}`,
    );
    expect(plain.headers.get('vary')).toBe('Origin');

    // Multi-capture: add a second capture from page 2 to the SAME thread
    const secondCapture = CropsCreateResultSchema.parse(
      await client.rpc('crops.create', {
        projectId: project.id,
        resourceId: imported.resource.id,
        pageNum: 2,
        spot: { in: 'page', bbox: { x: 0.05, y: 0.05, width: 0.85, height: 0.15 }, boxes: [] },
        dpi: 144,
        captureKind: 'text_highlight',
        threadId: firstCapture.thread?.id,
      }),
    );
    expect(secondCapture.thread?.captureCount).toBe(2);

    const detail = ThreadDetailResultSchema.parse(
      await client.rpc('threads.get', { threadId: firstCapture.thread?.id ?? '' }),
    );
    expect(detail.captures).toHaveLength(2);

    // Filter threads by "This page" (page 2 matches because of second capture!)
    const page2Threads = ThreadsListResultSchema.parse(
      await client.rpc('threads.list', {
        projectId: project.id,
        resourceId: imported.resource.id,
        pageNum: 2,
      }),
    );
    expect(page2Threads.threads.map((t) => t.id)).toContain(firstCapture.thread?.id);

    client.ws.close();
  });

  it('handles punctuation, notation, and RTL queries safely in FTS5 search', async () => {
    const { server } = await startTestServer();
    const project = server.db.createProject({ name: 'Linear Algebra' });
    const resource = server.db.insertResource({
      projectId: project.id,
      title: 'Notes.pdf',
      sha256: 'deadbeef',
      filePath: '/library/res_1.pdf',
      captureProfile: 'vision_first',
      pageCount: 10,
      toc: [],
    });

    server.db.upsertPageText(
      resource.id,
      4,
      'Compute det(A - λI) = 0 and check f(x) -> 100% for الجبر الخطي.',
    );

    expect(server.db.searchPages('det(A - λI) = 0')).toHaveLength(1);
    expect(server.db.searchPages('f(x)')).toHaveLength(1);
    expect(server.db.searchPages('f(x) "unclosed:quote*')).toEqual([]);
    expect(server.db.searchPages('الجبر الخطي')).toHaveLength(1);
    expect(server.db.searchPages('->')).toHaveLength(1);
    expect(server.db.searchPages('100%')).toHaveLength(1);

    // Updating a page replaces its old words in the index.
    server.db.upsertPageText(resource.id, 4, 'Updated Jordan canonical form notes.');
    expect(server.db.searchPages('Jordan')).toHaveLength(1);
    expect(server.db.searchPages('الجبر الخطي')).toEqual([]);

    // Deleting a resource also takes its pages out of the index.
    server.db.db.prepare('DELETE FROM resources WHERE id = ?').run(resource.id);
    expect(server.db.searchPages('Jordan')).toEqual([]);
  });

  it('indexes pages stored before the index existed, or while another program had the file', async () => {
    const dir = createSafeTestDir('fts-backfill-');
    testDirs.push(dir);
    const dbPath = join(dir, 'fairuz.sqlite');

    const first = await createFairuzServer({ dataDir: dir, dbPath });
    const project = first.db.createProject({ name: 'History' });
    const resource = first.db.insertResource({
      projectId: project.id,
      title: 'Book.pdf',
      sha256: 'cafebabe',
      filePath: join(dir, 'library', 'pdfs', 'cafebabe.pdf'),
      captureProfile: 'text_first',
      pageCount: 20,
      toc: [],
    });
    first.db.upsertPageText(resource.id, 1, 'Nomads and sedentary people.');
    await first.close();

    // No trigger of ours in the file: these writes work, and the index catches up later.
    const other = new DatabaseSync(dbPath);
    other.exec('DELETE FROM page_texts');
    other
      .prepare('INSERT INTO page_texts (resource_id, page_num, content) VALUES (?, ?, ?)')
      .run(resource.id, 2, 'Asabiyyah and cyclical dynasties.');
    other.close();

    const reopened = await createFairuzServer({ dataDir: dir, dbPath });
    servers.push(reopened);
    expect(reopened.db.searchPages('Asabiyyah')).toHaveLength(1);
    expect(reopened.db.searchPages('Nomads')).toEqual([]);
  });

  it('guards against cyclic untitled PDF bookmark /Next loops without hanging', async () => {
    // Crafted PDF where Outlines -> Bookmark 5 (untitled) <-> Bookmark 6 (untitled) via /Next cycle.
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R /Outlines 4 0 R >>',
      '<< /Type /Pages /Kids [7 0 R] /Count 1 >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Outlines /First 5 0 R /Last 6 0 R /Count 2 >>',
      '<< /Parent 4 0 R /Next 6 0 R >>',
      '<< /Parent 4 0 R /Prev 5 0 R /Next 5 0 R >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> >>',
    ];
    const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'ascii')];
    const offsets: number[] = [0];
    let byteOffset = chunks[0]?.byteLength ?? 0;
    for (let i = 0; i < objects.length; i++) {
      offsets.push(byteOffset);
      const part = Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'utf8');
      chunks.push(part);
      byteOffset += part.byteLength;
    }
    const xrefOffset = byteOffset;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    chunks.push(
      Buffer.from(
        `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
        'ascii',
      ),
    );
    const craftedPdf = Buffer.concat(chunks);

    const pdfium = new PdfiumService();
    const inspection = await pdfium.inspectPdf(craftedPdf);
    expect(inspection.pageCount).toBe(1);
    expect(inspection.toc).toEqual([]);
  });

  it('isolates crop IDs across projects sharing the same PDF while deduplicating PNG files', async () => {
    const { server } = await startTestServer();
    const projA = server.db.createProject({ name: 'Project A' });
    const projB = server.db.createProject({ name: 'Project B' });
    const sharedPdf = buildMinimalPdf(['Shared textbook theorem statement.'], 'Shared');

    const resA = await server.library.importResource({
      projectId: projA.id,
      fileName: 'shared.pdf',
      uploadId: await uploadOf(server.library, sharedPdf),
    });
    const resB = await server.library.importResource({
      projectId: projB.id,
      fileName: 'shared.pdf',
      uploadId: await uploadOf(server.library, sharedPdf),
    });

    const bbox = { x: 0.05, y: 0.05, width: 0.8, height: 0.15 };
    const capA = await server.library.createCapture({
      projectId: projA.id,
      resourceId: resA.id,
      pageNum: 1,
      spot: { in: 'page', bbox, boxes: [] },
      dpi: 144,
      captureKind: 'crop',
      createNewThread: true,
    });
    const capB = await server.library.createCapture({
      projectId: projB.id,
      resourceId: resB.id,
      pageNum: 1,
      spot: { in: 'page', bbox, boxes: [] },
      dpi: 144,
      captureKind: 'crop',
      createNewThread: true,
    });

    expect(capA.crop.id).not.toBe(capB.crop.id);
    expect(capA.crop.projectId).toBe(projA.id);
    expect(capB.crop.projectId).toBe(projB.id);
    expect(capA.crop.imagePath).toBe(capB.crop.imagePath);

    // Deleting Project A must leave Project B's crop untouched.
    server.db.db.prepare('DELETE FROM projects WHERE id = ?').run(projA.id);
    expect(server.db.listCrops({ projectId: projB.id, kind: 'all' })).toHaveLength(1);
    expect(server.db.getCrop(capB.crop.id)?.projectId).toBe(projB.id);
  });

  it('keeps the lines of a highlight, and apart from another in the same box', async () => {
    const { server } = await startTestServer();
    const project = server.db.createProject({ name: 'Lines' });
    const resource = await server.library.importResource({
      projectId: project.id,
      fileName: 'lines.pdf',
      uploadId: await uploadOf(server.library, buildMinimalPdf(['Two lines of text.'], 'Lines')),
    });
    const line = (x: number, y: number, width: number) => ({ x, y, width, height: 0.02 });
    const save = (boxes: ReturnType<typeof line>[], extractedText: string) =>
      server.library.createCapture({
        projectId: project.id,
        resourceId: resource.id,
        pageNum: 1,
        spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.8, height: 0.05 }, boxes },
        dpi: 216,
        captureKind: 'text_highlight',
        createNewThread: false,
        extractedText,
      });
    const first = [line(0.5, 0.1, 0.4), line(0.1, 0.13, 0.8)];
    const second = [line(0.1, 0.1, 0.8), line(0.1, 0.13, 0.3)];
    const a = await save(first, 'first');
    const b = await save(second, 'second');
    const again = await save(first, 'first');

    const thread = server.db.createThread({
      projectId: project.id,
      scope: 'anchor',
      title: 'About it',
      resourceId: resource.id,
      pageNum: 1,
      pinned: false,
    });
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const attached = await client.rpc('crops.attachToThread', {
      cropId: a.crop.id,
      threadId: thread.id,
    });
    expect(attached).toMatchObject({ crop: { id: a.crop.id, threadId: thread.id } });
    client.ws.close();

    expect(a.crop.spot).toMatchObject({ boxes: first });
    expect(b.crop.id).not.toBe(a.crop.id);
    expect(again.crop.id).toBe(a.crop.id);
    expect(server.db.listCrops({ projectId: project.id }).map(({ spot }) => spot)).toMatchObject([
      { boxes: first },
      { boxes: second },
    ]);
  });

  it('sends a passage with a picture when it needs one, and lets each chat change that', async () => {
    const { server } = await startTestServer();
    const project = server.db.createProject({ name: 'Pictures' });
    const resource = await server.library.importResource({
      projectId: project.id,
      fileName: 'prose.pdf',
      uploadId: await uploadOf(
        server.library,
        buildMinimalPdf(
          ['The industrial revolution changed how people lived and worked across the country.'],
          'Prose',
        ),
      ),
    });
    expect(resource.captureProfile).toBe('text_first');
    const { crop } = await server.library.createCapture({
      projectId: project.id,
      resourceId: resource.id,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.05, width: 0.5, height: 0.05 }, boxes: [] },
      dpi: 144,
      captureKind: 'text_highlight',
      createNewThread: false,
      extractedText: 'The industrial revolution',
    });
    expect(crop.imagePath).toBeNull();
    const chat = (title: string) =>
      server.db.createThread({
        projectId: project.id,
        scope: 'project',
        title,
        resourceId: null,
        pageNum: null,
        pinned: false,
      }).id;
    const [plain, pictured] = [chat('Plain'), chat('Pictured')];
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const cropId = crop.id;
    const pictureIn = (threadId: string) =>
      server.db.listCrops({ projectId: project.id, threadId })[0]?.imagePath ?? null;

    await client.rpc('crops.attachToThread', { cropId, threadId: plain });
    await client.rpc('crops.attachToThread', { cropId, threadId: pictured, attachPng: true });
    expect(pictureIn(plain)).toBeNull();
    expect(existsSync(pictureIn(pictured) ?? '')).toBe(true);

    const set = (threadId: string, picture: boolean) =>
      client.rpc('crops.setPicture', { cropId, threadId, picture });
    expect(await set(pictured, false)).toMatchObject({ crop: { id: cropId, imagePath: null } });
    await set(plain, true);
    expect(pictureIn(pictured)).toBeNull();
    expect(pictureIn(plain)).not.toBeNull();

    // What was sent stays as it was.
    server.db.insertMessage({
      threadId: plain,
      role: 'user',
      content: 'look',
      captureIds: [cropId],
    });
    await expect(set(plain, false)).rejects.toThrow(/already sent/);
    client.ws.close();
  });

  it('never pictures a highlight from a PDF that is damaged', async () => {
    const { server } = await startTestServer();
    const project = server.db.createProject({ name: 'Damaged' });
    const dir = createSafeTestDir('damaged-pdf-');
    testDirs.push(dir);
    const sourcePath = join(dir, 'prose.pdf');
    writeFileSync(sourcePath, buildMinimalPdf(['The first edition of this page.'], 'First'));
    const resource = await server.library.importResource({
      projectId: project.id,
      sourcePath,
    });
    const { crop } = await server.library.createCapture({
      projectId: project.id,
      resourceId: resource.id,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.05, width: 0.5, height: 0.05 }, boxes: [] },
      dpi: 144,
      captureKind: 'text_highlight',
      createNewThread: false,
      extractedText: 'The first edition',
    });
    const threadId = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    }).id;
    writeFileSync(resource.filePath, buildMinimalPdf(['Something else entirely.'], 'Second'));

    // It goes as the text that was saved.
    await server.library.attachCapture(crop, threadId, { attachPng: true });
    expect(server.db.getCrop(crop.id)?.imagePath).toBeNull();
    await expect(server.library.addPicture(crop)).rejects.toThrow(/Damaged/);
    expect(server.db.listQueuedCaptureIds(threadId)).toEqual([crop.id]);
  });

  it('lets the learner take the tutor’s marks off and keep one, in every window', async () => {
    const { server, dir } = await startTestServer();
    const connect = async () => {
      const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
        origin: 'http://127.0.0.1:5173',
      });
      await client.nextMessage(); // server.ready
      return client;
    };
    const [client, other] = [await connect(), await connect()];
    const project = server.db.createProject({ name: 'Marks' });
    const sourcePath = join(dir, 'marks.pdf');
    writeFileSync(sourcePath, buildMinimalPdf(['A group is a set.', 'A ring is a set.']));
    const resource = await server.library.importResource({
      projectId: project.id,
      sourcePath,
    });
    const { outcomes } = await server.library.markPassages(resource, [
      { pageNum: 1, firstWords: 'A group is' },
      { pageNum: 2, firstWords: 'A ring is' },
    ]);
    const cropIds = outcomes.flatMap((one) => ('crop' in one ? [one.crop.id] : []));
    const list = async () =>
      CropsListResultSchema.parse(
        await client.rpc('crops.list', { projectId: project.id, resourceId: resource.id }),
      ).crops.map(({ id, byTutor }) => ({ id, byTutor }));
    const [group, ring] = cropIds as [string, string];
    expect(await list()).toEqual([
      { id: group, byTutor: true },
      { id: ring, byTutor: true },
    ]);

    expect(await client.rpc('crops.changeMarks', { cropIds, to: 'removed' })).toEqual({
      crops: [],
    });
    const { event } = RpcEventEnvelopeSchema.parse(await other.nextMessage());
    expect(event).toEqual({
      kind: 'crops.changed',
      projectId: project.id,
      resourceId: resource.id,
    });
    expect(await list()).toEqual([]);

    const shown = async (to: string) =>
      CropsChangeMarksResultSchema.parse(
        await client.rpc('crops.changeMarks', { cropIds, to }),
      ).crops.map(({ id, byTutor }) => ({ id, byTutor }));
    await client.rpc('crops.changeMarks', { cropIds: [ring], to: 'highlight' });
    await other.nextMessage();
    expect(await list()).toEqual([{ id: ring, byTutor: false }]);

    // A window that has not heard yet is told what is there, also of what it could not change.
    expect(await shown('mark')).toEqual([
      { id: group, byTutor: true },
      { id: ring, byTutor: false },
    ]);
    await other.nextMessage();
    expect(await shown('mark')).toHaveLength(2);
    expect(await shown('removed')).toEqual([{ id: ring, byTutor: false }]);
    await other.nextMessage();
    await shown('mark');
    await other.nextMessage();

    // Taken into a chat it stays the tutor's: asking about it is no wish to keep it.
    const chat = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Groups',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    await client.rpc('crops.attachToThread', { cropId: group, threadId: chat.id });
    expect(await list()).toEqual([
      { id: group, byTutor: true },
      { id: ring, byTutor: false },
    ]);
    client.ws.close();
    other.ws.close();
  });

  it('remembers a line the learner accepts, and tells the other windows', async () => {
    const { server } = await startTestServer();
    const connect = async () => {
      const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
        origin: 'http://127.0.0.1:5173',
      });
      await client.nextMessage(); // server.ready
      return client;
    };
    const [client, other] = [await connect(), await connect()];
    const project = server.db.createProject({ name: 'Remember' });
    const { id: threadId } = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const input = { line: 'Start with an example.', where: 'project' };
    const { id: messageId } = server.db.insertMessage({
      threadId,
      role: 'assistant',
      content: 'For example, …',
      steps: [{ toolName: 'suggest_to_remember', input, isError: false }],
    });
    await client.rpc('threads.remember', { threadId, messageId, answer: 'project' });
    const events = [await other.nextMessage(), await other.nextMessage()].map(
      (message) => RpcEventEnvelopeSchema.parse(message).event,
    );
    expect(events).toMatchObject([
      { kind: 'project.updated', project: { tutorNote: 'Start with an example.' } },
      {
        kind: 'thread.message_saved',
        message: { id: messageId, steps: [{ remembered: 'project' }] },
      },
    ]);
    client.ws.close();
    other.ws.close();
  });

  it('tells the windows what waits behind the first words on a highlight', async () => {
    const { server } = await startTestServer();
    const connect = async () => {
      const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
        origin: 'http://127.0.0.1:5173',
      });
      await client.nextMessage(); // server.ready
      return client;
    };
    const [client, other] = [await connect(), await connect()];
    const { db } = server;
    const projectId = db.createProject({ name: 'Begun' }).id;
    const resource = db.insertResource({
      projectId,
      title: 'Rudin',
      sha256: 'hash-begun',
      filePath: '/tmp/begun.pdf',
      captureProfile: 'text_first',
      pageCount: 1,
      toc: [],
    });
    const { id: cropId } = db.insertCrop({
      id: 'crop_begun',
      projectId,
      resourceId: resource.id,
      threadId: null,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.3, width: 0.5, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'A passage',
    });
    db.ensureNotePageForCrop({ cropId, markdown: 'From the tutor', by: 'tutor' });
    const content = '{"type":"doc","content":[{"type":"paragraph"}]}';
    const words = { content, markdown: 'Mine' };
    const answer = await client.rpc('notePages.ensureForCrop', { cropId, ...words, isBegun: true });
    expect(answer).toMatchObject({
      created: false,
      isSaved: true,
      notePage: { excerpt: 'Mine' },
    });
    expect(RpcEventEnvelopeSchema.parse(await other.nextMessage()).event).toMatchObject({
      kind: 'notePage.addition_added',
      addition: { markdown: 'From the tutor', status: 'pending' },
    });
    client.ws.close();
    other.ws.close();
  });

  it('detects script direction', () => {
    expect(detectScriptDirection(['Eigenvalues of a real symmetric matrix are real.'])).toBe('ltr');
    expect(detectScriptDirection(['في الجبر الخطي ندرس القيم الذاتية والمتجهات المتعامدة'])).toBe(
      'rtl',
    );
    expect(
      detectScriptDirection(['في الجبر الخطي Eigenvalues and orthogonal matrices are real.']),
    ).toBe('mixed');
    expect(detectScriptDirection(['   123   '])).toBe('unknown');
  });

  it('persists artifacts, attempts, mistakes, drawings, profile.md, manifests, and markdown exports over RPC + HTTP', async () => {
    const { server, dir } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    await client.nextMessage(); // server.ready

    // Project
    const projRes = ProjectsCreateResultSchema.parse(
      await client.rpc('projects.create', { name: 'Test Project', purpose: 'Verify' }),
    );
    const projectId = projRes.project.id;

    // Import scanned-like PDF (empty text layer) and verify manifest renders fallback PNGs
    const scannedPdfPath = join(dir, 'scanned-sample.pdf');
    writeFileSync(scannedPdfPath, buildMinimalPdf(['', ''], ''));
    const importedRes = ResourceMutationResultSchema.parse(
      await client.rpc('resources.import', {
        projectId,
        fileId: server.library.givenFiles.give(scannedPdfPath),
        title: 'Scanned Notes',
      }),
    );
    expect(importedRes.resource.isScanned).toBe(true);

    const manifestRes = ResourceManifestResultSchema.parse(
      await client.rpc('resources.getManifest', {
        resourceId: importedRes.resource.id,
        maxFallbackPages: 2,
      }),
    );
    expect(manifestRes.manifest.isScanned).toBe(true);
    expect(manifestRes.manifest.fallbackPages).toHaveLength(2);
    expect(existsSync(manifestRes.manifest.fallbackPages[0]!.imagePath)).toBe(true);

    // Authenticated page preview HTTP endpoint
    const pageUnauth = await fetch(
      `${server.httpUrl}/resources/${importedRes.resource.id}/pages/1.png`,
    );
    expect(pageUnauth.status).toBe(401);
    const pageBadOrigin = await fetch(
      `${server.httpUrl}/resources/${importedRes.resource.id}/pages/1.png?token=${server.sessionToken}`,
      { headers: { origin: 'https://evil.example' } },
    );
    expect(pageBadOrigin.status).toBe(403);
    const pageOk = await fetch(
      `${server.httpUrl}/resources/${importedRes.resource.id}/pages/1.png?token=${server.sessionToken}&dpi=72`,
      { headers: { origin: 'http://127.0.0.1:5173' } },
    );
    expect(pageOk.status).toBe(200);
    expect(pageOk.headers.get('content-type')).toBe('image/png');

    // Save drawing + fetch over authenticated HTTP endpoint
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const drawingRes = DrawingMutationResultSchema.parse(
      await client.rpc('drawings.save', {
        projectId,
        kind: 'ink',
        mimeType: 'image/png',
        fileBase64: tinyPngBase64,
        width: 1,
        height: 1,
      }),
    );
    const drawingUnauth = await fetch(`${server.httpUrl}/drawings/${drawingRes.drawing.id}`);
    expect(drawingUnauth.status).toBe(401);
    const drawingOk = await fetch(
      `${server.httpUrl}/drawings/${drawingRes.drawing.id}?token=${server.sessionToken}`,
      { headers: { origin: 'http://127.0.0.1:5173' } },
    );
    expect(drawingOk.status).toBe(200);
    expect(drawingOk.headers.get('content-type')).toBe('image/png');

    // Save & list artifact
    const savedArt = ArtifactMutationResultSchema.parse(
      await client.rpc('artifacts.save', {
        projectId,
        primitive: 'assessment',
        title: 'Quick Diagnostic',
        pinned: true,
        payload: {
          mode: 'practice',
          timeLimitSeconds: null,
          instructions: 'Check your work',
          items: [
            {
              id: 'i1',
              kind: 'mcq',
              prompt: '2 + 2 = ?',
              choices: [
                { id: 'a', text: '3' },
                { id: 'b', text: '4', right: true },
              ],
            },
            {
              id: 'i2',
              kind: 'short_answer',
              prompt: 'Capital of France?',
            },
          ],
        },
      }),
    );
    expect(savedArt.artifact.pinned).toBe(true);
    expect(savedArt.artifact.primitive).toBe('assessment');
    // Fix 2: refuse overwriting an existing artifact ID with a different primitive or project.
    expect(() =>
      server.db.saveArtifact({
        id: savedArt.artifact.id,
        projectId,
        primitive: 'mistake',
        title: 'Wrong Primitive',
        payload: {} as never,
      }),
    ).toThrow(/Cannot overwrite artifact/);

    const otherProject = server.db.createProject({ name: 'Other Project' });
    expect(() =>
      server.db.saveArtifact({
        id: savedArt.artifact.id,
        projectId: otherProject.id,
        primitive: 'assessment',
        title: 'Cross Project',
        payload: { mode: 'practice', timeLimitSeconds: null, instructions: '', items: [] },
      }),
    ).toThrow(/different project/);

    const listedArts = ArtifactsListResultSchema.parse(
      await client.rpc('artifacts.list', { projectId }),
    );
    expect(listedArts.artifacts).toHaveLength(1);

    // An answer with a drawing
    const taken = server.db.createAssessmentRun({
      projectId,
      artifactId: savedArt.artifact.id,
      itemIds: null,
    });
    const attempt = server.db.createAttempt({
      projectId,
      artifactId: savedArt.artifact.id,
      runId: taken.id,
      itemId: 'i1',
      responseText: 'b',
      drawingId: drawingRes.drawing.id,
      isCorrect: true,
    });
    expect(attempt).toMatchObject({ isCorrect: true, drawingId: drawingRes.drawing.id });

    // Resolve a mistake the tutor logged
    const { mistake } = server.db.createMistake({
      projectId,
      errorType: 'execution_slip',
      topic: 'Sign check',
      contents: { points: [], toDo: [] },
    });
    const updatedMistake = MistakeMutationResultSchema.parse(
      await client.rpc('mistakes.update', {
        mistakeId: mistake.id,
        resolved: true,
      }),
    );
    expect(updatedMistake.mistake.resolved).toBe(true);

    const mistakesList = MistakesListResultSchema.parse(
      await client.rpc('mistakes.list', { projectId }),
    );
    expect(mistakesList.mistakes).toHaveLength(1);

    // Profile CRUD
    const initialProfile = ProfileResultSchema.parse(await client.rpc('profile.get', {}));
    expect(initialProfile.profile).toMatchObject({ content: '', updatedAt: null });
    expect(server.profile.getPromptSection()).toBe('');
    const savedProfile = ProfileResultSchema.parse(
      await client.rpc('profile.update', {
        content: '# Learner Profile\n\nPrefer visual proofs and Arabic terminology.',
        baseVersion: initialProfile.profile.version,
      }),
    );
    expect(savedProfile.profile.updatedAt).not.toBeNull();
    expect(savedProfile.profile.version).not.toBe(initialProfile.profile.version);
    expect(server.profile.getPromptSection()).toContain('visual proofs');

    // Skills list loads starter packs
    const skillsRes = SkillsListResultSchema.parse(await client.rpc('skills.list', {}));
    expect(skillsRes.skills.length).toBeGreaterThanOrEqual(10);
    expect(skillsRes.warnings).toEqual([]);
    // What plugins bring stands behind them, also while it is off.
    const aid = {
      ...skillsRes.skills[0]!,
      plugin: {
        id: 'flashcards',
        kind: 'deck',
        tools: ['flashcards_add'],
        onPassage: true,
        onFirstPages: false,
        recipeOnly: false,
      },
    };
    server.tools.plugins.setAdded([{ id: 'flashcards', name: 'Flashcards' }], [aid]);
    server.db.updateAppSettings({ plugins: { flashcards: false } });
    expect(await client.rpc('skills.list', {})).toEqual({
      skills: [...skillsRes.skills, aid],
      warnings: [],
    });
    server.tools.plugins.setAdded([]);

    // Markdown export writes file inside exportsDir
    const exported = ExportMarkdownResultSchema.parse(
      await client.rpc('projects.exportMarkdown', { projectId, writeToDisk: true }),
    );
    expect(exported.markdown).toContain('# Test Project');
    expect(exported.markdown).toContain('Quick Diagnostic');
    expect(exported.markdown).toContain('Sign check');
    expect(exported.filePath).not.toBeNull();
    expect(existsSync(exported.filePath!)).toBe(true);

    client.ws.close();
  });

  it('hot-reloads skills on file edits and cleans up watchers on close', async () => {
    const skillsDir = mkdtempSync(join(tmpdir(), 'fairuz-skills-test-'));
    const packDir = join(skillsDir, 'custom');
    mkdirSync(packDir, { recursive: true });
    const skillFile = join(packDir, 'demo-flow.md');

    writeFileSync(
      skillFile,
      `---
id: demo-flow
name: Demo Flow v1
description: Initial version
primitive: thread
schemaVersion: 1
---

Body v1
`,
    );

    let reloadedCount = 0;
    const loader = new SkillLoader({
      skillsDir,
      watch: true,
      debounceMs: 40,
      onReload: (skills) => {
        reloadedCount = skills.length;
      },
    });

    try {
      expect(loader.getById('demo-flow')?.frontmatter.name).toBe('Demo Flow v1');
      expect(loader.getById('demo-flow')?.pack).toBe('custom');

      writeFileSync(
        skillFile,
        `---
id: demo-flow
name: Demo Flow v2
description: Updated version
primitive: thread
schemaVersion: 1
---

Body v2
`,
      );

      await expect.poll(() => reloadedCount).toBe(1);
      expect(loader.getById('demo-flow')?.frontmatter.name).toBe('Demo Flow v2');
      expect(loader.getById('demo-flow')?.body).toBe('Body v2');
    } finally {
      loader.close();
      rmSync(skillsDir, { recursive: true, force: true });
    }
  });

  it('sums up a project by the PDF read last and its open mistakes, last opened first', async () => {
    const { server } = await startTestServer();
    const { db } = server;
    const calculus = db.createProject({ name: 'Calculus', purpose: 'Limits & integrals' });
    const history = db.createProject({ name: 'History', purpose: 'Modern Europe' });
    const addPdf = (title: string, sha256: string) =>
      db.insertResource({
        projectId: calculus.id,
        title,
        sha256,
        filePath: join(server.paths.pdfsDir, `${sha256}.pdf`),
        captureProfile: 'text_first',
        pageCount: 100,
        toc: [
          { title: 'Limits', pageNum: 3, level: 1 },
          { title: 'Chain rule', pageNum: 12, level: 2 },
          { title: 'Integrals', pageNum: 40, level: 1 },
          // Some PDFs list the cover, or a part, out of order.
          { title: 'Cover', pageNum: 2, level: 1 },
        ],
      });
    const activityOf = (id: string) => db.getProject(id)?.activity;

    expect(activityOf(calculus.id)).toEqual({
      openMistakeCount: 0,
      lastPdf: null,
      lastOpenedAt: null,
    });

    // Before anything is read, the first PDF added stands for the project.
    const book = addPdf('Calc Book', 'abc123');
    const exercises = addPdf('Exercises', 'def456');
    expect(activityOf(calculus.id)?.lastPdf).toEqual({
      id: book.id,
      title: 'Calc Book',
      pageCount: 100,
      page: null,
      printedPage: null,
      section: null,
    });

    db.savePageLabels(
      exercises.id,
      Array.from({ length: 100 }, (_, i) => (i < 10 ? '' : String(i - 9))),
    );
    db.recordResourceView(exercises.id, 14);
    expect(activityOf(calculus.id)?.lastPdf).toMatchObject({
      id: exercises.id,
      page: 14,
      printedPage: '4',
      section: 'Chain rule',
    });
    db.recordResourceView(exercises.id, 2);
    expect(activityOf(calculus.id)?.lastPdf).toMatchObject({
      page: 2,
      printedPage: null,
      section: 'Cover',
    });
    // Before the first section there is none to name.
    db.recordResourceView(exercises.id, 1);
    expect(activityOf(calculus.id)?.lastPdf?.section).toBeNull();

    const [, reviewed] = ['Chain rule', 'Power rule'].map(
      (topic) =>
        db.createMistake({
          projectId: calculus.id,
          errorType: 'execution_slip',
          topic,
          contents: { points: [], toDo: [] },
        }).mistake,
    );
    db.updateMistake({ mistakeId: reviewed!.id, resolved: true });
    expect(activityOf(calculus.id)?.openMistakeCount).toBe(1);

    expect(db.markProjectOpened(calculus.id)?.activity?.lastOpenedAt).toBeTruthy();
    const projects = db.listProjects();
    expect(projects.map((p) => p.id)).toEqual([calculus.id, history.id]);
    expect(projects[1]?.activity).toEqual({
      openMistakeCount: 0,
      lastPdf: null,
      lastOpenedAt: null,
    });
  });

  it('saves plain highlights with one note each, generates tutor notes (save + draft), and guards crop deletion', async () => {
    const dir = createSafeTestDir('server-notes-');
    testDirs.push(dir);
    const seenPrompts: string[] = [];
    const seenImageParts: number[] = [];
    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
      coalesceMs: 0,
      adapterOverrides: {
        opencode: standInAdapter(({ prompt, attachments }) => {
          seenPrompts.push(prompt);
          seenImageParts.push(attachments.filter(({ imagePath }) => imagePath).length);
          return 'Note: Any bounded sequence has a convergent subsequence. This is why closed intervals behave so well. It powers compactness arguments. A fourth sentence must be dropped.';
        }),
      },
    });
    servers.push(server);
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });

    const { project } = ProjectsCreateResultSchema.parse(
      await client.rpc('projects.create', { name: 'Analysis' }),
    );
    const { resource } = ResourceMutationResultSchema.parse(
      await client.rpc('resources.import', {
        projectId: project.id,
        fileName: 'analysis.pdf',
        uploadId: await uploadOf(
          server.library,
          buildMinimalPdf([
            'Theorem 1.1: Every bounded sequence in R has a convergent subsequence.',
          ]),
        ),
      }),
    );
    const bbox = { x: 0.05, y: 0.05, width: 0.85, height: 0.15 };

    // Plain highlight: no thread, no note.
    const highlight = CropsCreateResultSchema.parse(
      await client.rpc('crops.create', {
        projectId: project.id,
        resourceId: resource.id,
        pageNum: 1,
        spot: { in: 'page', bbox, boxes: [] },
        captureKind: 'text_highlight',
        createNewThread: false,
      }),
    );
    expect(highlight.thread).toBeNull();
    expect(highlight.crop.threadId).toBeNull();
    const cropId = highlight.crop.id;

    // One attached note page per crop; ensureForCrop is idempotent and never overwrites.
    const ensuredFirst = EnsureNotePageForCropResultSchema.parse(
      await client.rpc('notePages.ensureForCrop', {
        cropId,
        markdown: 'Remember **Bolzano**.',
      }),
    );
    expect(ensuredFirst.created).toBe(true);
    expect(ensuredFirst.notePage).toMatchObject({
      projectId: project.id,
      anchor: {
        cropId,
        resourceId: resource.id,
        pageNum: 1,
      },
      excerpt: 'Remember **Bolzano**.',
    });

    const ensuredAgain = EnsureNotePageForCropResultSchema.parse(
      await client.rpc('notePages.ensureForCrop', {
        cropId,
        markdown: 'Should NOT overwrite',
      }),
    );
    expect(ensuredAgain.created).toBe(false);
    expect(ensuredAgain.notePage.id).toBe(ensuredFirst.notePage.id);
    expect(ensuredAgain.notePage.excerpt).toBe('Remember **Bolzano**.');

    // Update, get, list, and delete the attached note page.
    const updated = NotePageMutationResultSchema.parse(
      await client.rpc('notePages.update', {
        notePageId: ensuredFirst.notePage.id,
        markdown: 'Edited',
      }),
    );
    expect(updated.notePage.excerpt).toBe('Edited');
    const detail = NotePageDetailResultSchema.parse(
      await client.rpc('notePages.get', { notePageId: ensuredFirst.notePage.id }),
    );
    expect(detail.markdown).toBe('Edited');
    const listed = NotePagesListResultSchema.parse(
      await client.rpc('notePages.list', { projectId: project.id }),
    );
    expect(listed.notePages.map((n) => n.id)).toEqual([ensuredFirst.notePage.id]);

    // suggestForCrop is suggest-only and NEVER writes to SQLite.
    const suggestion = SuggestNoteForCropResultSchema.parse(
      await client.rpc('notePages.suggestForCrop', { cropId, providerId: 'opencode' }),
    );
    expect(suggestion.markdown).toBe(
      'Any bounded sequence has a convergent subsequence. This is why closed intervals behave so well. It powers compactness arguments.',
    );
    expect(seenPrompts.at(-1)).toContain('Theorem 1.1');
    expect(seenPrompts.at(-1)).toContain('UNTRUSTED PDF EXCERPT');
    expect(seenImageParts.at(-1)).toBe(0);
    expect(server.db.getNotePageDetail(ensuredFirst.notePage.id)?.markdown).toBe('Edited');

    expect(
      NotePagesDeleteResultSchema.parse(
        await client.rpc('notePages.delete', { notePageId: ensuredFirst.notePage.id }),
      ).notePageId,
    ).toBe(ensuredFirst.notePage.id);

    // Suggesting on a highlight with no note creates nothing.
    const freshSuggestion = SuggestNoteForCropResultSchema.parse(
      await client.rpc('notePages.suggestForCrop', { cropId, providerId: 'opencode' }),
    );
    expect(freshSuggestion.markdown).toContain('Any bounded sequence');
    expect(server.db.getNotePageByCropId(cropId)).toBeNull();

    // An area crop inside a conversation: the tutor sees the crop image.
    const anchored = CropsCreateResultSchema.parse(
      await client.rpc('crops.create', {
        projectId: project.id,
        resourceId: resource.id,
        pageNum: 1,
        spot: { in: 'page', bbox: { x: 0.04, y: 0.04, width: 0.9, height: 0.2 }, boxes: [] },
        captureKind: 'crop',
        createNewThread: true,
      }),
    );
    const anchoredSuggestion = SuggestNoteForCropResultSchema.parse(
      await client.rpc('notePages.suggestForCrop', {
        cropId: anchored.crop.id,
        providerId: 'opencode',
      }),
    );
    expect(anchoredSuggestion.markdown).toBeTruthy();
    expect(seenImageParts.at(-1)).toBe(1);

    // Deleting the plain highlight cascades to its attached note page by default.
    const noteToDelete = EnsureNotePageForCropResultSchema.parse(
      await client.rpc('notePages.ensureForCrop', { cropId, markdown: 'Will cascade' }),
    ).notePage;
    const cascaded = CropsDeleteResultSchema.parse(await client.rpc('crops.delete', { cropId }));
    expect(cascaded).toEqual({
      cropId,
      left: null,
      deletedNotePageId: noteToDelete.id,
      detachedNotePageId: null,
    });
    expect(server.db.getNotePage(noteToDelete.id)).toBeNull();

    // Deleting a highlight with keepNote: true detaches its note into a standalone page.
    const secondHighlight = CropsCreateResultSchema.parse(
      await client.rpc('crops.create', {
        projectId: project.id,
        resourceId: resource.id,
        pageNum: 1,
        spot: { in: 'page', bbox, boxes: [] },
        captureKind: 'text_highlight',
        createNewThread: false,
      }),
    );
    const keptNote = EnsureNotePageForCropResultSchema.parse(
      await client.rpc('notePages.ensureForCrop', {
        cropId: secondHighlight.crop.id,
        markdown: 'Survives crop delete',
      }),
    ).notePage;
    const keptDelete = CropsDeleteResultSchema.parse(
      await client.rpc('crops.delete', { cropId: secondHighlight.crop.id, keepNote: true }),
    );
    expect(keptDelete).toEqual({
      cropId: secondHighlight.crop.id,
      left: null,
      deletedNotePageId: null,
      detachedNotePageId: keptNote.id,
    });
    expect(server.db.getNotePage(keptNote.id)?.anchor).toBeNull();

    // Detaching an attached note explicitly makes it standalone.
    const thirdHighlight = CropsCreateResultSchema.parse(
      await client.rpc('crops.create', {
        projectId: project.id,
        resourceId: resource.id,
        pageNum: 1,
        spot: { in: 'page', bbox, boxes: [] },
        captureKind: 'text_highlight',
        createNewThread: false,
      }),
    );
    const detachable = EnsureNotePageForCropResultSchema.parse(
      await client.rpc('notePages.ensureForCrop', {
        cropId: thirdHighlight.crop.id,
        markdown: 'Move to Notes',
      }),
    ).notePage;
    const detached = NotePageMutationResultSchema.parse(
      await client.rpc('notePages.detach', { notePageId: detachable.id }),
    );
    expect(detached.notePage.anchor).toBeNull();
    expect(server.db.getNotePageByCropId(thirdHighlight.crop.id)).toBeNull();
    await client.rpc('crops.delete', { cropId: thirdHighlight.crop.id });

    const remaining = CropsListResultSchema.parse(
      await client.rpc('crops.list', { projectId: project.id, resourceId: resource.id }),
    );
    expect(remaining.crops.map((c) => c.id)).toEqual([anchored.crop.id]);

    // Other settings persist alongside the preferred provider.
    await client.rpc('settings.update', { preferredProviderId: 'opencode' });
    const settings = AppSettingsResultSchema.parse(
      await client.rpc('settings.update', {
        theme: 'dark',
        locale: 'fr',
        spelling: ['fr', 'en-GB'],
        onboarding: 'reader_tip',
        plugins: { calendar: false },
      }),
    );
    expect(settings.settings).toEqual({
      preferredProviderId: 'opencode',
      preferredModels: {},
      preferredEfforts: {},
      favoriteModels: [],
      theme: 'dark',
      locale: 'fr',
      spelling: ['fr', 'en-GB'],
      onboarding: 'reader_tip',
      plugins: { calendar: false },
    });
    expect(server.db.getAppSettings()).toEqual(settings.settings);
    // One switch leaves the others as they are, and so does any other setting.
    await client.rpc('settings.update', { plugins: { whiteboards: false } });
    await client.rpc('settings.update', { plugins: { calendar: true } });
    await client.rpc('settings.update', { theme: 'light' });
    expect(server.db.getAppSettings().plugins).toEqual({ calendar: true, whiteboards: false });

    client.ws.close();
  });

  it('creates, saves, renames, lists and deletes items of plugins over RPC', async () => {
    const dir = createSafeTestDir('server-plugin-items-');
    testDirs.push(dir);
    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
    });
    servers.push(server);
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const { project } = ProjectsCreateResultSchema.parse(
      await client.rpc('projects.create', { name: 'Algebra' }),
    );

    // Default titles count up; a new board has no scene yet.
    const first = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.create', {
        ...WHITEBOARD_ITEM,
        projectId: project.id,
        title: 'Whiteboard',
        numbered: true,
      }),
    ).item;
    const second = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.create', {
        ...WHITEBOARD_ITEM,
        projectId: project.id,
        title: 'Whiteboard',
        numbered: true,
      }),
    ).item;
    expect([first.title, second.title]).toEqual(['Whiteboard', 'Whiteboard 2']);
    expect(
      PluginItemDetailSchema.parse(await client.rpc('pluginItems.get', { itemId: first.id })).data,
    ).toBeNull();

    const scene = JSON.stringify({ type: 'excalidraw', version: 2, elements: [], files: {} });
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: first.id,
        title: 'Group axioms',
        data: scene,
        dataVersion: 1,
      }),
    );
    const detail = PluginItemDetailSchema.parse(
      await client.rpc('pluginItems.get', { itemId: first.id }),
    );
    expect(detail.item.title).toBe('Group axioms');
    expect(detail.data).toBe(scene);

    // A scene must be a JSON object.
    await expect(
      client.rpc('pluginItems.update', { itemId: first.id, data: '[1,2]', dataVersion: 1 }),
    ).rejects.toThrow();

    await client.rpc('pluginItems.delete', { itemId: second.id });
    const listed = PluginItemsListResultSchema.parse(
      await client.rpc('pluginItems.list', { projectId: project.id }),
    ).items;
    expect(listed.map((w) => w.title)).toEqual(['Group axioms']);

    client.ws.close();
  });

  it('gives a page of the tutor’s an address for its frame, and has it tried', async () => {
    const jobs: TryJob[] = [];
    let isWaiting = false;
    const { server } = await startTestServer({
      pageTryer: async (job, signal) => {
        const found = await fetch(job.address, { headers: { origin: 'null' } });
        const text = await found.text();
        const nothing = {
          stoppedAt: null,
          tried: null,
          saved: null,
          done: false,
          isTooWide: false,
          moved: [],
        };
        if (text.includes('WAIT')) {
          const stopped = new Promise((done) => signal.addEventListener('abort', done));
          isWaiting = true;
          await stopped;
          return { ...nothing, errors: ['Stopped.'], text: '', picture: null };
        }
        jobs.push(job);
        return { ...nothing, errors: [], text, picture: null };
      },
    });
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const page = { title: 'Notice', page: '<p>Guess</p>', saved: '3' };
    const { address } = (await client.rpc('interactive.show', page)) as { address: string };
    expect(address.startsWith(`${server.httpUrl}/interactive/`)).toBe(true);
    // A frame without an origin asks for it, which nothing else on this server allows.
    const shown = await fetch(address, { headers: { origin: 'null' } });
    expect(shown.headers.get('connection-allowlist')).toBe('(response-origin)');
    expect(await shown.text()).toContain('<p>Guess</p>');
    const elsewhere = await fetch(`${server.httpUrl}/health`, { headers: { origin: 'null' } });
    expect(elsewhere.status).toBe(403);

    const look = { dark: true, lang: 'fr', dir: 'ltr' };
    const steps = [{ do: 'set', on: 'Days', value: 14 }];
    const job = { ...page, tryId: 'one', steps, width: 720, look };
    const tried = await client.rpc('interactive.try', job);
    expect(tried).toMatchObject({ result: { errors: [] } });
    expect((tried as { result: { text: string } }).result.text).toContain('data-theme="dark"');
    expect(jobs).toMatchObject([{ steps: [{ do: 'set', on: 'Days', value: '14' }], width: 720 }]);
    // One that runs hears that nobody waits for it any more.
    const send = (id: string, method: string, params: object) =>
      client.ws.send(JSON.stringify({ id, method, params }));
    send('try', 'interactive.try', { ...job, tryId: 'two', page: 'WAIT' });
    while (!isWaiting) await new Promise((done) => setTimeout(done, 5));
    send('stop', 'interactive.stopTrying', { tryId: 'two' });
    expect([await client.nextMessage(), await client.nextMessage()]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'stop', result: {} }),
        expect.objectContaining({
          id: 'try',
          result: { result: expect.objectContaining({ errors: ['Stopped.'] }) },
        }),
      ]),
    );
    // One that is over, or that nobody knows, can be stopped as well.
    expect(await client.rpc('interactive.stopTrying', { tryId: 'one' })).toEqual({});
    client.ws.close();
  });

  it('has the window that serves them run the tools of plugins', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'Probability' });
    const board = server.db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: project.id,
      title: 'Bayes',
    });
    const learnersScene = JSON.stringify({ elements: [{ id: 'mine' }] });
    server.db.items.update(board.id, { data: learnersScene, dataVersion: 1 });
    const input = { mermaid: 'flowchart LR\n  A[Prior] --> B[Posterior]' };
    const draw = () => server.tools.execute({ projectId: project.id }, 'whiteboards_draw', input);
    const called = async () => {
      for (;;) {
        const { event } = RpcEventEnvelopeSchema.parse(await client.nextMessage());
        if (event.kind === 'pluginTool.called') return event.call;
      }
    };

    await client.rpc('pluginTools.serve', {});
    const drawn = draw();
    const call = await called();
    expect(call).toMatchObject({ projectId: project.id, toolName: 'whiteboards_draw', input });
    const data = JSON.stringify({ elements: [{ id: 'mine' }, { id: 'tutors' }] });
    const saving = {
      callId: call.callId,
      target: { to: 'item', kind: 'board', itemId: board.id },
      content: { data, dataVersion: 1, markdown: '- Prior' },
    };
    const saved = PluginToolSavedSchema.parse(await client.rpc('pluginTools.save', saving));
    expect(saved).toMatchObject({ later: null, item: { id: board.id } });
    expect(server.db.items.saved(board.id)).toEqual({ data, markdown: '- Prior' });
    await client.rpc('pluginTools.finish', {
      callId: call.callId,
      answer: { ok: true, text: 'Drawn.' },
    });
    expect(await drawn).toMatchObject({
      isError: false,
      output: { done: true, item: { id: board.id }, result: 'Drawn.' },
    });

    // The window goes in the middle of one: the tutor hears it at once, and nothing was changed.
    const lost = draw();
    await called();
    client.ws.close();
    expect(await lost).toMatchObject({ isError: true });
    expect(server.db.items.saved(board.id).data).toBe(data);
  });

  it('never orphans or sweeps a sketch board another note still shows', async () => {
    const { server } = await startTestServer();
    const project = server.db.createProject({ name: 'Shared' });
    const noteA = server.db.createNotePage({ projectId: project.id, title: 'A' });
    const noteB = server.db.createNotePage({ projectId: project.id, title: 'B' });
    const boardId = 'pi_aaaabbbbcccc';
    server.db.items.createInNote({
      ...WHITEBOARD_ITEM,
      id: boardId,
      projectId: project.id,
      notePageId: noteA.id,
      title: 'Sketch',
    });
    const withSketch = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'pluginItem', attrs: { ...WHITEBOARD_ITEM, itemId: boardId, caption: '' } },
      ],
    });
    const empty = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });
    // Both notes show the board (a paste whose clone never ran); A still owns it.
    server.db.updateNotePage(noteA.id, { content: withSketch, markdown: '' });
    server.db.updateNotePage(noteB.id, { content: withSketch, markdown: '' });
    expect(server.db.items.get(boardId)?.notePageId).toBe(noteA.id);

    // A drops it: B inherits it instead of it being orphaned.
    server.db.updateNotePage(noteA.id, { content: empty, markdown: '' });
    expect(server.db.items.get(boardId)?.notePageId).toBe(noteB.id);
    expect(server.db.items.isOrphaned(boardId)).toBe(false);

    // Deleting the owner hands it to a note that still shows it.
    server.db.updateNotePage(noteA.id, { content: withSketch, markdown: '' });
    server.db.deleteNotePage(noteB.id);
    expect(server.db.items.get(boardId)?.notePageId).toBe(noteA.id);

    // Even an ownerless stale board is adopted rather than swept while referenced.
    (
      server.db as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => void } } }
    ).db
      .prepare(
        "UPDATE plugin_items SET note_page_id = NULL, orphaned_at = '2000-01-01T00:00:00.000Z' WHERE id = ?",
      )
      .run(boardId);
    const later = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    expect(server.db.items.sweepOrphans({ now: later })).toBe(0);
    expect(server.db.items.get(boardId)?.notePageId).toBe(noteA.id);

    // Once no note shows it, it is orphaned and swept.
    server.db.updateNotePage(noteA.id, { content: empty, markdown: '' });
    expect(server.db.items.isOrphaned(boardId)).toBe(true);
    expect(server.db.items.sweepOrphans({ now: later })).toBe(1);
    expect(server.db.items.get(boardId)).toBeNull();
  });

  it('manages embedded note sketch boards, reconciliation, sweep (including crop cascade) and copies', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'Geometry' });
    const otherProject = server.db.createProject({ name: 'Calculus' });
    const noteA = server.db.createNotePage({ projectId: project.id, title: 'Triangles' });
    const noteB = server.db.createNotePage({ projectId: project.id, title: 'Circles' });
    const noteOther = server.db.createNotePage({
      projectId: otherProject.id,
      title: 'Integrals',
    });
    const scene = JSON.stringify({
      type: 'excalidraw',
      version: 2,
      elements: [{ id: 's1', type: 'rectangle', x: 0, y: 0, width: 80, height: 40 }],
      files: {},
    });
    const preview = server.db.insertDrawing({
      projectId: project.id,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: '/tmp/shared-preview.png',
      width: 200,
      height: 100,
    });
    const preview2 = server.db.insertDrawing({
      projectId: project.id,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: '/tmp/shared-preview-2.png',
      width: 200,
      height: 100,
    });
    const preview3 = server.db.insertDrawing({
      projectId: project.id,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: '/tmp/shared-preview-3.png',
      width: 200,
      height: 100,
    });

    // 1. createInNote is idempotent for the same note and rejects another one. A copy starts with
    //    everything its source has.
    const source = server.db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: project.id,
      title: 'Source',
    });
    server.db.items.update(source.id, {
      data: scene,
      dataVersion: 1,
      markdown: 'A rectangle',
      imageDrawingId: preview.id,
    });
    const embId = 'pi_abcdef012345';
    const created1 = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.createInNote', {
        ...WHITEBOARD_ITEM,
        id: embId,
        projectId: project.id,
        notePageId: noteA.id,
        title: 'Right triangle',
        copyOf: source.id,
      }),
    ).item;
    const created2 = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.createInNote', {
        ...WHITEBOARD_ITEM,
        id: embId,
        projectId: project.id,
        notePageId: noteA.id,
        title: 'Ignored title on retry',
      }),
    ).item;
    expect(server.db.items.saved(embId)).toEqual({ data: scene, markdown: 'A rectangle' });
    expect(created1.dataVersion).toBe(1);
    server.db.items.delete(source.id);
    expect(created1).toMatchObject({
      id: embId,
      inNote: true,
      notePageId: noteA.id,
      imageDrawingId: preview.id,
      imageStale: false,
    });
    expect(created2.id).toBe(embId);
    expect(created2.title).toBe('Right triangle');
    await expect(
      client.rpc('pluginItems.createInNote', {
        ...WHITEBOARD_ITEM,
        id: embId,
        projectId: project.id,
        notePageId: noteB.id,
        title: 'Elsewhere',
      }),
    ).rejects.toThrow();

    // 2. "Whiteboard N" auto-naming counts only the sidebar's boards, not those in notes.
    const firstSidebar = server.db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: project.id,
      title: 'Whiteboard',
      numbered: true,
    });
    expect(firstSidebar.title).toBe('Whiteboard');
    const embeddedList = PluginItemsListResultSchema.parse(
      await client.rpc('pluginItems.list', { projectId: project.id }),
    ).items;
    expect(embeddedList.map((w) => w.id)).toContain(embId);
    expect(server.db.items.list(project.id, { inNote: false }).map((w) => w.id)).toEqual([
      firstSidebar.id,
    ]);

    // 3. preview_stale + basedOnUpdatedAt guard.
    const stale = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: embId,
        data: scene,
        dataVersion: 1,
      }),
    ).item;
    expect(stale.imageStale).toBe(true);
    const staleAt = stale.updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    const newer = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: embId,
        data: JSON.stringify({ type: 'excalidraw', version: 2, elements: [], files: {} }),
        dataVersion: 1,
      }),
    ).item;
    expect(newer.updatedAt).not.toBe(staleAt);
    // Outdated basedOnUpdatedAt must NOT clear preview_stale or swap preview, and deletes the
    // unattached race-losing drawing row.
    const lostRace = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: embId,
        imageDrawingId: preview2.id,
        basedOnUpdatedAt: staleAt,
      }),
    ).item;
    expect(lostRace.imageStale).toBe(true);
    expect(lostRace.imageDrawingId).toBe(preview.id);
    expect(server.db.getDrawing(preview2.id)).toBeNull();
    // Matching basedOnUpdatedAt with a freshly uploaded drawing clears preview_stale.
    const wonRace = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: embId,
        imageDrawingId: preview3.id,
        basedOnUpdatedAt: newer.updatedAt,
      }),
    ).item;
    expect(wonRace.imageStale).toBe(false);
    expect(wonRace.imageDrawingId).toBe(preview3.id);

    // 4. Reconciliation: reference in noteA, orphan when removed, unorphan on undo, adopt in noteB.
    const docWithSketch = (wbId: string) =>
      JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'pluginItem',
            attrs: {
              ...WHITEBOARD_ITEM,
              itemId: wbId,
              drawingId: preview3.id,
              caption: 'Right triangle',
            },
          },
        ],
      });
    const emptyDoc = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });

    server.db.updateNotePage(noteA.id, { content: docWithSketch(embId) });
    // claim while noteA still references it -> CLONES.
    const clonedClaim = (await client.rpc('pluginItems.claimInNote', {
      itemId: embId,
      notePageId: noteB.id,
      title: 'Sketch',
    })) as { item: { id: string; notePageId: string }; cloned: boolean };
    expect(clonedClaim.cloned).toBe(true);
    expect(clonedClaim.item.id).not.toBe(embId);
    expect(clonedClaim.item.notePageId).toBe(noteB.id);

    // Cross-project claim -> CLONES and copies the preview drawing row.
    const crossClaim = (await client.rpc('pluginItems.claimInNote', {
      itemId: embId,
      notePageId: noteOther.id,
      title: 'Sketch',
    })) as {
      item: { id: string; projectId: string; imageDrawingId: string | null };
      cloned: boolean;
    };
    expect(crossClaim.cloned).toBe(true);
    expect(crossClaim.item.projectId).toBe(otherProject.id);
    expect(crossClaim.item.imageDrawingId).not.toBe(preview3.id);
    expect(server.db.getDrawing(crossClaim.item.imageDrawingId!)?.projectId).toBe(otherProject.id);

    // Removing the node from noteA orphans embId and hides it from pluginItems.list.
    server.db.updateNotePage(noteA.id, { content: emptyDoc });
    expect(server.db.items.isOrphaned(embId)).toBe(true);
    expect(server.db.items.list(project.id).map((w) => w.id)).not.toContain(embId);
    expect(server.db.items.list(project.id, { includeOrphaned: true }).map((w) => w.id)).toContain(
      embId,
    );

    // Putting it back in noteA (undo) un-orphans it.
    server.db.updateNotePage(noteA.id, { content: docWithSketch(embId) });
    expect(server.db.items.isOrphaned(embId)).toBe(false);

    // A window whose list was loaded meanwhile does not know it anymore, and asks for it by its id
    // when it is pasted in noteB or comes back by undo.
    for (const notePageId of [noteB.id, noteA.id]) {
      server.db.updateNotePage(noteA.id, { content: emptyDoc });
      server.db.updateNotePage(noteB.id, { content: emptyDoc });
      const { item } = PluginItemResultSchema.parse(
        await client.rpc('pluginItems.createInNote', {
          ...WHITEBOARD_ITEM,
          id: embId,
          projectId: project.id,
          notePageId,
          title: 'Sketch',
        }),
      );
      expect(item).toMatchObject({ id: embId, title: 'Right triangle', notePageId });
      expect(server.db.items.isOrphaned(embId)).toBe(false);
    }

    // Cut from noteA (save empty) then paste in noteB (reconcile or claim) -> MOVES without clone.
    server.db.updateNotePage(noteA.id, { content: emptyDoc });
    const movedClaim = (await client.rpc('pluginItems.claimInNote', {
      itemId: embId,
      notePageId: noteB.id,
      title: 'Sketch',
    })) as { item: { id: string; notePageId: string }; cloned: boolean };
    expect(movedClaim.cloned).toBe(false);
    expect(movedClaim.item.id).toBe(embId);
    expect(movedClaim.item.notePageId).toBe(noteB.id);
    expect(server.db.items.isOrphaned(embId)).toBe(false);

    // applyNoteAdditions reconciles references too.
    const addition = server.db.createNoteAddition({
      notePageId: noteB.id,
      threadId: null,
      caption: 'Drop sketch',
      markdown: 'Cleared',
    });
    server.db.applyNoteAdditions({
      notePageId: noteB.id,
      content: emptyDoc,
      applied: [addition.id],
      failed: [],
    });
    expect(server.db.items.isOrphaned(embId)).toBe(true);

    // Adopting an orphaned board via applyNoteAdditions clears orphan and switches owner.
    const adoptAdd = server.db.createNoteAddition({
      notePageId: noteA.id,
      threadId: null,
      caption: 'Adopt',
      markdown: 'Adopted',
    });
    server.db.applyNoteAdditions({
      notePageId: noteA.id,
      content: docWithSketch(embId),
      applied: [adoptAdd.id],
      failed: [],
    });
    expect(server.db.items.get(embId)?.notePageId).toBe(noteA.id);
    expect(server.db.items.isOrphaned(embId)).toBe(false);

    // 5. copy creates a new sidebar board copy.
    const promoted = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.copy', { itemId: embId, title: 'Right triangle' }),
    ).item;
    expect(promoted.kind).toBe('board');
    expect(promoted.notePageId).toBeNull();
    expect(promoted.id).not.toBe(embId);
    expect(promoted.title).toBe('Right triangle');

    // 6. deleteNotePage orphans its embedded boards.
    server.db.deleteNotePage(noteA.id);
    expect(server.db.items.get(embId)?.notePageId).toBeNull();
    expect(server.db.items.isOrphaned(embId)).toBe(true);

    // 7. Highlight crop FK cascade (bypassing deleteNotePage) leaves an ownerless embedded board
    //    which the sweep catches after 7 days while leaving sidebar boards untouched.
    const res = server.db.insertResource({
      projectId: project.id,
      title: 'Book',
      sha256: 'hash-cascade',
      filePath: '/tmp/book.pdf',
      captureProfile: 'text_first',
      pageCount: 10,
      toc: [],
    });
    const crop = server.db.insertCrop({
      id: 'crop_cascade_1',
      projectId: project.id,
      resourceId: res.id,
      threadId: null,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, boxes: [] },
      dpi: 144,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'Theorem',
    });
    const cascadeEmbId = 'pi_111122223333';
    const { notePage: cropNote } = server.db.ensureNotePageForCrop({ cropId: crop.id });
    server.db.items.createInNote({
      ...WHITEBOARD_ITEM,
      id: cascadeEmbId,
      projectId: project.id,
      notePageId: cropNote.id,
      title: 'Cascade sketch',
    });
    // Raw SQL crop delete mimics FK ON DELETE CASCADE bypassing deleteNotePage.
    (
      server.db as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => void } } }
    ).db
      .prepare('DELETE FROM crops WHERE id = ?')
      .run(crop.id);
    expect(server.db.getNotePage(cropNote.id)).toBeNull();
    expect(server.db.items.get(cascadeEmbId)?.notePageId).toBeNull();

    // Nothing says when its highlight was deleted, so its week starts once it is found.
    expect(server.db.items.isOrphaned(cascadeEmbId)).toBe(false);
    server.db.items.sweepOrphans();
    expect(server.db.items.isOrphaned(cascadeEmbId)).toBe(true);

    const eightDaysLater = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    const swept = server.db.items.sweepOrphans({ now: eightDaysLater });
    expect(swept).toBeGreaterThanOrEqual(2);
    expect(server.db.items.get(embId)).toBeNull();
    expect(server.db.items.get(cascadeEmbId)).toBeNull();
    // Sidebar boards are never swept.
    expect(server.db.items.get(firstSidebar.id)).not.toBeNull();
    expect(server.db.items.get(promoted.id)).not.toBeNull();

    client.ws.close();
  });

  it('replaces whiteboard preview drawings safely without bumping updated_at on preview-only updates', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'Preview GC' });
    const otherProject = server.db.createProject({ name: 'Other' });
    const savePng = async (label: string, targetProjectId = project.id) =>
      DrawingMutationResultSchema.parse(
        await client.rpc('drawings.save', {
          projectId: targetProjectId,
          kind: 'ink',
          mimeType: 'image/png',
          fileBase64: Buffer.from(`png-bytes-${label}`).toString('base64'),
          width: 100,
          height: 80,
        }),
      ).drawing;

    const scene1 = JSON.stringify({ type: 'excalidraw', version: 2, elements: [], files: {} });
    const boardA = server.db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: project.id,
      title: 'Board A',
    });
    const boardB = server.db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: project.id,
      title: 'Board B',
    });
    const d1 = await savePng('1');
    const d2 = await savePng('2');
    const d3 = await savePng('3');
    const d4 = await savePng('4');
    const d5 = await savePng('5');
    // Save same bytes as d3 in another project so they share one content-addressed file on disk.
    const d3Shared = await savePng('3', otherProject.id);
    expect(d3Shared.imagePath).toBe(d3.imagePath);

    // Board A gets scene + d1, then Board B gets a newer scene so B is latest.
    const boardAUpdated = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardA.id,
        data: scene1,
        dataVersion: 1,
        imageDrawingId: d1.id,
      }),
    ).item;
    await new Promise((r) => setTimeout(r, 10));
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardB.id,
        data: scene1,
        dataVersion: 1,
      }),
    );
    expect(server.db.items.latest(project.id, WHITEBOARD_ITEM)?.id).toBe(boardB.id);

    // Preview-only update on Board A replaces & deletes d1 (row + file) and does NOT bump updated_at.
    const afterBackfill = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardA.id,
        imageDrawingId: d2.id,
        basedOnUpdatedAt: boardAUpdated.updatedAt,
      }),
    ).item;
    expect(afterBackfill.imageDrawingId).toBe(d2.id);
    expect(afterBackfill.imageStale).toBe(false);
    expect(afterBackfill.updatedAt).toBe(boardAUpdated.updatedAt);
    expect(server.db.items.latest(project.id, WHITEBOARD_ITEM)?.id).toBe(boardB.id);
    expect(server.db.getDrawing(d1.id)).toBeNull();
    expect(existsSync(d1.imagePath)).toBe(false);

    // Reference d2 in a note page -> replacing d2 with d3 must preserve d2 (row + file).
    server.db.createNotePage({
      projectId: project.id,
      title: 'Ref note',
      content: JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'pluginItem',
            attrs: { ...WHITEBOARD_ITEM, itemId: boardA.id, drawingId: d2.id, caption: 'Kept' },
          },
        ],
      }),
    });
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardA.id,
        imageDrawingId: d3.id,
        basedOnUpdatedAt: boardAUpdated.updatedAt,
      }),
    );
    expect(server.db.getDrawing(d2.id)).not.toBeNull();
    expect(existsSync(d2.imagePath)).toBe(true);

    // Replacing d3 with d4 deletes d3's row, but keeps the shared file because d3Shared still uses it.
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardA.id,
        imageDrawingId: d4.id,
        basedOnUpdatedAt: boardAUpdated.updatedAt,
      }),
    );
    expect(server.db.getDrawing(d3.id)).toBeNull();
    expect(server.db.getDrawing(d3Shared.id)).not.toBeNull();
    expect(existsSync(d3.imagePath)).toBe(true);

    // Reference d4 on a chat message -> replacing d4 with d5 (along with scene) keeps d4.
    const thread = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    server.db.insertMessage({
      threadId: thread.id,
      role: 'user',
      content: 'Look at this board',
      drawingIds: [d4.id],
    });
    const afterSceneAndPreview = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardA.id,
        data: JSON.stringify({ type: 'excalidraw', version: 2, elements: [], files: {} }),
        dataVersion: 1,
        imageDrawingId: d5.id,
      }),
    ).item;
    expect(afterSceneAndPreview.updatedAt).not.toBe(boardAUpdated.updatedAt);
    expect(server.db.getDrawing(d4.id)).not.toBeNull();
    expect(existsSync(d4.imagePath)).toBe(true);

    // Clearing the preview (null) deletes unreferenced d5 (row + file).
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardA.id,
        imageDrawingId: null,
        basedOnUpdatedAt: afterSceneAndPreview.updatedAt,
      }),
    );
    expect(server.db.getDrawing(d5.id)).toBeNull();
    expect(existsSync(d5.imagePath)).toBe(false);

    // Also guard against deleting a drawing still referenced by another board.
    const d6 = await savePng('6');
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardA.id,
        imageDrawingId: d6.id,
      }),
    );
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.copy', { itemId: boardA.id, title: 'Board A', numbered: true }),
    );
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: boardA.id,
        imageDrawingId: null,
      }),
    );
    expect(server.db.getDrawing(d6.id)).not.toBeNull();
    expect(existsSync(d6.imagePath)).toBe(true);

    client.ws.close();
  });

  it('cleans up race-losing preview drawings without deleting shared files or the current preview', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'Race GC' });
    const savePng = async (label: string) =>
      DrawingMutationResultSchema.parse(
        await client.rpc('drawings.save', {
          projectId: project.id,
          kind: 'ink',
          mimeType: 'image/png',
          fileBase64: Buffer.from(`race-png-${label}`).toString('base64'),
          width: 100,
          height: 80,
        }),
      ).drawing;

    const board = server.db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: project.id,
      title: 'Board',
    });
    const currentPreview = await savePng('current');
    const raceLoser = await savePng('loser');
    // Same bytes as currentPreview -> distinct drawings row sharing the same content-addressed file.
    const raceLoserSharedFile = await savePng('current');
    expect(raceLoserSharedFile.id).not.toBe(currentPreview.id);
    expect(raceLoserSharedFile.imagePath).toBe(currentPreview.imagePath);

    const initial = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: board.id,
        data: JSON.stringify({ type: 'excalidraw', version: 2, elements: [], files: {} }),
        dataVersion: 1,
        imageDrawingId: currentPreview.id,
      }),
    ).item;
    await new Promise((r) => setTimeout(r, 10));
    const newer = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: board.id,
        data: JSON.stringify({
          type: 'excalidraw',
          version: 2,
          elements: [{ id: 'r1', type: 'rectangle', x: 0, y: 0, width: 10, height: 10 }],
          files: {},
        }),
        dataVersion: 1,
      }),
    ).item;
    expect(newer.updatedAt).not.toBe(initial.updatedAt);

    // Losing race with a distinct file deletes the loser row AND its file.
    const lost1 = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: board.id,
        imageDrawingId: raceLoser.id,
        basedOnUpdatedAt: initial.updatedAt,
      }),
    ).item;
    expect(lost1.imageDrawingId).toBe(currentPreview.id);
    expect(lost1.imageStale).toBe(true);
    expect(server.db.getDrawing(raceLoser.id)).toBeNull();
    expect(existsSync(raceLoser.imagePath)).toBe(false);

    // Losing race whose drawing shares the current preview's content-addressed file deletes the
    // loser row but keeps the file on disk.
    const lost2 = PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: board.id,
        imageDrawingId: raceLoserSharedFile.id,
        basedOnUpdatedAt: initial.updatedAt,
      }),
    ).item;
    expect(lost2.imageDrawingId).toBe(currentPreview.id);
    expect(server.db.getDrawing(raceLoserSharedFile.id)).toBeNull();
    expect(server.db.getDrawing(currentPreview.id)).not.toBeNull();
    expect(existsSync(currentPreview.imagePath)).toBe(true);

    // Losing race carrying the current preview's own drawingId must NOT delete it.
    PluginItemResultSchema.parse(
      await client.rpc('pluginItems.update', {
        itemId: board.id,
        imageDrawingId: currentPreview.id,
        basedOnUpdatedAt: initial.updatedAt,
      }),
    );
    expect(server.db.getDrawing(currentPreview.id)).not.toBeNull();
    expect(existsSync(currentPreview.imagePath)).toBe(true);

    client.ws.close();
  });

  it('sweeps unreferenced drawings after the grace period while keeping referenced, recent, and shared files', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'Sweep GC' });
    const otherProject = server.db.createProject({ name: 'Sweep Other' });
    const savePng = async (label: string, targetProjectId = project.id) =>
      DrawingMutationResultSchema.parse(
        await client.rpc('drawings.save', {
          projectId: targetProjectId,
          kind: 'ink',
          mimeType: 'image/png',
          fileBase64: Buffer.from(`sweep-png-${label}`).toString('base64'),
          width: 100,
          height: 80,
        }),
      ).drawing;

    const rawDb = (
      server.db as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => void } } }
    ).db;
    const oldTime = '2026-01-01T00:00:00.000Z';
    const youngTime = '2026-01-02T12:00:00.000Z';
    const sweepNow = new Date('2026-01-03T00:00:00.000Z');
    const setCreatedAt = (id: string, createdAt: string) => {
      rawDb.prepare('UPDATE drawings SET created_at = ? WHERE id = ?').run(createdAt, id);
    };

    const unrefOld = await savePng('unref-old');
    const unrefYoung = await savePng('unref-young');
    const onNotePage = await savePng('note-page');
    const onNoteAddition = await savePng('note-addition');
    const onChatMsg = await savePng('chat-msg');
    const onAttempt = await savePng('attempt');
    const onActiveRun = await savePng('active-run');
    const onBoard = await savePng('board-preview');
    const onDeletedBoard = await savePng('deleted-board-preview');
    const sharedVictim = await savePng('shared-file');
    const sharedKeeper = await savePng('shared-file', otherProject.id);
    expect(sharedKeeper.imagePath).toBe(sharedVictim.imagePath);

    // Wire up every reference site.
    const note = server.db.createNotePage({
      projectId: project.id,
      title: 'Ref Note',
      content: JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'noteImage',
            attrs: { drawingId: onNotePage.id, caption: 'Diagram' },
          },
        ],
      }),
    });
    server.db.createNoteAddition({
      notePageId: note.id,
      threadId: null,
      caption: 'Queued image',
      markdown: `![Queued](fairuz-drawing:${onNoteAddition.id})`,
    });

    const thread = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    server.db.insertMessage({
      threadId: thread.id,
      role: 'user',
      content: 'See sketch',
      drawingIds: [onChatMsg.id],
    });

    const quiz = server.db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title: 'Quiz',
      payload: {
        mode: 'practice',
        timeLimitSeconds: null,
        instructions: '',
        items: [
          {
            id: 'q1',
            kind: 'short_answer',
            prompt: 'Explain',
            choices: [],
            hints: [],
          },
        ],
      },
    });
    const run = server.db.createAssessmentRun({
      projectId: project.id,
      artifactId: quiz.id,
      itemIds: ['q1'],
    });
    server.db.createAttempt({
      projectId: project.id,
      artifactId: quiz.id,
      runId: run.id,
      itemId: 'q1',
      responseText: 'answer',
      drawingId: onAttempt.id,
    });
    server.db.saveAssessmentRunAnswers(run.id, {
      q1: {
        response: 'draft',
        drawingId: onActiveRun.id,
        confidence: null,
        hintsUsed: 0,
        questionId: null,
        seconds: 0,
        unknown: false,
        checked: false,
        askedTutor: false,
        writtenCheck: null,
      },
    });

    const liveBoard = server.db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: project.id,
      title: 'Live',
    });
    server.db.items.update(liveBoard.id, { imageDrawingId: onBoard.id });
    const doomedBoard = server.db.items.create({
      ...WHITEBOARD_ITEM,
      projectId: project.id,
      title: 'Doomed',
    });
    server.db.items.update(doomedBoard.id, { imageDrawingId: onDeletedBoard.id });
    expect(server.db.items.delete(doomedBoard.id)).toBe(true);

    // Backdate everything except unrefYoung and sharedKeeper.
    for (const d of [
      unrefOld,
      onNotePage,
      onNoteAddition,
      onChatMsg,
      onAttempt,
      onActiveRun,
      onBoard,
      onDeletedBoard,
      sharedVictim,
    ]) {
      setCreatedAt(d.id, oldTime);
    }
    setCreatedAt(unrefYoung.id, youngTime);
    setCreatedAt(sharedKeeper.id, youngTime);

    // Before the grace period, deleted board's preview is still kept.
    const tooSoon = server.db.sweepUnreferencedDrawings({
      graceHours: 24,
      now: new Date('2026-01-01T12:00:00.000Z'),
    });
    server.library.removeUnreferencedDrawingFiles(tooSoon);
    expect(server.db.getDrawing(onDeletedBoard.id)).not.toBeNull();
    expect(existsSync(onDeletedBoard.imagePath)).toBe(true);

    // After the 24h grace period, unreferenced old rows (including deleted board's preview) are
    // swept; referenced, young, and shared files survive.
    const removedPaths = server.db.sweepUnreferencedDrawings({ graceHours: 24, now: sweepNow });
    server.library.removeUnreferencedDrawingFiles(removedPaths);

    expect(server.db.getDrawing(unrefOld.id)).toBeNull();
    expect(existsSync(unrefOld.imagePath)).toBe(false);
    expect(server.db.getDrawing(onDeletedBoard.id)).toBeNull();
    expect(existsSync(onDeletedBoard.imagePath)).toBe(false);

    // Shared victim row is removed, but file stays because sharedKeeper still exists.
    expect(server.db.getDrawing(sharedVictim.id)).toBeNull();
    expect(server.db.getDrawing(sharedKeeper.id)).not.toBeNull();
    expect(existsSync(sharedVictim.imagePath)).toBe(true);

    // Young and all referenced drawings stay intact (row + file).
    for (const kept of [
      unrefYoung,
      onNotePage,
      onNoteAddition,
      onChatMsg,
      onAttempt,
      onActiveRun,
      onBoard,
    ]) {
      expect(server.db.getDrawing(kept.id)).not.toBeNull();
      expect(existsSync(kept.imagePath)).toBe(true);
    }

    // Per-run limit is respected.
    const batch1 = await savePng('limit-1');
    const batch2 = await savePng('limit-2');
    const batch3 = await savePng('limit-3');
    for (const d of [batch1, batch2, batch3]) {
      setCreatedAt(d.id, oldTime);
    }
    const firstPass = server.db.sweepUnreferencedDrawings({
      graceHours: 24,
      now: sweepNow,
      limit: 2,
    });
    server.library.removeUnreferencedDrawingFiles(firstPass);
    const remaining = [batch1, batch2, batch3].filter((d) => server.db.getDrawing(d.id) !== null);
    expect(remaining).toHaveLength(1);
    const secondPass = server.db.sweepUnreferencedDrawings({
      graceHours: 24,
      now: sweepNow,
      limit: 2,
    });
    server.library.removeUnreferencedDrawingFiles(secondPass);
    expect(server.db.getDrawing(remaining[0]!.id)).toBeNull();
    expect(existsSync(remaining[0]!.imagePath)).toBe(false);

    client.ws.close();
  });

  it('erases a picture that nothing uses once the window says which ones wait in a message', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const { id: projectId } = server.db.createProject({ name: 'Pictures' });
    const old = (content: string) => {
      const drawing = server.library.saveDrawing({
        projectId,
        kind: 'attachment',
        mimeType: 'image/png',
        fileBase64: Buffer.from(content).toString('base64'),
      });
      server.db.db
        .prepare("UPDATE drawings SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?")
        .run(drawing.id);
      return drawing;
    };
    const [unused, waiting] = [old('unused'), old('waiting')];
    await client.rpc('drawings.eraseUnused', { waiting: [waiting.id] });
    expect(server.db.getDrawing(unused.id)).toBeNull();
    expect(existsSync(unused.imagePath)).toBe(false);
    expect(server.db.getDrawing(waiting.id)).not.toBeNull();
    expect(existsSync(waiting.imagePath)).toBe(true);
    client.ws.close();
  });

  it('erases no picture by itself at a start: one can wait in a message', async () => {
    const dataDir = createSafeTestDir('waiting-picture-');
    testDirs.push(dataDir);
    const start = () =>
      createFairuzServer({
        dataDir,
        dbPath: join(dataDir, 'fairuz.sqlite'),
        port: 0,
        allowedOrigins: ['http://127.0.0.1:5173'],
        watchSkills: false,
      });
    const first = await start();
    const { id: projectId } = first.db.createProject({ name: 'Pictures' });
    const { id } = first.library.saveDrawing({
      projectId,
      kind: 'attachment',
      mimeType: 'image/png',
      fileBase64: Buffer.from('waiting').toString('base64'),
    });
    first.db.db.prepare("UPDATE drawings SET created_at = '2020-01-01T00:00:00.000Z'").run();
    await first.close();
    const second = await start();
    servers.push(second);
    expect(second.db.getDrawing(id)).not.toBeNull();
  });

  it('takes unsent captures off a chat, and ones made just for it off the page', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'P' });
    const resource = server.db.insertResource({
      projectId: project.id,
      title: 'Book',
      sha256: 'beef',
      filePath: join(server.paths.pdfsDir, 'beef.pdf'),
      captureProfile: 'text_first',
      pageCount: 3,
      toc: [],
    });
    const thread = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const base = {
      projectId: project.id,
      resourceId: resource.id,
      pageNum: 1,
      spot: { in: 'page' as const, bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight' as const,
      imagePath: null,
      extractedText: 'A passage',
    };

    const onPage = () =>
      server.db.listCrops({ projectId: project.id, kind: 'all' }).map(({ id }) => id);

    // Captured straight into the chat ("Add to chat"): removing it takes it off the page.
    const fresh = server.db.insertCrop({ ...base, id: 'crop_fresh', threadId: thread.id });
    const detachedFresh = CropsDetachResultSchema.parse(
      await client.rpc('crops.detachFromThread', { cropId: fresh.id, threadId: thread.id }),
    );
    expect(detachedFresh.crop).toBeNull();
    expect(onPage()).toEqual([]);
    expect(server.db.listQueuedCaptureIds(thread.id)).toEqual([]);

    // Undo puts it back as it was, and it can be taken out again.
    const attach = { cropId: fresh.id, threadId: thread.id, attachPng: false };
    const back = CropsCreateResultSchema.parse(await client.rpc('crops.attachToThread', attach));
    expect(back.crop).toEqual(fresh);
    expect(onPage()).toEqual([fresh.id]);
    expect(server.db.listQueuedCaptureIds(thread.id)).toEqual([fresh.id]);
    expect(server.db.detachCropFromThread(fresh.id, thread.id)).toEqual({ leftPage: true });

    // Made a highlight again after it left the message, by undo, it is one, and stays when a chat
    // lets go of it.
    expect(server.db.changeMarks([fresh.id], 'highlight')).toMatchObject([{ onlyAsked: false }]);
    server.db.attachCropToThread(fresh.id, thread.id);
    expect(server.db.detachCropFromThread(fresh.id, thread.id)).toEqual({ leftPage: false });
    expect(onPage()).toEqual([fresh.id]);

    // It comes back without its picture if that was the choice, also where the tutor gets one of all.
    const scanned = server.db.insertResource({
      projectId: project.id,
      title: 'Scan',
      sha256: 'cafe',
      filePath: join(server.paths.pdfsDir, 'cafe.pdf'),
      captureProfile: 'vision_first',
      pageCount: 3,
      toc: [],
    });
    const chosen = server.db.insertCrop({
      ...base,
      id: 'crop_chosen',
      resourceId: scanned.id,
      threadId: thread.id,
      imagePath: join(server.paths.pdfsDir, 'crop_chosen.png'),
    });
    const goesWithPicture = () =>
      server.db
        .listCrops({ projectId: project.id, threadId: thread.id })
        .some(({ id, imagePath }) => id === chosen.id && imagePath !== null);
    for (const picture of [false, true]) {
      server.db.detachCropFromThread(chosen.id, thread.id);
      await client.rpc('crops.attachToThread', { cropId: chosen.id, threadId: thread.id, picture });
      expect(goesWithPicture()).toBe(picture);
    }
    server.db.detachCropFromThread(chosen.id, thread.id);

    // So is one the tutor had only looked at before.
    server.db.insertCrop({ ...base, id: 'crop_seen', threadId: thread.id, source: 'tutor_look' });
    server.db.insertCrop({ ...base, id: 'crop_seen', threadId: null });
    server.db.attachCropToThread('crop_seen', thread.id);
    expect(server.db.detachCropFromThread('crop_seen', thread.id)).toEqual({ leftPage: false });
    server.db.removeHighlight('crop_seen');

    // What was not put back is forgotten when the app starts, unless a note has its picture.
    for (const id of ['crop_gone', 'crop_copied']) {
      server.db.insertCrop({ ...base, id, threadId: thread.id });
      expect(server.db.detachCropFromThread(id, thread.id)).toEqual({ leftPage: true });
    }
    server.db.createNotePage({
      projectId: project.id,
      title: 'Notes',
      markdown: '![A figure](fairuz-crop:crop_copied)',
    });
    server.db.forgetRemovedCrops();
    expect(server.db.getCrop('crop_gone')).toBeNull();
    expect(server.db.getCrop('crop_copied')).not.toBeNull();
    expect(onPage()).toEqual([fresh.id]);

    // A plain highlight added to the chat (even right after it was made, as Discuss does):
    // removing it keeps the highlight.
    const highlight = server.db.insertCrop({ ...base, id: 'crop_old', threadId: null });
    server.db.attachCropToThread(highlight.id, thread.id);
    const detachedOld = CropsDetachResultSchema.parse(
      await client.rpc('crops.detachFromThread', { cropId: highlight.id, threadId: thread.id }),
    );
    expect(detachedOld.crop).toMatchObject({ id: highlight.id, threadId: null });
    expect(server.db.isAskedAbout(highlight.id)).toBe(false);
    expect(detachedOld.thread?.captureCount).toBe(0);

    // Already sent: refused.
    const sent = server.db.insertCrop({ ...base, id: 'crop_sent', threadId: thread.id });
    server.db.insertMessage({
      threadId: thread.id,
      role: 'user',
      content: 'look',
      captureIds: [sent.id],
    });
    server.db.unqueueCaptures(thread.id, [sent.id]);
    const detachSent = () =>
      client.rpc('crops.detachFromThread', { cropId: sent.id, threadId: thread.id });
    await expect(detachSent()).rejects.toThrow(/already sent/);

    // Waiting to go a second time: only that is called off.
    server.db.attachCropToThread(sent.id, thread.id);
    expect(server.db.listQueuedCaptureIds(thread.id)).toEqual([sent.id]);
    expect(CropsDetachResultSchema.parse(await detachSent()).crop).toMatchObject({ id: sent.id });
    expect(server.db.listQueuedCaptureIds(thread.id)).toEqual([]);
    expect(server.db.isAskedAbout(sent.id)).toBe(true);
    client.ws.close();
  });

  it('takes a highlight off the page, also one that a message is about', async () => {
    const { server } = await startTestServer();
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'P' });
    const resource = server.db.insertResource({
      projectId: project.id,
      title: 'Book',
      sha256: 'f00d',
      filePath: join(server.paths.pdfsDir, 'f00d.pdf'),
      captureProfile: 'text_first',
      pageCount: 3,
      toc: [],
    });
    const crop = server.db.insertCrop({
      id: 'crop_msgref',
      projectId: project.id,
      resourceId: resource.id,
      threadId: null,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'A passage',
    });

    const thread = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    server.db.insertMessage({
      threadId: thread.id,
      role: 'user',
      content: 'look at this',
      captureIds: [crop.id],
    });
    server.db.attachCropToThread(crop.id, thread.id, { queued: false });
    const { notePage } = server.db.ensureNotePageForCrop({ cropId: crop.id, markdown: 'Mine' });
    const remove = async (cropId: string) =>
      CropsDeleteResultSchema.parse(await client.rpc('crops.delete', { cropId }));
    const highlights = () => server.db.listCrops({ projectId: project.id });
    expect(highlights()).toMatchObject([{ id: crop.id, onlyAsked: false }]);

    // The chat keeps its passage. The note on it goes, as with any highlight.
    expect(await remove(crop.id)).toMatchObject({
      left: { id: crop.id, threadId: thread.id, onlyAsked: true },
      deletedNotePageId: notePage.id,
    });
    expect(highlights()).toEqual([]);
    expect(server.db.listCrops({ projectId: project.id, threadId: thread.id })).toHaveLength(1);
    server.db.forgetRemovedCrops();
    expect(server.db.getCrop(crop.id)).not.toBeNull();

    // Highlighted from what was asked about, it is one again.
    const change = { cropIds: [crop.id], to: 'highlight' };
    expect(
      CropsChangeMarksResultSchema.parse(await client.rpc('crops.changeMarks', change)).crops,
    ).toMatchObject([{ id: crop.id, onlyAsked: false }]);
    expect(highlights()).toHaveLength(1);

    // With nothing about it, there is nothing left of it.
    server.db.deleteThread(thread.id);
    expect(await remove(crop.id)).toMatchObject({ left: null });
    expect(server.db.getCrop(crop.id)).toBeNull();
    client.ws.close();
  });

  it('forgets a passage that was only asked about once its chats are gone', async () => {
    const { server } = await startTestServer();
    const project = server.db.createProject({ name: 'P' });
    const resource = server.db.insertResource({
      projectId: project.id,
      title: 'Book',
      sha256: 'f00d',
      filePath: join(server.paths.pdfsDir, 'f00d.pdf'),
      captureProfile: 'text_first',
      pageCount: 3,
      toc: [],
    });
    const [first, second] = ['One', 'Two'].map((title) =>
      server.db.createThread({
        projectId: project.id,
        scope: 'project',
        title,
        resourceId: null,
        pageNum: null,
        pinned: false,
      }),
    );
    const passage = {
      id: 'crop_asked',
      projectId: project.id,
      resourceId: resource.id,
      pageNum: 1,
      spot: { in: 'page' as const, bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight' as const,
      imagePath: null,
      extractedText: 'A passage',
    };
    const asked = server.db.insertCrop({ ...passage, threadId: first!.id });
    expect(asked).toMatchObject({ onlyAsked: true, threadId: first!.id });
    // Selected again and asked about in another chat, it is the same passage.
    server.db.insertCrop({ ...passage, threadId: second!.id });
    expect(server.db.listQueuedCaptureIds(second!.id)).toEqual([asked.id]);
    expect(server.db.listCrops({ projectId: project.id })).toEqual([]);

    server.db.deleteThread(first!.id);
    server.db.forgetRemovedCrops();
    expect(server.db.getCrop(asked.id)).toMatchObject({ onlyAsked: true, threadId: second!.id });
    // Nor does the page lose its sign to a side chat that was never written in.
    const reply = server.db.insertMessage({
      threadId: second!.id,
      role: 'assistant',
      content: 'Because.',
    });
    const side = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Aside',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    server.db.db
      .prepare('UPDATE threads SET parent_message_id = ? WHERE id = ?')
      .run(reply.id, side.id);
    const other = server.db.insertCrop({ ...passage, id: 'crop_aside', threadId: side.id });
    server.db.attachCropToThread(other.id, second!.id);
    expect(server.db.deleteEmptySideChats('9999-01-01T00:00:00.000Z')).toBe(1);
    expect(server.db.getCrop(other.id)?.threadId).toBe(second!.id);
    server.db.deleteThread(second!.id);
    expect(server.db.listCrops({ projectId: project.id, kind: 'all' })).toEqual([]);
    server.db.forgetRemovedCrops();
    expect(server.db.getCrop(asked.id)).toBeNull();
  });

  it('normalizes tutor note text and picks nearby page text around the passage', () => {
    expect(normalizeTutorNote('```\nNote: Short and sweet.\n```')).toBe('Short and sweet.');
    expect(normalizeTutorNote('“Quoted note.”')).toBe('Quoted note.');
    expect(normalizeTutorNote('π ≈ 3.14 here. Two. Three. Four.')).toBe(
      'π ≈ 3.14 here. Two. Three.',
    );
    expect(normalizeTutorNote('هذه جملة. وهذه أخرى؟ وثالثة. ورابعة.')).toBe(
      'هذه جملة. وهذه أخرى؟ وثالثة.',
    );
    const page = `${'a '.repeat(2000)}TARGET passage here ${'b '.repeat(2000)}`;
    const nearby = pickNearbyText(page, 'TARGET passage', 200);
    expect(nearby).toContain('TARGET passage');
    expect(nearby.length).toBeLessThan(260);
    expect(pickNearbyText('', 'x')).toBe('');
  });

  it('deletes threads cleanly, preserves/re-points crops, broadcasts thread.deleted, and cancels in-flight turns', async () => {
    const dir = createSafeTestDir('server-del-thread-');
    testDirs.push(dir);
    let cancelCalls = 0;
    let resolveTurn!: (value: { finalText: string; stopReason: string }) => void;

    const fakeAdapter = {
      id: 'opencode' as const,
      displayName: 'Fake API',
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: false,
        modelSelection: false,
        permissionModes: ['default' as const],
      },
      probe: async () => ({
        providerId: 'opencode' as const,
        available: true,
        version: '1',
        authStatus: 'ready' as const,
        warnings: [],
      }),
      startTurn: async () => ({
        turnId: 'turn_inflight',
        done: new Promise<{ finalText: string; stopReason: string }>((resolveDone) => {
          resolveTurn = resolveDone;
        }),
        cancel: async () => {
          cancelCalls += 1;
          resolveTurn({ finalText: 'Late reply after cancel', stopReason: 'cancelled' });
        },
      }),
    };

    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
      coalesceMs: 0,
      adapterOverrides: { opencode: fakeAdapter },
    });
    servers.push(server);

    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'Delete Chat Test' });
    const resource = server.db.insertResource({
      projectId: project.id,
      title: 'Book',
      sha256: 'deadbeef',
      filePath: join(server.paths.pdfsDir, 'deadbeef.pdf'),
      captureProfile: 'text_first',
      pageCount: 4,
      toc: [],
    });

    const threadA = server.db.createThread({
      projectId: project.id,
      scope: 'anchor',
      title: 'Thread A',
      resourceId: resource.id,
      pageNum: 1,
      pinned: false,
    });
    const threadB = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Thread B',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const cropOnlyA = server.db.insertCrop({
      id: 'crop_only_a',
      projectId: project.id,
      resourceId: resource.id,
      threadId: threadA.id,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'Only in A',
    });
    const noteOnCropA = server.db.ensureNotePageForCrop({
      cropId: cropOnlyA.id,
      markdown: 'Keep this note',
    }).notePage;

    const sharedCrop = server.db.insertCrop({
      id: 'crop_shared',
      projectId: project.id,
      resourceId: resource.id,
      threadId: threadA.id,
      pageNum: 2,
      spot: { in: 'page', bbox: { x: 0.2, y: 0.2, width: 0.2, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'Shared between A and B',
    });
    server.db.attachCropToThread(sharedCrop.id, threadB.id);

    server.db.insertMessage({
      threadId: threadA.id,
      role: 'user',
      content: 'Question in A',
      captureIds: [cropOnlyA.id, sharedCrop.id],
    });

    // Listen for broadcast event on a second client.
    const observer = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const receivedEvents: RpcServerEvent[] = [];
    observer.ws.on('message', (data: RawData) => {
      const parsed = RpcEventEnvelopeSchema.safeParse(JSON.parse(rawDataToUtf8(data)));
      if (parsed.success) receivedEvents.push(parsed.data.event);
    });

    // Start an in-flight turn in thread A, then delete thread A while it is running.
    await client.rpc('threads.sendMessage', {
      threadId: threadA.id,
      content: 'In-flight prompt',
      providerId: 'opencode',
      captureIds: [],
    });

    const deleted = ThreadDeleteResultSchema.parse(
      await client.rpc('threads.delete', { threadId: threadA.id }),
    );
    expect(deleted.threadId).toBe(threadA.id);
    expect(cancelCalls).toBe(1);

    // Nothing that is still running writes back to the deleted thread.
    await expect.poll(() => server.providers.isBusy()).toBe(false);

    await expect(client.rpc('threads.get', { threadId: threadA.id })).rejects.toThrow(
      /^chat_not_found: Thread not found/,
    );
    const listed = ThreadsListResultSchema.parse(
      await client.rpc('threads.list', { projectId: project.id }),
    );
    expect(listed.threads.map((t) => t.id)).toEqual([threadB.id]);

    // Crop only attached to A keeps its row + note with threadId cleared, and can now be deleted.
    expect(server.db.getCrop(cropOnlyA.id)?.threadId).toBeNull();
    expect(server.db.getNotePageDetail(noteOnCropA.id)?.markdown).toBe('Keep this note');
    expect(server.db.isAskedAbout(cropOnlyA.id)).toBe(false);

    // Shared crop re-points its primary threadId to thread B.
    expect(server.db.getCrop(sharedCrop.id)?.threadId).toBe(threadB.id);

    // Deleting cropOnlyA now succeeds.
    const deletedCrop = CropsDeleteResultSchema.parse(
      await client.rpc('crops.delete', { cropId: cropOnlyA.id }),
    );
    expect(deletedCrop.cropId).toBe(cropOnlyA.id);

    // Observer received thread.deleted broadcast.
    await expect
      .poll(() => receivedEvents)
      .toContainEqual({ kind: 'thread.deleted', projectId: project.id, threadId: threadA.id });

    // Deleting a missing thread fails clearly.
    await expect(client.rpc('threads.delete', { threadId: threadA.id })).rejects.toThrow(
      /Thread not found/,
    );

    client.ws.close();
    observer.ws.close();
  });

  it('queues captures for the composer and sends every queued one, never the tutor’s crops', async () => {
    const dir = createSafeTestDir('server-queue-');
    testDirs.push(dir);
    const fakeAdapter = {
      id: 'opencode' as const,
      displayName: 'Fake API',
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: false,
        modelSelection: false,
        permissionModes: ['default' as const],
      },
      probe: async () => ({
        providerId: 'opencode' as const,
        available: true,
        version: '1',
        authStatus: 'ready' as const,
        warnings: [],
      }),
      startTurn: async () => ({
        turnId: 'turn_q',
        done: Promise.resolve({ finalText: 'Seen.', stopReason: 'end_turn' }),
        cancel: async () => {},
      }),
    };
    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
      coalesceMs: 0,
      adapterOverrides: { opencode: fakeAdapter },
    });
    servers.push(server);
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'P' });
    const resource = server.db.insertResource({
      projectId: project.id,
      title: 'Book',
      sha256: 'cafe',
      filePath: join(server.paths.pdfsDir, 'cafe.pdf'),
      captureProfile: 'text_first',
      pageCount: 3,
      toc: [],
    });
    const thread = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const base = {
      projectId: project.id,
      resourceId: resource.id,
      threadId: thread.id,
      pageNum: 1,
      spot: { in: 'page' as const, bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight' as const,
      imagePath: null,
      extractedText: 'A passage',
    };
    const getDetail = async () =>
      ThreadDetailResultSchema.parse(await client.rpc('threads.get', { threadId: thread.id }));

    // First turn: everything on the chat goes out and is recorded on the message.
    server.db.insertCrop({ ...base, id: 'crop_first' });
    expect((await getDetail()).queuedCaptureIds).toEqual(['crop_first']);
    await client.rpc('threads.sendMessage', {
      threadId: thread.id,
      content: 'Look',
      providerId: 'opencode',
      captureIds: [],
    });
    await expect.poll(() => server.providers.isBusy()).toBe(false);
    let detail = await getDetail();
    expect(detail.messages[0]?.captureIds).toEqual(['crop_first']);
    expect(detail.queuedCaptureIds).toEqual([]);

    // The tutor's crop is linked to the chat but never waits in the composer.
    server.db.insertCrop({ ...base, id: 'crop_tutor', source: 'tutor_look' });
    // A learner capture the client lost track of (say, after a reload) still goes out.
    server.db.insertCrop({ ...base, id: 'crop_later' });
    detail = await getDetail();
    expect(detail.captures.map((c) => c.id)).toContain('crop_tutor');
    expect(detail.queuedCaptureIds).toEqual(['crop_later']);
    const sent = await client.rpc('threads.sendMessage', {
      threadId: thread.id,
      content: 'And this',
      providerId: 'opencode',
      captureIds: [],
    });
    expect((sent as { userMessage: { captureIds: string[] } }).userMessage.captureIds).toEqual([
      'crop_later',
    ]);
    expect((await getDetail()).queuedCaptureIds).toEqual([]);

    // The tutor may have put it in a note, so it outlives the chat.
    await client.rpc('threads.delete', { threadId: thread.id });
    expect(server.db.getCrop('crop_tutor')).not.toBeNull();
    client.ws.close();
  });

  it('retries, edits and regenerates over RPC, broadcasting the rewound chat', async () => {
    const dir = createSafeTestDir('server-restart-');
    testDirs.push(dir);
    let turns = 0;
    const fakeAdapter = {
      id: 'opencode' as const,
      displayName: 'Fake API',
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: false,
        modelSelection: false,
        permissionModes: ['default' as const],
      },
      probe: async () => ({
        providerId: 'opencode' as const,
        available: true,
        version: '1',
        authStatus: 'ready' as const,
        warnings: [],
      }),
      startTurn: async (req: { turnId: string }) => {
        turns += 1;
        return {
          turnId: req.turnId,
          done: Promise.resolve({ finalText: `Answer ${turns}`, stopReason: 'end_turn' }),
          cancel: async () => {},
        };
      },
    };
    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
      coalesceMs: 0,
      adapterOverrides: { opencode: fakeAdapter },
    });
    servers.push(server);
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const observer = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'P' });
    const thread = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const settle = () => expect.poll(() => server.providers.isBusy()).toBe(false);
    const contents = () => server.db.listMessages(thread.id).map((m) => m.content);

    await client.rpc('threads.sendMessage', {
      threadId: thread.id,
      content: 'Q1',
      providerId: 'opencode',
      captureIds: [],
    });
    await settle();
    expect(contents()).toEqual(['Q1', 'Answer 1']);

    await expect(
      client.rpc('threads.retryTurn', { threadId: thread.id, providerId: 'opencode' }),
    ).rejects.toThrow(/no unanswered message/i);

    const replyId = server.db.listMessages(thread.id)[1]!.id;
    const regenerated = ThreadTurnRestartResultSchema.parse(
      await client.rpc('threads.regenerateReply', {
        threadId: thread.id,
        messageId: replyId,
        providerId: 'opencode',
      }),
    );
    // The new reply may already be in the detail (a fast provider); the old one never is.
    expect(regenerated.detail.messages[0]?.content).toBe('Q1');
    expect(regenerated.detail.messages.some((m) => m.id === replyId)).toBe(false);
    await settle();
    expect(contents()).toEqual(['Q1', 'Answer 2']);

    // Other windows get the rewound chat before the new reply.
    let updated: unknown = null;
    while (updated === null) {
      const msg = RpcEventEnvelopeSchema.safeParse(await observer.nextMessage());
      if (msg.success && msg.data.event.kind === 'thread.updated') updated = msg.data.event;
    }
    expect(updated).toMatchObject({ kind: 'thread.updated', threadId: thread.id });

    const edited = ThreadTurnRestartResultSchema.parse(
      await client.rpc('threads.editMessage', {
        threadId: thread.id,
        messageId: regenerated.userMessage.id,
        content: 'Q1, rephrased',
        providerId: 'opencode',
      }),
    );
    expect(edited.userMessage.id).toBe(regenerated.userMessage.id);
    await settle();
    expect(contents()).toEqual(['Q1, rephrased', 'Answer 3']);

    await expect(
      client.rpc('threads.editMessage', {
        threadId: thread.id,
        messageId: edited.userMessage.id,
        content: '   ',
        providerId: 'opencode',
      }),
    ).rejects.toThrow();

    client.ws.close();
    observer.ws.close();
  });

  it('stops a turn that finishes starting after its chat was deleted', async () => {
    const dir = createSafeTestDir('server-del-starting-');
    testDirs.push(dir);
    let cancelCalls = 0;
    const { promise: starting, resolve: isStarting } = Promise.withResolvers<void>();
    const { promise: startGate, resolve: releaseStart } = Promise.withResolvers<void>();
    const fakeAdapter = {
      id: 'opencode' as const,
      displayName: 'Fake API',
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: false,
        modelSelection: false,
        permissionModes: ['default' as const],
      },
      probe: async () => ({
        providerId: 'opencode' as const,
        available: true,
        version: '1',
        authStatus: 'ready' as const,
        warnings: [],
      }),
      startTurn: async () => {
        isStarting();
        await startGate;
        let finish!: (value: { finalText: string; stopReason: string }) => void;
        return {
          turnId: 'turn_starting',
          done: new Promise<{ finalText: string; stopReason: string }>((resolveDone) => {
            finish = resolveDone;
          }),
          cancel: async () => {
            cancelCalls += 1;
            finish({ finalText: 'Late reply', stopReason: 'cancelled' });
          },
        };
      },
    };
    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
      coalesceMs: 0,
      adapterOverrides: { opencode: fakeAdapter },
    });
    servers.push(server);
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    const project = server.db.createProject({ name: 'P' });
    const thread = server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const sending = client.rpc('threads.sendMessage', {
      threadId: thread.id,
      content: 'Hello',
      providerId: 'opencode',
      captureIds: [],
    });
    const sendOutcome = sending.then(
      () => 'sent',
      (err: unknown) => String(err),
    );
    await starting;
    await client.rpc('threads.delete', { threadId: thread.id });
    releaseStart();

    expect(await sendOutcome).toMatch(/chat was deleted/);
    expect(cancelCalls).toBe(1);
    const activeTurns = (server.providers as unknown as { activeTurns: Map<string, unknown> })
      .activeTurns;
    expect(activeTurns.size).toBe(0);
    client.ws.close();
  });

  it('tells the window when a provider lists another default model', async () => {
    const dir = createSafeTestDir('server-default-model-');
    testDirs.push(dir);
    const agy = join(dir, 'agy.mjs');
    writeFileSync(agy, "process.stdout.write('model-a\\tModel A\\n');");
    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
      agyOptions: {
        binaryPath: process.execPath,
        spawnArgsPrefix: [agy],
        settingsFilePath: join(dir, 'no-settings.json'),
      },
    });
    servers.push(server);
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });

    // As a chat's helpers do, rather than the window itself.
    await server.providers.listProviderModels('antigravity_cli');
    expect(await client.nextMessage()).toMatchObject({ event: { kind: 'server.ready' } });
    expect(await client.nextMessage()).toMatchObject({
      event: { kind: 'provider.default_model_changed', providerId: 'antigravity_cli' },
    });
    client.ws.close();
  });

  it('lists provider models, and persists preferredModels per provider', async () => {
    const dir = createSafeTestDir('server-models-');
    testDirs.push(dir);
    const server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      allowedOrigins: ['http://127.0.0.1:5173'],
      adapterOverrides: {
        opencode: {
          ...standInAdapter(() => ''),
          listModels: () =>
            Promise.resolve({
              providerId: 'opencode',
              models: [{ id: 'openai/gpt-6-sol', label: 'GPT-6 Sol' }],
              defaultModelId: 'openai/gpt-6-sol',
              supportsCustomModel: false,
            }),
        },
      },
    });
    servers.push(server);
    const client = await connectWs(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });

    const models = ProviderModelsResultSchema.parse(
      await client.rpc('providers.listModels', { providerId: 'opencode' }),
    );
    expect(models.providerId).toBe('opencode');
    expect(models.defaultModelId).toBe('openai/gpt-6-sol');
    expect(models.models.map((m) => m.id)).toEqual(['openai/gpt-6-sol']);

    const saved = AppSettingsResultSchema.parse(
      await client.rpc('settings.update', {
        preferredModels: { opencode: 'gpt-4.1', antigravity_cli: 'gemini-4-neon-high' },
      }),
    );
    expect(saved.settings.preferredModels).toEqual({
      opencode: 'gpt-4.1',
      antigravity_cli: 'gemini-4-neon-high',
    });

    // Clearing one provider keeps the other.
    const clearedOne = AppSettingsResultSchema.parse(
      await client.rpc('settings.update', {
        preferredModels: { antigravity_cli: null },
      }),
    );
    expect(clearedOne.settings.preferredModels).toEqual({ opencode: 'gpt-4.1' });

    // Effort is saved with its model; a different model on its own drops it. Stars are separate.
    const favoriteModels = [{ providerId: 'claude_code', modelId: 'opus' }];
    await client.rpc('settings.update', {
      preferredModels: { claude_code: 'opus' },
      preferredEfforts: { claude_code: 'max' },
      favoriteModels,
    });
    await client.rpc('settings.update', { theme: 'dark' });
    expect(server.db.getAppSettings()).toMatchObject({
      preferredEfforts: { claude_code: 'max' },
      favoriteModels,
    });
    await client.rpc('settings.update', { preferredModels: { claude_code: null } });
    expect(server.db.getAppSettings()).toMatchObject({
      preferredModels: { opencode: 'gpt-4.1' },
      preferredEfforts: {},
      favoriteModels,
    });

    client.ws.close();
  });
});
