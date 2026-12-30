import { type AnyNode, type ChildNode, Element, isTag, isText, Text } from 'domhandler';
import { posix } from 'node:path';
import {
  BESIDE_TABLE,
  boxAround,
  BROWSER_SIZE,
  type ChapterLayout,
  decoded,
  DRAWN_ON_PAPER,
  drawingsIn,
  dressingOf,
  frameDocument,
  INK_ON_PAPER,
  INK_UNITS,
  type InkBounds,
  inkBounds,
  type InkStroke,
  isInChapter,
  isSpace,
  lengthWithoutSpaces,
  letterOfDrawing,
  MOST_SCALE,
  type PageSize,
  type PaintedInk,
  type PaintWork,
  pathOfLine,
  placeAt,
  type Stretch,
  TABLE_STYLE,
  tableWidth,
  TEXT_ASPECT,
  TEXT_COLUMN,
  TEXT_FONTS,
  type TextPlace,
  type TextSettings,
  traceInk,
  UNCOUNTED_ELEMENTS,
  unitedBounds,
  type UnitLine,
} from '@fairuz/contracts';
import { cleanAgain } from '../documents/reading-text.ts';
import {
  type Asset,
  MATH_FONT_PATH,
  outerHtml,
  setChildren,
} from '../documents/source-document.ts';
import type { SavedPart } from './saved-text.ts';
import type { Extent, TextFile } from './text-file.ts';
import { textFonts } from './text-fonts.ts';
import { isPicture, lettersOf, picturesIn } from './written.ts';

/**
 * What is drawn of a text, for the tutor to look at and for small pictures of pages: HTML of a page,
 * a passage or a picture, which the desktop shell turns into a PNG (`page-painter.ts` there).
 */

/**
 * The longer side of a picture whose places the tutor can name. Larger, some CLIs make it
 * smaller on the way, and what is in it would not be where it was.
 */
export const LONGEST_LOOK = 2000;

/** The width of a small book page, in CSS pixels, and what makes a page as tall as one. */
const PAGE = { width: 560, height: 792 };
const PAGE_INCHES = PAGE.width / 96;
/** Beside the text, as in the window at least. */
const MARGIN = 36;
/** What the pictures of pages and drawings can be at most, in pixels: more is made smaller. */
const LONGEST = { page: LONGEST_LOOK, picture: 1400 };
/** Smaller, text cannot be read. A page is always there almost whole, a passage by its beginning. */
const LEAST = { page: 0.5, passage: 1 };
/** Drawings are often small, being made of lines. */
const DRAWING_SCALE = 3;

/** What text without a style of its own looks like, and what stays true whatever the file says. */
const BASE = `
@font-face { font-family: 'STIX Two Math'; src: url('/${MATH_FONT_PATH}') format('woff2'); }
:root { font: 16px/1.5 serif; }
html { background-color: #fff; }
math { font-family: 'STIX Two Math', math; }
`;
const FLOWING = `
html, body { background: #fff !important; writing-mode: horizontal-tb !important; }
body { color: #1c1917 !important; }
html, body { width: auto !important; height: auto !important; max-width: none !important; margin: 0 !important; columns: auto !important; float: none !important; position: static !important; }
body { box-sizing: border-box; overflow-wrap: break-word; }
img, svg { max-width: 100% !important; max-height: 640px !important; height: auto; object-fit: contain; }
pre { white-space: pre-wrap !important; overflow-wrap: anywhere; }
`;

export interface Look {
  /** What it is called among the files of a job. */
  path: string;
  html: string;
  /** For a chapter as the window shows it: the app's own fonts go along. */
  font?: TextSettings['font'];
  work: Omit<PaintWork, 'kind' | 'source'>;
}

