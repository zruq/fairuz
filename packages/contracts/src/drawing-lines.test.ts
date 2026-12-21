import { describe, expect, it } from 'vite-plus/test';
import {
  boundsOfDrawing,
  type DrawnLine,
  guessedWidth,
  isRtlText,
  type LaidItem,
  labelsWithoutRoom,
  layDrawing,
  pathOfLine,
  type PxBox,
  type Sheet,
  touchesDrawing,
  type XY,
} from './drawing-lines.ts';
import type { DrawnItem, DrawnPlace, Shares } from './tutor-drawings.ts';

const WIDTH = 640;
const HEIGHT = 900;
const onPage = (x: number, y: number, width = 0, height = 0): DrawnPlace => ({
  in: 'page',
  box: { x: x / WIDTH, y: y / HEIGHT, width: width / WIDTH, height: height / HEIGHT },
});
const words = (text: string, ...lines: PxBox[]): DrawnPlace => ({
  in: 'words',
  spot: {
    in: 'page',
    bbox: { x: 0.1, y: 0.1, width: 0.1, height: 0.1 },
    boxes: lines.map(({ x, y, width, height }) => ({
      x: x / WIDTH,
      y: y / HEIGHT,
      width: width / WIDTH,
      height: height / HEIGHT,
    })),
  },
  text,
});
const inPixels = ({ x, y, width, height }: Shares): PxBox => ({
  x: x * WIDTH,
  y: y * HEIGHT,
  width: width * WIDTH,
  height: height * HEIGHT,
});
const sheet = (more: Partial<Sheet> = {}): Sheet => ({
  width: WIDTH,
  height: HEIGHT,
  boxesOf: (place) => {
    if (place.in !== 'words') return [inPixels(place.box)];
    return place.spot.in === 'page' ? place.spot.boxes.map(inPixels) : [];
  },
  measure: guessedWidth,
  ...more,
});
/** A page of 64 by 90 cells, with print where `isPrinted` says so. */
const busy = (isPrinted: (x: number, y: number) => boolean) => ({
  columns: 64,
  cells: Array.from({ length: 64 * 90 }, (_, i) =>
    isPrinted((i % 64) * 10 + 5, Math.floor(i / 64) * 10 + 5) ? '8' : '0',
  ).join(''),
});
const BOX = { x: 200, y: 300, width: 120, height: 60 };
const ring = (label?: string): DrawnItem => ({
  kind: 'ring',
  on: onPage(BOX.x, BOX.y, BOX.width, BOX.height),
  ...(label ? { label } : {}),
});
const only = (items: DrawnItem[], more?: Partial<Sheet>): LaidItem => {
  const [first] = layDrawing(items, sheet(more));
  return first!;
};
const isIn = ([x, y]: XY, box: PxBox) =>
  x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
const crosses = (a: PxBox, b: PxBox) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const last = ({ points }: DrawnLine): XY => points.at(-1)!;

