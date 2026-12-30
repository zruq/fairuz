import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { readingOrder, textOf } from './page-text.ts';
import { BrowserPdfDocument, canvasScale, UnreadablePdfError } from './pdfium-browser.ts';

/** A PDF from its objects, numbered from 1; the first is the catalog. */
function pdfFrom(objects: string[], info = ''): Uint8Array {
  let body = '%PDF-1.4\n';
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  objects.forEach((object, i) => {
    xref += `${String(body.length).padStart(10, '0')} 00000 n \n`;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${info} >>\nstartxref\n${body.length}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body + xref + trailer, 'latin1'));
}

/** Lines of text at `[x, y, text]`, in points from the bottom left of a 612 × 792 page. */
type Line = readonly [x: number, y: number, text: string];

/** Two pages: the first with `lines` and link annotations, the second empty. */
function pdfOf({
  lines = [],
  links = [],
  page = '',
  size = 10,
}: {
  lines?: readonly Line[];
  /** The part of each annotation after its rectangle, one under the other. */
  links?: readonly string[];
  /** More entries for the first page. */
  page?: string;
  size?: number;
}): Uint8Array {
  const content = lines
    .map(([x, y, text]) => `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`)
    .join('\n');
  const annots = links
    .map((link, i) => {
      const y = 700 - i * 40;
      return `<< /Type /Annot /Subtype /Link /Rect [100 ${y} 300 ${y + 12}] ${link} >>`;
    })
    .join(' ');
  return pdfFrom([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> /Annots [${annots}] ${page} >>`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]);
}

function linesRead(doc: BrowserPdfDocument): string[] {
  const { words, lines } = readingOrder(doc.getPageTextBoxes(1), 792 / 612);
  return lines.map((line) => textOf(words, line.from, line.to));
}

const wasm = createRequire(import.meta.url).resolve('@embedpdf/pdfium/pdfium.wasm');
beforeAll(() => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(readFileSync(wasm))));
});
afterAll(() => {
  vi.unstubAllGlobals();
});

describe('links of a page', () => {
  it('follows web addresses and places in the PDF, and nothing else', async () => {
    const doc = await BrowserPdfDocument.open(
      pdfOf({
        links: [
          '/A << /S /URI /URI (https://example.org/a) >>',
          '/A << /S /GoTo /D [4 0 R /Fit] >>',
          '/Dest [4 0 R /XYZ 0 396 0]',
          // PDFium gives page 2 of this file for the next one.
          '/A << /S /GoToR /F (other.pdf) /D [1 /Fit] >>',
          '/A << /S /Launch /F (setup.exe) >>',
          '/A << /S /URI /URI (javascript:alert\\(1\\)) >>',
        ],
      }),
    );
    const links = doc.getPageLinks(1);
    expect(links.map(({ target }) => ('url' in target ? target.url : target.page))).toEqual([
      'https://example.org/a',
      2,
      2,
    ]);
    const [, , halfway] = links;
    expect(halfway && 'page' in halfway.target && doc.placeOf(halfway.target)).toBeCloseTo(0.5, 2);
    doc.dispose();
  });
});

describe('text of a page', () => {
  const y = 700;

  it('lies where it is drawn, on a turned and cropped page too', async () => {
    const straight = await BrowserPdfDocument.open(pdfOf({ lines: [[100, y, 'word']] }));
    const [word] = straight.getPageTextBoxes(1);
    expect(word?.text).toBe('word');
    expect(word?.bbox.x).toBeCloseTo(100 / 612, 2);
    expect((word?.bbox.y ?? 0) + (word?.bbox.height ?? 0)).toBeCloseTo(1 - y / 792, 2);
    straight.dispose();

    const turned = await BrowserPdfDocument.open(
      pdfOf({ lines: [[100, y, 'word']], page: '/Rotate 90 /CropBox [50 100 550 750]' }),
    );
    const [sideways] = turned.getPageTextBoxes(1);
    // A quarter turn to the right: what was 600 pt above the crop is now that far from its left.
    expect(sideways?.bbox.x).toBeCloseTo((y - 100) / 650, 2);
    expect(sideways?.bbox.y).toBeCloseTo((100 - 50) / 500, 2);
    // And an area around it has that word in it.
    const { x = 0, y: top = 0, width = 0, height = 0 } = sideways?.bbox ?? {};
    const around = { x: x - 0.01, y: top - 0.01, width: width + 0.02, height: height + 0.02 };
    expect(turned.extractBoundedText(1, around)).toBe('word');
    turned.dispose();
  });

  it('has the brackets of a browser’s PDF the way they were written', async () => {
    const written = 'نص (نص) ]نص[';
    const drawn = Array.from(written, (char, i) => {
      const text = char.charCodeAt(0).toString(16).padStart(4, '0');
      return `/Span << /ActualText <FEFF${text}> >> BDC 1 0 0 1 ${500 - i * 14} ${y} Tm (M) Tj EMC`;
    });
    const content = `BT /F1 24 Tf ${drawn.toReversed().join(' ')} ET`;
    const doc = await BrowserPdfDocument.open(
      pdfFrom(
        [
          '<< /Type /Catalog /Pages 2 0 R >>',
          '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
          `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
          '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
          '<< /Producer (Skia/PDF m156) >>',
        ],
        '/Info 6 0 R',
      ),
    );
    const letters = doc.getPageTextBoxes(1).map(({ text }) => text);
    expect(letters.join('').replaceAll(' ', '')).toBe(written.replaceAll(' ', ''));
    expect(doc.extractBoundedText(1, { x: 0, y: 0, width: 1, height: 1 }).replaceAll(' ', '')).toBe(
      written.replaceAll(' ', ''),
    );
    doc.dispose();
  });

  it('keeps the columns of a paper apart, wherever a formula ends', async () => {
    const prose = 'the columns of a paper stand close to each other here';
    const rows = Array.from({ length: 10 }, (_, i) => y - i * 12);
    const doc = await BrowserPdfDocument.open(
      pdfOf({
        size: 9,
        lines: [
          ...rows.map((at, i): Line => [54, at, `L${i} ${prose}`]),
          ...rows.map((at, i): Line => [312, at, `R${i} ${prose}`]),
          // At the right edge of the first column, 12 pt from the second.
          [292, rows[3] ?? 0, 'xy'],
          [292, rows[7] ?? 0, 'xy'],
        ],
      }),
    );
    const tags = linesRead(doc).flatMap((line) => line.match(/[LR]\d/g)?.join('+') ?? []);
    expect(tags).toEqual([...rows.map((_, i) => `L${i}`), ...rows.map((_, i) => `R${i}`)]);
    doc.dispose();
  });
});