/** What the learner drew on a page or a passage. */
export interface InkOn {
  strokes: readonly InkStroke[];
  /** How the chapter is laid out, if some of it is on that. */
  layout: ChapterLayout | null;
  /** Those on the chapter, by what was drawn in one go: it can have begun on another page. */
  drawings: ReadonlyArray<{ near: PaintedInk['near']; strokes: readonly InkStroke[] }>;
  /** What the tutor drew: on a page that keeps its shape, or on a picture of its part. */
  tutor: ReadonlyArray<{ picture: number | null; lines: readonly UnitLine[] }>;
}
export const NO_INK: InkOn = { strokes: [], layout: null, drawings: [], tutor: [] };
/** On a page of a fixed size, what is drawn is drawn on all of it, unless it is on a picture. */
export const isOnWholePage = ({ strokes, tutor }: InkOn): boolean =>
  strokes.length > 0 || tutor.some(({ picture }) => picture === null);
export const hasInk = ({ strokes, tutor }: InkOn): boolean =>
  strokes.length > 0 || tutor.length > 0;

/**
 * Some of the ink of a part. The first stroke in its chapter says how that is laid out, and the
 * first of a drawing which letter it goes with, in the window as here.
 */
export function inkOnPart(
  inPart: readonly InkStroke[],
  isOver: (stroke: InkStroke) => boolean,
): InkOn {
  const strokes = inPart.filter(isOver);
  const drawings = drawingsIn(inPart.filter(isInChapter)).flatMap((drawing) => {
    const over = drawing.filter(isOver);
    return over.length > 0 ? [{ near: letterOfDrawing(drawing), strokes: over }] : [];
  });
  const first = drawings.length > 0 ? inPart.find(isInChapter) : undefined;
  return { ...NO_INK, strokes, layout: first?.on.layout ?? null, drawings };
}

const documentOf = (
  part: Pick<SavedPart, 'root' | 'head'>,
  body: string,
  rules: string,
): string => {
  const root = Object.entries(part.root)
    .map(
      ([name, value]) => ` ${name}="${value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`,
    )
    .join('');
  return `<!doctype html><html${root}><head><meta charset="utf-8"><style>${BASE}</style>${part.head}<style>${rules}</style></head>${body}</html>`;
};

/** The ids that links anywhere in the file lead to, for each part. */
function linkedIn(parts: ReadonlyArray<Pick<SavedPart, 'body'>>): Array<Set<string>> {
  const linked = parts.map(() => new Set<string>());
  parts.forEach(({ body }, index) => {
    for (const [, href = ''] of body.matchAll(/\shref="([^"]*)"/g)) {
      const address = href.replaceAll('&amp;', '&');
      const place = address.startsWith('#')
        ? { source: index, id: decoded(address.slice(1)) }
        : placeAt(address);
      if (place?.id) linked[place.source]?.add(encodeURIComponent(place.id));
    }
  });
  return linked;
}

/** Each part as a whole, for what cannot be seen of it to be found (`unseen-text.ts` in the shell). */
export function looksOfParts(parts: ReadonlyArray<Omit<SavedPart, 'unseen'>>): Look[] {
  const linked = linkedIn(parts);
  return parts.map((part, index) => {
    // With the room beside the text that the window leaves, where a book can have its numbers.
    const rules = part.page
      ? fixedRules(part.page)
      : `${FLOWING}body { padding: 40px ${MARGIN}px !important; }`;
    const head = `<meta name="fairuz-links" content="${[...linked[index]!].join(' ')}">${part.head}`;
    return {
      path: `${part.path}.${index}.html`,
      // Everything answers when it is asked what is at a point.
      html: documentOf(
        { ...part, head },
        part.body,
        `${rules}* { pointer-events: auto !important; }`,
      ),
      work: { width: PAGE.width, scale: 1, longest: LONGEST.page, least: 0 },
    };
  });
}

/** Such a page keeps its own colours, as it does in the window. */
const fixedRules = ({ width, height }: PageSize): string =>
  `html, body { width: ${width}px !important; height: ${height}px !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }`;

