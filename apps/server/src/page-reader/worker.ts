/**
 * Opens one PDF, draws its pages and reads the text off the pictures, in a process of its
 * own: the file is one nobody has checked, and a page of it can take seconds or never end. It may
 * read that file and its own parts, and gives back text.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Script } from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { init } from '@embedpdf/pdfium';
import { type DrawnRegion, drawRegion, type PdfiumWithHeap } from '../pdf/draw-region.ts';
import type { ReadReply, ReadRequest } from './protocol.ts';
import { canBeRead } from './scripts.ts';

interface TesseractApi {
  Init(dataPath: string, models: string, engine: number): number;
  SetImageFile(exif: number, angle: number): number;
  SetRectangle(left: number, top: number, width: number, height: number): void;
  SetVariable(name: string, value: string): boolean;
  Recognize(monitor: null): number;
  GetTSVText(page: number): string;
}
interface Tesseract {
  TessBaseAPI: new () => TesseractApi;
  FS: { mkdir(path: string): void; writeFile(path: string, data: Uint8Array): void };
}
type LoadTesseract = (options: {
  locateFile: (file: string) => string;
  print: () => void;
  printErr: () => void;
}) => Promise<Tesseract>;

const MODELS_DIR = '/models';
const PICTURE = '/input';
/** The column of Tesseract's table that numbers what it found on a page. */
const BLOCK = 2;
/** Its columns with the left, top, width and height of a word, and the level of a word. */
const PLACE = 6;
const WORD_LEVEL = '5';
/** Tesseract's neural engine, the only one in this build. */
const LSTM_ONLY = 1;
/** How it goes about a picture: as a page, or as a single line. */
const [AS_PAGE, AS_LINE] = ['3', '7'];
/**
 * Tells ink from paper by what is around it (Sauvola). With one measure for the whole page, the dark
 * side of a photo and a shaded box are all ink.
 */
const BY_SURROUNDINGS = '2';
/** What is taken in around a line, in line heights: its box can cut dots off. */
const AROUND_LINE = 0.25;

/** A page is drawn as large as its text is best read, unless it is an odd size. */
const DPI = 200;
/** Along its longer side. */
const MIN_DOTS = 1700;
const MAX_DOTS = 2600;
/** More characters than any page has, except one made to take long. */
const MAX_CHARS = 20_000;

/**
 * The server ends this process when a page takes too long. When the server is gone, nobody does, and
 * no message is heard while a page is drawn: then it ends by itself after this long.
 */
const [longestMs = '', pdfPath = '', pdfiumWasm = '', tesseractDir = '', ...modelFiles] =
  process.argv.slice(2);
/** Of `READ_WITH`; the values are not brought in, as this file must stay small. */
const MODEL_NAMES = { latin: 'fra', both: 'ara+fra' };

const reply = (message: ReadReply) => process.send?.(message);

/** Runs on a clock of its own, which stops WebAssembly too. */
let task = () => {};
Object.defineProperty(globalThis, 'readerTask', { value: () => task() });
const script = new Script('readerTask()');
function withinLimit<T>(work: () => T): T {
  let result: T | undefined;
  task = () => void (result = work());
  try {
    script.runInThisContext({ timeout: Number(longestMs) });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') process.exit(1);
    throw err;
  }
  return result as T;
}

/** A grey picture in the plainest format Tesseract opens, from the colors of each dot. */
function greyPicture({ rgba, width, height }: DrawnRegion): Uint8Array {
  const header = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
  const picture = new Uint8Array(header.length + width * height);
  picture.set(header);
  for (let i = 0, at = header.length; at < picture.length; i += 4, at++) {
    picture[at] = (rgba[i]! * 77 + rgba[i + 1]! * 150 + rgba[i + 2]! * 29) >> 8;
  }
  return picture;
}

