import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vite-plus/test';
import { moveIntoPlaceIfFree, removeLeftover, writeFileAtomic } from './managed-files.ts';
import { resolveStoredPath, toStoredPath } from './paths.ts';
import { ProfileService } from './resources/profile-service.ts';
import { materializeTurnWorkspace } from './resources/workspace-service.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { uploadOf } from './test-pdf.ts';

const files = vi.hoisted(() => ({
  /** Error codes for the next renames, in order. */
  renameErrors: [] as string[],
  /** Error code for every hard link. */
  linkError: null as string | null,
  /** How temporary files were opened. */
  partialFlags: [] as unknown[],
}));

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>();
  return {
    ...original,
    renameSync: (from: string, to: string) => {
      const code = files.renameErrors.shift();
      if (code) throw Object.assign(new Error(`rename failed: ${code}`), { code });
      original.renameSync(from, to);
    },
    linkSync: (from: string, to: string) => {
      const code = files.linkError;
      if (code) throw Object.assign(new Error(`link failed: ${code}`), { code });
      original.linkSync(from, to);
    },
    openSync: (path: string, flags: string, mode?: number) => {
      if (path.endsWith('.partial')) files.partialFlags.push(flags);
      return original.openSync(path, flags, mode);
    },
  };
});

const dirs: string[] = [];
const servers: RunningFairuzServer[] = [];

function makeDir(): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'library-files-'));
  dirs.push(dir);
  return dir;
}

async function start(dataDir: string): Promise<RunningFairuzServer> {
  const server = await createFairuzServer({
    dataDir,
    dbPath: join(dataDir, 'fairuz.sqlite'),
    watchSkills: false,
  });
  servers.push(server);
  return server;
}

async function stop(server: RunningFairuzServer): Promise<void> {
  servers.splice(servers.indexOf(server), 1);
  await server.close();
}

