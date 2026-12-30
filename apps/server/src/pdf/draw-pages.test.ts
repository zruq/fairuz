import { inflateSync } from 'node:zlib';
import { expect, it } from 'vite-plus/test';
import { textPdf } from '../test-pdf.ts';
import { PdfiumService } from './pdfium-service.ts';

const ALL = { x: 0, y: 0, width: 1, height: 1 };

/** The dark pixels of a drawing: more letters have more of them. */
async function inkOf(pdfium: PdfiumService, pdf: Uint8Array, pageNum = 1): Promise<number> {
  const { png, width } = await pdfium.renderCropPng(pdf, pageNum, ALL, 72);
  const rows = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  let dark = 0;
  for (let i = 0; i < rows.length; i++) {
    const inRow = i % (width * 4 + 1);
    if (inRow > 0 && inRow % 4 === 1 && rows[i]! < 128) dark += 1;
  }
  return dark;
}

it('draws the file it is given, also one that is as long as the last', async () => {
  const [few, many] = [textPdf([['l'], ['MMMMM']]), textPdf([['M'], ['lllll']])];
  expect(few.byteLength).toBe(many.byteLength);
  const alone = async (pdf: Uint8Array, page: number) => inkOf(new PdfiumService(), pdf, page);
  const wanted = [
    [few, 1, await alone(few, 1)],
    [few, 2, await alone(few, 2)],
    [many, 1, await alone(many, 1)],
    [many, 2, await alone(many, 2)],
  ] as const;
  expect(new Set(wanted.map(([, , ink]) => ink)).size).toBe(4);

  const pdfium = new PdfiumService();
  // One after another and all at once, with the text of a file read in between.
  for (const [pdf, page, ink] of [...wanted, ...wanted.toReversed()]) {
    expect(await inkOf(pdfium, pdf, page)).toBe(ink);
  }
  const drawn = await Promise.all(
    [...wanted, ...wanted].flatMap(([pdf, page]) => [
      inkOf(pdfium, pdf, page),
      pdfium.findBlankPages(pdf, [1, 2]).then(() => null),
    ]),
  );
  expect(drawn.filter((ink) => ink !== null)).toEqual(
    [...wanted, ...wanted].map(([, , ink]) => ink),
  );
});

it('goes on after a page that is not there, and a file that is none', async () => {
  const pdfium = new PdfiumService();
  const pdf = textPdf([['M']]);
  const ink = await inkOf(pdfium, pdf);
  await expect(inkOf(pdfium, pdf, 2)).rejects.toMatchObject({
    notice: { code: 'page_out_of_range' },
  });
  await expect(inkOf(pdfium, new Uint8Array(pdf.byteLength))).rejects.toMatchObject({
    notice: { code: 'pdf_unreadable' },
  });
  expect(await inkOf(pdfium, pdf)).toBe(ink);
});
