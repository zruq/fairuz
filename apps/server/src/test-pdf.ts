import { Readable } from 'node:stream';
import type { LibraryService } from './resources/library-service.ts';

/** For tests: sends a file to the server like the window does. */
export const uploadOf = (library: LibraryService, bytes: Uint8Array): Promise<string> =>
  library.uploads.receive(Readable.from([bytes]), bytes.byteLength);

/**
 * For tests: a PDF with these lines of text on each page; `attributes` are added to every page.
 * `readAs` says which letters stand for others, as a formula's do.
 */
export function textPdf(
  pages: string[][],
  attributes = '',
  readAs: Record<string, string> = {},
): Buffer {
  const hex = (text: string) => Buffer.from(text, 'utf16le').swap16().toString('hex');
  const letters = Object.entries(readAs).map(
    ([letter, text]) => `<${letter.charCodeAt(0).toString(16)}> <${hex(text)}>`,
  );
  const map = `begincmap\n1 begincodespacerange <00> <ff> endcodespacerange\n${letters.length} beginbfchar ${letters.join(' ')} endbfchar\nendcmap`;
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica ${letters.length > 0 ? `/ToUnicode ${4 + pages.length * 2} 0 R` : ''} >>`,
    ...pages.flatMap((lines, i) => {
      const text = lines.map((l) => `(${l}) Tj 0 -20 Td`).join(' ');
      const stream = `BT /F1 12 Tf 60 700 Td ${text} ET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] ${attributes} /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ];
    }),
    ...(letters.length > 0 ? [`<< /Length ${map.length} >>\nstream\n${map}\nendstream`] : []),
  ];
  return pdfOf(objects);
}

/** For tests: a page with a drawing that draws itself twice, on which PDFium runs out of memory. */
export function endlessPdf(): Buffer {
  const resources = '/Resources << /XObject << /F 5 0 R >> >>';
  return pdfOf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] ${resources} /Contents 4 0 R >>`,
    '<< /Length 5 >>\nstream\n/F Do\nendstream',
    `<< /Type /XObject /Subtype /Form /BBox [0 0 200 200] ${resources} /Length 11 >>\nstream\n/F Do /F Do\nendstream`,
  ]);
}

/** A box in points, from the bottom left of a page of 600 × 800. */
type Rect = [x: number, y: number, width: number, height: number];

/** For tests: pages with words at places, bitmaps, and black rectangles drawn as lines are. */
export function drawnPdf(
  pages: Array<{
    words?: Array<[x: number, y: number, text: string]>;
    bitmaps?: Rect[];
    strokes?: Rect[];
    grey?: Rect[];
  }>,
): Buffer {
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
  return pdfOf(
    [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\n0\nendstream',
      ...pages.flatMap(({ words = [], bitmaps = [], strokes = [], grey = [] }) => {
        const stream = [
          ...grey.map((rect) => `q 0.9 g ${rect.join(' ')} re f Q`),
          ...strokes.map((rect) => `${rect.join(' ')} re f`),
          ...bitmaps.map(
            ([x, y, width, height]) => `q ${width} 0 0 ${height} ${x} ${y} cm /Dot Do Q`,
          ),
          ...words.map(([x, y, text]) => `BT /F1 12 Tf ${x} ${y} Td (${text}) Tj ET`),
        ].join('\n');
        return [
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> /XObject << /Dot 4 0 R >> >> /Contents ${0} 0 R >>`,
          `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
        ];
      }),
    ].map((object, i) => object.replace('/Contents 0 0 R', `/Contents ${i + 2} 0 R`)),
  );
}

/** For tests: a PDF whose pages are noisy photographs without text; `inForm` nests them in a form. */
export function photoPdf(pageCount: number, inForm = false): Buffer {
  const [width, height] = [600, 800];
  let seed = 1;
  const noise = Array.from({ length: width * height }, () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return String.fromCharCode(200 + (seed % 25));
  }).join('');
  const kids = Array.from({ length: pageCount }, (_, i) => `${6 + i} 0 R`).join(' ');
  const draw = `q ${width} 0 0 ${height} 0 0 cm /Photo Do Q`;
  return pdfOf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`,
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${noise.length} >>\nstream\n${noise}\nendstream`,
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    `<< /Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << /Photo 3 0 R >> >> /Length 9 >>\nstream\n/Photo Do\nendstream`,
    ...Array.from(
      { length: pageCount },
      () =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Photo ${inForm ? 5 : 3} 0 R >> >> /Contents 4 0 R >>`,
    ),
  ]);
}