interface CharArea {
  char: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where the characters are that the file has for a page, in dots of its picture. */
function charAreas(
  mod: PdfiumWithHeap,
  docPtr: number,
  pageNum: number,
  { width, height }: DrawnRegion,
): CharArea[] {
  const page = mod.FPDF_LoadPage(docPtr, pageNum - 1);
  if (!page) return [];
  const text = mod.FPDFText_LoadPage(page);
  const buf = mod.pdfium.wasmExports.malloc(40);
  try {
    if (!text) return [];
    const dot = (x: number, y: number): [number, number] => {
      mod.FPDF_PageToDevice(page, 0, 0, width, height, 0, x, y, buf + 32, buf + 36);
      return [mod.pdfium.getValue(buf + 32, 'i32'), mod.pdfium.getValue(buf + 36, 'i32')];
    };
    const areas: CharArea[] = [];
    const count = Math.min(mod.FPDFText_CountChars(text), MAX_CHARS);
    for (let i = 0; i < count; i++) {
      if (!mod.FPDFText_GetCharBox(text, i, buf, buf + 8, buf + 16, buf + 24)) continue;
      const at = (offset: number) => mod.pdfium.getValue(buf + offset, 'double');
      const [x1, y1] = dot(at(0), at(16));
      const [x2, y2] = dot(at(8), at(24));
      const code = mod.FPDFText_GetUnicode(text, i);
      areas.push({
        // Some files do not say which letter it is.
        char: String.fromCodePoint(code > 0 ? code : 0xfffd),
        left: Math.max(0, Math.min(x1, x2)),
        top: Math.max(0, Math.min(y1, y2)),
        right: Math.min(width, Math.max(x1, x2)),
        bottom: Math.min(height, Math.max(y1, y2)),
      });
    }
    return areas;
  } finally {
    mod.pdfium.wasmExports.free(buf);
    if (text) mod.FPDFText_ClosePage(text);
    mod.FPDF_ClosePage(page);
  }
}

/** Paints over characters, in the color beside each. */
function hideText({ rgba, width, height }: DrawnRegion, areas: readonly CharArea[]): void {
  for (const area of areas) {
    // Ink reaches a little beyond the box.
    const edge = 2 + Math.round((area.bottom - area.top) / 8);
    const left = Math.max(0, area.left - edge);
    const top = Math.max(0, area.top - edge);
    const right = Math.min(width, area.right + edge);
    const bottom = Math.min(height, area.bottom + edge);
    if (right <= left || bottom <= top) continue;
    const beside = rgba.slice((top * width + left) * 4, (top * width + left) * 4 + 4);
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) rgba.set(beside, (y * width + x) * 4);
    }
  }
}

/** Dots to a cell of the map of where text is. */
const CELL = 4;
/** Places along a word that are looked at, and how many of them have to be on text. */
const PLACES_IN_WORD = [0.1, 0.3, 0.5, 0.7, 0.9];
const PLACES_ON_TEXT = 3;

/** What is in a cell of that map. */
const [TEXT, UNKNOWN] = [1, 2];

/**
 * Tells of a word whether it stands where the file has a text that can be read right: only such a
 * word says something about that text. One in a picture beside it does not, nor one that was made
 * out of letters the models do not know.
 */
function textFinder(
  { width, height }: DrawnRegion,
  areas: readonly CharArea[],
): (x: number, y: number, wide: number, high: number) => boolean {
  const columns = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const map = new Uint8Array(columns * rows);
  const cellOf = (x: number) => Math.min(columns - 1, Math.max(0, Math.floor(x / CELL)));
  const mark = (what: number, { left, top, right, bottom }: CharArea, around: number) => {
    const last = Math.min(rows - 1, Math.floor((bottom + around) / CELL));
    for (let row = Math.max(0, Math.floor((top - around) / CELL)); row <= last; row++) {
      map.fill(what, row * columns + cellOf(left), row * columns + cellOf(right) + 1);
    }
  };
  const shown = areas.filter(({ char, left, right }) => !/^\s$/u.test(char) && right > left);
  for (const area of shown) mark(TEXT, area, 0);
  // Over the others, and as high as the line: a low letter does not reach the middle of its word.
  for (const area of shown) {
    if (!canBeRead(area.char)) mark(UNKNOWN, area, (area.bottom - area.top) / 2);
  }
  return (x, y, wide, high) => {
    const row = Math.min(rows - 1, Math.floor((y + high / 2) / CELL)) * columns;
    const line = map.subarray(row + cellOf(x), row + cellOf(x + wide) + 1);
    if (line.includes(UNKNOWN)) return false;
    const on = PLACES_IN_WORD.filter((place) => map[row + cellOf(x + wide * place)] === TEXT);
    return on.length >= PLACES_ON_TEXT;
  };
}

/** A page as it is read: its picture, and where the file has text on it. */
interface OpenPage {
  drawn: DrawnRegion;
  isOnText: ReturnType<typeof textFinder>;
}

async function openPdf(): Promise<(request: ReadRequest) => OpenPage> {
  const bytes = readFileSync(pdfPath);
  const wasm = readFileSync(pdfiumWasm);
  const mod = (await init({
    wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength),
  })) as PdfiumWithHeap;
  mod.PDFiumExt_Init();
  const pointer = mod.pdfium.wasmExports.malloc(bytes.byteLength);
  if (!pointer) throw new Error('The file is too large');
  mod.pdfium.HEAPU8.set(bytes, pointer);
  const doc = withinLimit(() => mod.FPDF_LoadMemDocument(pointer, bytes.byteLength, ''));
  if (!doc) throw new Error('Not a PDF that can be opened');
  reply({ type: 'opened', sha256: createHash('sha256').update(bytes).digest('hex') });
  return ({ pageNum, onlyPictures }) => {
    const page = mod.FPDF_LoadPage(doc, pageNum - 1);
    if (!page) throw new Error(`There is no page ${pageNum}`);
    const inches = Math.max(mod.FPDF_GetPageWidthF(page), mod.FPDF_GetPageHeightF(page)) / 72;
    mod.FPDF_ClosePage(page);
    const dots = Math.min(MAX_DOTS, Math.max(MIN_DOTS, inches * DPI));
    const whole = { x: 0, y: 0, width: 1, height: 1 };
    const drawn = drawRegion(mod, doc, pageNum, whole, dots / Math.max(inches, 0.01));
    const areas = charAreas(mod, doc, pageNum, drawn);
    if (onlyPictures) hideText(drawn, areas);
    return { drawn, isOnText: textFinder(drawn, areas) };
  };
}

