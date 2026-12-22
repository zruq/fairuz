import { describe, expect, it } from 'vite-plus/test';
import { PdfiumService } from './pdf/pdfium-service.ts';

/**
 * Three blank pages and an outline: `[title, page it leads to, or null, its parts]`. A page given
 * as text is one of another file.
 */
type Bookmark = [title: string, page: number | string | null, parts?: Bookmark[]];

function pdfWithOutline(outline: Bookmark[]): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
    ...Array.from({ length: 3 }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'),
    '',
  ];
  const add = (parent: number, entries: Bookmark[]): string => {
    const first = objects.length + 1;
    for (const _ of entries) objects.push('');
    entries.forEach(([title, page, parts], i) => {
      const id = first + i;
      const links = [
        i > 0 ? `/Prev ${id - 1} 0 R` : '',
        i < entries.length - 1 ? `/Next ${id + 1} 0 R` : '',
        typeof page === 'number' ? `/Dest [${page + 2} 0 R /Fit]` : '',
        typeof page === 'string' ? `/A << /S /GoToR /F (other.pdf) /D [${page} /Fit] >>` : '',
        parts ? add(id, parts) : '',
      ].join(' ');
      objects[id - 1] = `<< /Title (${title}) /Parent ${parent} 0 R ${links} >>`;
    });
    return `/First ${first} 0 R /Last ${first + entries.length - 1} 0 R /Count ${entries.length}`;
  };
  objects[5] = `<< /Type /Outlines ${add(6, outline)} >>`;
  let body = '%PDF-1.4\n';
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  objects.forEach((object, i) => {
    xref += `${String(body.length).padStart(10, '0')} 00000 n \n`;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'latin1');
}

describe('the outline of a PDF', () => {
  it('takes a heading that leads nowhere to its first part, and leaves other loose ends out', async () => {
    const pdf = pdfWithOutline([
      ['One', 1],
      [
        'Part',
        null,
        [
          ['Two', 2],
          ['Three', 3],
        ],
      ],
      ['Loose', null],
    ]);
    const { toc } = await new PdfiumService().inspectPdf(pdf);
    expect(toc.map(({ title, pageNum, level }) => [title, pageNum, level])).toEqual([
      ['One', 1, 1],
      ['Part', 2, 1],
      ['Two', 2, 2],
      ['Three', 3, 2],
    ]);
  });

  it('leaves out a heading that leads to another file', async () => {
    const pdf = pdfWithOutline([
      ['One', 1],
      ['Volume 2', '1'],
      ['Three', 3],
    ]);
    const { toc } = await new PdfiumService().inspectPdf(pdf);
    expect(toc.map(({ title }) => title)).toEqual(['One', 'Three']);
  });

  it('keeps every heading of a long book', async () => {
    const chapters = Array.from({ length: 70 }, (_, i): Bookmark => [
      `Chapter ${i + 1}`,
      1,
      Array.from({ length: 12 }, (__, j): Bookmark => [`Section ${i + 1}.${j + 1}`, 2]),
    ]);
    const { toc } = await new PdfiumService().inspectPdf(pdfWithOutline(chapters));
    expect(toc).toHaveLength(70 * 13);
    expect(toc.at(-1)?.title).toBe('Section 70.12');
  });
});
