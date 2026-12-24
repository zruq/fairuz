import {
  boundsOfDrawing,
  type DrawnPaper,
  LABEL_SIZE,
  type LaidItem,
  layDrawing,
  layOnPaper,
  type NormalizedBBox,
  type PxBox,
  type ReadingText,
  type TextPlace,
  placesOf,
  touchesDrawing,
  type TutorDrawing,
  USUAL_SHEET,
} from '@fairuz/contracts';

/** Where the lines of the tutor's drawings lie on what is on screen. All in CSS pixels. */

/** A page, a picture or the words of a text, as it is shown: its corner, and how much larger. */
export interface DrawnSheet {
  x: number;
  y: number;
  scale: number;
  laid: LaidItem[];
  /** Words of a text, which can be light on dark. */
  isText?: boolean;
}
/** A drawing as it lies on a page, or on a part of a text. */
export interface SeenDrawing {
  drawing: TutorDrawing;
  sheets: DrawnSheet[];
}

/**
 * How wide a page or a picture counts as, for the size of what is drawn on it. In between, a label
 * is as large as the app's own words; on what is smaller or larger, it shrinks and grows along. In
 * steps, so that labels do not move about while the learner zooms.
 */
const WIDTHS = [260, 330, 420, 520, 640, 760, 900];
/** Beside a label, for its stone and the edge of the page. */
const BESIDE_LABEL = 32;
/** `items`: a small picture counts as wide enough for the words on it. */
function countedWidth(width: number, items: TutorDrawing['items']): number {
  const words = Math.max(0, ...items.map(({ label }) => (label ? widthOfLabel(label) : 0)));
  const roomy = WIDTHS.filter((one) => one >= words + (words > 0 ? BESIDE_LABEL : 0));
  return (roomy.length > 0 ? roomy : WIDTHS.slice(-1)).reduce((best, one) =>
    Math.abs(one - width) < Math.abs(best - width) ? one : best,
  );
}

/**
 * What of a drawing is on a page or a picture, which is shown in this place. With a `height`, that
 * counts, and not the shape it has by itself: a book can show a picture stretched.
 */
export function sheetOnPaper(
  { items }: Pick<TutorDrawing, 'items'>,
  paper: DrawnPaper,
  { x, y, width, height }: Pick<PxBox, 'x' | 'y' | 'width'> & { height?: number },
): DrawnSheet {
  const counted = countedWidth(width, items);
  const shown = height === undefined ? paper : { ...paper, aspect: height / width };
  return { x, y, scale: width / counted, laid: layOnPaper(items, shown, counted, widthOfLabel) };
}

export const paperOfPage = ({ papers }: Pick<TutorDrawing, 'papers'>): DrawnPaper | undefined =>
  papers.find(({ picture }) => picture === null);

/** The usual height of a line in a text, for the size of what is drawn under it. */
const USUAL_LINE = 23;
const LEAST_SCALE = 0.75;
const MOST_SCALE = 1.8;

/**
 * What of a drawing is under words of a text. `linesOf`: a box for each line of a passage, none for
 * one that is not here.
 */
export function sheetOnWords(
  { items }: Pick<TutorDrawing, 'items'>,
  { width, height }: { width: number; height: number },
  linesOf: (place: { part: number; start: number; end: number }) => readonly PxBox[],
): DrawnSheet | null {
  const boxes = new Map(
    items.flatMap((item, index) => {
      const [place] = placesOf(item);
      const isText = place?.in === 'words' && place.spot.in === 'text';
      const lines = isText && place.spot.in === 'text' ? linesOf(place.spot) : [];
      return lines.length > 0 ? [[index, lines] as const] : [];
    }),
  );
  const [first] = boxes.values();
  if (!first) return null;
  const scale = Math.max(LEAST_SCALE, Math.min(MOST_SCALE, first[0]!.height / USUAL_LINE));
  const own = [...boxes.keys()];
  const laid = layDrawing(
    own.map((index) => items[index]!),
    {
      width: width / scale,
      height: height / scale,
      measure: widthOfLabel,
      boxesOf: (place) => {
        const index = own.find((i) => placesOf(items[i]!).includes(place));
        return (index === undefined ? [] : boxes.get(index)!).map((box) => ({
          x: box.x / scale,
          y: box.y / scale,
          width: box.width / scale,
          height: box.height / scale,
        }));
      },
    },
  );
  return {
    x: 0,
    y: 0,
    scale,
    laid: laid.map((item) => ({ ...item, index: own[item.index]! })),
    isText: true,
  };
}

/**
 * The drawings under something round, such as the eraser. Only those that stay: one that points goes
 * away with the press.
 */
export const drawingsAt = (
  seen: readonly SeenDrawing[],
  { x, y }: { x: number; y: number },
  radius: number,
): string[] =>
  seen
    .filter(
      ({ drawing, sheets }) =>
        drawing.state === 'kept' &&
        sheets.some(({ x: left, y: top, scale, laid }) =>
          touchesDrawing(laid, [(x - left) / scale, (y - top) / scale], radius / scale),
        ),
    )
    .map(({ drawing }) => drawing.id);

let canvas: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/** How wide some words are as a label, in the letters of the app. */
export function widthOfLabel(text: string): number {
  const known = widths.get(text);
  if (known !== undefined) return known;
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) return text.length * LABEL_SIZE * 0.6;
  const family = getComputedStyle(document.documentElement).getPropertyValue('--font-sans');
  canvas.font = `650 ${LABEL_SIZE}px ${family || 'sans-serif'}`;
  const { width } = canvas.measureText(text);
  widths.set(text, width);
  return width;
}

/** Around what is drawn on a page of a PDF, in shares of it, to bring it into view. */
export function areaOfDrawing(drawing: TutorDrawing): NormalizedBBox | null {
  const paper = paperOfPage(drawing);
  if (!paper) return null;
  const [width, height] = [USUAL_SHEET, USUAL_SHEET * paper.aspect];
  const { laid } = sheetOnPaper(drawing, paper, { x: 0, y: 0, width });
  const box = boundsOfDrawing(laid);
  if (!box) return null;
  const share = (value: number, size: number) => Math.max(0, Math.min(1, value / size));
  const [x, y] = [share(box.x, width), share(box.y, height)];
  return {
    x,
    y,
    width: Math.max(0.001, share(box.x + box.width, width) - x),
    height: Math.max(0.001, share(box.y + box.height, height) - y),
  };
}

/** Where a drawing begins in a text. */
export function placeOfDrawing(
  { items, pageNum }: TutorDrawing,
  { pageStarts }: Pick<ReadingText, 'pageStarts'>,
): TextPlace | null {
  const [place] = items.flatMap(placesOf);
  if (place?.in === 'picture') {
    const { part, picture, at } = place;
    return { part, start: at, end: at, picture };
  }
  if (place?.in === 'words' && place.spot.in === 'text') return place.spot;
  const start = pageStarts[pageNum - 1];
  return start ? { part: start.part, start: start.at, end: start.at } : null;
}

/** The parts of a text that a drawing is on: mostly one. */
export const partsOfDrawing = (
  { items, pageNum }: TutorDrawing,
  { pageStarts }: Pick<ReadingText, 'pageStarts'>,
): Set<number> =>
  new Set(
    items.flatMap(placesOf).flatMap((place) => {
      if (place.in === 'picture') return place.part;
      if (place.in === 'words' && place.spot.in === 'text') return place.spot.part;
      return pageStarts[pageNum - 1]?.part ?? [];
    }),
  );