/**
 * For tests: a PDF as Chromium prints one, with links to web addresses and named places. A place
 * is a page, from 1, and a height from the bottom of the page, which is 800 points tall.
 */
export function linkedPdf(
  pageCount: number,
  links: Array<{ page: number; address: string; rect: [number, number, number, number] }>,
  places: Record<string, [page: number, y: number]>,
): Buffer {
  const pageAt = (page: number) => `${2 + page} 0 R`;
  const named = Object.entries(places).map(
    ([name, [page, y]]) => `/${name} [${pageAt(page)} /XYZ 0 ${y} 0]`,
  );
  const annotation = (page: number) =>
    links
      .filter((link) => link.page === page)
      .map(
        ({ address, rect }) =>
          `<< /Type /Annot /Subtype /Link /Rect [${rect.join(' ')}] /A << /S /URI /URI (${address}) >> >>`,
      );
  const pages = Array.from({ length: pageCount }, (_, i) => i + 1);
  return pdfOf([
    `<< /Type /Catalog /Pages 2 0 R /Dests << ${named.join(' ')} >> >>`,
    `<< /Type /Pages /Kids [${pages.map(pageAt).join(' ')}] /Count ${pageCount} >>`,
    ...pages.map(
      (page) =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Annots [${annotation(page).join(' ')}] >>`,
    ),
  ]);
}

/** Where `arabicPdf` puts a line's first letter, and how far apart letters and lines are. */
export const ARABIC_PDF = { width: 600, height: 800, right: 500, top: 100, letter: 14, line: 40 };

/**
 * For tests: a one-page PDF of Arabic lines, written as browsers do with some fonts: letter by
 * letter from the left, a dotted one as its dots and then the rest, with its text beside it. The
 * shapes are Latin. `producer` is the program it says it was made by.
 */
export function arabicPdf(lines: string[], producer?: string): Buffer {
  const { width, height, right, top, letter: advance, line: leading } = ARABIC_PDF;
  const pieces = lines.flatMap((line, row) =>
    Array.from(line)
      .map((letter, i) => {
        const text = letter.charCodeAt(0).toString(16).padStart(4, '0');
        const x = right - (i + 1) * advance;
        const y = height - top - row * leading;
        const dots = /[بتثجخذزشضظغفقنيةإأ]/.test(letter) ? `1 0 0 1 ${x} ${y + 12} Tm (*) Tj ` : '';
        return letter === ' '
          ? ''
          : `/Span << /ActualText <FEFF${text}> >> BDC ${dots}1 0 0 1 ${x} ${y} Tm (M) Tj EMC`;
      })
      .toReversed(),
  );
  const stream = `BT /F1 24 Tf ${pieces.join('\n')} ET`;
  return pdfOf(
    [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ...(producer ? [`<< /Producer (${producer}) >>`] : []),
    ],
    producer !== undefined,
  );
}

/** `saysWhoMadeIt`: the last object does. */
function pdfOf(objects: string[], saysWhoMadeIt = false): Buffer {
  let body = '%PDF-1.4\n';
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  objects.forEach((object, i) => {
    xref += `${String(body.length).padStart(10, '0')} 00000 n \n`;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const info = saysWhoMadeIt ? `/Info ${objects.length} 0 R` : '';
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${info} >>\nstartxref\n${body.length}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'latin1');
}
