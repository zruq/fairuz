import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { init as initPdfium, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import {
  type CaptureProfile,
  joinHalves,
  type NormalizedBBox,
  normalizePdfText,
  type Passage,
  type Spot,
  type ScriptDirection,
  type TocEntry,
  turnBrackets,
  turnBracketsIn,
} from '@fairuz/contracts';
import type { SpeakerNotes } from '../documents/speaker-notes.ts';
import { placeImage, readImageHeader } from './image-pages.ts';
import { drawInk, type DrawnOver } from './draw-ink.ts';
import { type DrawnRegion, drawRegion, type PageInPixels } from './draw-region.ts';
import { cleanPageLabels } from './page-labels.ts';
import {
  hasRtlLetters,
  matchPassage,
  runningLines,
  type PageChar,
  pageText,
  type PassageMatch,
  union,
} from './passage-match.ts';
import { matchSearch } from './search-match.ts';
import { encodeRgbaToPng } from './png-encoder.ts';
import { producerOf } from './producer.ts';
import { savePdf } from './save-pdf.ts';
import { putNotesUnderSlides } from './slide-notes.ts';
import { userError } from '../user-error.ts';

/** In the names of pictures, which another version can draw in another way. */
const PDFIUM_RENDERER_VERSION = 'pdfium-2.15.1';

/** Very long pages (dense tables, indexes) are searched for a passage up to here. */
const MAX_MATCHED_CHARS = 20_000;
/** A heading's action that leads to a place in the same PDF, as PDFium numbers it. */
const ACTION_GO_TO = 1;
/** Read however long it takes: an import judges a PDF by them. */
const MIN_PAGES_READ = 5;
/** FPDF_PAGEOBJ_TEXT. */
const TEXT_OBJECT = 1;
/** How far boxes of one size may differ from being stored as short numbers. */
const ROUNDING = 4e-6;

const RTL_CHAR_RE =
  /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const LTR_CHAR_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/g;
const MATH_SYMBOL_RE = /[α-ωΑ-Ω∀-⋿∑∫√∞≈≠≤≥∈∉⊂⊃⊆⊇→←↔⇒⇔λμσπθφψδΔΩ‖×÷±∂∇]/g;

export interface PdfInspectionResult {
  pageCount: number;
  toc: TocEntry[];
  /** Printed page numbers; see `page-labels.ts`. */
  pageLabels: string[];
  captureProfile: CaptureProfile;
  isScanned: boolean;
  scriptDirection: ScriptDirection;
  samplePages: Array<{ pageNum: number; text: string }>;
}

/** The room of characters that share one glyph, over which PDFium spreads them evenly. */
function sharedBox(chars: readonly PageChar[]): NormalizedBBox | null {
  const [first] = chars;
  if (!first?.box) return null;
  const { y, width, height } = first.box;
  let all = first.box;
  for (const { box } of chars) {
    const same = (a: number | undefined, b: number) => Math.abs((a ?? 1) - b) < ROUNDING;
    if (!box || !same(box.width, width) || !same(box.y, y) || !same(box.height, height))
      return null;
    all = union(all, box);
  }
  const isSpread = Math.abs(all.width - width * chars.length) < ROUNDING * chars.length;
  return isSpread || Math.abs(all.width - width) < ROUNDING ? all : null;
}

/** Whether the middle of the narrower box is above, below or inside the wider one. */
function isOver(a: NormalizedBBox, b: NormalizedBBox): boolean {
  const [narrow, wide] = a.width < b.width ? [a, b] : [b, a];
  const middle = narrow.x + narrow.width / 2;
  return middle >= wide.x && middle <= wide.x + wide.width;
}

/** Whether a dot may belong to a letter: it can also stand next to it. */
function isBeside(a: NormalizedBBox, b: NormalizedBBox): boolean {
  const gap = Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width);
  return gap <= Math.min(a.width, b.width);
}

export function detectScriptDirection(texts: string[]): ScriptDirection {
  const combined = texts.join('\n');
  const rtlCount = combined.match(RTL_CHAR_RE)?.length ?? 0;
  const ltrCount = combined.match(LTR_CHAR_RE)?.length ?? 0;
  const total = rtlCount + ltrCount;
  if (total < 8) return 'unknown';
  const rtlRatio = rtlCount / total;
  if (rtlRatio >= 0.7) return 'rtl';
  if (rtlRatio >= 0.12) return 'mixed';
  return 'ltr';
}