/** A part of Fairuz is not there or damaged, which is no fault of the page. */
class PartMissing extends Error {}

async function loadTesseract(): Promise<(picture: DrawnRegion, request: ReadRequest) => string> {
  const load = createRequire(import.meta.url)(
    join(tesseractDir, 'tesseract-core-simd-lstm.js'),
  ) as LoadTesseract;
  const tesseract = await load({
    locateFile: (file) => join(tesseractDir, file),
    print: () => {},
    printErr: () => {},
  });
  tesseract.FS.mkdir(MODELS_DIR);
  for (const file of modelFiles) {
    const name = /([a-z_]+\.traineddata)\.gz$/.exec(file)?.[1];
    if (name) tesseract.FS.writeFile(`${MODELS_DIR}/${name}`, gunzipSync(readFileSync(file)));
  }
  // One for each way of reading: going from one to the other takes as long as reading some lines.
  const ready = new Map<string, TesseractApi>();
  const readerOf = (models: string): TesseractApi => {
    const known = ready.get(models);
    if (known) return known;
    const api = new tesseract.TessBaseAPI();
    if (api.Init(MODELS_DIR, models, LSTM_ONLY) !== 0) throw new PartMissing(models);
    api.SetVariable('thresholding_method', BY_SURROUNDINGS);
    ready.set(models, api);
    return api;
  };
  return (picture, { readWith, areas }) => {
    const api = readerOf(MODEL_NAMES[readWith]);
    tesseract.FS.writeFile(PICTURE, greyPicture(picture));
    if (api.SetImageFile(1, 0) === 1) throw new Error('Could not open the picture');
    api.SetVariable('tessedit_pageseg_mode', areas ? AS_LINE : AS_PAGE);
    if (!areas) {
      api.Recognize(null);
      return api.GetTSVText(0);
    }
    return areas
      .map(({ x, y, width, height }, i) => {
        const around = Math.round(height * AROUND_LINE);
        const [left, top] = [Math.max(0, x - around), Math.max(0, y - around)];
        const right = Math.min(picture.width, x + width + around);
        const bottom = Math.min(picture.height, y + height + around);
        api.SetRectangle(left, top, right - left, bottom - top);
        api.Recognize(null);
        return api
          .GetTSVText(0)
          .split('\n')
          .filter((row) => row !== '')
          .map((row) =>
            row
              .split('\t')
              .with(BLOCK, `${i + 1}`)
              .join('\t'),
          )
          .join('\n');
      })
      .join('\n');
  };
}

const drawing = openPdf();
drawing.catch((err: unknown) => reply({ type: 'cannot_open', message: String(err) }));
const reading = loadTesseract();
reading.catch((err: unknown) => reply({ type: 'failed_to_start', message: String(err) }));

/** A last column for the words of a table: 1 for one that stands where the file has text. */
const withPlaces = (table: string, isOnText: OpenPage['isOnText']): string =>
  table
    .split('\n')
    .map((row) => {
      const cells = row.split('\t');
      if (cells[0] !== WORD_LEVEL) return row;
      const [x = 0, y = 0, wide = 0, high = 0] = cells.slice(PLACE, PLACE + 4).map(Number);
      return `${row}\t${isOnText(x, y, wide, high) ? 1 : 0}`;
    })
    .join('\n');

/** A page that is unclear is read once more in another way. */
let last: { key: string; page: OpenPage } | null = null;
process.on('message', (request: ReadRequest) => {
  const { id, pageNum, onlyPictures } = request;
  void Promise.all([drawing, reading])
    .then(([open, read]) => {
      const key = `${pageNum} ${onlyPictures}`;
      const { page, table } = withinLimit(() => {
        if (last?.key !== key) last = { key, page: open(request) };
        return { page: last.page, table: read(last.page.drawn, request) };
      });
      const { width, height } = page.drawn;
      reply({ type: 'read', id, table: withPlaces(table, page.isOnText), width, height });
    })
    .catch((err: unknown) => {
      const message = String(err);
      if (err instanceof PartMissing) reply({ type: 'failed_to_start', message });
      else reply({ type: 'failed', id, message });
    });
});
// The app is gone.
process.on('disconnect', () => process.exit(0));
