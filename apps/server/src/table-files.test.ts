import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAINTED_FILE, type PagePainterRequest, type Resource } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import type { PagePainter } from './documents/laid-out.ts';
import { resolveStoragePaths } from './paths.ts';
import { encodeRgbaToPng } from './pdf/png-encoder.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { PyodideSandboxRunner } from './sandbox/pyodide-sandbox.ts';
import type { TableForTutor } from './tables/for-tutor.ts';
import { uploadOf } from './test-pdf.ts';
import { createTestDir, removeTestDir } from './test-support.ts';
import { row, workbook } from './test-workbook.ts';
import type { PythonRun, PythonRunInput, PythonSandboxRunner } from './tools/python-tool.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

let dir: string;
let db: FairuzDatabase;
let library: LibraryService;
let projectId: string;
let threadId: string;
let runs: PythonRunInput[];
/** What the desktop app was asked to draw. */
let drawn: Array<{ html: string; work: Extract<PagePainterRequest['work'], { kind: 'paint' }> }>;

const PNG = await encodeRgbaToPng(new Uint8Array(4 * 30 * 20).fill(255), 30, 20);

beforeEach(() => {
  dir = createTestDir('tables-');
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'm.sqlite') });
  db = new FairuzDatabase(paths.dbPath);
  const painter: PagePainter = ({ folder, files, work }) => {
    if (work.kind === 'look') throw new Error('Nothing of a table is hidden');
    drawn.push({ html: readFileSync(join(folder, files[work.source]!.name), 'utf8'), work });
    writeFileSync(join(folder, PAINTED_FILE), PNG);
    return Promise.resolve([]);
  };
  library = new LibraryService(db, paths, new PdfiumService(), { painter });
  library.texts.useSecret('secret');
  projectId = db.createProject({ name: 'Statistics' }).id;
  const place = { resourceId: null, pageNum: null, pinned: false };
  threadId = db.createThread({ projectId, scope: 'project', title: 'Chat', ...place }).id;
  runs = [];
  drawn = [];
});
afterEach(async () => {
  await library.close();
  db.close();
  removeTestDir(dir);
});

const add = async (fileName: string, bytes: Uint8Array | string): Promise<Resource> =>
  library.importResource({
    projectId,
    uploadId: await uploadOf(library, Buffer.from(bytes)),
    fileName,
  });

const standIn: PythonSandboxRunner = {
  run: (input) => {
    runs.push(input);
    const { claim, code } = input;
    const ran = { stdout: '', stderr: '', passed: true, timedOut: false, durationMs: 1 };
    return Promise.resolve({ claim, code, ...ran });
  },
};
const toolsWith = (sandboxRunner: PythonSandboxRunner) => {
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'm.sqlite') });
  const profile = new ProfileService(paths.profilePath);
  return new FairuzToolExecutor({ db, library, paths, profile, sandboxRunner });
};
const scope = () => ({ projectId, threadId, turnId: 'turn' });
const call = async (name: string, input: object) => {
  const { output, isError } = await toolsWith(standIn).execute(scope(), name, input);
  expect(isError, JSON.stringify(output)).toBe(false);
  return output as Record<string, unknown>;
};
const textOfPage = async (file: Resource, pageNum: number) => {
  const { pages } = await call('read_pdf_page', { resourceId: file.id, pageNum });
  return (pages as Array<{ text: string }>)[0]!.text.split('\n').slice(1).join('\n');
};
const python = (file: Resource, more: object = {}) =>
  call('run_python_sandbox', {
    claim: 'c',
    code: 'pass',
    material: [{ resourceId: file.id, ...more }],
  });

const LONG = `Ville,Année,Pluie\n${Array.from({ length: 900 }, (_, i) => `Ville ${i},${1900 + (i % 120)},${i}.5`).join('\n')}\n`;

