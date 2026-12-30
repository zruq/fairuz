import type { NormalizedBBox } from '@fairuz/contracts';
import { isRtl } from './pdf-words.ts';
import type { PdfTextBox } from './pdfium-browser.ts';
import { sentencesAround } from './sentences.ts';

/** A run of words on one line of a page; `from`/`to` index the page's words in reading order. */
export interface PageLine {
  box: NormalizedBBox;
  from: number;
  to: number;
}

const right = (b: NormalizedBBox) => b.x + b.width;
const bottom = (b: NormalizedBBox) => b.y + b.height;

export function union(a: NormalizedBBox, b: NormalizedBBox): NormalizedBBox {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(right(a), right(b)) - x,
    height: Math.max(bottom(a), bottom(b)) - y,
  };
}

/** Whether the middle of `inner` lies in `outer`. */
export function covers(outer: NormalizedBBox, inner: NormalizedBBox): boolean {
  const x = inner.x + inner.width / 2;
  const y = inner.y + inner.height / 2;
  return x >= outer.x && x <= right(outer) && y >= outer.y && y <= bottom(outer);
}

/** Two selections mark the same text when no edge of theirs differs by more than this. */
const SAME_PLACE = 0.004;

/** Whether two highlights mark the same lines. */
export function sameLines(a: readonly NormalizedBBox[], b: readonly NormalizedBBox[]): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) < SAME_PLACE;
  return (
    a.length === b.length &&
    a.every((box, i) => {
      const other = b[i];
      return (
        other !== undefined &&
        near(box.x, other.x) &&
        near(box.y, other.y) &&
        near(right(box), right(other)) &&
        near(bottom(box), bottom(other))
      );
    })
  );
}

/** A gap wider than this share of the page starts a new run, so columns never join up. */
const COLUMN_GAP = 0.06;

/** Consecutive words that share a line become one strip; works for either reading direction. */
export function linesOf(words: readonly PdfTextBox[], from = 0, to = words.length - 1): PageLine[] {
  const lines: PageLine[] = [];
  for (let i = from; i <= to; i++) {
    const box = words[i]?.bbox;
    if (!box) continue;
    const line = lines.at(-1);
    if (line) {
      const gap = Math.max(box.x - right(line.box), line.box.x - right(box));
      if (shareLine(line.box, box) && gap < COLUMN_GAP) {
        line.box = union(line.box, box);
        line.to = i;
        continue;
      }
    }
    lines.push({ box: { ...box }, from: i, to: i });
  }
  return lines;
}

/**
 * What to paint over words `from`–`to`: one box per line. A line that mixes reading directions can
 * leave a word out between two that are in, and then gets a box on each side of it. `boxOf` gives
 * the part of a word to cover, when it isn't all of it.
 */
export function stripsOf(
  words: readonly PdfTextBox[],
  from: number,
  to: number,
  boxOf: (index: number) => NormalizedBBox | undefined = (i) => words[i]?.bbox,
): NormalizedBBox[] {
  return linesOf(words, from, to).flatMap((line) => {
    // Only the ends of the range can share their line with words outside it.
    const outside: NormalizedBBox[] = [];
    for (const step of [-1, 1]) {
      let i = step < 0 ? line.from - 1 : line.to + 1;
      if (i >= from && i <= to) continue;
      for (; ; i += step) {
        const box = words[i]?.bbox;
        if (!box || !shareLine(box, line.box)) break;
        const middle = box.x + box.width / 2;
        if (middle > line.box.x && middle < right(line.box)) outside.push(box);
      }
    }
    const boxes: NormalizedBBox[] = [];
    for (let i = line.from; i <= line.to; i++) {
      const box = boxOf(i);
      if (box) boxes.push(box);
    }
    if (outside.length === 0) return boxes.length > 0 ? [boxes.reduce(union)] : [];
    boxes.sort((a, b) => a.x - b.x);
    return boxes.reduce<NormalizedBBox[]>((strips, box) => {
      const strip = strips.at(-1);
      const between = outside.some((o) => {
        const middle = o.x + o.width / 2;
        return strip && middle > strip.x && middle < box.x + box.width / 2;
      });
      if (strip && !between) strips[strips.length - 1] = union(strip, box);
      else strips.push(box);
      return strips;
    }, []);
  });
}