/** Strokes as SVG, in thousandths of the width. The book's own styles must not reach them. */
const pathsOf = (ink: readonly InkStroke[], aspect: number): string =>
  ink
    .map((stroke) => {
      const words: string[] = [];
      const add = (name: string, ...values: number[]) =>
        void words.push(name + values.map((value) => value.toFixed(2)).join(' '));
      const how = traceInk(stroke, aspect, {
        moveTo: (x, y) => add('M', x, y),
        lineTo: (x, y) => add('L', x, y),
        quadraticCurveTo: (...values) => add('Q', ...values),
        closePath: () => add('Z'),
      });
      const color = INK_ON_PAPER[stroke.color];
      const style =
        how === 'fill'
          ? `fill: ${color} !important; stroke: none !important;`
          : `fill: none !important; stroke: ${color} !important; stroke-width: ${stroke.size}px !important; stroke-linecap: round !important; stroke-linejoin: round !important;`;
      return `<path d="${words.join('')}" style="${style}"></path>`;
    })
    .join('');

/** The same of what the tutor drew. */
const pathsOfLines = (lines: readonly UnitLine[]): string =>
  lines
    .map(
      (line) =>
        `<path d="${pathOfLine(line)}" style="fill: none !important; stroke: ${DRAWN_ON_PAPER} !important; stroke-width: ${line.size}px !important; stroke-linecap: round !important; stroke-linejoin: round !important;"></path>`,
    )
    .join('');
const boundsOfLines = (lines: readonly UnitLine[]): InkBounds => {
  const { x, y, width, height } = boxAround(lines.flatMap(({ points }) => points));
  const half = Math.max(...lines.map(({ size }) => size)) / 2;
  return { left: x - half, top: y - half, right: x + width + half, bottom: y + height + half };
};

/** Ink over a page of a fixed size. */
function inkOver({ width, height }: PageSize, { strokes, tutor }: InkOn): string {
  const lines = tutor.flatMap((one) => (one.picture === null ? one.lines : []));
  const aspect = height / width;
  const style = `all: initial !important; position: absolute !important; left: 0 !important; top: 0 !important; width: ${width}px !important; height: ${height}px !important; z-index: 2147483647 !important;`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${INK_UNITS} ${INK_UNITS * aspect}" style="${style}">${pathsOf(strokes, aspect)}${pathsOfLines(lines)}</svg>`;
}

/** What was drawn on a part of a text, for the shell to put where it belongs. */
function paintedInk({ strokes: ink, drawings, tutor }: InkOn, firstPicture: number): PaintedInk[] {
  const piece = (
    strokes: readonly InkStroke[],
    where: Pick<PaintedInk, 'picture' | 'near'>,
  ): PaintedInk => ({
    ...where,
    paths: pathsOf(strokes, TEXT_ASPECT),
    bounds: strokes.map((stroke) => inkBounds(stroke, TEXT_ASPECT)).reduce(unitedBounds),
  });
  const pictures = Map.groupBy(ink, ({ on }) => (on?.in === 'picture' ? on.picture : null));
  return [
    ...drawings.map(({ near, strokes }) => piece(strokes, { picture: null, near })),
    ...[...pictures].flatMap(([picture, strokes]) =>
      picture === null ? [] : [piece(strokes, { picture: picture - firstPicture, near: null })],
    ),
    ...tutor.flatMap(({ picture, lines }): PaintedInk[] =>
      picture === null || lines.length === 0
        ? []
        : [
            {
              picture: picture - firstPicture,
              near: null,
              paths: pathsOfLines(lines),
              bounds: boundsOfLines(lines),
            },
          ],
    ),
  ];
}

/** On paper, as every picture for the tutor. */
const PAPER = {
  dark: false,
  text: '#1c1917',
  link: '#03667c',
  line: '#c0c9cc',
  ...TEXT_FONTS,
} as const;

/**
 * A piece of a chapter that keeps its lines. All of the chapter is laid out for it, as the window
 * lays it out, since where a line breaks depends on what comes before it.
 */