afterEach(async () => {
  files.renameErrors = [];
  files.linkError = null;
  files.partialFlags = [];
  for (const server of servers.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** One page with a filled rectangle; PDFium rebuilds the missing cross-reference table. */
const PDF = Buffer.from(
  `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >> endobj
4 0 obj << /Length 19 >> stream
20 20 90 90 re f 
 
endstream endobj
trailer << /Root 1 0 R >>
%%EOF
`,
);
const DRAWING = Buffer.alloc(5000, 7);
const BBOX = { x: 0, y: 0.4, width: 0.7, height: 0.6 };

async function addFiles(server: RunningFairuzServer) {
  const { id: projectId } = server.db.createProject({ name: 'Algebra' });
  const copied = await server.library.importResource({
    projectId,
    uploadId: await uploadOf(server.library, PDF),
    fileName: 'copied.pdf',
  });
  const capture = () =>
    server.library.createCapture({
      projectId,
      resourceId: copied.id,
      pageNum: 1,
      spot: { in: 'page', bbox: BBOX, boxes: [] },
      dpi: 144,
      captureKind: 'crop',
      createNewThread: false,
    });
  const draw = () =>
    server.library.saveDrawing({
      projectId,
      kind: 'ink',
      mimeType: 'image/png',
      fileBase64: DRAWING.toString('base64'),
    });
  return { projectId, copied, capture, draw };
}

async function get(server: RunningFairuzServer, path: string) {
  const response = await fetch(`${server.httpUrl}${path}?token=${server.sessionToken}`);
  return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) };
}

describe('stored paths', () => {
  it('keeps managed files relative and everything else absolute', () => {
    const dataDir = resolve('/data/fairuz');
    const file = join(dataDir, 'library', 'pdfs', 'a.pdf');
    expect(toStoredPath(dataDir, file)).toBe('library/pdfs/a.pdf');
    expect(resolveStoredPath(dataDir, 'library/pdfs/a.pdf')).toBe(file);
    for (const outside of ['/data/fairuz-other/a.pdf', '/data/a.pdf', '/books/a.pdf']) {
      const path = resolve(outside);
      expect(toStoredPath(dataDir, path)).toBe(path);
      expect(resolveStoredPath(dataDir, path)).toBe(path);
    }
  });

  it('never resolves a relative path outside the data folder', () => {
    const dataDir = resolve('/data/fairuz');
    const nowhere = join(dataDir, 'library', 'invalid-path');
    for (const path of ['../a.pdf', 'library/../../a.pdf', '..', '.', '']) {
      expect(resolveStoredPath(dataDir, path)).toBe(nowhere);
    }
  });

  it('opens files after a move', { timeout: 30_000 }, async () => {
    const root = makeDir();
    const before = join(root, 'old', 'fairuz');
    const first = await start(before);
    const { projectId, copied, capture, draw } = await addFiles(first);
    const { crop } = await capture();
    const drawing = draw();
    const cropBytes = readFileSync(crop.imagePath!);
    // The file a PDF was made from.
    mkdirSync(first.paths.originalsDir, { recursive: true });
    writeFileSync(join(first.paths.originalsDir, 'book.epub'), 'book');
    const setOriginal = first.db.db.prepare('UPDATE resources SET original_path = ? WHERE id = ?');
    setOriginal.run('library/originals/book.epub', copied.id);
    await stop(first);

    const after = join(root, 'new place');
    renameSync(before, after);

    const second = await start(after);
    expect(second.db.getResource(copied.id)?.filePath.startsWith(after)).toBe(true);
    for (const [path, bytes] of [
      [`/resources/${copied.id}/file`, PDF],
      [`/crops/${crop.id}.png`, cropBytes],
      [`/drawings/${drawing.id}`, DRAWING],
    ] as const) {
      const response = await get(second, path);
      expect(response.status, path).toBe(200);
      expect(response.bytes.equals(bytes), path).toBe(true);
    }

    // Still one file per drawing: a second use of it, saved after the move, keeps it on disk.
    const again = second.library.saveDrawing({
      projectId,
      kind: 'ink',
      mimeType: 'image/png',
      fileBase64: DRAWING.toString('base64'),
    });
    expect(again.imagePath).toBe(second.db.getDrawing(drawing.id)?.imagePath);
    expect(readdirSync(join(after, 'library', 'drawings'))).toHaveLength(1);

    second.library.deleteResource(copied.id);
    expect(readdirSync(join(after, 'library', 'originals'))).toEqual([]);
  });

  it('keeps the file a PDF was made from relative too', async () => {
    const server = await start(join(makeDir(), 'data'));
    const { copied } = await addFiles(server);
    const { id } = server.db.insertResource({
      ...copied,
      originalPath: join(server.paths.originalsDir, 'book.epub'),
    });
    expect(
      server.db.db.prepare('SELECT original_path FROM resources WHERE id = ?').get(id),
    ).toEqual({ original_path: 'library/originals/book.epub' });
  });

  it('does not serve a file outside the data folder through a relative path', async () => {
    const root = makeDir();
    writeFileSync(join(root, 'outside.pdf'), PDF);
    const server = await start(join(root, 'data'));
    const { projectId, copied } = await addFiles(server);
    server.db.db
      .prepare('UPDATE resources SET file_path = ? WHERE id = ?')
      .run('../outside.pdf', copied.id);
    expect((await get(server, `/resources/${copied.id}/file`)).status).toBe(404);
    // The project still loads.
    expect(server.db.listResources(projectId)).toHaveLength(1);
  });
});

describe('damaged files', () => {
  it('replaces a damaged PDF, drawing, crop and page image', { timeout: 30_000 }, async () => {
    const root = makeDir();
    const sourcePath = join(root, 'book.pdf');
    writeFileSync(sourcePath, PDF);
    const server = await start(join(root, 'data'));
    const { projectId, copied, capture, draw } = await addFiles(server);
    const cropPath = (await capture()).crop.imagePath!;
    const drawingPath = draw().imagePath;
    const page = () => server.library.renderCachedPagePng(copied.id, 1);
    const pagePath = (await page()).imagePath;

    const cases: Array<[string, () => unknown]> = [
      [copied.filePath, () => server.library.importResource({ projectId, sourcePath })],
      [drawingPath, draw],
      [cropPath, capture],
      [pagePath, page],
    ];
    for (const [path, saveAgain] of cases) {
      const good = readFileSync(path);
      const zeroTail = Buffer.from(good);
      zeroTail.fill(0, Math.floor(good.byteLength / 2));
      // A stub, a cut-off file, and one of the right size whose end never reached the disk. A
      // damaged PDF cannot be rendered from, so each is repaired before the next is damaged.
      for (const damaged of [Buffer.alloc(10), good.subarray(0, -5), zeroTail, Buffer.alloc(0)]) {
        writeFileSync(path, damaged);
        await saveAgain();
        expect(readFileSync(path).equals(good), path).toBe(true);
      }
    }
    for (const folder of ['pdfs', 'crops', 'drawings']) {
      const names = readdirSync(join(root, 'data', 'library', folder));
      expect(names.filter((name) => name.endsWith('.partial'))).toEqual([]);
    }
  });

  it('keeps the picture added to a highlight later relative, and replaces a damaged one', async () => {
    const root = makeDir();
    const sourcePath = join(root, 'book.pdf');
    writeFileSync(sourcePath, PDF);
    const dataDir = join(root, 'data');
    const server = await start(dataDir);
    const { projectId, copied } = await addFiles(server);
    const highlight = (x: number) =>
      server.db.insertCrop({
        id: `c${x}`,
        projectId,
        resourceId: copied.id,
        threadId: null,
        pageNum: 1,
        spot: { in: 'page', bbox: BBOX, boxes: [] },
        dpi: 144,
        captureKind: 'text_highlight',
        imagePath: null,
        extractedText: 'A coset',
      });
    await server.library.addPicture(highlight(1));
    const path = server.db.getCrop('c1')!.imagePath!;
    const good = readFileSync(path);
    expect(server.db.db.prepare('SELECT image_path FROM crops').get()).toEqual({
      image_path: `library/crops/${basename(path)}`,
    });
    writeFileSync(path, good.subarray(0, -5));
    await server.library.addPicture(highlight(2));
    expect(readFileSync(path).equals(good)).toBe(true);
  });

  it('gives the tutor the repaired image, not an earlier damaged copy', () => {
    const dir = makeDir();
    const imagePath = join(dir, 'crop.png');
    writeFileSync(imagePath, 'whole image');
    const workspaceDir = join(dir, 'workspace');
    mkdirSync(join(workspaceDir, 'crops'), { recursive: true });
    writeFileSync(join(workspaceDir, 'crops', 'c1.png'), 'who');
    materializeTurnWorkspace(workspaceDir, {
      project: { name: 'Algebra' } as never,
      resources: [],
      attachments: [
        {
          id: 'c1',
          resourceTitle: 'Artin',
          pageNum: 1,
          captureKind: 'crop',
          imagePath,
          extractedText: '',
        },
      ],
    });
    expect(readFileSync(join(workspaceDir, 'crops', 'c1.png'), 'utf8')).toBe('whole image');
  });

  it('keeps the old profile when saving a new one fails', () => {
    const dir = makeDir();
    const path = join(dir, 'profile.md');
    const profile = new ProfileService(path);
    const { version } = profile.updateProfile('I study at night.', profile.getProfile().version);
    files.renameErrors = ['EIO'];
    expect(() => profile.updateProfile('Something new', version)).toThrow('EIO');
    expect(profile.getProfile().content).toBe('I study at night.\n');
    expect(readdirSync(dir)).toEqual(['profile.md']);
  });

  it.each([null, 'EPERM'])('adds a file but never replaces one (link error: %s)', (linkError) => {
    const dir = makeDir();
    const target = join(dir, 'target');
    files.linkError = linkError;
    writeFileSync(join(dir, 'first'), 'first');
    moveIntoPlaceIfFree(join(dir, 'first'), target);
    writeFileSync(join(dir, 'second'), 'second');
    expect(() => moveIntoPlaceIfFree(join(dir, 'second'), target)).toThrow(/link|EEXIST/);
    expect(readFileSync(target, 'utf8')).toBe('first');
  });

  it('does not replace a link to a file that is away', () => {
    const dir = makeDir();
    writeFileSync(join(dir, 'new'), 'new');
    symlinkSync(join(dir, 'away'), join(dir, 'target'));
    expect(() => moveIntoPlaceIfFree(join(dir, 'new'), join(dir, 'target'))).toThrow(/EEXIST/);
    expect(lstatSync(join(dir, 'target')).isSymbolicLink()).toBe(true);
  });

  it('waits for a file that another program holds for a moment, but not forever', () => {
    const path = join(makeDir(), 'profile.md');
    files.renameErrors = ['EPERM', 'EACCES', 'EBUSY'];
    writeFileAtomic(path, 'saved');
    expect(readFileSync(path, 'utf8')).toBe('saved');
    files.renameErrors = Array.from({ length: 20 }, () => 'EPERM');
    expect(() => writeFileAtomic(path, 'never')).toThrow('EPERM');
    expect(readFileSync(path, 'utf8')).toBe('saved');
  });

  // What a folder that nobody may write in says is taken for one that a program holds on Windows.
  describe.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('that are held', () => {
    const folders: string[] = [];
    const letGo = () => {
      for (const folder of folders.splice(0)) chmodSync(folder, 0o700);
    };
    const hold = (folder: string) => {
      chmodSync(folder, 0o500);
      folders.push(folder);
    };
    const held = (...inside: string[]) => {
      const folder = join(...inside);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'page.html'), '');
      hold(folder);
    };
    let said: MockInstance<typeof console.warn>;
    beforeEach(() => {
      said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => {
      said.mockRestore();
      letGo();
    });

    it('are removed as soon as they are let go', async () => {
      const dir = makeDir();
      held(dir, 'work', 'deep', 'deeper');
      const removing = removeLeftover(join(dir, 'work'));
      setTimeout(letGo, 200);
      expect(await removing).toBe(true);
      expect(readdirSync(dir)).toEqual([]);
      expect(said).not.toHaveBeenCalled();
    });

    it('are left when they are not let go, which is said once', async () => {
      const dir = makeDir();
      held(dir, 'work');
      expect(await removeLeftover(join(dir, 'work'))).toBe(false);
      expect(said).toHaveBeenCalledOnce();
    });

    it('do not keep Fairuz from starting', async () => {
      const dataDir = makeDir();
      held(dataDir, 'printing', 'a');
      held(dataDir, 'backing-up');
      await stop(await start(dataDir));
      expect(said).toHaveBeenCalledTimes(2);
    });

    it('do not make a file that was added one that was not', async () => {
      const server = await start(makeDir());
      const { id: projectId } = server.db.createProject({ name: 'Algebra' });
      const uploadId = await uploadOf(server.library, PDF);
      hold(server.paths.uploadsDir);
      const added = await server.library.importResource({ projectId, uploadId, fileName: 'a.pdf' });
      expect(server.db.listResources(projectId)).toMatchObject([{ id: added.id }]);
      expect(readdirSync(server.paths.uploadsDir)).toEqual([uploadId]);
      letGo();
      await vi.waitFor(() => expect(readdirSync(server.paths.uploadsDir)).toEqual([]), 4000);
      expect(said).not.toHaveBeenCalled();
    });
  });

  it.skipIf(process.platform === 'win32')('keeps who may read a file', () => {
    const path = join(makeDir(), 'profile.md');
    writeFileSync(path, 'private');
    for (const mode of [0o600, 0o666]) {
      chmodSync(path, mode);
      const profile = new ProfileService(path);
      profile.updateProfile('still private', profile.getProfile().version);
      expect(statSync(path).mode & 0o777).toBe(mode);
    }
  });

  it.skipIf(process.platform === 'win32')('never writes through a link in the workspace', () => {
    const dir = makeDir();
    const outside = join(dir, 'outside.txt');
    const source = join(dir, 'source.png');
    // As long as the link's own text, so that a check of the size alone cannot tell them apart.
    const image = 'i'.repeat(outside.length);
    writeFileSync(source, image);
    const crops = join(dir, 'workspace', 'crops');
    mkdirSync(crops, { recursive: true });
    const materialize = () =>
      materializeTurnWorkspace(join(dir, 'workspace'), {
        project: { name: 'Algebra' } as never,
        resources: [],
        attachments: [
          {
            id: 'c1',
            resourceTitle: 'Artin',
            pageNum: 1,
            captureKind: 'crop',
            imagePath: source,
            extractedText: '',
          },
        ],
      });
    // With other content and with the same: either way the link would let the image change later.
    for (const content of ['keep me', image]) {
      writeFileSync(outside, content);
      for (const name of [join(crops, 'c1.png'), join(dir, 'workspace', 'CONTEXT.md')]) {
        for (const path of [name, `${name}.partial`]) {
          rmSync(path, { force: true });
          symlinkSync(outside, path);
        }
      }
      materialize();
      expect(readFileSync(outside, 'utf8')).toBe(content);
      expect(lstatSync(join(crops, 'c1.png')).isFile()).toBe(true);
      expect(readFileSync(join(crops, 'c1.png'), 'utf8')).toBe(image);
    }
    // A name that is not known in advance, and an error if something has it all the same.
    expect(files.partialFlags.length).toBeGreaterThan(0);
    expect(new Set(files.partialFlags)).toEqual(new Set(['wx']));
  });

  it.skipIf(process.platform === 'win32')('saves a linked profile through its link', () => {
    const dir = makeDir();
    writeFileSync(join(dir, 'mine.md'), 'old');
    symlinkSync(join(dir, 'mine.md'), join(dir, 'profile.md'));
    const profile = new ProfileService(join(dir, 'profile.md'));
    profile.updateProfile('new', profile.getProfile().version);
    expect(readFileSync(join(dir, 'mine.md'), 'utf8')).toBe('new\n');
  });
});
