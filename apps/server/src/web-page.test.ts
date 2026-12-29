import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebPageProblem, WebPageRequest, WebPageResult } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import type { SourceDocument } from './documents/source-document.ts';
import { readWebPage } from './documents/web-page.ts';
import { desktopWebPageOpener, plainAddress, type WebPageOpener } from './documents/web-pages.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import type { ParentChannel } from './shell-channel.ts';
import { linkedPdf } from './test-pdf.ts';

const ADDRESS = 'https://a.example/cells';
const WORDS = 'A cell is the smallest unit of a living thing, and has a membrane around it. ';
const paragraph = (start: string, times = 5) => `<p>${start} ${WORDS.repeat(times)}</p>`;
const article = [1, 2, 3, 4, 5].map((n) => paragraph(`Paragraph ${n}.`)).join('');

function read(
  body: string,
  { title = 'Cells | Biology', head = '', attributes = 'lang="en"', pictures = {} } = {},
) {
  const result = readWebPage(
    {
      address: ADDRESS,
      title,
      html: `<!doctype html><html ${attributes}><head><title>${title}</title>${head}</head><body>${body}</body></html>`,
      pictures: new Map(
        Object.keys(pictures).map((from) => [from, { bytes: Buffer.from('x'), type: 'image/png' }]),
      ),
      savedAt: new Date(2026, 11, 22, 12),
    },
    ADDRESS,
  );
  return { ...result, html: htmlOf(result.document) };
}

const htmlOf = ({ sources }: SourceDocument): string =>
  sources[0]!.html.replace(/^[\s\S]*<body>/, '');