/** Whether two boxes are on the same line of text. */
const shareLine = (a: NormalizedBBox, b: NormalizedBBox) =>
  Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > 0.35 * Math.min(a.height, b.height);

/** Runs this close belong to one line, unless both are wide enough to be text columns. */
const FRAGMENT_GAP = 0.025;
const COLUMN_WIDTH = 0.25;
/** Space between two words of a sentence, at most, in line heights: runs this close always join. */
const WORD_GAP = 0.8;

/**
 * Puts a page's words in the order a person reads them. A PDF stores text in the order it was
 * drawn, and many files draw every formula after the prose around it, so a range of stored words
 * would skip or add whole paragraphs. Lines are rebuilt from positions, then ordered column by
 * column.
 */
export function readingOrder(
  stored: readonly PdfTextBox[],
  aspect = 1.414,
): {
  words: PdfTextBox[];
  lines: PageLine[];
} {
  const runs = linesOf(stored);
  const gutters = guttersBetween(runs.map((run) => run.box));
  const tallest = 1.5 * letterHeight(stored);
  const sameRow = (a: NormalizedBBox, b: NormalizedBBox) => {
    const overlap = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
    if (overlap <= 0.4 * Math.min(a.height, b.height)) return false;
    const gap = Math.max(b.x - right(a), a.x - right(b));
    const near = gap < WORD_GAP * aspect * Math.min(tallest, Math.max(a.height, b.height));
    const columns = a.width > COLUMN_WIDTH && b.width > COLUMN_WIDTH;
    return (near || (gap < FRAGMENT_GAP && !columns)) && !gutters.some((g) => isAcross(g, a, b));
  };

  // Join the fragments of each line: prose on both sides of a formula, and the formula itself.
  // Going down the page, only the last few lines can still get another piece.
  const rows: { box: NormalizedBBox; runs: PageLine[] }[] = [];
  let open: typeof rows = [];
  for (const run of [...runs].sort((a, b) => a.box.y - b.box.y)) {
    const row = { box: run.box, runs: [run] };
    open = open.filter((other) => {
      if (bottom(other.box) > row.box.y) return true;
      rows.push(other);
      return false;
    });
    for (let i = open.length - 1; i >= 0; i--) {
      const other = open[i];
      if (!other || !sameRow(other.box, row.box)) continue;
      row.box = union(row.box, other.box);
      row.runs.push(...other.runs);
      open.splice(i, 1);
      i = open.length;
    }
    open.push(row);
  }
  rows.push(...open);

  const pageRtl = mostlyRtl(stored);
  const words: PdfTextBox[] = [];
  const lines: PageLine[] = [];
  for (const row of byColumn(rows, pageRtl)) {
    const members = joinCutWords(
      inLineOrder(
        row.runs.sort((a, b) => a.from - b.from).flatMap((r) => stored.slice(r.from, r.to + 1)),
        pageRtl,
      ),
      aspect,
    );
    lines.push({ box: row.box, from: words.length, to: words.length + members.length - 1 });
    words.push(...members);
  }
  return { words, lines };
}

/** How tall most words are, leaving out the odd integral sign and the loose dots of Arabic letters. */
function letterHeight(words: readonly PdfTextBox[]): number {
  const heights = words.map((w) => w.bbox.height).sort((a, b) => a - b);
  return heights[Math.floor(heights.length * 0.85)] ?? 0;
}

