import { type SpeakerNotes, notesFrom, notesTo } from '../documents/speaker-notes.ts';
import { placesIn } from './printed-places.ts';
import { type PdfiumWithHeap, savePdf } from './save-pdf.ts';

/** Less than this is a rounding of the printer's, not a line of text. */
const LEAST_HEIGHT = 1;

/**
 * Puts what a speaker wrote under each slide, on the same page, so that it is read, marked and
 * cited together. The page grows downwards, below zero: nothing on the slide has to move, nor any
 * link that leads to it.
 */
export function putNotesUnderSlides(
  mod: PdfiumWithHeap,
  slides: Uint8Array,
  printed: Uint8Array,
  { slideCount, notes }: SpeakerNotes,
): Buffer {
  const { malloc, free } = mod.pdfium.wasmExports;
  const files: number[] = [];
  const open = (bytes: Uint8Array): number => {
    const file = malloc(bytes.byteLength);
    if (!file) throw new Error('Failed to allocate WASM memory');
    files.push(file);
    mod.pdfium.HEAPU8.set(bytes, file);
    const document = mod.FPDF_LoadMemDocument(file, bytes.byteLength, '');
    if (!document) throw new Error('A printed PDF cannot be read');
    return document;
  };
  let [target, source] = [0, 0];
  try {
    target = open(slides);
    // Notes under the wrong slide would be worse than none.
    if (mod.FPDF_GetPageCount(target) !== slideCount) {
      console.warn(`[fairuz] notes left out: ${slideCount} slides are not as many pages`);
      return Buffer.from(slides);
    }
    source = open(printed);
    const spots = placesIn(mod, source);
    for (const slide of notes.keys()) {
      const [from, to] = [spots.get(notesFrom(slide)), spots.get(notesTo(slide))];
      if (from && to) growPage(mod, target, slide, source, from.page, to);
    }
    return savePdf(mod, target);
  } finally {
    if (target) mod.FPDF_CloseDocument(target);
    if (source) mod.FPDF_CloseDocument(source);
    for (const file of files) free(file);
  }
}

/** Adds what is printed from the top of page `first` down to `end` below a page. */
function growPage(
  mod: PdfiumWithHeap,
  target: number,
  index: number,
  source: number,
  first: number,
  end: { page: number; y: number },
): void {
  const page = mod.FPDF_LoadPage(target, index);
  if (!page) throw new Error(`Slide ${index + 1} cannot be opened`);
  try {
    const [width, height] = [mod.FPDF_GetPageWidthF(page), mod.FPDF_GetPageHeightF(page)];
    let bottom = 0;
    for (let i = first; i <= end.page; i++) {
      const sheet = mod.FPDF_LoadPage(source, i);
      if (!sheet) throw new Error('The notes cannot be opened');
      const sheetHeight = mod.FPDF_GetPageHeightF(sheet);
      mod.FPDF_ClosePage(sheet);
      const used = i === end.page ? sheetHeight - end.y : sheetHeight;
      if (used < LEAST_HEIGHT) continue;

      const content = mod.FPDF_NewXObjectFromPage(target, source, i);
      const shown = content ? mod.FPDF_NewFormObjectFromXObject(content) : 0;
      if (content) mod.FPDF_CloseXObject(content);
      if (!shown) throw new Error('The notes cannot be put on the slide');
      // Its top where the page ends so far; what is blank below falls outside.
      mod.FPDFPageObj_Transform(shown, 1, 0, 0, 1, 0, bottom - sheetHeight);
      mod.FPDFPage_InsertObject(page, shown);
      bottom -= used;
    }
    if (bottom === 0) return;
    mod.FPDFPage_SetMediaBox(page, 0, bottom, width, height);
    mod.FPDFPage_SetCropBox(page, 0, bottom, width, height);
    if (!mod.FPDFPage_GenerateContent(page)) throw new Error('The slide cannot be saved');
  } finally {
    mod.FPDF_ClosePage(page);
  }
}