export function classifyCaptureProfileFromTexts(
  pageTexts: string[],
  pageCount: number,
): Pick<PdfInspectionResult, 'captureProfile' | 'isScanned'> {
  if (pageCount === 0 || pageTexts.length === 0) {
    return { captureProfile: 'vision_first', isScanned: true };
  }

  const combined = pageTexts.join('\n');
  const trimmedLengths = pageTexts.map((t) => t.replace(/\s+/g, '').length);
  const avgChars = trimmedLengths.reduce((sum, n) => sum + n, 0) / trimmedLengths.length;

  // Scanned or image-heavy PDF with little/no embedded text layer
  if (avgChars < 24) {
    return { captureProfile: 'vision_first', isScanned: true };
  }

  // RTL script risk (Arabic / Hebrew / Syriac — PDFium/PDF.js ToUnicode & visual ordering risk)
  const rtlMatches = combined.match(RTL_CHAR_RE);
  if ((rtlMatches?.length ?? 0) >= 8) {
    return { captureProfile: 'vision_first', isScanned: false };
  }

  // High notation / math symbol density
  const nonWsLen = Math.max(1, combined.replace(/\s+/g, '').length);
  const mathSymbols = combined.match(MATH_SYMBOL_RE)?.length ?? 0;
  const asciiMathOps = (combined.match(/[=^_{}\\]/g) ?? []).length;
  const mathRatio = (mathSymbols * 3 + asciiMathOps) / nonWsLen;
  if (mathSymbols >= 6 || mathRatio >= 0.08) {
    return { captureProfile: 'vision_first', isScanned: false };
  }

  return { captureProfile: 'text_first', isScanned: false };
}

export function computeCropRenderCacheKey(input: {
  pdfSha256: string;
  pageNum: number;
  bbox: NormalizedBBox;
  dpi: number;
}): string {
  const { bbox } = input;
  const key = [
    input.pdfSha256,
    String(input.pageNum),
    ...[bbox.x, bbox.y, bbox.width, bbox.height].map((side) => side.toFixed(4)),
    String(input.dpi),
    PDFIUM_RENDERER_VERSION,
  ].join(':');
  const digest = createHash('sha256').update(key).digest('hex').slice(0, 24);
  return `render_${digest}`;
}

/**
 * The id of a passage: the same one for the same place, so that a note on it and a message about it
 * are about one thing. It is saved with both, so what goes into it never changes, and nothing does
 * that can: with the version of PDFium in it, the next one would give every passage a second id.
 */
export function computeDeterministicCropId(input: {
  projectId: string;
  resourceId: string;
  /** Of its file. */
  sha256: string;
  pageNum: number;
  spot: Spot;
  dpi: number;
  /** `mark`: made by the tutor. Never the learner's highlight of the same words. */
  kind?: 'crop' | 'mark' | 'note' | `of-${string}`;
}): string {
  const { spot } = input;
  const sides = (box: NormalizedBBox) =>
    [box.x, box.y, box.width, box.height].map((side) => side.toFixed(4)).join();
  const key = [
    input.projectId,
    input.resourceId,
    input.sha256,
    String(input.pageNum),
    // With its lines: two passages that start and end elsewhere can share the box around them.
    ...(spot.in === 'page'
      ? [spot.bbox, ...spot.boxes].map(sides)
      : [[spot.part, spot.start, spot.end, spot.picture ?? ''].join()]),
    String(input.dpi),
  ].join(':');
  const digest = createHash('sha256').update(key).digest('hex').slice(0, 24);
  return `${input.kind ?? 'crop'}_${digest}`;
}

/** Whether an object of a page is a bitmap, or a group with one in it. */
function hasBitmap(mod: WrappedPdfiumModule, object: number): boolean {
  const type = mod.FPDFPageObj_GetType(object);
  if (type !== FORM_OBJECT) return type === IMAGE_OBJECT;
  const count = mod.FPDFFormObj_CountObjects(object);
  for (let i = 0; i < count; i++) {
    if (hasBitmap(mod, mod.FPDFFormObj_GetObject(object, i))) return true;
  }
  return false;
}

type PdfiumModuleWithHeap = WrappedPdfiumModule & {
  pdfium: WrappedPdfiumModule['pdfium'] & {
    HEAPU8: Uint8Array;
    /** What is asked for every character: going through the wrapper takes several times as long. */
    wasmExports: Pick<
      WrappedPdfiumModule,
      | 'FPDFText_GetUnicode'
      | 'FPDFText_GetCharBox'
      | 'FPDFText_GetLooseCharBox'
      | 'FPDFText_GetTextObject'
    >;
  };
};

/** PDFium's FPDF_PAGEOBJ_IMAGE and FPDF_PAGEOBJ_FORM; a form holds further objects. */
/** Steps across a page when a place on it is worked out, which PDFium counts in whole numbers. */
const STEPS_PER_PAGE = 100_000_000;

/**
 * An area of the page as shown, in the PDF's own coordinates, which start elsewhere on a page that
 * is cropped or has notes below it, and run another way on one that is turned.
 */