/** The blank strip between two columns of text, over the lines on both sides of it. */
interface Gutter {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Runs at least this wide are lines of a column, not the pieces of one. */
const COLUMN_LINE = 0.15;
/** How far apart two edges can be and still line up. */
const ALIGNED = 0.004;
/** About 7 pt on A4: narrower than any gutter, wider than the space between two words. */
const NARROWEST_GUTTER = 0.012;

/**
 * Finds the gutters of a page. In one column of a paper, a line cut up by its formulas ends in a
 * short run right beside the other column, closer than two pieces of a line may be. What gives
 * the gutter away is that lines start, or end, along it, and none crosses it.
 */
function guttersBetween(runs: readonly NormalizedBBox[]): Gutter[] {
  const sorted = [...runs].sort((a, b) => a.y - b.y);
  const wide = runs.filter((box) => box.width >= COLUMN_LINE);
  const found: Gutter[] = [];
  /** Edges that at least three wide runs share. */
  const shared = (edges: number[]) =>
    edges
      .sort((a, b) => a - b)
      .filter((x, i, all) => {
        const first = i === 0 || x - (all[i - 1] ?? 0) > ALIGNED;
        return first && (all[i + 2] ?? Infinity) - x <= ALIGNED;
      });
  const sweep = (
    isLeft: (b: NormalizedBBox) => boolean,
    isRight: (b: NormalizedBBox) => boolean,
  ) => {
    let left: NormalizedBBox[] = [];
    let after: NormalizedBBox[] = [];
    const close = () => {
      const enough = [left, after].every(
        (side) => side.filter((box) => box.width >= COLUMN_LINE).length >= 3,
      );
      const from = Math.max(...left.map(right));
      const to = Math.min(...after.map((box) => box.x));
      if (enough && to - from > NARROWEST_GUTTER) {
        const both = [...left, ...after];
        found.push({
          left: from,
          right: to,
          top: Math.min(...both.map((box) => box.y)),
          bottom: Math.max(...both.map(bottom)),
        });
      }
      left = [];
      after = [];
    };
    for (const box of sorted) {
      if (isLeft(box)) left.push(box);
      else if (isRight(box)) after.push(box);
      else close();
    }
    close();
  };
  for (const x of shared(wide.map((box) => box.x))) {
    sweep(
      (box) => right(box) < x - ALIGNED,
      (box) => box.x >= x - ALIGNED,
    );
  }
  for (const x of shared(wide.map(right))) {
    sweep(
      (box) => right(box) <= x + 2 * ALIGNED,
      (box) => box.x > x + 2 * ALIGNED,
    );
  }
  return found;
}

/** Whether the gutter runs between two boxes. */
function isAcross(gutter: Gutter, a: NormalizedBBox, b: NormalizedBBox): boolean {
  const [before, after] = a.x < b.x ? [a, b] : [b, a];
  const y = Math.max(a.y, b.y);
  return (
    right(before) <= gutter.left && after.x >= gutter.right && y >= gutter.top && y <= gutter.bottom
  );
}

const lettersIn = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;

function mostlyRtl(words: readonly PdfTextBox[]): boolean {
  let balance = 0;
  for (const { text } of words) balance += lettersIn(text) * (isRtl(text) ? 1 : -1);
  return balance > 0;
}

/** Space between two pieces of one cut word, at most, in line heights. */
const CUT_GAP = 0.25;
/** The same beside a letter of which only the dot is left: the rest of it is in between. */
const DOT_GAP = 0.44;
/** Letters that only ever end a word. */
const WORD_END = /[\u0629\u0649]$/;
/** One letter by itself is a dot whose letter is lost, except “and”. */
const isDot = (text: string) => /^\p{M}*\p{L}\p{M}*$/u.test(text) && text !== '\u0648';

/**
 * Puts Arabic words back together. Browsers write the dots of a letter apart from the rest, and
 * PDFium then takes each piece for a line of its own.
 */
function joinCutWords(words: PdfTextBox[], aspect: number): PdfTextBox[] {
  const height = letterHeight(words) * aspect;
  const out: PdfTextBox[] = [];
  let last: PdfTextBox | undefined;
  for (const word of words) {
    const before = out.at(-1);
    const reach = [last, word].some((w) => w && isDot(w.text)) ? DOT_GAP : CUT_GAP;
    if (
      before?.openLeft &&
      word.openRight &&
      !WORD_END.test(before.text) &&
      before.bbox.x - right(word.bbox) < reach * height
    ) {
      out[out.length - 1] = {
        ...word,
        openRight: before.openRight,
        text: before.text + word.text,
        bbox: union(before.bbox, word.bbox),
      };
    } else {
      out.push(word);
    }
    last = word;
  }
  return out;
}

/** Where the line that holds `box` begins: the edge a sign beside it stands at. */
export interface LineStart {
  x: number;
  rtl: boolean;
}

export function lineStartAt(
  words: readonly PdfTextBox[],
  lines: readonly PageLine[],
  box: NormalizedBBox,
): LineStart {
  // The mark over an Arabic letter can be a line of its own, which lies in the word.
  const line =
    lines.find((one) => covers(one.box, box)) ?? lines.find((one) => covers(box, one.box));
  // A figure begins where it does, on the side its page is read from.
  const rtl = mostlyRtl(line ? words.slice(line.from, line.to + 1) : words);
  const at = line ? union(line.box, box) : box;
  return { x: rtl ? right(at) : at.x, rtl };
}

/** The passages under a point, the shortest first, and of the same words the last one. */
export function passagesAt<Passage extends { boxes: readonly NormalizedBBox[] }>(
  passages: readonly Passage[],
  { x, y }: Point,
): Passage[] {
  const size = ({ boxes }: Passage) => boxes.reduce((sum, b) => sum + b.width * b.height, 0);
  return passages
    .filter(({ boxes }) =>
      boxes.some((b) => x >= b.x && x <= right(b) && y >= b.y && y <= bottom(b)),
    )
    .toReversed()
    .toSorted((a, b) => size(a) - size(b));
}

/**
 * Which of several in one place a press is for: a highlight and a comment can be on the same words. When
 * one of them is open, it is the next.
 */
export function pressedOf<Crop extends { id: string }>(
  there: readonly Crop[],
  openId: string | null,
): Crop | undefined {
  return there[(there.findIndex(({ id }) => id === openId) + 1) % there.length];
}

const center = (w: PdfTextBox) => w.bbox.x + w.bbox.width / 2;

/**
 * Whether a line is read from the right. On a right-to-left page that is any line with such a word
 * at one of its ends, however much of it is a formula or a foreign name; one that only quotes an
 * Arabic word is not.
 */
function runsRtl(members: readonly PdfTextBox[], pageRtl: boolean): boolean {
  if (pageRtl) {
    const lettered = members.filter((w) => lettersIn(w.text) > 0);
    const ends = [...lettered].sort((a, b) => center(a) - center(b));
    if (isRtl(ends[0]?.text ?? '') || isRtl(ends.at(-1)?.text ?? '')) return true;
  }
  return mostlyRtl(members);
}

/**
 * One line's words as they are read. The stored order is kept unless a word sits in a gap earlier
 * in the line, as a formula drawn after its sentence does; stacked words (fractions, limits)
 * overlap, and stay as stored.
 */
function inLineOrder(members: PdfTextBox[], pageRtl: boolean): PdfTextBox[] {
  const rtl = runsRtl(members, pageRtl);
  /** Which way the line runs from one word to the next: a Latin phrase in Arabic runs right. */
  const way = (a: PdfTextBox, b: PdfTextBox) => {
    const left = rtl ? isRtl(a.text) || isRtl(b.text) : isRtl(a.text) && isRtl(b.text);
    return left ? -1 : 1;
  };
  const inGap = (w: PdfTextBox) =>
    members.every(
      (o) =>
        o === w ||
        Math.min(right(o.bbox), right(w.bbox)) - Math.max(o.bbox.x, w.bbox.x) <
          0.3 * Math.min(o.bbox.width, w.bbox.width),
    );
  /** Two words of a phrase are next to each other, or the second belongs further along. */
  const jumps = (a: PdfTextBox, b: PdfTextBox) =>
    isRtl(a.text) !== rtl &&
    isRtl(b.text) !== rtl &&
    members.some((o) => isRtl(o.text) === rtl && center(o) > center(a) && center(o) < center(b));
  const misplaced = members.some((w, i) => {
    const before = members[i - 1];
    if (!before) return false;
    const back = way(before, w) * (center(w) - center(before)) < 0;
    return (back || (rtl && jumps(before, w))) && inGap(w);
  });
  if (!misplaced) return members;
  const sorted = [...members].sort((a, b) => (rtl ? -1 : 1) * (center(a) - center(b)));
  // Turn each phrase that runs the other way back round.
  const out: PdfTextBox[] = [];
  let phrase: PdfTextBox[] = [];
  for (const word of sorted) {
    if (isRtl(word.text) === rtl) {
      out.push(...phrase, word);
      phrase = [];
    } else {
      phrase.unshift(word);
    }
  }
  return [...out, ...phrase];
}

/** Splits at a gutter where there is one, above and below full-width headings; else top to bottom. */
function byColumn<T extends { box: NormalizedBBox }>(rows: T[], rtl: boolean): T[] {
  const sorted = [...rows].sort(
    (a, b) => a.box.y - b.box.y || (rtl ? -1 : 1) * (a.box.x - b.box.x),
  );
  const split = gutter(sorted);
  if (split) {
    const [left, after] = split.map((side) => byColumn(side, rtl)) as [T[], T[]];
    return rtl ? [...after, ...left] : [...left, ...after];
  }
  const block = columnsWithin(sorted);
  if (!block) return sorted;
  const [from, to] = block;
  return [
    ...sorted.slice(0, from),
    ...byColumn(sorted.slice(from, to), rtl),
    ...byColumn(sorted.slice(to), rtl),
  ];
}

/**
 * The first and largest block of columns between full-width rows: a title above, a footnote below.
 * Tries a gutter just before each row's start, which is where one can end.
 */
function columnsWithin(rows: readonly { box: NormalizedBBox }[]): [number, number] | null {
  let best: [number, number] | null = null;
  // One try for each step across the page: a figure's labels can start in thousands of places.
  const steps = Math.min(500, 200_000 / rows.length);
  const starts = new Map<number, number>();
  for (const { box } of rows) {
    const step = Math.floor(box.x * steps);
    starts.set(step, Math.min(box.x, starts.get(step) ?? Infinity));
  }
  for (const x of starts.values()) {
    let from = 0;
    let before = 0;
    let after = 0;
    for (let i = 0; i <= rows.length; i++) {
      const box = rows[i]?.box;
      if (box && box.x >= x) after++;
      else if (box && right(box) < x) before++;
      else {
        // A row across the gutter, or the end.
        if (before >= 3 && after >= 3) {
          if (!best || from < best[0] || (from === best[0] && i > best[1])) best = [from, i];
        }
        from = i + 1;
        before = 0;
        after = 0;
      }
    }
  }
  return best;
}

/** Two side-by-side groups of at least three lines with nothing crossing between them. */
function gutter<T extends { box: NormalizedBBox }>(rows: T[]): [T[], T[]] | null {
  const across = [...rows].sort((a, b) => a.box.x - b.box.x);
  let edge = 0;
  for (let i = 0; i < across.length; i++) {
    const row = across[i];
    if (!row) continue;
    if (i >= 3 && across.length - i >= 3 && row.box.x > edge) {
      return [across.slice(0, i), across.slice(i)];
    }
    edge = Math.max(edge, right(row.box));
  }
  return null;
}

const distance = (value: number, start: number, end: number) =>
  value < start ? start - value : value > end ? value - end : 0;

export interface Point {
  x: number;
  y: number;
}

/** The word under or right beside the pointer, or null over a figure, a margin or a scan. */
export function wordAt(
  words: readonly PdfTextBox[],
  lines: readonly PageLine[],
  p: Point,
): number | null {
  // Text boxes hug the glyphs, so allow some slack: a press just before a line, or in the space
  // between two lines of a paragraph, still means text.
  let best: PageLine | null = null;
  let bestDy = Infinity;
  for (const line of lines) {
    const { box } = line;
    const dy = distance(p.y, box.y, bottom(box));
    const slack = Math.min(0.012, Math.max(0.004, box.height * 0.8));
    if (dy < bestDy && dy <= slack && distance(p.x, box.x, right(box)) < 0.018) {
      best = line;
      bestDy = dy;
    }
  }
  return best ? nearestInLine(words, best, p.x) : null;
}

/** The word a drag has reached, wherever the pointer is on the page. */
export function nearestWord(
  words: readonly PdfTextBox[],
  lines: readonly PageLine[],
  p: Point,
): number | null {
  let best: { line: PageLine; dy: number; dx: number } | null = null;
  for (const line of lines) {
    const dy = distance(p.y, line.box.y, bottom(line.box));
    const dx = distance(p.x, line.box.x, right(line.box));
    if (!best || dy < best.dy - 1e-6 || (Math.abs(dy - best.dy) <= 1e-6 && dx < best.dx)) {
      best = { line, dy, dx };
    }
  }
  return best ? nearestInLine(words, best.line, p.x) : null;
}

function nearestInLine(words: readonly PdfTextBox[], line: PageLine, x: number): number {
  let best = line.from;
  let bestDx = Infinity;
  for (let i = line.from; i <= line.to; i++) {
    const box = words[i]?.bbox;
    if (!box) continue;
    const dx = distance(x, box.x, right(box));
    if (dx < bestDx) {
      best = i;
      bestDx = dx;
    }
  }
  return best;
}

export function textOf(words: readonly PdfTextBox[], from: number, to: number): string {
  return words
    .slice(from, to + 1)
    .map((w) => w.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The sentences that what is under these boxes stands in, with it. Empty when no word is. */
export function sentencesOn(
  words: readonly PdfTextBox[],
  boxes: readonly NormalizedBBox[],
): string {
  const isInside = ({ bbox }: PdfTextBox) => boxes.some((box) => covers(box, bbox));
  const from = words.findIndex(isInside);
  if (from < 0) return '';
  const to = words.findLastIndex(isInside);
  const before = textOf(words, 0, from - 1);
  const passage = textOf(words, from, to);
  const text = [before, passage, textOf(words, to + 1, words.length - 1)].filter(Boolean).join(' ');
  const start = before ? before.length + 1 : 0;
  return sentencesAround(text, start, start + passage.length);
}

/** Grows an area over text so that it never cuts a word in half. */
export function keepWordsWhole(words: readonly PdfTextBox[], area: NormalizedBBox): NormalizedBBox {
  let grown = area;
  for (const { bbox: b } of words) {
    const w = Math.min(right(area), right(b)) - Math.max(area.x, b.x);
    const h = Math.min(bottom(area), bottom(b)) - Math.max(area.y, b.y);
    if (w > 0 && h > b.height / 2) {
      grown = union(grown, {
        x: b.x - 0.004,
        y: b.y - 0.002,
        width: b.width + 0.008,
        height: b.height + 0.004,
      });
    }
  }
  const x = Math.max(0, grown.x);
  const y = Math.max(0, grown.y);
  return {
    x,
    y,
    width: Math.min(1, right(grown)) - x,
    height: Math.min(1, bottom(grown)) - y,
  };
}

/** Math operators, Greek, letter-like symbols, and math alphabets. */
const NOTATION = /[\p{Sm}\u0370-\u03ff\u2100-\u214f\u{1d400}-\u{1d7ff}]/u;
/** Letters the PDF has no real text for: they look right on the page and copy as nonsense. */
const GARBLED = /[\p{Co}\p{Cc}\ufffd]/u;

/** Space between two words, in line heights, that only a table or a figure's labels leave. */
const CELL_GAP = 2;

/**
 * Whether the tutor needs to see a passage, not just read it. Leans towards yes: a picture that
 * was not needed costs a little, a formula or table flattened into text gets a wrong answer.
 * `aspect` is the page's height over its width.
 */
export function needsPicture(words: readonly PdfTextBox[], aspect: number): boolean {
  const text = words.map((w) => w.text).join(' ');
  if (!text.trim() || NOTATION.test(text) || GARBLED.test(text) || isRtl(text)) {
    return true;
  }
  let cells = 0;
  for (let i = 1; i < words.length; i++) {
    const a = words[i - 1]?.bbox;
    const b = words[i]?.bbox;
    if (!a || !b || Math.min(bottom(a), bottom(b)) <= Math.max(a.y, b.y)) continue;
    const gap = Math.max(b.x - right(a), a.x - right(b));
    if (gap > CELL_GAP * Math.max(a.height, b.height) * aspect) cells++;
  }
  // One wide gap is a section number before its title; more than one is a table.
  return cells > 1;
}

/**
 * Fits a rough rectangle to what is drawn on the page. An edge that cuts through a line of text or
 * a drawing moves out to the next gap; an edge over blank paper moves in to the content. Reads
 * pixels, so it works the same on scans.
 */
export function snapToInk(canvas: HTMLCanvasElement, box: NormalizedBBox): NormalizedBBox {
  const ctx = canvas.getContext('2d');
  const { width: W, height: H } = canvas;
  if (!ctx || W === 0 || H === 0) return box;
  const reach = Math.round(H * 0.022);
  const pad = Math.max(3, Math.round(W * 0.007));
  let x0 = Math.floor(box.x * W);
  let y0 = Math.floor(box.y * H);
  let x1 = Math.min(W - 1, Math.ceil(right(box) * W));
  let y1 = Math.min(H - 1, Math.ceil(bottom(box) * H));
  const ox = Math.max(0, x0 - reach);
  const oy = Math.max(0, y0 - reach);
  const w = Math.min(W, x1 + reach + 1) - ox;
  const h = Math.min(H, y1 + reach + 1) - oy;
  const { data } = ctx.getImageData(ox, oy, w, h);

  // Paper is the most common brightness: white in most files, grey or cream on a scan.
  const counts = new Uint32Array(256);
  for (let i = 1; i < data.length; i += 16) counts[data[i] ?? 0]! += 1;
  const paper = counts.indexOf(Math.max(...counts));
  const ink = (x: number, y: number) =>
    paper - (data[((y - oy) * w + (x - ox)) * 4 + 1] ?? 255) > 55;
  const rowHasInk = (y: number) => {
    for (let x = x0; x <= x1; x++) if (ink(x, y)) return true;
    return false;
  };
  const colHasInk = (x: number) => {
    for (let y = y0; y <= y1; y++) if (ink(x, y)) return true;
    return false;
  };
  /** Moves one edge; `out` is the direction away from the box. */
  const settle = (
    edge: number,
    out: 1 | -1,
    limit: number,
    stop: number,
    hit: typeof colHasInk,
  ) => {
    if (hit(edge)) {
      for (let e = edge; e !== limit; e += out) if (!hit(e)) return e;
      return edge;
    }
    for (let e = edge; e !== stop; e -= out) if (hit(e)) return e;
    return edge;
  };
  y0 = settle(y0, -1, oy, y1, rowHasInk);
  y1 = settle(y1, 1, oy + h - 1, y0, rowHasInk);
  x0 = settle(x0, -1, ox, x1, colHasInk);
  x1 = settle(x1, 1, ox + w - 1, x0, colHasInk);

  const x = Math.max(0, x0 - pad);
  const y = Math.max(0, y0 - pad);
  return {
    x: x / W,
    y: y / H,
    width: (Math.min(W, x1 + pad) - x) / W,
    height: (Math.min(H, y1 + pad) - y) / H,
  };
}
