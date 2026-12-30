import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OfficeState } from '@fairuz/contracts';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import type { PagePrinter } from './documents/laid-out.ts';
import { printableNotes, readSpeakerNotes } from './documents/speaker-notes.ts';
import { OfficeApp, type OfficeAppOptions } from './office/office-app.ts';
import { releaseAddresses, releaseFile } from './office/release.ts';
import { programIn, unpack } from './office/unpack.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { linkedPdf, textPdf, uploadOf } from './test-pdf.ts';
import { row, workbook } from './test-workbook.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fairuz-office-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Stands in for LibreOffice: says its version, and "converts" to what lies in `made` as `out.*`. It
 * crashes when there is a file called `crash` there, and never ends when there is one called `slow`.
 */
function fakeProgram(path: string, version = '26.8.4.1', made = join(dir, 'made')): string {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(
    path,
    `#!${process.execPath}
const { appendFileSync, copyFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { fileURLToPath } = require('node:url');
const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('LibreOffice ${version} 0123456789');
} else {
  const after = (name) => args[args.indexOf(name) + 1];
  const to = after('--convert-to');
  const profile = fileURLToPath(args[0].slice(args[0].indexOf('=') + 1));
  const settings = readFileSync(join(profile, 'user', 'registrymodifications.xcu'), 'utf8');
  const made = ${JSON.stringify(made)};
  appendFileSync(join(made, 'log'), JSON.stringify({ to, file: args.at(-1), settings }) + '\\n');
  if (existsSync(join(made, 'crash'))) process.exit(77);
  if (existsSync(join(made, 'slow'))) {
    writeFileSync(join(made, 'running'), String(process.pid));
    return setInterval(() => {}, 1000);
  }
  if (existsSync(join(made, 'out.' + to))) copyFileSync(join(made, 'out.' + to), join(after('--outdir'), 'file.' + to));
}
`,
  );
  chmodSync(path, 0o755);
  return path;
}