function lookOfChapter(
  part: SavedPart,
  layout: ChapterLayout,
  { start, end, pictures }: Extent,
  ink: InkOn,
  { dpi, least, room }: { dpi: number; least: number; room: number },
): Look {
  const { width, density, size, font, ratio, windowHeight } = layout;
  /** Letters come out as large as in the other pictures. */
  const larger = size / BROWSER_SIZE;
  return {
    path: `${part.path}.chapter.html`,
    html: frameDocument(
      { ...part, ...cleanAgain(part) },
      {
        mathFont: `/${MATH_FONT_PATH}`,
        fontFaces: textFonts(font).css,
        dressing: dressingOf({ settings: layout, theme: PAPER, ratio, windowHeight, width }),
      },
    ),
    font,
    work: {
      width: Math.min(4000, Math.ceil(width)),
      scale: Math.min(MOST_SCALE, dpi / 96 / larger),
      longest: LONGEST.page,
      least: Math.min(1, least / larger),
      chapter: {
        width,
        density,
        unit: size * TEXT_COLUMN,
        start,
        end,
        pictures: [...pictures],
        room: room * larger,
      },
      ink: paintedInk(ink, 0),
    },
  };
}

/**
 * A page, as large as one of a small book would be at so many dots per inch. `marks` are stretches
 * of its part that are highlighted. They show in running text only, and not in a chapter with ink,
 * whose lines must stay where they are.
 */
export function lookOfPage(
  file: TextFile,
  pageNum: number,
  dpi: number,
  ink: InkOn = NO_INK,
  marks: readonly Stretch[] = [],
): Look | null {
  const extent = file.extentOf(pageNum);
  if (!extent) return null;
  const part = file.parts[extent.part]!;
  const { page } = part;
  const path = `${part.path}.page.html`;
  if (page) {
    const width = Math.ceil(page.width);
    return {
      path,
      html: documentOf(
        part,
        hasInk(ink)
          ? part.body.replace(/(<\/body>)?\s*$/, (end) => inkOver(page, ink) + end)
          : part.body,
        fixedRules(page),
      ),
      work: {
        width: Math.min(4000, width),
        scale: Math.min(MOST_SCALE, (PAGE_INCHES * dpi) / width),
        longest: LONGEST.page,
        least: 0,
        // What was drawn on a picture in it goes where that is.
        ink: paintedInk({ ...NO_INK, tutor: ink.tutor }, extent.pictures[0]),
      },
    };
  }
  if (ink.layout) {
    return lookOfChapter(part, ink.layout, extent, ink, { dpi, least: LEAST.page, room: 10 });
  }
  const sheet = file.sheetOf(extent.part);
  const rules = `${FLOWING}${sheet ? TABLE_STYLE : ''}body { min-height: ${PAGE.height}px !important; padding: ${sheet ? BESIDE_TABLE : 44}px !important; }`;
  // All of a page of a table is one part, and its empty cells have to stay where they are.
  const body = sheet ? file.bodyOf(extent.part) : slice(file.bodyOf(extent.part), extent);
  markLetters(body, extent.start, marks);
  return {
    path,
    html: documentOf(part, outerHtml(body), rules),
    work: {
      // Of a very wide table, the first columns.
      width: sheet
        ? Math.max(PAGE.width, Math.min(LONGEST_LOOK, tableWidth(sheet, BROWSER_SIZE)))
        : PAGE.width,
      scale: dpi / 96,
      longest: LONGEST.page,
      least: LEAST.page,
      ink: paintedInk(ink, extent.pictures[0]),
    },
  };
}

/** The width of a drawing that only says its shape, in CSS pixels. */
const DRAWING_WIDTH = 460;

/**
 * A picture by itself has the size it was made with. What the book gives it can be a share of the
 * column, and there is none here.
 */
