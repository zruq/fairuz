import { type Crop, pictureBox } from '@fairuz/contracts';

/** A line of text in a passage's picture. All in the picture's own pixels. */
export interface PictureLine {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A word, or a formula, on a line of the picture. */
export interface PictureWord {
  line: number;
  x: number;
  w: number;
}

/** A passage's picture, read well enough to set its words on lines of another width. */
export interface PictureText {
  src: string;
  width: number;
  height: number;
  rtl: boolean;
  lines: PictureLine[];
  /** What each line's letters stand on, from its top. */
  baselines: number[];
  /** In reading order. */
  words: PictureWord[];
  /** CSS pixels per picture pixel, for reading. */
  scale: number;
}

/** Narrowest blank that counts as a space between words, in line heights: where it can lie. */
const SPACE = { min: 0.1, usual: 0.14, max: 0.22 };
/** Room between two pieces that were on different lines, in line heights. */
export const JOIN = 0.32;
/** Longest formula kept in one piece, in line heights: longer ones have to break somewhere. */
const LONGEST_FORMULA = 12;
/** Printed size, unless the type would be too small or too large to read beside the chat. */
const LINE_HEIGHT_PX = { min: 16, max: 24 };

/** Where a passage's lines are in its picture. */
export function linesInPicture(
  { spot, captureKind }: Pick<Crop, 'spot' | 'captureKind'>,
  picture: { width: number; height: number },
): PictureLine[] {
  // A passage of a text is written out, and has no picture cut from a page.
  if (spot.in !== 'page') return [];
  const shown = pictureBox({ captureKind, bbox: spot.bbox });
  const sx = picture.width / shown.width;
  const sy = picture.height / shown.height;
  return spot.boxes.map((b) => {
    const x = Math.max(0, (b.x - shown.x) * sx);
    const y = Math.max(0, (b.y - shown.y) * sy);
    return {
      x,
      y,
      w: Math.min(picture.width - x, b.width * sx),
      h: Math.min(picture.height - y, b.height * sy),
    };
  });
}

export function readingScale(lines: readonly PictureLine[], dpi: number): number {
  const heights = lines.map((l) => l.h).toSorted((a, b) => a - b);
  const height = heights[Math.floor(heights.length / 2)] ?? 1;
  const printed = 96 / dpi;
  return (
    Math.min(LINE_HEIGHT_PX.max, Math.max(LINE_HEIGHT_PX.min, height * printed)) /
    Math.max(1, height)
  );
}

/** The words of one line: what stands between blank columns. `inked` is by column from its start. */
export function wordsOnLine(
  { x, w, h }: PictureLine,
  line: number,
  inked: (column: number) => boolean,
  space: number = SPACE.usual,
): PictureWord[] {
  const words: PictureWord[] = [];
  let start = -1;
  let last = -1;
  const add = () => words.push({ line, x: x + start, w: last - start + 1 });
  for (let column = 0; column < Math.floor(w); column++) {
    if (!inked(column)) continue;
    if (start >= 0 && column - last > space * h) {
      add();
      start = column;
    }
    if (start < 0) start = column;
    last = column;
  }
  if (start >= 0) add();
  return words;
}

/**
 * The rows between the sides of a printed frame, when a line sits in one. A side runs along the
 * whole picture, past the ends of the text, with nothing beyond it. `ink` is by row of the line,
 * over the `width` of the picture.
 */
export function insideFrame(ink: readonly number[], width: number): { from: number; to: number } {
  const rows = ink.length;
  const whole = { from: 0, to: rows };
  // In a picture this narrow a dash could be as long.
  if (width < 4 * rows) return whole;
  const side = (row: number) => (ink[row] ?? 0) >= 0.97 * width;
  const edge = Math.floor(rows * 0.3);
  // The row next to a side is its blurred edge.
  const past = (first: number, step: 1 | -1) => {
    let row = first;
    let walked = 0;
    while (walked < edge && !side(row) && (ink[row] ?? 0) === 0) {
      row += step;
      walked += 1;
    }
    if (walked === edge || !side(row)) return first;
    while (walked < edge && side(row)) {
      row += step;
      walked += 1;
    }
    return side(row) ? first : row + step;
  };
  return { from: past(0, 1), to: past(rows - 1, -1) + 1 };
}

/**
 * The printed lines in one box: a box from the PDF can hold two. They are told apart by the blank
 * between them; the one under an accent or a dot is not between two lines.
 */
export function printedRows(ink: readonly number[], width: number): { from: number; to: number }[] {
  const rows = ink.length;
  const whole = [{ from: 0, to: rows }];
  // A fraction alone has blanks too, but is not this wide.
  if (width < 6 * rows) return whole;
  const bands: { from: number; to: number }[] = [];
  for (let row = 0; row < rows; row++) {
    if ((ink[row] ?? 0) === 0) continue;
    const band = bands.at(-1);
    if (band && band.to === row) band.to = row + 1;
    else bands.push({ from: row, to: row + 1 });
  }
  const lines = bands.filter(({ from, to }) => to - from >= 0.22 * rows);
  if (lines.length < 2) return whole;
  // Accents and tails between two lines go to the nearer one.
  for (const band of bands) {
    if (lines.includes(band)) continue;
    const away = (line: { from: number; to: number }) =>
      Math.max(line.from - band.to, band.from - line.to);
    const near = lines.reduce((best, line) => (away(line) < away(best) ? line : best));
    near.from = Math.min(near.from, band.from);
    near.to = Math.max(near.to, band.to);
  }
  const cuts = lines.slice(1).map((line, i) => Math.round((lines[i]!.to + line.from) / 2));
  return lines.map((_, i) => ({ from: cuts[i - 1] ?? 0, to: cuts[i] ?? rows }));
}

/** The blanks of one line, in line heights. */
export function blanksOnLine({ w, h }: PictureLine, inked: (column: number) => boolean): number[] {
  const blanks: number[] = [];
  let last = -1;
  for (let column = 0; column < Math.floor(w); column++) {
    if (!inked(column)) continue;
    if (last >= 0 && column - last > 1) blanks.push((column - last) / h);
    last = column;
  }
  return blanks;
}

/**
 * How wide a blank has to be to stand between words. Letters can be set wide and spaces narrow,
 * so it is where the text has as many words as the picture, if that is a likely width.
 */
export function spaceBetweenWords(blanks: readonly number[], spaces: number): number {
  const widest = blanks.toSorted((a, b) => b - a);
  const space = widest[spaces - 1];
  if (space === undefined) return SPACE.usual;
  const middle = (space + (widest[spaces] ?? 0)) / 2;
  return Math.min(SPACE.max, Math.max(SPACE.min, middle));
}

/** What the letters stand on: under it there is suddenly less ink. `ink` is by row of the line. */
export function baselineOf(ink: readonly number[]): number {
  const step = Math.max(1, Math.round(ink.length / 24));
  let baseline = ink.length;
  let most = 0;
  for (let row = Math.floor(ink.length * 0.4); row < ink.length; row++) {
    const drop = (ink[row] ?? 0) - (ink[row + step] ?? 0);
    if (drop > most) {
      most = drop;
      baseline = row + 1;
    }
  }
  return baseline;
}

/** What only stands between two parts of a formula. */
const OPERATOR = /^[=<>≤≥≠≈≡≅∼~∈∉∋⊂⊆⊃⊇⊊∪∩∖+−×·∗*∘⋅/|:→←↦⇒⇔⟹⟺±∓⊕⊗∧∨-]+$/u;

/**
 * Keeps "a ≠ 0" on one line. The picture says where the words are and the text says what they are,
 * so this only knows when both count the same.
 */
export function keepFormulas(
  words: readonly PictureWord[],
  text: string,
  lines: readonly PictureLine[],
): PictureWord[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length !== words.length) return [...words];
  const out: PictureWord[] = [];
  words.forEach((word, i) => {
    const before = out.at(-1);
    const joined = OPERATOR.test(tokens[i] ?? '') || (i > 0 && OPERATOR.test(tokens[i - 1] ?? ''));
    if (before && joined && before.line === word.line) {
      const x = Math.min(before.x, word.x);
      const w = Math.max(before.x + before.w, word.x + word.w) - x;
      if (w <= LONGEST_FORMULA * (lines[word.line]?.h ?? 0)) {
        out[out.length - 1] = { ...before, x, w };
        return;
      }
    }
    out.push({ ...word });
  });
  return out;
}