describe('setting LibreOffice up', () => {
  const release = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
  const file = {
    path: 'deb/LibreOffice_{v}.tar.gz',
    sha256: createHash('sha256').update(release).digest('hex'),
    bytes: release.byteLength,
  };
  let states: OfficeState[];
  let asked: Array<{ address: string; range: string | null }>;

  /** Answers like the makers' server, each time with the next of these. */
  const serving = (
    ...answers: Array<(from: number, signal: AbortSignal | null) => Response>
  ): typeof fetch => {
    return async (address, init) => {
      const range = new Headers(init?.headers).get('range');
      asked.push({ address: address as string, range });
      const answer = answers[Math.min(asked.length, answers.length) - 1]!;
      return answer(Number(/\d+/.exec(range ?? '0')?.[0]), init?.signal ?? null);
    };
  };
  const all = (from: number) =>
    new Response(release.subarray(from), { status: from > 0 ? 206 : 200 });
  /** Sends this much, and then the connection is lost. */
  const cutAfter = (bytes: number) => (from: number) =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(release.subarray(from, from + bytes)));
          setTimeout(() => controller.error(new Error('Connection lost')), 5);
        },
      }),
      { status: from > 0 ? 206 : 200 },
    );

  const officeApp = (options: Partial<OfficeAppOptions> = {}) =>
    new OfficeApp({
      dir: join(dir, 'libreoffice'),
      file,
      emit: (state) => states.push(state),
      fetchImpl: serving(all),
      unpackImpl: async (path, folder) => {
        expect(readFileSync(path)).toEqual(release);
        fakeProgram(programIn(folder));
      },
      installed: () => [],
      retryDelayMs: 1,
      ...options,
    });

  beforeEach(() => {
    states = [];
    asked = [];
  });

  it('downloads it, unpacks it and leaves nothing else', async () => {
    const office = officeApp();
    expect(await office.state()).toEqual({
      phase: 'missing',
      fraction: 0,
      downloadMb: 0,
      isOwn: false,
    });
    await expect(office.program()).rejects.toMatchObject({ notice: { code: 'office_missing' } });

    // A second window asks too, and both wait for the same.
    const [state] = await Promise.all([office.setUp(), office.setUp()]);
    expect(state).toMatchObject({ phase: 'ready', isOwn: true });
    expect(asked).toHaveLength(1);
    expect(states.map(({ phase }) => phase)).toEqual([
      'downloading',
      'downloading',
      'unpacking',
      'ready',
    ]);
    expect(readdirSync(join(dir, 'libreoffice'))).toEqual(['libreoffice-26.8.4']);
    expect(await office.program()).toBe(programIn(join(dir, 'libreoffice', 'libreoffice-26.8.4')));
    expect(await officeApp().state()).toMatchObject({ phase: 'ready', isOwn: true });

    expect(await office.remove()).toMatchObject({ phase: 'missing', isOwn: false });
    expect(existsSync(join(dir, 'libreoffice'))).toBe(false);
  });

  it('goes on from where a lost connection stopped, from the archive if need be', async () => {
    const office = officeApp({
      fetchImpl: serving(cutAfter(300), () => new Response(null, { status: 404 }), all),
    });
    expect(await office.setUp()).toMatchObject({ phase: 'ready' });
    const [current, archive] = releaseAddresses(file);
    expect(asked).toEqual([
      { address: current, range: null },
      { address: current, range: 'bytes=300-' },
      { address: archive, range: 'bytes=300-' },
    ]);
  });

  it('takes nothing but the very file it expects', async () => {
    const office = officeApp({
      fetchImpl: serving(() => new Response(Buffer.alloc(release.byteLength))),
    });
    await expect(office.setUp()).rejects.toMatchObject({
      notice: { code: 'office_download_failed' },
    });
    expect(readdirSync(join(dir, 'libreoffice'))).toEqual([]);
    expect(states.at(-1)).toMatchObject({ phase: 'missing' });
  });

  it('says so when the disk does not take the download', async () => {
    mkdirSync(join(dir, 'libreoffice', 'LibreOffice_26.8.4.tar.gz'), { recursive: true });
    // The rest is still on its way when the disk says no.
    const office = officeApp({ fetchImpl: serving(cutAfter(300)) });
    await expect(office.setUp()).rejects.toMatchObject({
      notice: { code: 'office_download_failed' },
    });
  });

  it('can be stopped, and later needs only the rest', async () => {
    const endless = (from: number, signal: AbortSignal | null) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(release.subarray(from, from + 400)));
            signal?.addEventListener('abort', () => controller.error(signal.reason));
          },
        }),
      );
    let office = officeApp({ fetchImpl: serving(endless) });
    const settingUp = office.setUp();
    await expect.poll(() => states.at(-1)?.fraction).toBe(0.4);
    const [stopped] = await Promise.all([
      office.stopSetup(),
      expect(settingUp).rejects.toMatchObject({ notice: { code: 'setup_install_stopped' } }),
    ]);
    expect(stopped).toMatchObject({ phase: 'missing', fraction: 0 });

    asked = [];
    office = officeApp();
    expect(await office.setUp()).toMatchObject({ phase: 'ready' });
    expect(asked[0]?.range).toBe('bytes=400-');
  });

  it('can be stopped while it is still looked for', async () => {
    const office = officeApp({ installed: () => [fakeProgram(join(dir, 'soffice'), '7.0')] });
    const settingUp = office.setUp();
    await Promise.all([
      office.stopSetup(),
      expect(settingUp).rejects.toMatchObject({ notice: { code: 'setup_install_stopped' } }),
    ]);
    expect(asked).toEqual([]);
  });

  it('is not there when what was unpacked does not run', async () => {
    const office = officeApp({
      unpackImpl: async (_path, folder) => writeFileSync(join(folder, 'half'), ''),
    });
    await expect(office.setUp()).rejects.toMatchObject({
      notice: { code: 'office_setup_failed' },
    });
    expect(await office.state()).toMatchObject({ phase: 'missing' });
    // The download is good, and is kept for the next try.
    expect(readdirSync(join(dir, 'libreoffice'))).toEqual(['LibreOffice_26.8.4.tar.gz']);
  });

  it('uses the one on the computer when it is recent enough to open what others wrote', async () => {
    const recent = fakeProgram(join(dir, 'recent', 'soffice'), '26.8.3.2');
    const old = fakeProgram(join(dir, 'old', 'soffice'), '26.2.7.3');
    const gone = join(dir, 'gone', 'soffice');
    expect(await officeApp({ installed: () => [gone, old] }).state()).toMatchObject({
      phase: 'missing',
    });
    const office = officeApp({ installed: () => [old, recent] });
    expect(await office.setUp()).toMatchObject({ phase: 'ready', isOwn: false });
    expect(await office.program()).toBe(recent);
    expect(asked).toEqual([]);
  });

  it('knows a file for every system Fairuz runs on', () => {
    for (const platform of ['linux', 'darwin', 'win32']) {
      for (const arch of ['x64', 'arm64']) {
        const known = releaseFile(platform, arch);
        expect(known?.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(releaseAddresses(known!).join(' ')).not.toContain('{v}');
      }
    }
    expect(releaseFile('freebsd', 'x64')).toBeNull();
  });

  it.runIf(process.platform === 'linux')('unpacks the packages for Linux', async () => {
    const tar = (into: string, from: string, name: string) =>
      expect(spawnSync('tar', ['-czf', into, '-C', from, name]).status).toBe(0);
    const [tree, packages] = [join(dir, 'tree'), join(dir, 'LibreOffice_26.8.4.1_deb', 'DEBS')];
    fakeProgram(join(tree, 'opt', 'libreoffice26.8', 'program', 'soffice'));
    mkdirSync(packages, { recursive: true });
    tar(join(dir, 'data.tar.gz'), tree, './opt');
    const part = (name: string, bytes: Buffer) => [
      Buffer.from(`${name.padEnd(48)}${String(bytes.length).padEnd(10)}\`\n`),
      bytes,
      Buffer.alloc(bytes.length % 2, '\n'),
    ];
    writeFileSync(
      join(packages, 'libreoffice.deb'),
      Buffer.concat([
        Buffer.from('!<arch>\n'),
        ...part('debian-binary', Buffer.from('2.0')),
        ...part('data.tar.gz', readFileSync(join(dir, 'data.tar.gz'))),
      ]),
    );
    tar(join(dir, 'release.tar.gz'), dir, 'LibreOffice_26.8.4.1_deb');

    const folder = join(dir, 'unpacked');
    mkdirSync(folder);
    await unpack(join(dir, 'release.tar.gz'), folder, new AbortController().signal);
    expect(readdirSync(folder)).toEqual(['program']);
    expect(existsSync(programIn(folder))).toBe(true);
  });
});