describe('the lines of what the tutor draws', () => {
  it.each([
    BOX,
    { x: 100, y: 100, width: 300, height: 14 },
    { x: 100, y: 100, width: 12, height: 200 },
    { x: 100, y: 100, width: 9, height: 9 },
  ])('goes round a thing and not through it', (box) => {
    for (const kind of ['ring', 'frame'] as const) {
      const { lines } = only([{ kind, on: onPage(box.x, box.y, box.width, box.height) }]);
      // Of what is round, the corners of its box are empty.
      const isLong = Math.max(box.width, box.height) > 2 * Math.min(box.width, box.height);
      const isInside = ([x, y]: XY) =>
        kind === 'frame' || isLong
          ? isIn([x, y], box)
          : Math.hypot(
              (x - box.x - box.width / 2) / (box.width / 2),
              (y - box.y - box.height / 2) / (box.height / 2),
            ) < 1;
      expect(lines[0]!.points.filter(isInside)).toEqual([]);
      const { x, y, width, height } = boundsOfDrawing(
        layDrawing([{ kind, on: onPage(box.x, box.y, box.width, box.height) }], sheet()),
      )!;
      expect(width).toBeLessThan(box.width + 40);
      expect(height).toBeLessThan(box.height + 40);
      expect(isIn([box.x + box.width / 2, box.y + box.height / 2], { x, y, width, height })).toBe(
        true,
      );
    }
  });

  it('stays on the page at its edge', () => {
    const { lines } = only([{ kind: 'ring', on: onPage(0, 0, 60, 30) }]);
    expect(lines[0]!.points.every(([x, y]) => x >= 0 && y >= 0)).toBe(true);
  });

  it('is the same each time it is shown', () => {
    const items: DrawnItem[] = [
      ring('one'),
      { kind: 'arrow', from: null, to: onPage(90, 90), bend: 0 },
    ];
    expect(layDrawing(items, sheet())).toEqual(layDrawing(items, sheet()));
  });

  it('points an arrow at a thing without covering it, and onto a point', () => {
    const from = onPage(100, 100, 40, 20);
    const { lines } = only([
      { kind: 'arrow', from, to: onPage(BOX.x, BOX.y, BOX.width, BOX.height), bend: 0 },
    ]);
    const [line, head] = lines;
    const tip = last(line!);
    expect(isIn(tip, BOX)).toBe(false);
    expect(Math.hypot(tip[0] - 260, tip[1] - 330)).toBeLessThan(80);
    expect(head!.sharp).toBe(true);
    expect(head!.points[1]).toEqual(tip);
    expect(
      line!.points.some((point) => isIn(point, { x: 100, y: 100, width: 40, height: 20 })),
    ).toBe(false);
    const onto = only([{ kind: 'arrow', from, to: onPage(400, 500), bend: 0 }]);
    expect(last(onto.lines[0]!).map(Math.round)).toEqual([400, 500]);
  });

  it('is straight unless it is told to bow, and then to the side it says', () => {
    const line = (bend: number) =>
      only([{ kind: 'line', from: onPage(100, 200), to: onPage(300, 200), bend }]).lines[0]!.points;
    expect(Math.max(...line(0).map(([, y]) => Math.abs(y - 200)))).toBeLessThan(4);
    // Going right, its left is up.
    expect(Math.min(...line(0.3).map(([, y]) => y))).toBeLessThan(150);
    expect(Math.max(...line(-0.3).map(([, y]) => y))).toBeGreaterThan(250);
  });

  it('lets an arrow with no beginning come from where nothing is printed', () => {
    const items: DrawnItem[] = [{ kind: 'arrow', from: null, to: onPage(320, 450), bend: 0 }];
    const { lines } = only(items, { busy: busy((x) => x < 330) });
    expect(lines[0]!.points[0]![0]).toBeGreaterThan(330);
  });

  it.each([10, 100, 200, 300, 500])('has room for an arrow at a thing %d wide', (size) => {
    const [x, y] = [320 - size / 2, 450 - size / 2];
    const { lines } = only([{ kind: 'arrow', from: null, to: onPage(x, y, size, size), bend: 0 }]);
    const [start, tip] = [lines[0]!.points[0]!, last(lines[0]!)];
    expect(Math.hypot(tip[0] - start[0], tip[1] - start[1])).toBeGreaterThan(50);
  });

  it('goes through every point of a curve', () => {
    const through = [onPage(100, 100), onPage(200, 300), onPage(400, 120)];
    const { lines } = only([{ kind: 'curve', through }]);
    for (const [x, y] of [
      [100, 100],
      [200, 300],
      [400, 120],
    ]) {
      const nearest = Math.min(...lines[0]!.points.map((p) => Math.hypot(p[0] - x!, p[1] - y!)));
      expect(nearest).toBeLessThan(0.5);
    }
  });

  it('draws under each line of words, with the number where they begin', () => {
    const lines = [
      { x: 200, y: 100, width: 300, height: 16 },
      { x: 60, y: 122, width: 180, height: 16 },
    ];
    const latin = only([
      { kind: 'underline', number: 2, on: words('may you still argue', ...lines) },
    ]);
    expect(latin.lines).toHaveLength(2);
    expect(latin.lines[0]!.points.every(([, y]) => y > 114 && y < 122)).toBe(true);
    expect(latin).toMatchObject({ number: 2, mark: { small: true } });
    expect(latin.mark.x).toBeLessThan(200);
    const arabic = only([{ kind: 'underline', number: 2, on: words('سوق الورّاقين', ...lines) }]);
    expect(arabic.mark.x).toBeGreaterThan(500);
  });

  it('leaves out what has no place anymore', () => {
    const gone: DrawnPlace = {
      in: 'picture',
      part: 0,
      picture: 4,
      at: 9,
      box: { x: 0, y: 0, width: 1, height: 1 },
    };
    const items: DrawnItem[] = [{ kind: 'ring', on: gone }, ring()];
    const boxesOf: Sheet['boxesOf'] = (place) => (place.in === 'picture' ? [] : [BOX]);
    expect(layDrawing(items, sheet({ boxesOf })).map(({ index }) => index)).toEqual([1]);
  });
});

