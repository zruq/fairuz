import { decoded } from '@fairuz/contracts';
import { RULER } from '../documents/speaker-notes.ts';
import type { PdfiumWithHeap } from './save-pdf.ts';

/** Where something lies in a PDF. */
export interface Spot {
  page: number;
  /** In points, from the bottom of the page. */
  y: number;
}

/** PDFium's numbers. */
const LINK_ANNOTATION = 2;
const URI_ACTION = 3;

function withMemory<T>(mod: PdfiumWithHeap, bytes: number, use: (pointer: number) => T): T {
  const pointer = mod.pdfium.wasmExports.malloc(bytes);
  if (!pointer) throw new Error('Failed to allocate WASM memory');
  try {
    return use(pointer);
  } finally {
    mod.pdfium.wasmExports.free(pointer);
  }
}

/** The address a link leads to; null for anything else. */
export function addressOn(
  mod: PdfiumWithHeap,
  document: number,
  annotation: number,
): string | null {
  if (mod.FPDFAnnot_GetSubtype(annotation) !== LINK_ANNOTATION) return null;
  const link = mod.FPDFAnnot_GetLink(annotation);
  const action = link ? mod.FPDFLink_GetAction(link) : 0;
  if (!action || mod.FPDFAction_GetType(action) !== URI_ACTION) return null;
  const bytes = mod.FPDFAction_GetURIPath(document, action, 0, 0);
  if (bytes <= 1) return null;
  return withMemory(mod, bytes, (text) => {
    mod.FPDFAction_GetURIPath(document, action, text, bytes);
    return mod.pdfium.UTF8ToString(text);
  });
}

/** Where each `id` came to lie in a PDF that the desktop app printed, pages from 0. */
export function placesIn(mod: PdfiumWithHeap, document: number): Map<string, Spot> {
  const spots = new Map<string, Spot>();
  withMemory(mod, 32, (room) => {
    for (let i = 0; i < mod.FPDF_CountNamedDests(document); i++) {
      mod.pdfium.setValue(room, 0, 'i32');
      mod.FPDF_GetNamedDest(document, i, 0, room);
      const bytes = mod.pdfium.getValue(room, 'i32');
      if (bytes <= 0) continue;
      const [place, name] = withMemory(mod, bytes, (text) => [
        mod.FPDF_GetNamedDest(document, i, text, room),
        mod.pdfium.UTF16ToString(text),
      ]);
      const page = place ? mod.FPDFDest_GetDestPageIndex(document, place) : -1;
      const [flags, x, y] = [room, room + 12, room + 16];
      const isKnown =
        page >= 0 &&
        mod.FPDFDest_GetLocationInPage(place, flags, flags + 4, flags + 8, x, y, room + 20);
      // Chromium keeps the percent signs of the link that led there.
      if (isKnown) spots.set(decoded(name), { page, y: mod.pdfium.getValue(y, 'float') });
    }
  });
  measure(mod, document, spots);
  return spots;
}

/** Puts the spots where they really are, and takes out what showed it. */
function measure(mod: PdfiumWithHeap, document: number, spots: Map<string, Spot>): void {
  const [top, end] = [spots.get(RULER.top), spots.get(RULER.end)];
  const page = mod.FPDF_LoadPage(document, 0);
  if (!page) return;
  try {
    for (let i = mod.FPDFPage_GetAnnotCount(page) - 1; i >= 0; i--) {
      const annotation = mod.FPDFPage_GetAnnot(page, i);
      if (addressOn(mod, document, annotation) !== RULER.address) {
        mod.FPDFPage_CloseAnnot(annotation);
        continue;
      }
      // Left, top, right, bottom.
      const sides = withMemory(mod, 16, (rect) =>
        mod.FPDFAnnot_GetRect(annotation, rect)
          ? [4, 12].map((at) => mod.pdfium.getValue(rect + at, 'float'))
          : null,
      );
      mod.FPDFPage_CloseAnnot(annotation);
      mod.FPDFPage_RemoveAnnot(page, i);
      if (!sides || !top || !end || top.y === end.y) continue;
      const [upper, lower] = sides;
      const scale = (upper! - lower!) / (top.y - end.y);
      const from = top.y;
      for (const spot of spots.values()) spot.y = upper! + (spot.y - from) * scale;
    }
  } finally {
    mod.FPDF_ClosePage(page);
  }
}