/** A PowerPoint file; the slides are in the order of `notes`, each the paragraphs said about it. */
function pptx(notes: Array<string[] | null>): Buffer {
  const relations = (list: string[]) => `<Relationships xmlns="x">${list.join('')}</Relationships>`;
  const relation = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="http://a.example/${type}" Target="${target}"/>`;
  // Saved in another order than they are shown in.
  const fileOf = (i: number) => notes.length - i;
  const files: Record<string, string> = {
    'ppt/presentation.xml': `<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst>${notes
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i}"/>`)
      .join('')}</p:sldIdLst><p:sldSz cx="7620000" cy="10160000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': relations(
      notes.map((_, i) => relation(`rId${i}`, 'slide', `slides/slide${fileOf(i)}.xml`)),
    ),
  };
  for (const [i, paragraphs] of notes.entries()) {
    const n = fileOf(i);
    files[`ppt/slides/slide${n}.xml`] = '<p:sld xmlns:p="p"/>';
    if (!paragraphs) continue;
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = relations([
      relation('rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'),
      relation('rId2', 'notesSlide', `../notesSlides/notesSlide${n}.xml`),
    ]);
    const shape = (type: string, text: string[]) =>
      `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${text
        .map((line) => `<a:p>${line}</a:p>`)
        .join('')}</p:txBody></p:sp>`;
    files[`ppt/notesSlides/notesSlide${n}.xml`] =
      `<p:notes xmlns:p="p" xmlns:a="a">${shape('sldNum', [`<a:fld><a:t>${i + 1}</a:t></a:fld>`])}${shape('body', paragraphs)}</p:notes>`;
  }
  return Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)]))),
  );
}

const run = (text: string) => `<a:r><a:rPr/><a:t>${text}</a:t></a:r>`;

describe('what the speaker wrote', () => {
  it('is read slide by slide, in the order they are shown', () => {
    const notes = readSpeakerNotes(
      pptx([
        [run('Say ') + run('hello &amp; wait'), '', `${run('one')}<a:br/>${run('two')}`],
        null,
        [''],
        [run('مرحبا')],
      ]),
    );
    expect(notes).toEqual({
      slideCount: 4,
      slideWidth: 600,
      notes: new Map([
        [0, ['Say hello & wait', 'one\ntwo']],
        [3, ['مرحبا']],
      ]),
    });
    const source = printableNotes(notes);
    expect(source.html).toContain('<section id="from-0"><p>Say hello &amp; wait</p>');
    expect(source.html).toContain('<div id="to-3"></div>');
  });
});