describe('numbers', () => {
  const inCell = { x: 300, y: 400, width: 22, height: 12 };
  const numbered = (n: number, { x, y, width, height }: PxBox): DrawnItem => ({
    kind: 'ring',
    on: onPage(x, y, width, height),
    number: n,
  });
  /** Whether a number's disc lies on a box. */
  const covers = ({ mark }: LaidItem, box: PxBox) => {
    const [x, y] = [
      Math.max(box.x, Math.min(mark.x, box.x + box.width)),
      Math.max(box.y, Math.min(mark.y, box.y + box.height)),
    ];
    return Math.hypot(mark.x - x, mark.y - y) < 11.5;
  };

  it('stand beside what they are about, and never on it', () => {
    for (const box of [inCell, BOX, { x: 2, y: 3, width: 30, height: 12 }]) {
      const laid = only([numbered(1, box)]);
      expect(covers(laid, box)).toBe(false);
      expect(laid.mark.x).toBeGreaterThan(0);
      expect(laid.mark.y).toBeGreaterThan(0);
    }
  });

  it('go where nothing is printed, and not onto each other or another thing', () => {
    const above = busy((x, y) => y < 398 && y > 360 && x > 250);
    expect(only([numbered(1, inCell)], { busy: above }).mark.y).toBeGreaterThan(395);
    const beside = { ...inCell, x: 270 };
    const [a, b] = layDrawing([numbered(1, inCell), numbered(2, beside)], sheet()) as [
      LaidItem,
      LaidItem,
    ];
    expect(covers(a, beside) || covers(b, inCell)).toBe(false);
    expect(Math.hypot(a.mark.x - b.mark.x, a.mark.y - b.mark.y)).toBeGreaterThan(22);
  });
});