/** Fills rows of `width`, joining neighbours so that each row is as few pieces as it can be. */
export function wrapWords(
  words: readonly PictureWord[],
  width: number,
  join: number,
): PictureWord[][] {
  const rows: PictureWord[][] = [];
  let used = 0;
  for (const word of words) {
    const row = rows.at(-1);
    const piece = row?.at(-1);
    if (row && piece && piece.line === word.line) {
      const x = Math.min(piece.x, word.x);
      const w = Math.max(piece.x + piece.w, word.x + word.w) - x;
      if (used - piece.w + w <= width) {
        used += w - piece.w;
        piece.x = x;
        piece.w = w;
        continue;
      }
    } else if (row && piece && used + join + word.w <= width) {
      row.push({ ...word });
      used += join + word.w;
      continue;
    }
    rows.push([{ ...word }]);
    used = word.w;
  }
  return rows;
}

const read = new Map<string, Promise<PictureText | null>>();
const KEPT = 60;

/** Reads a passage's picture once; null when its lines are not known or it cannot be loaded. */
export function readPictureText(
  crop: Pick<Crop, 'spot' | 'captureKind' | 'dpi' | 'extractedText'>,
  src: string,
  rtl: boolean,
): Promise<PictureText | null> {
  const known = read.get(src);
  if (known) return known;
  const pending = readNow(crop, src, rtl).catch(() => {
    read.delete(src);
    return null;
  });
  read.set(src, pending);
  const [oldest] = read.keys();
  if (read.size > KEPT && oldest !== undefined) read.delete(oldest);
  return pending;
}

