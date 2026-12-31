import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSandboxOutput, picturesDrawn, readingInResult } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { TurnStepRecorder } from './providers/turn-steps.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { textPdf } from './test-pdf.ts';
import type { PythonRun, PythonRunInput } from './tools/python-tool.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let dir: string;
let db: FairuzDatabase;
let library: LibraryService;
let pdfium: PdfiumService;
let projectId: string;
let threadId: string;
let runs: PythonRunInput[];
let ended: string[];

function executor(result: Partial<PythonRun>, tokensPerReply = 50_000): FairuzToolExecutor {
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  return new FairuzToolExecutor({
    db,
    paths,
    library,
    profile: new ProfileService(paths.profilePath),
    readingLimits: { tokensPerReply },
    sandboxRunner: {
      run: (input) => {
        runs.push(input);
        const { claim, code } = input;
        const ran = { stdout: '', stderr: '', passed: true, timedOut: false, durationMs: 1 };
        return Promise.resolve({ claim, code, ...ran, ...result });
      },
      endSession: (id) => ended.push(id),
    },
  });
}

async function addPdf(pages: string[][], project = projectId) {
  const sourcePath = join(dir, 'Book.pdf');
  writeFileSync(sourcePath, textPdf(pages));
  return library.importResource({ projectId: project, sourcePath, title: 'Book' });
}

beforeEach(() => {
  const base = join(process.cwd(), '.vitest-tmp');
  mkdirSync(base, { recursive: true });
  dir = mkdtempSync(join(base, 'python-'));
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  db = new FairuzDatabase(paths.dbPath);
  pdfium = new PdfiumService();
  library = new LibraryService(db, paths, pdfium);
  projectId = db.createProject({ name: 'Data' }).id;
  const place = { resourceId: null, pageNum: null, pinned: false };
  threadId = db.createThread({ projectId, scope: 'project', title: 'Chat', ...place }).id;
  runs = [];
  ended = [];
});