describe('adding files that LibreOffice opens', () => {
  let db: FairuzDatabase;
  let projectId: string;
  const made = () => join(dir, 'made');
  const conversions = () =>
    readFileSync(join(made(), 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { to: string; file: string; settings: string });

  const setUp = (printer?: PagePrinter, installed = [fakeProgram(join(dir, 'app', 'soffice'))]) => {
    const paths = resolveStoragePaths({
      dataDir: join(dir, 'data'),
      dbPath: join(dir, 'data', 'm.sqlite'),
      allowTmpForTests: true,
    });
    db = new FairuzDatabase(paths.dbPath);
    projectId = db.createProject({ name: 'Biology' }).id;
    const office = new OfficeApp({ dir: paths.officeDir, installed: () => installed });
    const library = new LibraryService(db, paths, new PdfiumService(), { printer }, office);
    const add = async (fileName: string, bytes: Uint8Array) =>
      library.importResource({
        projectId,
        uploadId: await uploadOf(library, bytes),
        fileName,
      });
    return { paths, library, add };
  };

  beforeEach(() => mkdirSync(made()));
  afterEach(() => db.close());

  it('makes a workbook of an older table, and reads that', async () => {
    const sheet = { name: 'Marks', rows: row(1, ['Name', 'Mark']) + row(2, ['Zoé', 14.5]) };
    writeFileSync(join(made(), 'out.xlsx'), workbook([sheet]));
    const { add, library } = setUp();
    const old = Buffer.from('an old workbook');
    const resource = await add('Marks.XLS', old);
    expect(resource).toMatchObject({ kind: 'table', title: 'Marks', pageCount: 1 });
    expect(readFileSync(resource.filePath)).toEqual(old);
    expect(conversions().map(({ to }) => to)).toEqual(['xlsx']);
    expect(await library.sheetsOf(resource)).toMatchObject([
      { title: 'Marks', csv: 'Name,Mark\nZoé,14.5\n' },
    ]);
    // Those that Fairuz reads itself never get there.
    await add('Marks.xlsx', workbook([sheet]));
    expect(conversions()).toHaveLength(1);
  });

  it('puts what the speaker wrote under its slide', async () => {
    writeFileSync(join(made(), 'out.pdf'), textPdf([['First'], ['Second'], ['Third']]));
    const { add, library, paths } = setUp(async ({ folder, sources }) => {
      expect(sources).toEqual(['notes.html']);
      // The first take a hundred points, the others a page and fifty.
      const places: Record<string, [number, number]> = {
        'from-0': [1, 800],
        'to-0': [1, 700],
        'from-2': [2, 800],
        'to-2': [3, 750],
      };
      writeFileSync(join(folder, '0.pdf'), linkedPdf(3, [], places));
    });
    const deck = pptx([[run('Hello')], null, [run('Much')]]);
    const resource = await add('Cells.PPTX', deck);

    expect(resource).toMatchObject({
      kind: 'slides',
      title: 'Cells',
      pageCount: 3,
      captureProfile: 'vision_first',
    });
    const pdf = readFileSync(resource.filePath, 'latin1');
    const boxes = [...pdf.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map(([, box]) =>
      box!.trim().split(/\s+/).map(Number),
    );
    expect(boxes).toEqual([
      [0, -100, 600, 800],
      [0, 0, 600, 800],
      [0, -850, 600, 800],
    ]);
    // Written 700 points up a slide of 800, and found there on a page that is now 900 tall.
    const [found] = await library.findSearchMatches(resource.id, 1, 'First');
    if (found?.in !== 'page') throw new Error('Not on a page');
    const { bbox } = found;
    expect(bbox.y + bbox.height).toBeCloseTo(100 / 900, 1);
    expect(
      await new PdfiumService().extractBoundedText(readFileSync(resource.filePath), 1, bbox),
    ).toBe('First');

    const [conversion] = conversions();
    expect(conversion).toMatchObject({ to: 'pdf', file: expect.stringMatching(/file\.pptx$/) });
    expect(conversion?.settings).toContain('"DisableMacrosExecution"');
    expect(readdirSync(paths.printingDir)).toEqual([]);
    expect(readdirSync(paths.originalsDir)).toEqual([
      expect.stringMatching(/^[0-9a-f]{64}\.pptx$/),
    ]);
  });

  it('leaves the notes out when the slides are not as many as the pages', async () => {
    writeFileSync(join(made(), 'out.pdf'), textPdf([['First']]));
    const { add } = setUp(async ({ folder }) =>
      writeFileSync(join(folder, '0.pdf'), linkedPdf(1, [], {})),
    );
    expect(await add('a.pptx', pptx([[run('Hello')], null]))).toMatchObject({ pageCount: 1 });
  });

  it('reads the notes of older slides through the format of today', async () => {
    writeFileSync(join(made(), 'out.pdf'), textPdf([['First']]));
    writeFileSync(join(made(), 'out.pptx'), pptx([null]));
    const { add } = setUp();
    expect(await add('Old.ppt', Buffer.from('slides'))).toMatchObject({ kind: 'slides' });
    expect(conversions().map(({ to }) => to)).toEqual(['pdf', 'pptx']);
  });

  it('reads the notes of older slides that were given the new ending', async () => {
    writeFileSync(join(made(), 'out.pdf'), textPdf([['First']]));
    writeFileSync(join(made(), 'out.pptx'), pptx([null]));
    const { add } = setUp();
    const old = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]);
    expect(await add('Renamed.pptx', old)).toMatchObject({ kind: 'slides', pageCount: 1 });
    expect(conversions().map(({ to }) => to)).toEqual(['pdf', 'pptx']);
  });

  it('adds the slides without the notes when those cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    writeFileSync(join(made(), 'out.pdf'), textPdf([['First']]));
    const { add } = setUp();
    for (const bytes of ['PK, but not a zip', 'nothing makes notes of this']) {
      expect(await add('Slides.pptx', Buffer.from(bytes))).toMatchObject({ pageCount: 1 });
    }
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('takes a Word file as the pages it has', async () => {
    const lines = Array.from({ length: 12 }, () => 'A line with a good many words in it.');
    writeFileSync(join(made(), 'out.pdf'), textPdf([lines, lines]));
    const { add, library } = setUp();
    const added = await add('Homework.docx', Buffer.from('words'));
    expect(added).toMatchObject({
      kind: 'word',
      title: 'Homework',
      pageCount: 2,
      captureProfile: 'text_first',
    });
    expect(conversions().map(({ to }) => to)).toEqual(['pdf']);
    // It is found again by itself, not only by the PDF that was made of it.
    writeFileSync(join(dir, 'same.docx'), 'words');
    expect(await library.sameAs(join(dir, 'same.docx'))).toMatchObject({
      resources: [{ id: added.id }],
    });
  });

  it('says why a file cannot be added', async () => {
    const { add, paths } = setUp();
    const locked = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0]),
      Buffer.from('EncryptedPackage', 'utf16le'),
    ]);
    await expect(add('a.docx', locked)).rejects.toMatchObject({ notice: { code: 'file_locked' } });
    const odp = zipSync({ 'META-INF/manifest.xml': strToU8('<manifest:encryption-data/>') });
    await expect(add('a.odp', odp)).rejects.toMatchObject({ notice: { code: 'file_locked' } });
    // LibreOffice ends well and makes nothing.
    await expect(add('a.docx', Buffer.from('?'))).rejects.toMatchObject({
      notice: { code: 'file_unreadable' },
    });
    expect(db.listResources(projectId)).toEqual([]);
    expect(readdirSync(paths.printingDir)).toEqual([]);
  });

  it('says that no pages came of it when LibreOffice crashes, not what it printed', async () => {
    writeFileSync(join(made(), 'crash'), '');
    const { add, paths } = setUp();
    await expect(add('a.docx', Buffer.from('words'))).rejects.toMatchObject({
      message: expect.stringContaining('ended with 77'),
      notice: { code: 'pages_not_made', params: {} },
    });
    expect(readdirSync(paths.printingDir)).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('stops LibreOffice when Fairuz closes', async () => {
    writeFileSync(join(made(), 'slow'), '');
    const { add, library, paths } = setUp();
    const running = join(made(), 'running');
    const adding = [add('a.pptx', Buffer.from('slides')), add('b.docx', Buffer.from('words'))].map(
      (added) => added.then(() => 'added').catch((err: { notice: object }) => err.notice),
    );
    await vi.waitFor(() => expect(readFileSync(running, 'utf8')).not.toBe(''), 5000);
    const pid = Number(readFileSync(running, 'utf8'));
    await library.close();
    expect(() => process.kill(pid, 0)).toThrow('ESRCH');
    expect(await Promise.all(adding)).toEqual([
      expect.objectContaining({ code: 'pages_not_made' }),
      expect.objectContaining({ code: 'pages_not_made' }),
    ]);
    expect(conversions()).toHaveLength(1);
    expect(readdirSync(paths.printingDir)).toEqual([]);
  });

  it('needs LibreOffice', async () => {
    const { add } = setUp(undefined, []);
    await expect(add('a.docx', Buffer.from('words'))).rejects.toMatchObject({
      notice: { code: 'office_missing' },
    });
  });
});
