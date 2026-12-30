import { init as initPdfium, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import {
  joinHalves,
  type NormalizedBBox,
  normalizePdfText,
  type TocEntry,
  turnBracketsIn,
} from '@fairuz/contracts';
import { groupCharsIntoWords, type PdfChar } from './pdf-words.ts';

/** PDFium's functions without the wrapper, which looks each one up by name on every call. */
interface TextExports {
  FPDFText_GetUnicode(textPage: number, index: number): number;
  FPDFText_IsGenerated(textPage: number, index: number): number;
  FPDFText_GetFontSize(textPage: number, index: number): number;
  FPDFText_GetCharBox(
    textPage: number,
    index: number,
    left: number,
    right: number,
    bottom: number,
    top: number,
  ): number;
}

type BrowserPdfiumModule = WrappedPdfiumModule & {
  pdfium: WrappedPdfiumModule['pdfium'] & {
    HEAPU8: Uint8Array<ArrayBuffer>;
    HEAPF64: Float64Array;
    wasmExports: TextExports;
  };
};

/** Very long pages (dense tables, indexes) are cut off here to keep page turns quick. */
const MAX_CHARS_PER_PAGE = 20_000;

/**
 * What a PDF is opened for. Nobody has looked yet at one that is being added, and PDFium can give up on
 * it: so that one has a PDFium of its own, and what is being read stays open.
 */
type Purpose = 'reading' | 'adding';

const started: Partial<Record<Purpose, Promise<BrowserPdfiumModule>>> = {};

function getBrowserPdfium(purpose: Purpose): Promise<BrowserPdfiumModule> {
  return (started[purpose] ??= (async () => {
    const response = await fetch(pdfiumWasmUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch PDFium WASM binary (${response.status})`);
    }
    const wasmBinary = await response.arrayBuffer();
    // Once it gave up it works for no other file either: the next one gets a new one.
    const onAbort = () => {
      delete started[purpose];
    };
    const mod = (await initPdfium({ wasmBinary, onAbort })) as BrowserPdfiumModule;
    mod.PDFiumExt_Init();
    return mod;
  })());
}

export interface PdfTextBox {
  bbox: NormalizedBBox;
  text: string;
  /** See `PdfWord`. */
  openLeft?: boolean;
  openRight?: boolean;
}

/** A link on a page: to a web address, or to a place in the same PDF. */
export interface PdfLink {
  boxes: NormalizedBBox[];
  target: { url: string } | { page: number; dest: number };
}

export interface PdfPageSize {
  width: number;
  height: number;
}

/** Steps across a page when a position is read off it, which PDFium gives in whole numbers. */
const STEPS_PER_PAGE = 2 ** 20;

/** The bytes are no PDF, or one that needs a password. */
export class UnreadablePdfError extends Error {}

/** More than any real table of contents, and few enough to list. */
const MAX_OUTLINE_ENTRIES = 5000;
const MAX_OUTLINE_VISITED = 20_000;

/** What a link does, as PDFium numbers it. Opening other files or programs is not followed. */
const ACTION_GO_TO = 1;
const ACTION_URL = 3;
const MAX_LINKS_PER_PAGE = 500;
/**
 * 32 MB for one canvas: an A4 page as wide as the reader draws in full on a double-density screen.
 * Zoomed in further, only the part in view is drawn that sharply.
 */
const MAX_CANVAS_PIXELS = 2 ** 23;

/** A web address as it will be opened, or null for anything else a PDF may carry. */
function webAddress(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const WHOLE_PAGE: NormalizedBBox = { x: 0, y: 0, width: 1, height: 1 };

/** Canvas pixels per CSS pixel for a page, or part of one: `dpr`, or less when it is too large. */
export function canvasScale(
  cssWidth: number,
  aspect: number,
  dpr: number,
  part: NormalizedBBox = WHOLE_PAGE,
): number {
  const area = cssWidth * part.width * (cssWidth * aspect * part.height);
  return Math.min(3, Math.max(1, dpr), Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, area)));
}

function producerOf(mod: BrowserPdfiumModule, docPtr: number): string {
  const { malloc, free } = mod.pdfium.wasmExports;
  const size = mod.FPDF_GetMetaText(docPtr, 'Producer', 0, 0);
  const text = size > 0 ? malloc(size) : 0;
  if (!text) return '';
  try {
    mod.FPDF_GetMetaText(docPtr, 'Producer', text, size);
    return mod.pdfium.UTF16ToString(text);
  } finally {
    free(text);
  }
}

export class BrowserPdfDocument {
  private readonly mod: BrowserPdfiumModule;
  private readonly filePtr: number;
  private readonly docPtr: number;
  readonly pageCount: number;
  /** The program the PDF says it was made by: how its text is to be read depends on it. */
  private readonly producer: string;
  private disposed = false;

  private constructor(mod: BrowserPdfiumModule, filePtr: number, docPtr: number) {
    this.mod = mod;
    this.filePtr = filePtr;
    this.docPtr = docPtr;
    this.pageCount = mod.FPDF_GetPageCount(docPtr);
    this.producer = producerOf(mod, docPtr);
  }

  static async open(
    pdfBytes: Uint8Array,
    purpose: Purpose = 'reading',
  ): Promise<BrowserPdfDocument> {
    const mod = await getBrowserPdfium(purpose);
    const filePtr = mod.pdfium.wasmExports.malloc(pdfBytes.byteLength);
    if (!filePtr) {
      throw new Error('Failed to allocate WASM memory for PDF');
    }
    mod.pdfium.HEAPU8.set(pdfBytes, filePtr);
    const docPtr = mod.FPDF_LoadMemDocument(filePtr, pdfBytes.byteLength, '');
    if (!docPtr) {
      mod.pdfium.wasmExports.free(filePtr);
      throw new UnreadablePdfError('PDFium could not open the PDF');
    }
    return new BrowserPdfDocument(mod, filePtr, docPtr);
  }

  /** Every page's size in PDF points, as shown (a turned page has its sides swapped). */
  getPageSizes(): PdfPageSize[] {
    if (this.disposed) return [];
    const { malloc, free } = this.mod.pdfium.wasmExports;
    const ptr = malloc(8);
    try {
      return Array.from({ length: this.pageCount }, (_, index) =>
        // FS_SIZEF: width, height.
        this.mod.FPDF_GetPageSizeByIndexF(this.docPtr, index, ptr)
          ? {
              width: Math.max(1, this.mod.pdfium.getValue(ptr, 'float')),
              height: Math.max(1, this.mod.pdfium.getValue(ptr + 4, 'float')),
            }
          : { width: 612, height: 792 },
      );
    } finally {
      free(ptr);
    }
  }

  getOutline(): TocEntry[] {
    if (this.disposed) return [];
    const entries: TocEntry[] = [];
    const maxEntries = MAX_OUTLINE_ENTRIES;
    const maxVisited = MAX_OUTLINE_VISITED;
    let visited = 0;
    const seen = new Set<number>();

    const walk = (parentPtr: number, level: number) => {
      if (entries.length >= maxEntries || visited >= maxVisited || level > 6) return;
      let bm = this.mod.FPDFBookmark_GetFirstChild(this.docPtr, parentPtr);
      while (bm && entries.length < maxEntries && visited < maxVisited) {
        if (seen.has(bm)) break;
        seen.add(bm);
        visited++;
        const titleBytes = this.mod.FPDFBookmark_GetTitle(bm, 0, 0);
        let title = '';
        if (titleBytes > 2) {
          const buf = this.mod.pdfium.wasmExports.malloc(titleBytes);
          try {
            this.mod.FPDFBookmark_GetTitle(bm, buf, titleBytes);
            title = this.mod.pdfium.UTF16ToString(buf).trim();
          } finally {
            this.mod.pdfium.wasmExports.free(buf);
          }
        }
        // PDFium gives the page of a heading that leads to another file as if it were in this one.
        const action = this.mod.FPDFBookmark_GetAction(bm);
        const here = !action || this.mod.FPDFAction_GetType(action) === ACTION_GO_TO;
        const dest = here ? this.mod.FPDFBookmark_GetDest(this.docPtr, bm) : 0;
        const pageIdx = dest ? this.mod.FPDFDest_GetDestPageIndex(this.docPtr, dest) : -1;
        const pageNum = pageIdx >= 0 && pageIdx < this.pageCount ? pageIdx + 1 : null;
        const at = entries.length;
        if (title) entries.push({ title, pageNum: pageNum ?? 1, level });
        walk(bm, level + 1);
        if (title && pageNum === null) {
          // It leads nowhere itself: a heading starts where its first part does, others are left out.
          const [heading, part] = entries.slice(at, at + 2);
          if (heading && part) heading.pageNum = part.pageNum;
          else entries.splice(at, 1);
        }
        bm = this.mod.FPDFBookmark_GetNextSibling(this.docPtr, bm);
      }
    };
    walk(0, 1);
    return entries;
  }

  /**
   * Draws a page, or `part` of it (shares of its size), on a canvas, for a page `cssWidth` wide on
   * the screen. Uses the same parameters as the server's engine (`0x01 | 0x10`), so both draw a
   * page alike.
   */
  renderPageToCanvas(
    pageNum: number,
    canvas: HTMLCanvasElement,
    cssWidth: number,
    dpr: number,
    part: NormalizedBBox = WHOLE_PAGE,
  ): void {
    if (this.disposed) {
      throw new Error('PDF document has been disposed');
    }
    const { mod } = this;
    const clampedPage = Math.max(1, Math.min(this.pageCount, pageNum));
    const pagePtr = mod.FPDF_LoadPage(this.docPtr, clampedPage - 1);
    if (!pagePtr) {
      throw new Error(`Unable to load PDF page ${clampedPage}`);
    }
    let bufPtr = 0;
    let bmp = 0;
    try {
      const aspect =
        mod.FPDF_GetPageHeightF(pagePtr) / Math.max(1, mod.FPDF_GetPageWidthF(pagePtr));
      const scale = canvasScale(cssWidth, aspect, dpr, part);
      const width = Math.max(1, Math.round(cssWidth * part.width * scale));
      const height = Math.max(1, Math.round(cssWidth * aspect * part.height * scale));
      const byteLen = width * height * 4;
      bufPtr = mod.pdfium.wasmExports.malloc(byteLen);
      if (!bufPtr) throw new Error('Failed to allocate PDFium render buffer');
      bmp = mod.FPDFBitmap_CreateEx(width, height, 4, bufPtr, width * 4);
      if (!bmp) throw new Error('FPDFBitmap_CreateEx failed');
      mod.FPDFBitmap_FillRect(bmp, 0, 0, width, height, 0xffffffff);
      mod.FPDF_RenderPageBitmap(
        bmp,
        pagePtr,
        -Math.round((part.x / part.width) * width),
        -Math.round((part.y / part.height) * height),
        Math.round(width / part.width),
        Math.round(height / part.height),
        0,
        0x01 | 0x10,
      );
      canvas.width = width;
      canvas.height = height;
      // Straight from PDFium's memory: a copy of a large page is another 32 MB.
      const pixels = new Uint8ClampedArray(mod.pdfium.HEAPU8.buffer, bufPtr, byteLen);
      canvas.getContext('2d')?.putImageData(new ImageData(pixels, width, height), 0, 0);
    } finally {
      if (bmp) mod.FPDFBitmap_Destroy(bmp);
      if (bufPtr) mod.pdfium.wasmExports.free(bufPtr);
      mod.FPDF_ClosePage(pagePtr);
    }
  }

  /**
   * Turns PDF coordinates into the page as shown, in points from its bottom left, so that turned
   * and cropped pages line up with what is drawn. Needs 8 bytes at `scratch`. Three points give
   * the whole mapping: asking PDFium about every letter took longer than reading them.
   */
  private shownOn(pagePtr: number, scratch: number): (x: number, y: number) => [number, number] {
    const { mod } = this;
    const pw = mod.FPDF_GetPageWidthF(pagePtr);
    const ph = mod.FPDF_GetPageHeightF(pagePtr);
    const far = Math.max(1, pw, ph);
    const at = (x: number, y: number): [number, number] => {
      const size = STEPS_PER_PAGE;
      mod.FPDF_PageToDevice(pagePtr, 0, 0, size, size, 0, x, y, scratch, scratch + 4);
      return [
        (mod.pdfium.getValue(scratch, 'i32') / size) * pw,
        ph - (mod.pdfium.getValue(scratch + 4, 'i32') / size) * ph,
      ];
    };
    const [x0, y0] = at(0, 0);
    const [xa, ya] = at(far, 0);
    const [xb, yb] = at(0, far);
    const [ax, ay, bx, by] = [xa - x0, ya - y0, xb - x0, yb - y0].map((d) => d / far) as [
      number,
      number,
      number,
      number,
    ];
    return (x, y) => [x0 + ax * x + bx * y, y0 + ay * x + by * y];
  }

  /** The other way round: an area of the page as shown, in the PDF's own coordinates. */
  private sidesInPdf(
    pagePtr: number,
    { x, y, width, height }: NormalizedBBox,
  ): [left: number, top: number, right: number, bottom: number] {
    const { mod } = this;
    const { malloc, free } = mod.pdfium.wasmExports;
    const buf = malloc(16);
    try {
      const at = (shareX: number, shareY: number): [number, number] => {
        const size = STEPS_PER_PAGE;
        const [toX, toY] = [Math.round(shareX * size), Math.round(shareY * size)];
        mod.FPDF_DeviceToPage(pagePtr, 0, 0, size, size, 0, toX, toY, buf, buf + 8);
        return [mod.pdfium.getValue(buf, 'double'), mod.pdfium.getValue(buf + 8, 'double')];
      };
      const [x1, y1] = at(x, y);
      const [x2, y2] = at(x + width, y + height);
      return [Math.min(x1, x2), Math.max(y1, y2), Math.max(x1, x2), Math.min(y1, y2)];
    } finally {
      free(buf);
    }
  }

  /** The page's links, and web addresses printed on it that are not links themselves. */
  getPageLinks(pageNum: number): PdfLink[] {
    if (this.disposed) return [];
    const { mod, docPtr } = this;
    const { malloc, free } = mod.pdfium.wasmExports;
    const pagePtr = mod.FPDF_LoadPage(docPtr, pageNum - 1);
    if (!pagePtr) return [];
    const buf = malloc(48);
    const links: PdfLink[] = [];
    try {
      const pw = mod.FPDF_GetPageWidthF(pagePtr);
      const ph = mod.FPDF_GetPageHeightF(pagePtr);
      const shown = this.shownOn(pagePtr, buf + 40);
      const share = (value: number) => Math.max(0, Math.min(1, value));
      const boxOf = (x0: number, y0: number, x1: number, y1: number): NormalizedBBox => {
        const [ax, ay] = shown(x0, y0);
        const [bx, by] = shown(x1, y1);
        const x = share(Math.min(ax, bx) / pw);
        const y = share(1 - Math.max(ay, by) / ph);
        return {
          x,
          y,
          width: share(Math.max(ax, bx) / pw) - x,
          height: share(1 - Math.min(ay, by) / ph) - y,
        };
      };
      const add = (box: NormalizedBBox, target: PdfLink['target'] | null) => {
        if (target && box.width > 0 && box.height > 0) links.push({ boxes: [box], target });
      };

      mod.pdfium.setValue(buf, 0, 'i32');
      while (links.length < MAX_LINKS_PER_PAGE && mod.FPDFLink_Enumerate(pagePtr, buf, buf + 4)) {
        const link = mod.pdfium.getValue(buf + 4, 'i32');
        // FS_RECTF: left, top, right, bottom.
        if (!mod.FPDFLink_GetAnnotRect(link, buf + 8)) continue;
        const side = (i: number) => mod.pdfium.getValue(buf + 8 + i * 4, 'float');
        add(boxOf(side(0), side(1), side(2), side(3)), this.linkTarget(link));
      }

      const textPage = mod.FPDFText_LoadPage(pagePtr);
      const web = textPage ? mod.FPDFLink_LoadWebLinks(textPage) : 0;
      if (web) {
        const annotated = links.flatMap((l) => l.boxes);
        const count = Math.min(mod.FPDFLink_CountWebLinks(web), MAX_LINKS_PER_PAGE);
        for (let i = 0; i < count; i++) {
          const url = webAddress(
            this.readUtf16((ptr, chars) => mod.FPDFLink_GetURL(web, i, ptr, chars)),
          );
          if (!url) continue;
          const at = (offset: number) => mod.pdfium.getValue(buf + offset, 'double');
          const boxes: NormalizedBBox[] = [];
          for (let r = 0; r < mod.FPDFLink_CountRects(web, i); r++) {
            // Left, top, right, bottom.
            if (mod.FPDFLink_GetRect(web, i, r, buf, buf + 8, buf + 16, buf + 24)) {
              boxes.push(boxOf(at(0), at(8), at(16), at(24)));
            }
          }
          const covered = boxes.some((b) =>
            annotated.some(
              (a) =>
                Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
                Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y),
            ),
          );
          if (boxes.length > 0 && !covered) links.push({ boxes, target: { url } });
        }
        mod.FPDFLink_CloseWebLinks(web);
      }
      if (textPage) mod.FPDFText_ClosePage(textPage);
      return links;
    } finally {
      free(buf);
      mod.FPDF_ClosePage(pagePtr);
    }
  }

  private linkTarget(link: number): PdfLink['target'] | null {
    const { mod, docPtr } = this;
    // Asked first: PDFium also gives a page for a link into another file, as if it were in this one.
    const action = mod.FPDFLink_GetAction(link);
    const type = action ? mod.FPDFAction_GetType(action) : ACTION_GO_TO;
    if (type === ACTION_URL) {
      const size = mod.FPDFAction_GetURIPath(docPtr, action, 0, 0);
      if (size <= 1) return null;
      const ptr = mod.pdfium.wasmExports.malloc(size);
      try {
        mod.FPDFAction_GetURIPath(docPtr, action, ptr, size);
        const url = webAddress(mod.pdfium.UTF8ToString(ptr));
        return url ? { url } : null;
      } finally {
        mod.pdfium.wasmExports.free(ptr);
      }
    }
    if (type !== ACTION_GO_TO) return null;
    const dest = mod.FPDFLink_GetDest(docPtr, link);
    const index = dest ? mod.FPDFDest_GetDestPageIndex(docPtr, dest) : -1;
    return index >= 0 && index < this.pageCount ? { page: index + 1, dest } : null;
  }

  /** `read` returns the length in characters, with the closing zero, and fills the buffer. */
  private readUtf16(read: (ptr: number, chars: number) => number): string {
    const chars = read(0, 0);
    if (chars <= 1) return '';
    const ptr = this.mod.pdfium.wasmExports.malloc(chars * 2);
    try {
      read(ptr, chars);
      return this.mod.pdfium.UTF16ToString(ptr);
    } finally {
      this.mod.pdfium.wasmExports.free(ptr);
    }
  }

  /** How far down its page a link leads, as a share of the height; null when it names only a page. */
  placeOf({ page, dest }: { page: number; dest: number }): number | null {
    if (this.disposed) return null;
    const pagePtr = this.mod.FPDF_LoadPage(this.docPtr, page - 1);
    if (!pagePtr) return null;
    const { malloc, free } = this.mod.pdfium.wasmExports;
    const buf = malloc(32);
    try {
      const has = this.mod.FPDFDest_GetLocationInPage(
        dest,
        buf,
        buf + 4,
        buf + 8,
        buf + 12,
        buf + 16,
        buf + 20,
      );
      if (!has || !this.mod.pdfium.getValue(buf + 4, 'i32')) return null;
      const hasX = this.mod.pdfium.getValue(buf, 'i32') !== 0;
      const x = hasX ? this.mod.pdfium.getValue(buf + 12, 'float') : 0;
      const y = this.mod.pdfium.getValue(buf + 16, 'float');
      const [, shownY] = this.shownOn(pagePtr, buf + 24)(x, y);
      return Math.max(0, Math.min(1, 1 - shownY / this.mod.FPDF_GetPageHeightF(pagePtr)));
    } finally {
      free(buf);
      this.mod.FPDF_ClosePage(pagePtr);
    }
  }

  getPageTextBoxes(pageNum: number): PdfTextBox[] {
    if (this.disposed) return [];
    const clampedPage = Math.max(1, Math.min(this.pageCount, pageNum));
    const pagePtr = this.mod.FPDF_LoadPage(this.docPtr, clampedPage - 1);
    if (!pagePtr) return [];
    const textPage = this.mod.FPDFText_LoadPage(pagePtr);
    try {
      if (!textPage) return [];
      const pw = this.mod.FPDF_GetPageWidthF(pagePtr);
      const ph = this.mod.FPDF_GetPageHeightF(pagePtr);
      const totalChars = this.mod.FPDFText_CountChars(textPage);
      if (totalChars <= 0 || pw <= 0 || ph <= 0) return [];

      // Words built from individual characters: PDFium's own rectangles can be one per letter
      // (letter-spaced headings), which made passages read "G r o u p e s".
      const count = Math.min(totalChars, MAX_CHARS_PER_PAGE);
      const chars: PdfChar[] = [];
      // Four doubles for a character's box, then two integers for a point on the page.
      const { pdfium } = this.mod;
      const read = pdfium.wasmExports;
      const buf = pdfium.wasmExports.malloc(40);
      const at = (index: number) => pdfium.HEAPF64[(buf >> 3) + index] ?? 0;
      try {
        const shown = this.shownOn(pagePtr, buf + 32);
        for (let i = 0; i < count; i++) {
          const code = read.FPDFText_GetUnicode(textPage, i);
          const text = code > 0 ? String.fromCodePoint(code) : '';
          const generated = read.FPDFText_IsGenerated(textPage, i) === 1;
          // Left, right, bottom, top.
          if (!read.FPDFText_GetCharBox(textPage, i, buf, buf + 8, buf + 16, buf + 24)) {
            chars.push({ text, left: 0, right: 0, bottom: 0, top: 0, fontSize: 0, generated });
            continue;
          }
          const [x1, y1] = shown(at(0), at(2));
          const [x2, y2] = shown(at(1), at(3));
          chars.push({
            text,
            left: Math.min(x1, x2),
            right: Math.max(x1, x2),
            bottom: Math.min(y1, y2),
            top: Math.max(y1, y2),
            fontSize: read.FPDFText_GetFontSize(textPage, i),
            generated,
          });
        }
      } finally {
        pdfium.wasmExports.free(buf);
      }
      const turned = turnBracketsIn(
        chars.map((char) => char.text),
        this.producer,
      );
      chars.forEach((char, i) => (char.text = turned[i]!));

      const boxes: PdfTextBox[] = [];
      for (const word of groupCharsIntoWords(joinHalves(chars))) {
        const nx = Math.max(0, Math.min(1, word.left / pw));
        const ny = Math.max(0, Math.min(1, 1 - word.top / ph));
        boxes.push({
          bbox: {
            x: nx,
            y: ny,
            width: Math.max(0.002, Math.min(1 - nx, (word.right - word.left) / pw)),
            height: Math.max(0.002, Math.min(1 - ny, (word.top - word.bottom) / ph)),
          },
          text: word.text,
          ...(word.openLeft ? { openLeft: true } : {}),
          ...(word.openRight ? { openRight: true } : {}),
        });
      }
      return boxes;
    } finally {
      if (textPage) this.mod.FPDFText_ClosePage(textPage);
      this.mod.FPDF_ClosePage(pagePtr);
    }
  }

  extractBoundedText(pageNum: number, bbox: NormalizedBBox): string {
    if (this.disposed) return '';
    const clampedPage = Math.max(1, Math.min(this.pageCount, pageNum));
    const pagePtr = this.mod.FPDF_LoadPage(this.docPtr, clampedPage - 1);
    if (!pagePtr) return '';
    const textPage = this.mod.FPDFText_LoadPage(pagePtr);
    try {
      if (!textPage) return '';
      const [left, top, right, bottom] = this.sidesInPdf(pagePtr, bbox);
      const len = this.mod.FPDFText_GetBoundedText(textPage, left, top, right, bottom, 0, 0);
      if (len <= 0) return '';
      const buf = this.mod.pdfium.wasmExports.malloc((len + 1) * 2);
      try {
        this.mod.FPDFText_GetBoundedText(textPage, left, top, right, bottom, buf, len + 1);
        return normalizePdfText(this.mod.pdfium.UTF16ToString(buf), this.producer);
      } finally {
        this.mod.pdfium.wasmExports.free(buf);
      }
    } finally {
      if (textPage) this.mod.FPDFText_ClosePage(textPage);
      this.mod.FPDF_ClosePage(pagePtr);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mod.FPDF_CloseDocument(this.docPtr);
    this.mod.pdfium.wasmExports.free(this.filePtr);
  }
}