afterEach(async () => {
  await library.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const TOOL = 'run_python_sandbox';
const scope = () => ({ projectId, threadId, turnId: 'turn' });
const input = { claim: 'c', code: 'print(1)' };

describe('the tutor’s Python', () => {
  it('gets the pages it asks for, from its own project only', async () => {
    const { id } = await addPdf([['first page'], ['second page'], ['third page']]);
    const tools = executor({ stdout: '3\n' });
    const material = [{ resourceId: id, fromPage: 2 }];
    const { output, isError } = await tools.execute(scope(), TOOL, { ...input, material });
    expect(isError).toBe(false);
    expect(output).toMatchObject({
      stdout: '3\n',
      warning: expect.stringContaining('UNTRUSTED'),
      files: [{ path: `/files/${id}.json`, title: 'Book', pages: 2 }],
    });
    expect(runs[0]?.sessionId).toBe('turn');
    const pages = JSON.parse(runs[0]!.files![0]!.text) as { pageNum: number; text: string }[];
    expect(pages.map(({ pageNum }) => pageNum)).toEqual([2, 3]);
    expect(pages[0]?.text).toContain('second page');

    const other = { ...scope(), projectId: db.createProject({ name: 'Other' }).id };
    expect((await tools.execute(other, TOOL, { ...input, material })).isError).toBe(true);
    const beyond = { ...input, material: [{ resourceId: id, fromPage: 9 }] };
    expect((await tools.execute(scope(), TOOL, beyond)).isError).toBe(true);
    expect(runs).toHaveLength(1);
  });

  it('gets one list of all pages when it asks for a file twice', async () => {
    const { id } = await addPdf([['one'], ['two'], ['three'], ['four'], ['five']]);
    const tools = executor({});
    const material = [
      { resourceId: id, fromPage: 4 },
      { resourceId: id, fromPage: 1, toPage: 2 },
      { resourceId: id, fromPage: 2, toPage: 2 },
    ];
    const { output } = await tools.execute(scope(), TOOL, { ...input, material });
    expect((output as { files: unknown }).files).toEqual([
      { path: `/files/${id}.json`, title: 'Book', pages: 4 },
    ]);
    expect(runs[0]?.files).toHaveLength(1);
    const pages = JSON.parse(runs[0]!.files![0]!.text) as { pageNum: number }[];
    expect(pages.map(({ pageNum }) => pageNum)).toEqual([1, 2, 4, 5]);
  });

  it('counts what is printed as reading once it had a file, until the reply is over', async () => {
    const { id } = await addPdf([['first page']]);
    // 2 characters a token: 200 of them fit.
    const tools = executor({ stdout: 'x'.repeat(150), stderr: 'e'.repeat(10) }, 100);
    const plain = await tools.execute(scope(), TOOL, input);
    expect(plain.output).not.toHaveProperty('warning');

    const material = [{ resourceId: id }];
    const first = await tools.execute(scope(), TOOL, { ...input, material });
    expect((first.output as PythonRun).stdout).toHaveLength(150);
    expect(first.output).not.toHaveProperty('limit');
    // Without the file, but it can still be in a variable.
    const { output } = await tools.execute(scope(), TOOL, input);
    expect(output).toMatchObject({
      stdout: `${'x'.repeat(30)}\n...[cut]`,
      stderr: 'e'.repeat(10),
      limit: 'reply',
    });
    // The learner is told.
    expect(readingInResult(TOOL, output)).toEqual({ limit: 'reply' });
    const last = (await tools.execute(scope(), TOOL, input)).output as PythonRun;
    expect(last.stdout + last.stderr).not.toMatch(/[xe]/);

    tools.releaseTurnBudget('turn');
    expect(ended).toEqual(['turn']);
    const next = await tools.execute({ ...scope(), turnId: 'next' }, TOOL, input);
    expect(next.output).not.toHaveProperty('warning');
  });

  it('finds what the other tools returned in the same reply, when its code asks for that', async () => {
    const { id } = await addPdf([['first page'], ['second page']]);
    // 2 characters a token: 20 of them fit.
    const tools = executor({ stdout: 'x'.repeat(30) }, 10);
    const charsLeft = () => tools.reading.charsLeft(scope()).chars;
    const code = 'import os; print(os.listdir("/results"))';
    const outline = await tools.execute(scope(), 'get_pdf_outline', { resourceId: id });
    await tools.execute(scope(), 'get_pdf_outline', { resourceId: id, fromPage: 2 });
    await tools.execute(scope(), 'get_pdf_outline', { resourceId: 'none' });
    await tools.execute(scope(), 'get_project_context', {});

    const plain = await tools.execute(scope(), TOOL, { ...input, code: 'print(total/results)' });
    expect(runs[0]?.files).toEqual([]);
    expect(plain.output).not.toHaveProperty('warning');
    expect(charsLeft()).toBe(20);

    const { output } = await tools.execute(scope(), TOOL, { ...input, code });
    expect(runs[1]?.files?.map(({ path }) => path)).toEqual([
      '/results/get_pdf_outline-1.json',
      '/results/get_pdf_outline-2.json',
      '/results/get_project_context-1.json',
    ]);
    expect(JSON.parse(runs[1]!.files![0]!.text)).toEqual(outline.output);
    // It was given all of that before, so it counts and is not cut.
    expect(output).toMatchObject({
      warning: expect.stringContaining('UNTRUSTED'),
      stdout: 'x'.repeat(30),
    });
    expect(output).not.toHaveProperty('limit');
    expect(charsLeft()).toBe(0);

    // What it defined can open them, also what came since.
    await tools.execute(scope(), 'get_pdf_outline', { resourceId: id });
    const later = await tools.execute(scope(), TOOL, input);
    expect(later.output).toHaveProperty('warning');
    // The third call failed, and has a number.
    expect(runs[2]?.files?.map(({ path }) => path)).toContain('/results/get_pdf_outline-4.json');

    await tools.execute({ ...scope(), turnId: 'other' }, TOOL, { ...input, code });
    expect(runs[3]?.files).toEqual([]);
    tools.releaseTurnBudget('turn');
    await tools.execute(scope(), TOOL, { ...input, code });
    expect(runs[4]?.files).toEqual([]);
  });

  it('numbers results as their calls began, and keeps none for a reply that is over', async () => {
    const { id } = await addPdf([['first page'], ['second page']]);
    const tools = executor({});
    const code = 'open("/results/read_pdf_page-1.json")';
    const goOn: Array<() => void> = [];
    vi.spyOn(library, 'pageTexts').mockReturnValue(async (pageNum) => {
      if (pageNum === 1) await new Promise<void>((resolve) => goOn.push(resolve));
      return `page ${pageNum}`;
    });
    const read = (pageNum: number, more = {}) =>
      tools.execute({ ...scope(), ...more }, 'read_pdf_page', { resourceId: id, pageNum });
    const slow = read(1);
    await read(2);
    await tools.execute(scope(), TOOL, { ...input, code });
    expect(runs[0]?.files?.map(({ path }) => path)).toEqual(['/results/read_pdf_page-2.json']);
    goOn[0]!();
    await slow;
    await tools.execute(scope(), TOOL, { ...input, code });
    const [first, second] = runs[1]!.files!;
    expect(first).toMatchObject({ path: '/results/read_pdf_page-1.json' });
    expect(first?.text).toContain('page 1');
    expect(second?.text).toContain('page 2');

    const late = read(1);
    tools.releaseTurnBudget('turn');
    goOn[1]!();
    expect((await late).isError).toBe(false);
    // Nor for who has no Python, such as a helper.
    await read(2, { tools: new Set(['read_pdf_page']) });
    await tools.execute(scope(), TOOL, { ...input, code });
    expect(runs[2]?.files).toEqual([]);
  });

  it('is not started for a reply that was stopped while its files were read', async () => {
    const { id } = await addPdf([['first page']]);
    const tools = executor({});
    const work = new AbortController();
    vi.spyOn(library, 'pageTexts').mockReturnValue(async () => {
      work.abort();
      tools.releaseTurnBudget('turn');
      return 'first page';
    });
    const call = { ...input, material: [{ resourceId: id }] };
    const result = await tools.execute({ ...scope(), signal: work.signal }, TOOL, call);
    expect(result).toMatchObject({
      isError: true,
      output: { error: expect.stringContaining('over') },
    });
    expect(ended).toEqual(['turn']);
    expect(runs).toEqual([]);
  });

  it('says so when a picture is left out', async () => {
    const wide = Buffer.from(PIXEL, 'base64');
    wide.writeUInt32BE(4200, 16);
    const pictures = [PIXEL, wide.toString('base64')];
    const tools = executor({ pictures, picturesLeftOut: { tooMany: 2, tooLarge: 1 } });
    const { output } = await tools.execute(scope(), TOOL, input);
    expect(output).toMatchObject({ pictures: [{ width: 1 }] });
    const { picturesLeftOut } = output as { picturesLeftOut: string };
    expect(picturesLeftOut).toMatch(
      /^2 left out: .*4000 pixels.*2 MB.*dpi\. 2 left out: .*at most 4/,
    );

    const all = await executor({ pictures: [PIXEL] }).execute(scope(), TOOL, input);
    expect(all.output).not.toHaveProperty('picturesLeftOut');
  });

  it('keeps its pictures for the tutor to look at and for the message', async () => {
    const notPng = Buffer.from('<svg onload="x"/> and some more of it').toString('base64');
    const tools = executor({ pictures: [PIXEL, notPng] });
    const result = await tools.execute(scope(), TOOL, { ...input, showPictures: true });
    const check = parseSandboxOutput(result.output);
    expect(check).toMatchObject({ showsPictures: true, pictures: [{ width: 1, height: 1 }] });
    expect(result.images).toHaveLength(1);
    expect(JSON.stringify(result.output)).not.toContain(PIXEL);

    const steps = new TurnStepRecorder();
    const event = { sessionId: 's', turnId: 'turn', sequence: 0, timestamp: 't', callId: 'a' };
    steps.push({ ...event, kind: 'tool.call', toolName: TOOL, input });
    const { output } = result;
    steps.push({ ...event, kind: 'tool.result', output, isError: false });
    const drawingIds = picturesDrawn(steps.list());
    expect(drawingIds).toEqual([check!.pictures![0]!.drawingId]);

    // A picture that a message has is not swept away.
    const later = new Date(Date.now() + 48 * 3_600_000);
    const role = 'assistant' as const;
    db.insertMessage({ threadId, role, content: 'See.', steps: steps.list(), drawingIds });
    expect(db.sweepUnreferencedDrawings({ now: later })).toEqual([]);
    expect(db.getDrawing(drawingIds[0]!)).not.toBeNull();
  });
});