describe('a file that is not a PDF', () => {
  it('is told apart from other failures', async () => {
    await expect(BrowserPdfDocument.open(new Uint8Array([1, 2, 3]))).rejects.toBeInstanceOf(
      UnreadablePdfError,
    );
  });
});

describe('a file that PDFium gives up on', () => {
  it('leaves what is being read alone, and the next one gets a new PDFium', async () => {
    const good = pdfOf({ lines: [[100, 700, 'word']] });
    const words = (doc: BrowserPdfDocument) => doc.getPageTextBoxes(1).map(({ text }) => text);
    const read = await BrowserPdfDocument.open(good);
    // It draws itself twice, and so without end.
    const resources = '/Resources << /XObject << /F 5 0 R >> >>';
    const endless = pdfFrom([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] ${resources} /Contents 4 0 R >>`,
      '<< /Length 5 >>\nstream\n/F Do\nendstream',
      `<< /Type /XObject /Subtype /Form /BBox [0 0 200 200] ${resources} /Length 11 >>\nstream\n/F Do /F Do\nendstream`,
    ]);
    const added = await BrowserPdfDocument.open(endless, 'adding');
    expect(() => words(added)).toThrow('Aborted');
    expect(words(read)).toEqual(['word']);
    expect(words(await BrowserPdfDocument.open(good, 'adding'))).toEqual(['word']);
  });
});

describe('how sharply a page is drawn', () => {
  it('is in full as wide as the reader, and less for the whole of a zoomed page', () => {
    expect(canvasScale(940, 1.414, 2)).toBe(2);
    const whole = canvasScale(3200, 1.414, 2);
    expect(whole).toBeLessThan(1);
    // The part in view still is.
    expect(canvasScale(3200, 1.414, 2, { x: 0, y: 0, width: 0.4, height: 0.25 })).toBe(2);
  });
});