function sizeOf({ name, attribs }: Element): string {
  const free =
    'min-width: 0 !important; max-width: none !important; min-height: 0 !important; max-height: none !important;';
  if (name !== 'svg') return `width: auto !important; height: auto !important; ${free}`;
  const box = (attribs['viewBox'] ?? attribs['viewbox'] ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [, , width = 0, height = 0] = box;
  if (!(width > 0 && height > 0)) return '';
  const tall = Math.round((DRAWING_WIDTH * height) / width);
  return `width: ${DRAWING_WIDTH}px !important; height: ${tall}px !important; ${free}`;
}

/** A passage, or a picture. */
export function lookOfPlace(
  file: TextFile,
  place: TextPlace,
  dpi: number,
  ink: InkOn = NO_INK,
): Look {
  const part = file.parts[place.part]!;
  // What was drawn on a page is drawn on all of it, and says little next to a part of it.
  if (part.page && isOnWholePage(ink)) return lookOfPage(file, file.pageOf(place), dpi, ink)!;
  const extent = file.extentOfPlace(place);
  if (ink.layout) {
    const how = { dpi, least: LEAST.passage, room: 8 };
    return lookOfChapter(part, ink.layout, extent, ink, how);
  }
  const path = `${part.path}.passage.html`;
  const body = file.bodyOf(place.part);
  if (place.picture !== undefined) {
    const element = picturesIn(body)[place.picture]!;
    const isDrawing =
      element.name === 'svg' || /\.svg$|^data:image\/svg/i.test(element.attribs['src'] ?? '');
    return {
      path,
      html: documentOf(
        part,
        `<body>${outerHtml(element)}</body>`,
        // The picture and nothing around it: places in it are shares of what is painted.
        `html, body { background: #fff !important; height: auto !important; min-height: 0 !important; border: 0 !important; } body { display: inline-block !important; margin: 0 !important; padding: 0 !important; width: auto !important; min-width: 0 !important; } body > * { display: block; margin: 0 !important; padding: 0 !important; border: 0 !important; transform: none !important; float: none !important; position: static !important; ${sizeOf(element)} }`,
      ),
      work: {
        width: 1200,
        scale: isDrawing ? DRAWING_SCALE : 1,
        longest: LONGEST.picture,
        least: 0,
        ink: paintedInk(ink, place.picture),
      },
    };
  }
  if (part.page || part.isTable) {
    // Its words are where the page puts them, and a cell says little without its row and column.
    return lookOfPage(file, file.pageOf(place), dpi)!;
  }
  return {
    path,
    html: documentOf(
      part,
      outerHtml(slice(body, extent)),
      `${FLOWING}body { padding: 12px ${MARGIN}px !important; }`,
    ),
    work: {
      width: PAGE.width,
      scale: dpi / 96,
      longest: LONGEST.page,
      least: LEAST.passage,
      ink: paintedInk(ink, extent.pictures[0]),
    },
  };
}

/** Stays where it is between two things that do. */
const isLoose = (node: ChildNode): boolean =>
  isText(node) ? !node.data.trim() : isTag(node) && /^(?:br|hr|col|colgroup)$/.test(node.name);

/** Takes away what is outside of a stretch. What holds the rest stays, with its styles. */
function slice(body: Element, { start, end, pictures: [first, last] }: Extent): Element {
  let count = 0;
  let picture = 0;
  /** Whether something of it stays. */
  const walk = (node: AnyNode): boolean => {
    if (isText(node)) {
      const from = count;
      let kept = '';
      for (const unit of node.data.split('')) {
        const isLetter = !isSpace(unit.charCodeAt(0));
        if (count >= start && (isLetter ? count < end : count <= end)) kept += unit;
        if (isLetter) count += 1;
      }
      node.data = kept;
      return count > from && kept.trim() !== '';
    }
    if (!isTag(node)) return false;
    if (node.name === 'style') return true;
    if (UNCOUNTED_ELEMENTS.has(node.name)) return false;
    if (isPicture(node)) {
      count += lengthWithoutSpaces(lettersOf(node));
      const index = picture;
      picture += 1 + picturesIn(node).length;
      return index >= first && index < last;
    }
    if (node.name === 'math') {
      const from = count;
      count += lengthWithoutSpaces(lettersOf(node));
      picture += picturesIn(node).length;
      return count > start && from < end;
    }
    let isKept = false;
    const children = node.children.filter((child) => {
      const loose = isLoose(child);
      const stays = walk(child);
      isKept ||= stays;
      return stays || loose;
    });
    if (children.length < node.children.length) setChildren(node, children);
    return isKept;
  };
  walk(body);
  if (body.children.length === 0) setChildren(body, [new Text('')]);
  return body;
}

/** The yellow of the reader. The book's own styles must not reach it. */
const MARKED = 'background: #ffe48a !important; color: inherit !important;';

/** Tints stretches of a text that begins with letter `first` of its part. */
function markLetters(body: Element, first: number, marks: readonly Stretch[]): void {
  if (marks.length === 0) return;
  let count = first;
  const isMarked = (letter: number) => marks.some(([from, to]) => letter >= from && letter < to);
  /** What a text becomes: pieces of it in turn, each marked or not. */
  const inPieces = (text: Text): ChildNode[] => {
    const pieces: Array<{ words: string; on: boolean }> = [];
    for (const unit of text.data.split('')) {
      const isLetter = !isSpace(unit.charCodeAt(0));
      // A space is tinted between two letters that are.
      const on = isMarked(count) && (isLetter || isMarked(count - 1));
      const last = pieces.at(-1);
      if (last?.on === on) last.words += unit;
      else pieces.push({ words: unit, on });
      if (isLetter) count += 1;
    }
    return pieces.map(({ words, on }) => {
      if (!on) return new Text(words);
      const mark = new Element('span', { style: MARKED });
      setChildren(mark, [new Text(words)]);
      return mark;
    });
  };
  const walk = (node: Element): void => {
    const children = node.children.flatMap((child): ChildNode[] => {
      if (isText(child)) return inPieces(child);
      if (!isTag(child) || UNCOUNTED_ELEMENTS.has(child.name)) return [child];
      if (isPicture(child) || child.name === 'math') count += lengthWithoutSpaces(lettersOf(child));
      else walk(child);
      return [child];
    });
    setChildren(node, children);
  };
  walk(body);
}

/** An address in a style. */
const IN_STYLE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))|@import\s+(?:"([^"]*)"|'([^']*)')/g;

