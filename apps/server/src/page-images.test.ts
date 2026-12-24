import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { textPdf } from './test-pdf.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Counts the pages drawn, and how many PDFs were in memory for it at once. */
class CountingPdfium extends PdfiumService {
  drawn = 0;
  atOnce = 0;
  private now = 0;

  override async renderPagePng(...args: Parameters<PdfiumService['renderPagePng']>) {
    this.drawn++;
    this.now++;
    this.atOnce = Math.max(this.atOnce, this.now);
    try {
      return await super.renderPagePng(...args);
    } finally {
      this.now--;
    }
  }
}

function setup(pdfCount: number) {
  const parent = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, 'page-images-'));
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: ':memory:' });
  mkdirSync(paths.cropsDir, { recursive: true });
  const db = new FairuzDatabase(':memory:');
  const pdfium = new CountingPdfium();
  const project = db.createProject({ name: 'Books' });
  const pdfs = Array.from({ length: pdfCount }, (_, i) => {
    const filePath = join(dir, `${i}.pdf`);
    writeFileSync(filePath, textPdf([[`Book ${i}`], ['Page 2']]));
    return db.insertResource({
      projectId: project.id,
      title: `Book ${i}`,
      sha256: `sha-${i}`,
      filePath,
      captureProfile: 'text_first',
      pageCount: 2,
      toc: [],
    });
  });
  return { pdfs, pdfium, library: new LibraryService(db, paths, pdfium) };
}

describe('page images', () => {
  it('does not read the PDF again for a page drawn before', async () => {
    const { pdfs, pdfium, library } = setup(1);
    const [{ id, filePath }] = pdfs as [(typeof pdfs)[number]];
    const { png } = await library.renderCachedPagePng(id, 1);
    writeFileSync(filePath, 'no PDF anymore');
    expect((await library.renderCachedPagePng(id, 1)).png.equals(png)).toBe(true);
    expect(pdfium.drawn).toBe(1);
    await expect(library.renderCachedPagePng(id, 2)).rejects.toThrow();
    // One page that cannot be drawn does not hold up the next.
    writeFileSync(filePath, textPdf([['Book'], ['Page 2']]));
    expect((await library.renderCachedPagePng(id, 2)).png.length).toBeGreaterThan(0);
    // Without its file, a PDF has no pages to show.
    rmSync(filePath);
    await expect(library.renderCachedPagePng(id, 1)).rejects.toThrow('missing');
  });

  it('draws many covers one PDF at a time, and each once', async () => {
    const { pdfs, pdfium, library } = setup(4);
    await Promise.all([...pdfs, ...pdfs].map(({ id }) => library.renderCachedPagePng(id, 1)));
    expect(pdfium.drawn).toBe(4);
    expect(pdfium.atOnce).toBe(1);
  });
});