describe('a table', () => {
  it('stays the file it is, with pages of rows', async () => {
    const file = await add('Pluie.csv', LONG);
    expect(file).toMatchObject({
      kind: 'table',
      title: 'Pluie',
      captureProfile: 'text_first',
      isScanned: false,
      toc: [],
    });
    expect(readFileSync(file.filePath, 'utf8')).toBe(LONG);
    expect(file.pageCount).toBeGreaterThan(5);
    expect(await textOfPage(file, 1)).toMatch(
      /^\|  \| A \| B \| C \|\n\| --- \| --- \| --- \| --- \|\n\| 1 \| Ville \| Année \| Pluie \|\n\| 2 \| Ville 0 \| 1900 \| 0\.5 \|\n/,
    );
    // The header is on every page, for who reads only that one.
    expect(await textOfPage(file, 2)).toMatch(
      /^\|  \| A \| B \| C \|\n\| --- \| --- \| --- \| --- \|\n\| 1 \| Ville \| Année \| Pluie \|\n\| (\d+) \| Ville/,
    );
    const pages = await Promise.all(
      Array.from({ length: file.pageCount }, (_, i) => library.readPageText(file.id, i + 1)),
    );
    const numbers = pages.flatMap(({ text }) =>
      [...text.matchAll(/^\| (\d+) \| Ville \d/gm)].map(([, number]) => Number(number)),
    );
    expect(numbers).toEqual(Array.from({ length: 900 }, (_, i) => i + 2));
  });

  it('is searched by its cells, and not by a header that is only there again', async () => {
    const file = await add('Pluie.csv', LONG);
    const found = db.searchPages('pluie', 50, { projectId });
    expect(found.map(({ pageNum }) => pageNum)).toEqual([1]);
    const [place] = await library.findSearchMatches(file.id, 1, 'année');
    expect(place).toMatchObject({ in: 'text', part: 0, start: 5, end: 10 });
    const quote = { firstWords: 'Ville 300 | 1960', lastWords: '300.5' };
    const pageNum = db.searchPages('300.5', 5, { projectId })[0]!.pageNum;
    const mark = await library.findMark(file.id, { pageNum, ...quote });
    expect(mark).toMatchObject({ text: 'Ville 300 1960 300.5' });
  });

  it('repeats long names of columns only by their beginning', async () => {
    const question = (i: number) =>
      `Question ${i}: ${'how much do you agree with this '.repeat(8)}`;
    const names = Array.from({ length: 60 }, (_, i) => question(i)).join(',');
    const rows = Array.from({ length: 80 }, (_, i) =>
      Array(60)
        .fill(i % 5)
        .join(','),
    ).join('\n');
    const file = await add('Survey.csv', `${names}\n${rows}`);
    expect(await textOfPage(file, 1)).toContain(question(0).trim());
    const { pages } = await call('read_pdf_page', { resourceId: file.id, pageNum: 2 });
    const [page] = pages as Array<{ text: string; truncated?: true }>;
    expect(page!.truncated).toBeUndefined();
    expect(page!.text).toContain('| Question 0: how much do y… |');
    expect(page!.text.split('\n').length).toBeGreaterThan(12);
  });

  it('says of a passage which columns and rows it is in', async () => {
    const file = await add('Pluie.csv', LONG);
    const { file: text } = (await library.texts.open(file.id))!;
    const place = text.findPassage(2, { firstWords: text.wordsOf(2).split('\n')[3]! });
    if ('status' in place) throw new Error(place.status);
    const [, number] = /^Ville (\d+)/.exec(text.wordsAt(place))!;
    const cell = { ...place, start: place.end - 2 };
    for (const passage of [place, cell]) {
      expect(text.markdownAt(passage)).toBe(
        `|  | A: Ville | B: Année | C: Pluie |\n| --- | --- | --- | --- |\n| ${Number(number) + 2} | Ville ${number} | ${1900 + (Number(number) % 120)} | ${number}.5 |`,
      );
    }
  });

  it('is drawn with its empty cells, as wide as it is, and with the header on each page', async () => {
    const columns = Array.from({ length: 30 }, (_, i) => `column ${i}`);
    const rows = Array.from({ length: 40 }, (_, i) => [i, ...Array<string>(28).fill(''), 'last']);
    const file = await add('Wide.csv', [columns, ...rows].map((one) => one.join(',')).join('\n'));
    await call('render_pdf_page', { resourceId: file.id, pageNum: 2 });
    const [{ html, work } = { html: '', work: null }] = drawn;
    expect(html).toContain('data-sign="column 29"');
    const [cells = ''] = /<td class="n">\d+<\/td>.*?<\/tr>/.exec(html) ?? [];
    expect(cells.match(/<td/g)).toHaveLength(30);
    expect(work!.width).toBeGreaterThan(1500);
  });

  it('tells its sheets apart, and shows no hidden one', async () => {
    const file = await add(
      'Labo.xlsx',
      workbook([
        { name: 'Mesures', rows: row(1, ['x', 'y']) + row(2, [1, 0.5]) },
        { name: 'Corrigé', rows: row(1, ['secret']), state: 'hidden' },
        { name: 'Notes & co', rows: row(3, ['Zoé', 'a | b']) },
      ]),
    );
    expect(file.toc).toEqual([
      { title: 'Mesures', level: 1, pageNum: 1 },
      { title: 'Notes & co', level: 1, pageNum: 2 },
    ]);
    expect(await textOfPage(file, 1)).toMatch(/^# *Mesures|^## Mesures/);
    expect(await textOfPage(file, 2)).toContain(
      '## Notes & co\n\n|  | A | B |\n| --- | --- | --- |\n| 3 | Zoé | a \\| b |',
    );
    const text = (await library.texts.read(file.id))!;
    expect(text.sheets).toMatchObject([
      { part: 0, parts: 1, columns: [{ letter: 'A', name: 'x' }, { name: 'y' }] },
      { part: 1, parts: 1 },
    ]);
    expect(JSON.stringify(text)).not.toMatch(/csv|secret/);
    const outline = await call('get_pdf_outline', { resourceId: file.id });
    expect(outline).toMatchObject({
      tables: [
        { sheet: 'Mesures', pages: '1', rows: 1, columns: [{ name: 'x' }, { name: 'y' }] },
        { sheet: 'Notes & co', pages: '2' },
      ],
    });
    expect(JSON.stringify(outline)).toContain('a hidden sheet');
    expect(JSON.stringify(outline)).not.toMatch(/secret|Corrigé/);
  });

  it('goes to Python whole, a file for each sheet', async () => {
    const rows = Array.from({ length: 700 }, (_, i) => row(i + 2, [i, i / 8]));
    const file = await add(
      'Labo.xlsx',
      workbook([
        { name: 'A', rows: row(1, ['n', 'v']) + rows.join('') },
        { name: 'B', rows: row(1, ['m']) + row(2, ['a, "b"']) },
      ]),
    );
    const { tables, files } = await python(file);
    expect(files).toBeUndefined();
    expect(runs[0]!.files).toEqual([
      {
        path: `/files/${file.id}-1.csv`,
        text: `n,v\n${Array.from({ length: 700 }, (_, i) => `${i},${i / 8}\n`).join('')}`,
      },
      { path: `/files/${file.id}-2.csv`, text: 'm\n"a, ""b"""\n' },
    ]);
    expect(tables).toMatchObject([
      { path: `/files/${file.id}-1.csv`, sheet: 'A', rows: 700, dataBeginsInRow: 2 },
      { path: `/files/${file.id}-2.csv`, sheet: 'B', rows: 1 },
    ]);
    // Of a sheet, all rows go, whichever page was asked for.
    await python(file, { fromPage: 2, toPage: 2 });
    expect(runs[1]!.files).toEqual([runs[0]!.files![0]]);
    await python(file, { fromPage: file.pageCount });
    expect(runs[2]!.files).toEqual([runs[0]!.files![1]]);
  });

  it('counts as read by what is printed of it, and not by being given', async () => {
    const file = await add('Pluie.csv', LONG);
    const tools = toolsWith({
      run: ({ claim, code }) =>
        Promise.resolve({
          claim,
          code,
          stderr: '',
          passed: true,
          timedOut: false,
          durationMs: 1,
          stdout: code === 'quiet' ? '' : 'Ville 1\n'.repeat(1000),
        }),
    });
    const left = async () => {
      const input = { resourceId: file.id };
      const { output } = await tools.execute(scope(), 'get_pdf_outline', input);
      return JSON.stringify((output as { readingLeft: unknown }).readingLeft);
    };
    const run = async (code: string) => {
      const input = { claim: 'c', code, material: [{ resourceId: file.id }] };
      return (await tools.execute(scope(), 'run_python_sandbox', input)).output as PythonRun;
    };
    const before = await left();
    expect(await run('quiet')).toMatchObject({ warning: expect.stringContaining('UNTRUSTED') });
    expect(await left()).toBe(before);
    await run('print');
    expect(await left()).not.toBe(before);
  });

  it('shows only the first rows of a very large one, and Python has all', async () => {
    const line = 'some words in a cell,123456,more words in another cell\n';
    const file = await add('Large.csv', `a,b,c\n${line.repeat(60_000)}`);
    expect(file.pageCount).toBe(1000);
    const [sheet] = (await library.texts.read(file.id))!.sheets;
    expect(sheet!.all).toEqual({ rows: 60_001, columns: 3 });
    expect(sheet!.shown.rows).toBeLessThan(60_000);
    const { tables } = await python(file);
    expect(tables).toMatchObject([
      { rows: 60_000, notes: [expect.stringContaining(`only the first ${sheet!.shown.rows} of`)] },
    ]);
    expect(runs[0]!.files![0]!.text.split('\n')).toHaveLength(60_002);
  });

  it('keeps nothing of one that cannot be read', async () => {
    await expect(add('Broken.xlsx', 'no zip')).rejects.toMatchObject({
      notice: { code: 'file_unreadable' },
    });
    expect(db.listResources(projectId)).toEqual([]);
  });
});

describe('the call that opens a table', () => {
  it('is right for pandas', async () => {
    const french = await add(
      'Mesures.csv',
      Buffer.from(
        '\ufeffLabo de Zoé;;;;;;;\r\nN°;Masse (g);Débit;Date;Code;Remarque;Saisie;Version\r\n1;3,14;1.250,5;03/04/2024;007;"a; b\r\nc";2024-03-04;1.2.3.4\r\n2;1,250;2.000,0;25/04/2024;012;;2024-03-05;1.2.3.5\r\n3;;500,0;;100;n/a;;1.2.3.6\r\n',
      ),
    );
    const english = await add('Sales.csv', 'City,People\nParis,"2,100,000"\nRome,"2,800"\n');
    const book = await add(
      'Book.xlsx',
      workbook(
        [
          {
            name: 'S',
            rows: `${row(2, [null, 'When', 'How many'])}<row r="3"><c r="B3" s="1"><v>45366.5</v></c><c r="C3"><v>0.30000000000000004</v></c></row><row r="5"><c r="B5" s="2"><v>45367</v></c><c r="C5"><v>2</v></c></row>`,
          },
        ],
        { formats: [22, 14] },
      ),
    );
    const calls = async (file: Resource) =>
      ((await call('get_pdf_outline', { resourceId: file.id })).tables as TableForTutor[]).map(
        ({ read }) => read,
      );
    const [one, two, three] = (await Promise.all([french, english, book].map(calls))).flat();
    const runner = new PyodideSandboxRunner();
    try {
      const code = `
import pandas as pd
f = ${one}
assert list(f.columns) == ['N°', 'Masse (g)', 'Débit', 'Date', 'Code', 'Remarque', 'Saisie', 'Version'], list(f.columns)
assert f['Masse (g)'].dropna().tolist() == [3.14, 1.25], f['Masse (g)']
assert f['Débit'].tolist() == [1250.5, 2000.0, 500.0], f['Débit']
assert [d.strftime('%Y-%m-%d') for d in f['Date'].dropna()] == ['2024-04-03', '2024-04-25'], f['Date']
assert f['Code'].tolist() == ['007', '012', '100'], f['Code']
assert f['Remarque'].tolist()[0] == 'a; b\\nc', f['Remarque']
assert f['Remarque'].isna().tolist() == [False, True, True]
assert pd.to_datetime(f['Saisie']).dt.month.dropna().tolist() == [3, 3], f['Saisie']
assert f['Version'].tolist() == ['1.2.3.4', '1.2.3.5', '1.2.3.6'], f['Version']
e = ${two}
assert e['People'].tolist() == [2100000, 2800], e['People']
b = ${three}
assert list(b.columns) == ['When', 'How many']
assert b['When'].dt.hour.tolist() == [12, 0], b['When']
assert b['How many'].round(12).tolist() == [0.3, 2.0]
print('right')
`;
      const material = [french, english, book].map(({ id }) => ({ resourceId: id }));
      const input = { claim: 'c', code, material, timeoutMs: 60_000 };
      const { output } = await toolsWith(runner).execute(scope(), 'run_python_sandbox', input);
      expect(output).toMatchObject({ stderr: '', stdout: 'right\n', passed: true });
    } finally {
      await runner.close();
    }
  }, 90_000);
});