/** The files that something drawn shows, by path: its pictures, and the styles with their fonts. */
export function assetsOf(look: Look, assets: ReadonlyMap<string, Asset>): Map<string, Asset> {
  const used = new Map<string, Asset>();
  const take = (from: string, address: string) => {
    const bare = decoded(address.trim().split(/[?#]/)[0] ?? '');
    if (!bare || /^[a-z][a-z\d+.-]*:/i.test(address)) return;
    const path = posix.join('/', bare.startsWith('/') ? '' : posix.dirname(from), bare).slice(1);
    const asset = assets.get(path);
    if (!asset || used.has(path)) return;
    used.set(path, asset);
    if (asset.type.startsWith('text/css'))
      takeStyle(path, Buffer.from(asset.bytes).toString('utf8'));
  };
  const takeStyle = (from: string, css: string) => {
    for (const [, ...one] of css.matchAll(IN_STYLE)) take(from, one.find(Boolean) ?? '');
  };
  const { html } = look;
  for (const [, css = ''] of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style/g))
    takeStyle(look.path, css);
  for (const [, name, value = ''] of html.matchAll(/\s(src|href|style)="([^"]*)"/g)) {
    const plain = value.replaceAll('&quot;', '"').replaceAll('&amp;', '&');
    if (name === 'style') takeStyle(look.path, plain);
    else take(look.path, plain);
  }
  return used;
}

export const hasFormula = (html: string): boolean => /<math[\s>]/.test(html);