describe('labels', () => {
  const many: DrawnItem[] = [
    ring('Chloroplast'),
    { kind: 'ring', on: onPage(200, 420, 100, 50), label: 'Nucleus' },
    {
      kind: 'arrow',
      from: onPage(420, 330),
      to: onPage(330, 330),
      bend: 0,
      label: 'Sugar goes here',
    },
    { kind: 'label', on: onPage(260, 390), label: '20 N' },
    { kind: 'curve', through: [onPage(50, 50), onPage(90, 200)], label: 'f' },
  ];

  it('never lie on each other, on a line, or off the page', () => {
    const laid = layDrawing(many, sheet());
    const boxes = laid.map(({ label }) => label!.box);
    expect(boxes).toHaveLength(5);
    boxes.forEach((box, i) => {
      expect(box.x).toBeGreaterThan(0);
      expect(box.x + box.width).toBeLessThan(WIDTH);
      expect(boxes.some((other, j) => j !== i && crosses(box, other))).toBe(false);
      const points = laid.flatMap(({ lines }) => lines.flatMap(({ points: all }) => all));
      expect(points.filter((point) => isIn(point, box))).toEqual([]);
    });
    expect(laid.filter(({ label }) => label?.hasStone)).toHaveLength(1);
    expect(labelsWithoutRoom(many, sheet())).toEqual([]);
  });

  it('go where nothing is printed', () => {
    const { label } = only([ring('Chloroplast')], { busy: busy((x) => x > 200) });
    expect(label!.box.x + label!.box.width).toBeLessThan(205);
  });

  it('go behind the word on their line, and have no room amid the values of a table', () => {
    const item: DrawnItem = { kind: 'ring', on: onPage(90, 300, 24, 20), label: 'a fish' };
    /** All around it is full but for its line, where a word stands behind it. */
    const isFull = (x: number, y: number) => y < 290 || y > 330 || x < 80 || (x > 125 && x < 160);
    const afterWord = busy(isFull);
    const { label } = only([item], { busy: afterWord });
    expect(label!.box.x).toBeGreaterThan(158);
    expect(Math.abs(label!.box.y - 300)).toBeLessThan(12);
    expect(labelsWithoutRoom([item], sheet({ busy: afterWord }))).toEqual([]);
    const inTable = busy((x, y) => isFull(x, y) || x > 270);
    expect(labelsWithoutRoom([item], sheet({ busy: inTable }))).toEqual([0]);
  });

  it('go on the side the tutor says, unless that is not to be read', () => {
    const above: DrawnItem = { ...ring('Here'), side: 'above' };
    expect(only([above]).label!.box.y).toBeLessThan(BOX.y);
    const crowded = only([above], { busy: busy((_, y) => y < 340) });
    expect(crowded.label!.box.y).toBeGreaterThan(BOX.y);
  });

  it('are never lost: a long one is moved onto a narrow page', () => {
    const label = 'a'.repeat(45);
    const narrow = sheet({
      width: 420,
      height: 600,
      boxesOf: () => [{ x: 300, y: 200, width: 60, height: 40 }],
    });
    const { box } = layDrawing([ring(label)], narrow)[0]!.label!;
    expect(box.x).toBeGreaterThanOrEqual(3);
    expect(box.x + box.width).toBeLessThanOrEqual(420);
    // Also where all is taken.
    const many = Array.from({ length: 12 }, (): DrawnItem => ring(label));
    expect(layDrawing(many, sheet({ width: 420, height: 200 })).every((item) => item.label)).toBe(
      true,
    );
  });

  it('have no room on a page that is full', () => {
    expect(labelsWithoutRoom([ring('Chloroplast')], sheet({ busy: busy(() => true) }))).toEqual([
      0,
    ]);
  });

  it('are taken for as wide as they are, also in Chinese', () => {
    expect(guessedWidth('叶绿体制造糖的地方')).toBeGreaterThan(9 * 14);
    expect(guessedWidth('chloroplast')).toBeLessThan(11 * 10);
  });

  it('goes by most of its letters for its direction', () => {
    expect(isRtlText('The word سوق means market')).toBe(false);
    expect(isRtlText('كلمة market هنا وهناك')).toBe(true);
    expect(isRtlText('20 N')).toBe(false);
  });

  it('are said to be Arabic', () => {
    expect(only([ring('النواة')]).label!.rtl).toBe(true);
    expect(only([ring('Nucleus')]).label!.rtl).toBe(false);
  });
});

describe('the eraser', () => {
  const laid = layDrawing([ring('Here')], sheet());
  it('takes a drawing by any of its lines or by its words, and not by what is inside', () => {
    const [x, y] = laid[0]!.lines[0]!.points[20]!;
    expect(touchesDrawing(laid, [x + 3, y], 9)).toBe(true);
    const { box } = laid[0]!.label!;
    expect(touchesDrawing(laid, [box.x + 5, box.y + 5], 9)).toBe(true);
    expect(touchesDrawing(laid, [260, 330], 9)).toBe(false);
  });
});

it('writes a line as an SVG path', () => {
  expect(
    pathOfLine({
      points: [
        [0, 0],
        [10, 10],
        [20, 0],
      ],
    }),
  ).toBe('M0.0 0.0Q10.0 10.0 15.0 5.0L20.0 0.0');
  expect(
    pathOfLine({
      sharp: true,
      points: [
        [0, 0],
        [10, 10],
        [20, 0],
      ],
    }),
  ).toBe('M0.0 0.0L10.0 10.0L20.0 0.0');
});