async function readNow(
  crop: Pick<Crop, 'spot' | 'captureKind' | 'dpi' | 'extractedText'>,
  src: string,
  rtl: boolean,
): Promise<PictureText | null> {
  if (crop.spot.in !== 'page' || crop.spot.boxes.length === 0) return null;
  const img = new Image();
  // It comes from the local server, another origin than the app: without this its pixels are closed.
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  const size = { width: img.naturalWidth, height: img.naturalHeight };
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, size.width, size.height);

  // Paper is the most common brightness: white in most files, grey or cream on a scan.
  const counts = new Uint32Array(256);
  for (let i = 1; i < data.length; i += 16) counts[data[i] ?? 0]! += 1;
  const paper = counts.indexOf(Math.max(...counts));

  const inked = (x: number, y: number) => paper - (data[(y * size.width + x) * 4 + 1] ?? 255) > 70;

  const inkByRow = (box: { x: number; w: number; y: number; h: number }) =>
    Array.from({ length: box.h }, (_, row) => {
      let ink = 0;
      for (let x = box.x; x < box.x + box.w; x++) if (inked(x, box.y + row)) ink += 1;
      return ink;
    });

  const lines = linesInPicture(crop, size).flatMap((box): PictureLine[] => {
    const x = Math.floor(box.x);
    const y = Math.round(box.y);
    const w = Math.min(size.width, Math.ceil(box.x + box.w)) - x;
    const h = Math.min(size.height, Math.round(box.y + box.h)) - y;
    if (w <= 0 || h <= 0) return [];
    const inside = insideFrame(inkByRow({ x: 0, w: size.width, y, h }), size.width);
    const line = { x, w, y: y + inside.from, h: inside.to - inside.from };
    return printedRows(inkByRow(line), w).map(({ from, to }) => ({
      ...line,
      y: line.y + from,
      h: to - from,
    }));
  });
  const columns = lines.map((line) =>
    Array.from({ length: line.w }, (_, column) => {
      for (let row = line.y; row < line.y + line.h; row++) {
        if (inked(line.x + column, row)) return true;
      }
      return false;
    }),
  );
  const inkedOn = (index: number) => (column: number) => columns[index]?.[column] ?? false;
  const count = crop.extractedText.split(/\s+/).filter(Boolean).length;
  const space = spaceBetweenWords(
    lines.flatMap((line, index) => blanksOnLine(line, inkedOn(index))),
    count - lines.length,
  );
  const words = lines.flatMap((line, index) => {
    const found = wordsOnLine(line, index, inkedOn(index), space);
    return rtl ? found.toReversed() : found;
  });
  if (words.length === 0) return null;
  return {
    src,
    ...size,
    rtl,
    lines,
    baselines: lines.map((line) => baselineOf(inkByRow(line))),
    words: keepFormulas(words, crop.extractedText, lines),
    scale: readingScale(lines, crop.dpi),
  };
}