function sidesInPdf(
  mod: PdfiumModuleWithHeap,
  pagePtr: number,
  { x, y, width, height }: NormalizedBBox,
): [left: number, top: number, right: number, bottom: number] {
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

const IMAGE_OBJECT = 3;
const FORM_OBJECT = 5;

/**
 * The characters of a page that were read from its picture: in place of the file's own, or
 * besides them.
 */
export type SeenChars = (pageNum: number) => { chars: PageChar[]; adds: boolean } | null;

interface OpenDocument {
  mod: PdfiumModuleWithHeap;
  /** The bytes of the file, which PDFium reads from as long as it is open. */
  filePtr: number;
  size: number;
  docPtr: number;
}

const KEPT_OPEN_MS = 10_000;

async function startPdfium(): Promise<PdfiumModuleWithHeap> {
  const req = createRequire(import.meta.url);
  const rawWasm = readFileSync(req.resolve('@embedpdf/pdfium/pdfium.wasm'));
  const wasmBinary = rawWasm.buffer.slice(
    rawWasm.byteOffset,
    rawWasm.byteOffset + rawWasm.byteLength,
  );
  const mod = (await initPdfium({ wasmBinary })) as PdfiumModuleWithHeap;
  mod.PDFiumExt_Init();
  return mod;
}

export class PdfiumService {
  private started: Promise<PdfiumModuleWithHeap> | null = null;
  /** The file that was drawn from last. */
  private kept: OpenDocument | null = null;
  private lettingGo: NodeJS.Timeout | undefined;

  /**
   * Does something with PDFium. It gives up on some files, such as one that draws itself without end,
   * and then it works for no other file either: the next one gets a new PDFium.
   */
  private async withPdfium<T>(work: (mod: PdfiumModuleWithHeap) => T | Promise<T>): Promise<T> {
    const started = (this.started ??= startPdfium());
    // Whether it gave up on another file while this one waited. It has no memory left then, which can
    // look like any error.
    const isGone = () => this.started !== started;
    try {
      const mod = await started;
      if (!isGone()) return await work(mod);
    } catch (err) {
      if (isGone()) return this.withPdfium(work);
      if (!(err instanceof Error && err.name === 'RuntimeError')) throw err;
      this.started = null;
      this.kept = null;
      throw userError('pdf_unreadable', {}, `PDFium gave up on the PDF: ${err.message}`);
    }
    return this.withPdfium(work);
  }

  private open(mod: PdfiumModuleWithHeap, pdfBytes: Uint8Array): OpenDocument {
    const filePtr = mod.pdfium.wasmExports.malloc(pdfBytes.byteLength);
    if (!filePtr) {
      throw new Error('Failed to allocate WASM memory for PDF document');
    }
    mod.pdfium.HEAPU8.set(pdfBytes, filePtr);
    const docPtr = mod.FPDF_LoadMemDocument(filePtr, pdfBytes.byteLength, '');
    if (!docPtr) {
      mod.pdfium.wasmExports.free(filePtr);
      throw userError(
        'pdf_unreadable',
        {},
        'Unable to parse PDF document (invalid or encrypted PDF)',
      );
    }
    return { mod, filePtr, docPtr, size: pdfBytes.byteLength };
  }

  private close({ mod, filePtr, docPtr }: OpenDocument): void {
    mod.FPDF_CloseDocument(docPtr);
    mod.pdfium.wasmExports.free(filePtr);
  }

  private withDocument<T>(
    pdfBytes: Uint8Array,
    fn: (mod: PdfiumModuleWithHeap, docPtr: number) => T | Promise<T>,
  ): Promise<T> {
    return this.withPdfium(async (mod) => {
      // A large file is not in memory twice.
      this.letGo();
      const document = this.open(mod, pdfBytes);
      try {
        return await fn(mod, document.docPtr);
      } finally {
        this.close(document);
      }
    });
  }

  /**
   * Draws in the file that was drawn from last, when it is the same: pages are asked for one after
   * another, and to open a file can take longer than to draw a page. Nothing here waits, so nobody
   * can let go of the file in the middle of a drawing.
   */
  private drawIn(
    pdfBytes: Uint8Array,
    draw: (mod: PdfiumModuleWithHeap, docPtr: number) => DrawnRegion,
  ): Promise<DrawnRegion> {
    return this.withPdfium((mod) => {
      clearTimeout(this.lettingGo);
      this.lettingGo = setTimeout(() => this.letGoLater(), KEPT_OPEN_MS).unref();
      const { kept } = this;
      const isSame =
        kept?.mod === mod &&
        kept.size === pdfBytes.byteLength &&
        Buffer.from(mod.pdfium.HEAPU8.buffer, kept.filePtr, kept.size).equals(pdfBytes);
      if (kept && isSame) return draw(mod, kept.docPtr);
      this.letGo();
      this.kept = this.open(mod, pdfBytes);
      return draw(mod, this.kept.docPtr);
    });
  }

  private letGo(): void {
    const { kept } = this;
    // First, so that one that can't be closed is not tried again for every other file.
    this.kept = null;
    if (kept) this.close(kept);
  }

  /** Nobody waits for this, so what goes wrong here would end the server. */
  private letGoLater(): void {
    if (!this.kept) return;
    this.withPdfium(() => this.letGo()).catch((err: unknown) => {
      console.error('[fairuz] could not close a PDF:', err);
    });
  }

  private withTextPage<T>(
    mod: WrappedPdfiumModule,
    docPtr: number,
    pageNum: number,
    otherwise: T,
    read: (pagePtr: number, textPage: number) => T,
  ): T {
    const pagePtr = mod.FPDF_LoadPage(docPtr, pageNum - 1);
    if (!pagePtr) return otherwise;
    const textPage = mod.FPDFText_LoadPage(pagePtr);
    try {
      return textPage ? read(pagePtr, textPage) : otherwise;
    } finally {
      if (textPage) mod.FPDFText_ClosePage(textPage);
      mod.FPDF_ClosePage(pagePtr);
    }
  }

  /** A page's text; its right-to-left lines are put back in order, see `pageText`. */
  private readPageText(mod: PdfiumModuleWithHeap, docPtr: number, pageNum: number): string {
    return this.withTextPage(mod, docPtr, pageNum, '', (pagePtr, textPage) => {
      const stored = this.storedText(mod, textPage);
      if (!hasRtlLetters(stored)) return stored;
      const producer = producerOf(mod, docPtr);
      if (stored.length > MAX_MATCHED_CHARS || !this.isUpright(mod, pagePtr, textPage)) {
        return turnBrackets(stored, producer);
      }
      const { chars, aspect } = this.charsOnPage(mod, pagePtr, textPage, producer);
      return pageText(chars, aspect);
    });
  }

  /** Whether most of the text is level on the page as shown, not on its side or upside down. */
  private isUpright(mod: WrappedPdfiumModule, pagePtr: number, textPage: number): boolean {
    // Both clockwise.
    const turned = mod.FPDFPage_GetRotation(pagePtr) * (Math.PI / 2);
    const count = mod.FPDFText_CountChars(textPage);
    const step = Math.max(1, Math.floor(count / 50));
    let level = 0;
    let all = 0;
    for (let i = 0; i < count; i += step) {
      const angle = mod.FPDFText_GetCharAngle(textPage, i);
      if (angle < 0 || !mod.FPDFText_GetTextObject(textPage, i)) continue;
      all++;
      if (Math.cos(angle + turned) > 0.9) level++;
    }
    return level * 2 >= all;
  }

  private storedText(mod: WrappedPdfiumModule, textPage: number): string {
    const charCount = mod.FPDFText_CountChars(textPage);
    if (charCount <= 0) return '';
    const buf = mod.pdfium.wasmExports.malloc((charCount + 1) * 2);
    try {
      mod.FPDFText_GetText(textPage, 0, charCount, buf);
      return mod.pdfium.UTF16ToString(buf);
    } finally {
      mod.pdfium.wasmExports.free(buf);
    }
  }

  private readPageChars(
    mod: PdfiumModuleWithHeap,
    docPtr: number,
    pageNum: number,
    seen?: SeenChars,
  ): { chars: PageChar[]; aspect: number } {
    const stored = this.withTextPage(
      mod,
      docPtr,
      pageNum,
      { chars: [], aspect: 1 },
      (pagePtr, textPage) => this.charsOnPage(mod, pagePtr, textPage, producerOf(mod, docPtr)),
    );
    const read = seen?.(pageNum);
    if (!read) return stored;
    if (!read.adds || stored.chars.length === 0) return { ...stored, chars: read.chars };
    return { ...stored, chars: [...stored.chars, { text: '\n', box: null }, ...read.chars] };
  }

  /** A page's characters with their boxes, and its shape as shown (rotated, cropped). */
  private charsOnPage(
    mod: PdfiumModuleWithHeap,
    pagePtr: number,
    textPage: number,
    producer: string,
  ): { chars: PageChar[]; aspect: number } {
    const pdfium = mod.pdfium.wasmExports;
    const buf = pdfium.malloc(40);
    try {
      const pageWidth = mod.FPDF_GetPageWidthF(pagePtr);
      const height = mod.FPDF_GetPageHeightF(pagePtr);
      const aspect = height > 0 ? pageWidth / height : 1;
      const span = Math.max(Math.min(pageWidth, height), 1);
      const corner = (x: number, y: number): [number, number] => {
        const size = STEPS_PER_PAGE;
        mod.FPDF_PageToDevice(pagePtr, 0, 0, size, size, 0, x, y, buf + 32, buf + 36);
        const share = (ptr: number) => mod.pdfium.getValue(ptr, 'i32') / size;
        return [share(buf + 32), share(buf + 36)];
      };
      const [x0, y0] = corner(0, 0);
      const [xRight, yRight] = corner(span, 0);
      const [xUp, yUp] = corner(0, span);
      const clamp = (share: number) => Math.max(0, Math.min(1, share));
      /** A point of the page as shown, in shares of its width and height. */
      const shown = (x: number, y: number): [number, number] => [
        clamp(x0 + ((xRight - x0) * x + (xUp - x0) * y) / span),
        clamp(y0 + ((yRight - y0) * x + (yUp - y0) * y) / span),
      ];
      const boxBetween = (
        left: number,
        lower: number,
        right: number,
        upper: number,
        flat = false,
      ): NormalizedBBox | null => {
        const [x1, y1] = shown(left, lower);
        const [x2, y2] = shown(right, upper);
        const width = Math.abs(x2 - x1);
        const boxHeight = Math.abs(y2 - y1);
        return width > 0 && (boxHeight > 0 || flat)
          ? { x: Math.min(x1, x2), y: Math.min(y1, y2), width, height: boxHeight }
          : null;
      };
      const boxAt = (index: number, flat: boolean) => {
        if (!pdfium.FPDFText_GetCharBox(textPage, index, buf, buf + 8, buf + 16, buf + 24))
          return null;
        const at = (offset: number) => mod.pdfium.getValue(buf + offset, 'double');
        return boxBetween(at(0), at(16), at(8), at(24), flat);
      };
      const cellAt = (index: number) => {
        // FS_RECTF: left, top, right, bottom.
        if (!pdfium.FPDFText_GetLooseCharBox(textPage, index, buf)) return null;
        const at = (offset: number) => mod.pdfium.getValue(buf + offset, 'float');
        return boxBetween(at(0), at(12), at(8), at(4));
      };
      let chars: PageChar[] = [];
      const count = Math.min(mod.FPDFText_CountChars(textPage), MAX_MATCHED_CHARS);
      for (let i = 0; i < count; i++) {
        const code = pdfium.FPDFText_GetUnicode(textPage, i);
        const text = code > 0 ? String.fromCodePoint(code) : '\ufffd';
        chars.push({
          text,
          box: boxAt(i, text === ' ' || text === '\u00a0'),
          cell: cellAt(i),
        });
      }
      if (chars.some((c) => hasRtlLetters(c.text))) {
        const turned = turnBracketsIn(
          chars.map((c) => c.text),
          producer,
        );
        chars.forEach((char, i) => (char.text = turned[i]!));
        chars = this.joinLetterParts(mod, pagePtr, textPage, chars, (object) => {
          // Left, bottom, right, top.
          if (!mod.FPDFPageObj_GetBounds(object, buf, buf + 4, buf + 8, buf + 12)) return null;
          const at = (offset: number) => mod.pdfium.getValue(buf + offset, 'float');
          return boxBetween(at(0), at(4), at(8), at(12));
        });
      }
      return { chars: joinHalves(chars), aspect };
    } finally {
      mod.pdfium.wasmExports.free(buf);
    }
  }

  /**
   * Gives each right-to-left letter its whole place. Many PDFs draw one in parts (its body, its
   * dots, its vowel marks) and say which text they stand for together. PDFium then takes the box
   * of the first part only, shares it out between the letter and its marks, or reports the letter
   * once per part.
   */
  private joinLetterParts(
    mod: PdfiumModuleWithHeap,
    pagePtr: number,
    textPage: number,
    chars: PageChar[],
    boundsOf: (object: number) => NormalizedBBox | null,
  ): PageChar[] {
    const charsOf = new Map<number, PageChar[]>();
    chars.forEach((char, i) => {
      const object = mod.pdfium.wasmExports.FPDFText_GetTextObject(textPage, i);
      const others = charsOf.get(object);
      if (others) others.push(char);
      else if (object) charsOf.set(object, [char]);
    });
    /** What each text object of the page stands for, and the room it takes. */
    const parts: Array<{ chars: PageChar[]; text: string; box: NormalizedBBox | null }> = [];
    const count = mod.FPDFPage_CountObjects(pagePtr);
    for (let i = 0; i < count; i++) {
      const object = mod.FPDFPage_GetObject(pagePtr, i);
      if (mod.FPDFPageObj_GetType(object) !== TEXT_OBJECT) continue;
      const own = charsOf.get(object) ?? [];
      const box = own.length > 0 ? sharedBox(own) : boundsOf(object);
      parts.push({ chars: own, text: own.map((c) => c.text).join(''), box });
    }
    const repeated = new Set<PageChar>();
    let letter: (typeof parts)[number] | null = null;
    parts.forEach((part, i) => {
      const { chars: own, text, box } = part;
      const next = parts[i + 1];
      let grown: typeof letter = null;
      if (own.length > 0) {
        if (letter?.box && letter.text.includes(text) && (!box || isOver(letter.box, box))) {
          for (const char of own) repeated.add(char);
          grown = letter;
        } else {
          letter = box && hasRtlLetters(text) ? part : null;
          if (own.length > 1) grown = letter;
        }
      } else if (box && letter?.box && isOver(letter.box, box)) {
        grown = letter;
      } else if (box && next?.box && hasRtlLetters(next.text) && isOver(next.box, box)) {
        grown = next;
      } else if (box && letter?.box && letter.chars.length > 1 && isBeside(letter.box, box)) {
        grown = letter;
      }
      if (!grown?.box) return;
      if (box) grown.box = union(grown.box, box);
      for (const char of grown.chars) {
        char.box = grown.box;
        char.cell = grown.box;
      }
    });
    return repeated.size === 0 ? chars : chars.filter((c) => !repeated.has(c));
  }

  /** Where a passage is on a page, looking for its end on the following page too. */
  async findPassage(
    pdfBytes: Uint8Array,
    pageNum: number,
    passage: Passage,
    seen?: SeenChars,
  ): Promise<PassageMatch> {
    const [match] = await this.findPassages(pdfBytes, [{ pageNum, passage }], seen);
    return match!;
  }

  /** The same for several, each page read once. */
  async findPassages(
    pdfBytes: Uint8Array,
    wanted: ReadonlyArray<{ pageNum: number; passage: Passage }>,
    seen?: SeenChars,
    takesFirst = false,
  ): Promise<PassageMatch[]> {
    return this.withDocument(pdfBytes, (mod, docPtr) => {
      const lastPage = mod.FPDF_GetPageCount(docPtr);
      const read = new Map<number, ReturnType<typeof this.readPageChars>>();
      const charsOf = (pageNum: number) => {
        const page = read.get(pageNum) ?? this.readPageChars(mod, docPtr, pageNum, seen);
        read.set(pageNum, page);
        return page;
      };
      return wanted.map(({ pageNum, passage }) => {
        const { chars, aspect } = charsOf(pageNum);
        const next = passage.lastWords && pageNum < lastPage ? charsOf(pageNum + 1).chars : [];
        return matchPassage(chars, passage, { next, aspect, takesFirst });
      });
    });
  }

  /** Where a search finds something on a page. */
  async findSearchMatches(
    pdfBytes: Uint8Array,
    pageNum: number,
    query: string,
    seen?: SeenChars,
  ): Promise<NormalizedBBox[]> {
    return this.withDocument(pdfBytes, (mod, docPtr) => {
      const { chars, aspect } = this.readPageChars(mod, docPtr, pageNum, seen);
      return matchSearch(chars, query, aspect);
    });
  }

  private readOutline(mod: WrappedPdfiumModule, docPtr: number, pageCount: number): TocEntry[] {
    const entries: TocEntry[] = [];
    // The same as the reader's.
    const maxEntries = 5000;
    const maxVisited = 20_000;
    let visited = 0;
    const seen = new Set<number>();

    const walk = (parentPtr: number, level: number) => {
      if (entries.length >= maxEntries || visited >= maxVisited || level > 6) return;
      let bm = mod.FPDFBookmark_GetFirstChild(docPtr, parentPtr);
      while (bm && entries.length < maxEntries && visited < maxVisited) {
        if (seen.has(bm)) break;
        seen.add(bm);
        visited++;
        const titleBytes = mod.FPDFBookmark_GetTitle(bm, 0, 0);
        let title = '';
        if (titleBytes > 2) {
          const buf = mod.pdfium.wasmExports.malloc(titleBytes);
          try {
            mod.FPDFBookmark_GetTitle(bm, buf, titleBytes);
            title = mod.pdfium.UTF16ToString(buf).trim();
          } finally {
            mod.pdfium.wasmExports.free(buf);
          }
        }
        // PDFium gives the page of a heading that leads to another file as if it were in this one.
        const action = mod.FPDFBookmark_GetAction(bm);
        const here = !action || mod.FPDFAction_GetType(action) === ACTION_GO_TO;
        const dest = here ? mod.FPDFBookmark_GetDest(docPtr, bm) : 0;
        const rawPageIdx = dest ? mod.FPDFDest_GetDestPageIndex(docPtr, dest) : -1;
        const pageNum = rawPageIdx >= 0 && rawPageIdx < pageCount ? rawPageIdx + 1 : null;
        const at = entries.length;
        if (title) entries.push({ title, pageNum: pageNum ?? 1, level });
        walk(bm, level + 1);
        if (title && pageNum === null) {
          // It leads nowhere itself: a heading starts where its first part does, others are left out.
          const [heading, part] = entries.slice(at, at + 2);
          if (heading && part) heading.pageNum = part.pageNum;
          else entries.splice(at, 1);
        }
        bm = mod.FPDFBookmark_GetNextSibling(docPtr, bm);
      }
    };

    walk(0, 1);
    return entries;
  }

  private readLabels(mod: WrappedPdfiumModule, docPtr: number): string[] {
    const pageCount = mod.FPDF_GetPageCount(docPtr);
    // Room for any label worth keeping; PDFium leaves the buffer alone when one is longer.
    const bufBytes = 128;
    const buf = mod.pdfium.wasmExports.malloc(bufBytes);
    try {
      const labels: string[] = [];
      for (let i = 0; i < pageCount; i++) {
        const bytes = mod.FPDF_GetPageLabel(docPtr, i, buf, bufBytes);
        labels.push(bytes > 2 && bytes <= bufBytes ? mod.pdfium.UTF16ToString(buf) : '');
      }
      return cleanPageLabels(labels);
    } finally {
      mod.pdfium.wasmExports.free(buf);
    }
  }

  async inspectPdf(
    pdfBytes: Uint8Array,
    maxIndexedPages = 500,
    maxMs = Number.POSITIVE_INFINITY,
  ): Promise<PdfInspectionResult> {
    return this.withDocument(pdfBytes, (mod, docPtr) => {
      const pageCount = mod.FPDF_GetPageCount(docPtr);
      const toc = this.readOutline(mod, docPtr, pageCount);
      const sampleCount = Math.min(pageCount, Math.max(1, maxIndexedPages));
      const samplePages = this.readPagesUpTo(mod, docPtr, 1, sampleCount, maxMs);
      const heuristicInputs = samplePages.slice(0, MIN_PAGES_READ).map((p) => p.text);
      const { captureProfile, isScanned } = classifyCaptureProfileFromTexts(
        heuristicInputs,
        pageCount,
      );
      const scriptDirection = detectScriptDirection(heuristicInputs);
      return {
        pageCount,
        toc,
        pageLabels: this.readLabels(mod, docPtr),
        captureProfile,
        isScanned,
        scriptDirection,
        samplePages,
      };
    });
  }

  /**
   * The text of up to `count` pages from `firstPage` on, or of fewer when they take longer than
   * `maxMs`: nothing else in the app runs meanwhile.
   */
  async readPageTexts(
    pdfBytes: Uint8Array,
    firstPage: number,
    count: number,
    maxMs = Number.POSITIVE_INFINITY,
  ): Promise<Array<{ pageNum: number; text: string }>> {
    return this.withDocument(pdfBytes, (mod, docPtr) => {
      const last = Math.min(mod.FPDF_GetPageCount(docPtr), firstPage + count - 1);
      return this.readPagesUpTo(mod, docPtr, firstPage, last, maxMs);
    });
  }

  private readPagesUpTo(
    mod: PdfiumModuleWithHeap,
    docPtr: number,
    first: number,
    last: number,
    maxMs: number,
  ): Array<{ pageNum: number; text: string }> {
    const until = performance.now() + maxMs;
    const pages: Array<{ pageNum: number; text: string }> = [];
    for (let pageNum = first; pageNum <= last; pageNum++) {
      if (pages.length >= MIN_PAGES_READ && performance.now() > until) break;
      pages.push({ pageNum, text: this.readPageText(mod, docPtr, pageNum) });
    }
    return pages;
  }

  /**
   * A PDF with one picture per page. A JPEG goes in as it is, so nothing of a photo is lost.
   * `readImage` is asked for one at a time, since together they can be hundreds of megabytes.
   */
  async imagesToPdf(
    count: number,
    readImage: (index: number) => Promise<{ bytes: Uint8Array; turns: number }>,
  ): Promise<Buffer> {
    return this.withPdfium(async (mod) => {
      const docPtr = mod.FPDF_CreateNewDocument();
      if (!docPtr) throw new Error('Failed to create a PDF document');
      try {
        for (let i = 0; i < count; i++) {
          const { bytes, turns } = await readImage(i);
          if (!this.addImagePage(mod, docPtr, i, bytes, turns)) {
            throw userError('image_unreadable', { page: i + 1 }, `Unreadable image ${i + 1}`);
          }
        }
        return savePdf(mod, docPtr);
      } finally {
        mod.FPDF_CloseDocument(docPtr);
      }
    });
  }

  async putNotesUnderSlides(
    slides: Uint8Array,
    printed: Uint8Array,
    notes: SpeakerNotes,
  ): Promise<Buffer> {
    return this.withPdfium((mod) => putNotesUnderSlides(mod, slides, printed, notes));
  }

  /** False when the picture cannot be read. */
  private addImagePage(
    mod: PdfiumModuleWithHeap,
    docPtr: number,
    index: number,
    bytes: Uint8Array,
    turns: number,
  ): boolean {
    const header = readImageHeader(bytes);
    if (!header) return false;
    const { malloc, free } = mod.pdfium.wasmExports;
    const data = malloc(bytes.byteLength);
    const matrix = malloc(24);
    if (!data || !matrix) throw new Error('Failed to allocate WASM memory for an image');
    try {
      mod.pdfium.HEAPU8.set(bytes, data);
      const image = mod.FPDFPageObj_NewImageObj(docPtr);
      const set = header.type === 'jpeg' ? mod.EPDFImageObj_SetJpeg : mod.EPDFImageObj_SetPng;
      if (!set(docPtr, 0, image, data, bytes.byteLength)) {
        mod.FPDFPageObj_Destroy(image);
        return false;
      }
      const { pageWidth, pageHeight, matrix: values } = placeImage(header, turns);
      values.forEach((value, i) => mod.pdfium.setValue(matrix + i * 4, value, 'float'));
      mod.FPDFPageObj_SetMatrix(image, matrix);
      const pagePtr = mod.FPDFPage_New(docPtr, index, pageWidth, pageHeight);
      mod.FPDFPage_InsertObject(pagePtr, image);
      mod.FPDFPage_GenerateContent(pagePtr);
      mod.FPDF_ClosePage(pagePtr);
      return true;
    } finally {
      free(matrix);
      free(data);
    }
  }

  /**
   * Which of these pages have nothing printed on them. A page with a picture never counts as blank:
   * the scan of an empty page still shows its paper, and decoding it takes a fraction of a second.
   */
  async findBlankPages(pdfBytes: Uint8Array, pageNums: readonly number[]): Promise<number[]> {
    return this.withDocument(pdfBytes, async (mod, docPtr) => {
      const blank: number[] = [];
      for (const pageNum of pageNums) {
        // Everything else the server does waits while a page is looked at.
        await new Promise((resolve) => setImmediate(resolve));
        if (this.mayBeBlank(mod, docPtr, pageNum) && this.showsNothing(mod, docPtr, pageNum)) {
          blank.push(pageNum);
        }
      }
      return blank;
    });
  }

  /** False for a page with a picture, or one that cannot be opened. */
  private mayBeBlank(mod: WrappedPdfiumModule, docPtr: number, pageNum: number): boolean {
    const pagePtr = mod.FPDF_LoadPage(docPtr, pageNum - 1);
    if (!pagePtr) return false;
    try {
      const count = mod.FPDFPage_CountObjects(pagePtr);
      for (let i = 0; i < count; i++) {
        if (hasBitmap(mod, mod.FPDFPage_GetObject(pagePtr, i))) return false;
      }
      return true;
    } finally {
      mod.FPDF_ClosePage(pagePtr);
    }
  }

  private showsNothing(mod: PdfiumModuleWithHeap, docPtr: number, pageNum: number): boolean {
    const page = { x: 0, y: 0, width: 1, height: 1 };
    const { rgba } = this.renderRegion(mod, docPtr, pageNum, page, 36);
    const pixels = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength / 4);
    return pixels.every((pixel) => pixel === pixels[0]);
  }

  async renderPagePng(
    pdfBytes: Uint8Array,
    pageNum: number,
    dpi = 108,
    ink?: DrawnOver,
  ): Promise<{ png: Buffer; width: number; height: number }> {
    return this.renderCropPng(pdfBytes, pageNum, { x: 0, y: 0, width: 1, height: 1 }, dpi, ink);
  }

  async extractBoundedText(
    pdfBytes: Uint8Array,
    pageNum: number,
    bbox: NormalizedBBox,
  ): Promise<string> {
    return this.withDocument(pdfBytes, (mod, docPtr) => {
      const pageCount = mod.FPDF_GetPageCount(docPtr);
      if (pageNum < 1 || pageNum > pageCount) {
        return '';
      }
      const pagePtr = mod.FPDF_LoadPage(docPtr, pageNum - 1);
      if (!pagePtr) return '';
      const textPage = mod.FPDFText_LoadPage(pagePtr);
      try {
        if (!textPage) return '';
        const [left, top, right, bottom] = sidesInPdf(mod, pagePtr, bbox);
        const charLen = mod.FPDFText_GetBoundedText(textPage, left, top, right, bottom, 0, 0);
        if (charLen <= 0) return '';
        const buf = mod.pdfium.wasmExports.malloc((charLen + 1) * 2);
        try {
          mod.FPDFText_GetBoundedText(textPage, left, top, right, bottom, buf, charLen + 1);
          return normalizePdfText(mod.pdfium.UTF16ToString(buf), producerOf(mod, docPtr));
        } finally {
          mod.pdfium.wasmExports.free(buf);
        }
      } finally {
        if (textPage) mod.FPDFText_ClosePage(textPage);
        mod.FPDF_ClosePage(pagePtr);
      }
    });
  }

  /**
   * Renders the exact clipped region at the requested DPI using the same
   * FPDF_RenderPageBitmap parameters as the renderer (tried: the same to the last bit).
   */
  async renderCropPng(
    pdfBytes: Uint8Array,
    pageNum: number,
    bbox: NormalizedBBox,
    dpi = 216,
    ink?: DrawnOver,
  ): Promise<{ png: Buffer; width: number; height: number }> {
    const { rgba, width, height } = await this.drawIn(pdfBytes, (mod, docPtr) =>
      this.renderRegion(mod, docPtr, pageNum, bbox, dpi, ink),
    );
    return { png: await encodeRgbaToPng(rgba, width, height), width, height };
  }

  /** The pixels of a page, for what looks at them itself. */
  async renderPixels(
    pdfBytes: Uint8Array,
    pageNum: number,
    dpi: number,
    ink?: DrawnOver,
  ): Promise<DrawnRegion> {
    const all = { x: 0, y: 0, width: 1, height: 1 };
    return this.drawIn(pdfBytes, (mod, docPtr) =>
      this.renderRegion(mod, docPtr, pageNum, all, dpi, ink),
    );
  }

  /** The lines of running text on a page: long ones, close to another. */
  async runningLines(
    pdfBytes: Uint8Array,
    pageNum: number,
    seen?: SeenChars,
  ): Promise<NormalizedBBox[]> {
    return this.withDocument(pdfBytes, (mod, docPtr) => {
      const { chars, aspect } = this.readPageChars(mod, docPtr, pageNum, seen);
      return runningLines(chars, aspect);
    });
  }

  private renderRegion(
    mod: PdfiumModuleWithHeap,
    docPtr: number,
    pageNum: number,
    bbox: NormalizedBBox,
    dpi: number,
    ink: DrawnOver = { strokes: [] },
  ): DrawnRegion {
    const pageCount = mod.FPDF_GetPageCount(docPtr);
    if (pageNum < 1 || pageNum > pageCount) {
      throw userError(
        'page_out_of_range',
        { pageNum, pageCount },
        `Page ${pageNum} out of range (1..${pageCount})`,
      );
    }
    const over =
      ink.strokes.length > 0 || ink.lines?.length
        ? (bitmap: number, page: PageInPixels) => drawInk(mod, bitmap, ink, page)
        : undefined;
    return drawRegion(mod, docPtr, pageNum, bbox, dpi, over);
  }
}