describe('reading a web page', () => {
  it('keeps the text and leaves out what surrounds it', () => {
    const { title, html } = read(`
      <header><a href="https://a.example/">SITENAME</a></header>
      <nav><a href="https://a.example/x">MENU</a></nav>
      <main><h1>Cells</h1><p>SHORTINTRO</p>${article}
        <h2>References</h2><ul><li>FIRSTREFERENCE, 1665.</li></ul>
        <div class="related"><ul><li><a href="https://a.example/1">RELATED one</a></li><li><a href="https://a.example/2">two</a></li><li><a href="https://a.example/3">three</a></li></ul></div>
        <span class="noprint">ONLYONSCREEN</span></main>
      <footer>COPYRIGHT</footer>`);
    expect(title).toBe('Cells');
    for (const kept of ['SHORTINTRO', 'Paragraph 1.', 'Paragraph 5.', 'FIRSTREFERENCE']) {
      expect(html).toContain(kept);
    }
    for (const left of ['SITENAME', 'MENU', 'RELATED', 'ONLYONSCREEN', 'COPYRIGHT']) {
      expect(html).not.toContain(left);
    }
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it('keeps a page that is all in a form, or hidden behind a question about cookies', () => {
    expect(read(`<form><div>${article}</div></form>`).html).toContain('Paragraph 5.');
    expect(read(`<div aria-hidden="true">${article}</div>`).html).toContain('Paragraph 5.');
  });

  it('says where it comes from, who wrote it and when, in the language of the page', () => {
    const { html } = read(article, {
      title: 'Cellules',
      attributes: 'lang="fr"',
      head: '<meta name="author" content="Ada L."><meta property="article:published_time" content="2024-03-05T12:00:00">',
    });
    expect(html).toContain('<h1 id="fairuz-title">Cellules</h1>');
    expect(html).toContain('Ada L. · 5 mars 2024');
    expect(html).toContain('<a href="https://a.example/cells">a.example/cells</a>');
    expect(html).toContain('22 décembre 2026');
  });

  it.each(['2024-03-05', '2024-03-05T00:00:00Z', '2024-03-05T00:00:00.000+00:00'])(
    'says the day that the page gives, wherever it is read: %s',
    (day) => {
      const zone = process.env.TZ;
      try {
        for (const where of ['America/New_York', 'Pacific/Auckland']) {
          process.env.TZ = where;
          const { html } = read(article, {
            head: `<meta property="article:published_time" content="${day}">`,
          });
          expect(html, where).toContain('March 5, 2024');
        }
      } finally {
        if (zone === undefined) delete process.env.TZ;
        else process.env.TZ = zone;
      }
    },
  );

  it('takes a heading for the title only when it is all of it', () => {
    expect(read(`<h2>Cells</h2>${article}`).title).toBe('Cells');
    const { title, document } = read(`<h2>Introduction</h2>${article}`, {
      title: 'Introduction to cells',
    });
    expect(title).toBe('Introduction to cells');
    expect(document.outline.map((entry) => entry.title)).toEqual([
      'Introduction to cells',
      'Introduction',
    ]);
  });

  it('makes contents of its headings, and keeps links within the page', () => {
    const { document, html } = read(`<main><h1>Cells</h1>${article}
      <p><a href="${ADDRESS}#membrane">below</a> <a href="${ADDRESS}#gone">nowhere</a> <a href="https://b.example/">elsewhere</a> <a href="javascript:alert(1)">trick</a></p>
      <h2>Parts</h2>${article}<h3 id="membrane">Membrane</h3>${article}</main>`);
    expect(document.outline.map(({ title, level }) => [title, level])).toEqual([
      ['Cells', 1],
      ['Parts', 2],
      ['Membrane', 3],
    ]);
    expect(html).toContain('href="https://place.invalid/0#membrane"');
    expect(html).toContain('href="https://b.example/"');
    expect(html).not.toContain('javascript:');
  });

  it('draws formulas again, from LaTeX or from MathML', () => {
    const { html } = read(`<main><h1>Limits</h1>${article}
      <p>One <span data-fairuz-formula="inline:\\frac{1}{2}"></span>, two
      <span data-fairuz-formula="mathml:&lt;math&gt;&lt;mi&gt;y&lt;/mi&gt;&lt;/math&gt;"></span>, three
      <math display="block"><semantics><mi>z</mi><annotation encoding="application/x-tex">SOURCE</annotation></semantics></math></p></main>`);
    expect(html.match(/<math/g)).toHaveLength(3);
    expect(html).toContain('<mfrac><mn>1</mn><mn>2</mn></mfrac>');
    expect(html).toContain('<mi>y</mi>');
    expect(html).toContain('<mi>z</mi>');
    expect(html).not.toContain('SOURCE');
    expect(html).not.toContain('data-fairuz-formula');
  });

  it('shows the pictures that came, and says what the others are', () => {
    const { document, html } = read(
      `${article}<figure><img src="https://a.example/cell.png" alt="A cell" width="300" height="200"></figure><img src="https://a.example/lost.png" alt="LOSTPICTURE">${article}`,
      { pictures: { 'https://a.example/cell.png': true } },
    );
    expect([...document.assets.keys()]).toEqual(['pictures/0']);
    expect(html).toContain('<img src="/pictures/0" alt="A cell" width="300">');
    expect(html).toContain('LOSTPICTURE');
    expect(html).not.toContain('lost.png');
  });

  it('draws lines in a table of facts, and none in one that only puts things side by side', () => {
    const row = (cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;
    const { html } = read(
      `${article}<table>${row(['a', 'b'])}${row(['c', 'd'])}</table><table>${row(['', 'x = 1', '(1)'])}</table>${article}`,
    );
    expect(html.match(/<table[^>]*>/g)).toEqual(['<table>', '<table class="plain">']);
  });

  it('reads from the right in Arabic, whatever the page says of itself', () => {
    const { document } = read(paragraph('الخلية', 30), { attributes: 'lang="ar"' });
    expect(document.sources[0]!.html).toContain('<html lang="ar" dir="rtl">');
  });

  it('keeps the letters and signs that stand before the items of a list', () => {
    const { html } = read(
      `${article}<ol><li data-fairuz-marker="lower-alpha">First</li><li value="7" data-fairuz-marker="lower-alpha">Seventh</li><li>Plain</li></ol><ul><li data-fairuz-marker="none">Bare</li><li data-fairuz-marker='"– "'>Dash</li><li data-fairuz-marker="x; color: red">Odd</li></ul>${article}`,
    );
    expect(html.match(/<li[^>]*>/g)).toEqual([
      '<li style="list-style-type: lower-alpha">',
      '<li value="7" style="list-style-type: lower-alpha">',
      '<li>',
      '<li style="list-style-type: none">',
      '<li style="list-style-type: &quot;– &quot;">',
      '<li>',
    ]);
  });

  it('refuses a page without words or pictures', () => {
    const empty = expect.objectContaining({
      notice: expect.objectContaining({ code: 'page_empty' }),
    });
    const logo = '<img src="data:image/svg+xml,%3Csvg/%3E" width="120" height="60">';
    expect(() => read(`<main>${logo}<p>Enable JavaScript.</p></main>`)).toThrow(empty);
  });

  it('takes a page that is little more than a diagram it draws itself', () => {
    const diagram =
      '<img src="data:image/svg+xml,%3Csvg/%3E" alt="Cycle" width="640" height="480">';
    const { html } = read(`<main><h1>The cycle</h1>${diagram}<p>Four steps.</p></main>`);
    expect(html).toContain('<img src="data:image/svg+xml,%3Csvg/%3E" alt="Cycle" width="640">');
  });
});

describe('adding a link', () => {
  let dir: string;
  let db: FairuzDatabase;
  let projectId: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fairuz-web-'));
  });
  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const setUp = (opener?: WebPageOpener) => {
    const paths = resolveStoragePaths({
      dataDir: dir,
      dbPath: join(dir, 'm.sqlite'),
      allowTmpForTests: true,
    });
    db = new FairuzDatabase(paths.dbPath);
    projectId = db.createProject({ name: 'Biology' }).id;
    const library = new LibraryService(db, paths, new PdfiumService(), {}, undefined, opener);
    return { paths, library };
  };
  /** A site that has this file, or this page. */
  const site =
    (result: WebPageResult, content: string | Uint8Array): WebPageOpener =>
    async ({ folder }) => {
      const name = result.kind === 'page' ? result.html : result.kind === 'file' ? result.name : '';
      if (name) writeFileSync(join(folder, name), content);
      return result;
    };

  it('makes a document of a page, with its title and where it was', async () => {
    const { library, paths } = setUp(
      site(
        {
          kind: 'page',
          address: `${ADDRESS}?utm_source=mail&v=2#part`,
          title: 'Cells | Biology',
          html: 'page.html',
          pictures: {},
        },
        `<html lang="en"><body><main><h1>Cells</h1>${article}</main></body></html>`,
      ),
    );
    const added = await library.importWebPage({ projectId, address: ADDRESS });
    expect(added).toMatchObject({
      kind: 'web',
      title: 'Cells',
      webAddress: `${ADDRESS}?v=2`,
    });
    expect(db.getResource(added.id)?.webAddress).toBe(`${ADDRESS}?v=2`);
    expect(added.filePath).toMatch(/\.webpage\.zip$/);
    expect(await library.pageTexts(added.id)(1)).toMatch(/^# Cells\n\n/);
    expect(existsSync(paths.printingDir)).toBe(true);
    expect(readdirSync(paths.printingDir)).toEqual([]);
    expect(readdirSync(paths.pdfsDir)).toEqual([]);

    const named = await library.importWebPage({ projectId, address: ADDRESS, title: 'Week 1' });
    expect(named.title).toBe('Week 1');
  });

  it('adds the file that a link leads to, by its name or its type', async () => {
    const file = (fileName: string, type: string): WebPageResult => ({
      kind: 'file',
      address: `https://a.example/${fileName}`,
      name: 'file',
      fileName,
      type,
    });
    let found = site(file('', ''), '');
    const { library } = setUp((job) => found(job));
    const add = (...of: Parameters<typeof site>) => {
      found = site(...of);
      return library.importWebPage({ projectId, address: 'https://a.example/f' });
    };
    const pdf = linkedPdf(3, [], {});
    expect(await add(file('Week 1.pdf', 'application/octet-stream'), pdf)).toMatchObject({
      kind: 'pdf',
      title: 'Week 1',
      pageCount: 3,
      webAddress: 'https://a.example/Week%201.pdf',
    });
    expect(await add(file('1706.03762', 'application/pdf'), pdf)).toMatchObject({
      kind: 'pdf',
      title: '1706.03762',
    });
    expect(await add(file('notes.md', 'text/plain'), '# Cells')).toMatchObject({
      kind: 'markdown',
    });
    await expect(add(file('data.zip', 'application/zip'), 'PK')).rejects.toMatchObject({
      notice: { code: 'link_unsupported' },
    });
  });

  it('says why there is no page, and leaves nothing behind', async () => {
    let problem: WebPageProblem = 'missing';
    const { library, paths } = setUp(async () => ({ kind: 'failed', problem, reason: 'No' }));
    for (problem of ['unreachable', 'refused', 'missing'] as const) {
      const adding = library.importWebPage({ projectId, address: ADDRESS });
      await expect(adding).rejects.toMatchObject({ notice: { code: `page_${problem}` } });
    }
    expect(db.listResources(projectId)).toEqual([]);
    expect(readdirSync(paths.printingDir)).toEqual([]);
  });

  it('needs the desktop app', async () => {
    expect(desktopWebPageOpener({ on: () => {} } as ParentChannel<WebPageRequest>)).toBeUndefined();
    const { library } = setUp();
    await expect(library.importWebPage({ projectId, address: ADDRESS })).rejects.toMatchObject({
      notice: { code: 'page_unreachable' },
    });
  });
});

it('keeps an address without what followed the visitor there', () => {
  expect(plainAddress('https://a.example/b?id=1&utm_source=x&fbclid=y#top')).toBe(
    'https://a.example/b?id=1',
  );
  expect(plainAddress('https://a.example/#/lesson/2')).toBe('https://a.example/#/lesson/2');
});
