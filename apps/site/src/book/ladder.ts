import { type DrawnItem, layDrawing, type LaidItem, pathOfLine } from '@fairuz/contracts';

/**
 * A ladder against a wall, on a sheet of paper (`ladder.jpg`), and what Fairuz draws on it. Everything
 * is in pixels of that picture, on which 90 are a meter. The app's own code turns it into lines, so
 * it looks as it would there.
 */
const SHEET = { width: 1280, height: 1150 };
const METER = 90;
type Point = readonly [x: number, y: number];
const FOOT: Point = [395, 790];
const CORNER: Point = [665, 790];
/** Where the ladder touches the wall. */
const TOP: Point = [665, 430];

/** The three lines they write under it, each a picture of its own (`ladder-line-1.png`). */
export const WRITTEN = [
  { left: 725, top: 812, width: 368, height: 100 },
  { left: 725, top: 914, width: 243, height: 100 },
  { left: 725, top: 1016, width: 246, height: 100 },
].map(({ left, top, width, height }) => ({
  left: `${(left / SHEET.width) * 100}%`,
  top: `${(top / SHEET.height) * 100}%`,
  width: `${(width / SHEET.width) * 100}%`,
  height: `${(height / SHEET.height) * 100}%`,
}));

/** The app draws on a page as if it were so wide, and makes it larger or smaller with that. */
export const WIDTH = 640;
export const HEIGHT = (WIDTH * SHEET.height) / SHEET.width;

const at = ([x, y]: Point) => ({
  in: 'page' as const,
  box: { x: x / SHEET.width, y: y / SHEET.height, width: 0, height: 0 },
});
const line = (from: Point, to: Point, more: Partial<DrawnItem> = {}) =>
  ({ kind: 'line', from: at(from), to: at(to), bend: 0, ...more }) as DrawnItem;
const words = (on: Point, label: string): DrawnItem => ({ kind: 'label', on: at(on), label });
const path = (...points: Point[]) => points.slice(1).map((point, i) => line(points[i]!, point));

export interface Drawn {
  lines: string[];
  label: LaidItem['label'];
}
function drawn(items: DrawnItem[]): Drawn[] {
  const laid = layDrawing(items, {
    width: WIDTH,
    height: HEIGHT,
    /** About as wide as the letters are. */
    measure: (text) => text.length * 9.4,
    boxesOf: (place) => {
      if (place.in !== 'page') return [];
      const { x, y, width, height } = place.box;
      return [{ x: x * WIDTH, y: y * HEIGHT, width: width * WIDTH, height: height * HEIGHT }];
    },
  });
  return laid.map(({ lines, label }) => ({ lines: lines.map(pathOfLine), label }));
}

const LADDER = 5 * METER;
const LEANS = Math.atan2(CORNER[1] - TOP[1], CORNER[0] - FOOT[0]);
/** On its way up around its foot. */
const RISES = Array.from({ length: 9 }, (_, i): Point => {
  const angle = LEANS + ((Math.PI / 2 - LEANS) * i) / 8;
  return [FOOT[0] + LADDER * Math.cos(angle), FOOT[1] - LADDER * Math.sin(angle)];
});

/** First: even straight up, the ladder does not reach their answer. */
export const standsUp = (length: string, answer: string) => {
  const wrong = CORNER[1] - Math.sqrt(34) * METER;
  return drawn([
    { kind: 'curve', through: RISES.map(at) },
    line(FOOT, [FOOT[0], FOOT[1] - LADDER], { label: length, side: 'left' }),
    line([590, wrong], [700, wrong]),
    // Beside the wall, and not across it.
    words([505, wrong - 28], answer),
  ]);
};

const WALL: Point = [845, 610];
/** Then a square on each side. The last one is the wall's, which they have to find. */
export const SQUARES = drawn([
  ...path(FOOT, [35, 520], [305, 160], TOP),
  ...path(FOOT, [395, 1060], [665, 1060], CORNER),
  ...path(TOP, [1025, 430], [1025, 790], CORNER),
  words([345, 475], '5 × 5 = 25'),
  words([530, 975], '3 × 3 = 9'),
  words(WALL, 'x²'),
]);

/** And that, once they have found it. The tick is beside what they wrote. */
export const FOUND = drawn([
  words(WALL, '4 × 4 = 16'),
  {
    kind: 'tick',
    on: {
      in: 'page',
      box: {
        x: 849 / SHEET.width,
        y: 1039 / SHEET.height,
        width: 107 / SHEET.width,
        height: 69 / SHEET.height,
      },
    },
  },
]);
