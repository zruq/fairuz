import {
  type DrawnItem,
  type DrawnPaper,
  guessedWidth,
  INK_UNITS,
  inUnits,
  labelsWithoutRoom,
  type LaidItem,
  layOnPaper,
  isOnPaper,
  MOST_LABEL_WIDTH,
  type NormalizedBBox,
  placesOf,
  type PxBox,
  sheetOfPaper,
  type TutorDrawing,
  USUAL_SHEET,
} from '@fairuz/contracts';
import type { InkOn } from '../texts/looks.ts';

/** About how wide a picture is shown in a text. */
const PICTURE_SHEET = 480;

/** The size at which the server lays a drawing out. The window has its own, close to it. */
export const sheetWidthOf = ({ picture }: Pick<DrawnPaper, 'picture'>): number =>
  picture ? PICTURE_SHEET : USUAL_SHEET;

export const laidOnServer = (items: readonly DrawnItem[], paper: DrawnPaper): LaidItem[] =>
  layOnPaper(items, paper, sheetWidthOf(paper), guessedWidth);

/** The items whose label finds no empty place on their paper. */
export function crowdedLabels(items: readonly DrawnItem[], paper: DrawnPaper): number[] {
  const own = items.flatMap((item, index) => (isOnPaper(item, paper) ? [index] : []));
  const sheet = sheetOfPaper(paper, sheetWidthOf(paper), guessedWidth);
  const crowded = labelsWithoutRoom(
    own.map((index) => items[index]!),
    sheet,
  ).map((index) => own[index]!);
  const isWide = (index: number) => guessedWidth(items[index]!.label ?? '') > MOST_LABEL_WIDTH;
  return [...new Set([...crowded, ...own.filter(isWide)])];
}

/** The lines of drawings for a picture of what they are on. */
export const linesOnPapers = (
  drawings: ReadonlyArray<Pick<TutorDrawing, 'items' | 'papers'>>,
): InkOn['tutor'] =>
  drawings.flatMap(({ items, papers }) =>
    papers.map((paper) => ({
      picture: paper.picture?.picture ?? null,
      lines: inUnits(laidOnServer(items, paper), sheetWidthOf(paper)),
    })),
  );

/** Those of a page that go over a part of it. */
export function linesOver(
  drawings: ReadonlyArray<Pick<TutorDrawing, 'items' | 'papers'>>,
  { x, y, width, height }: NormalizedBBox,
): InkOn['tutor'] {
  return drawings.flatMap((drawing) => {
    const aspect = drawing.papers.find(({ picture }) => picture === null)?.aspect ?? 1;
    const isOver = ([px, py]: readonly [number, number]) => {
      const [across, down] = [px / INK_UNITS, py / INK_UNITS / aspect];
      return across >= x && across <= x + width && down >= y && down <= y + height;
    };
    return linesOnPapers([drawing]).filter(
      ({ picture, lines }) => picture === null && lines.some(({ points }) => points.some(isOver)),
    );
  });
}

/** A paper with what is drawn on it already, so that labels keep clear of it. */
export function withDrawings(
  paper: DrawnPaper,
  drawings: ReadonlyArray<Pick<TutorDrawing, 'items'>>,
): DrawnPaper {
  const width = sheetWidthOf(paper);
  const { columns } = paper;
  const cells = paper.cells.split('');
  const size = width / columns;
  const mark = ({ x, y, width: wide, height }: PxBox) => {
    for (let row = Math.floor(y / size); row <= (y + height) / size; row++) {
      for (let column = Math.floor(x / size); column <= (x + wide) / size; column++) {
        const at = row * columns + column;
        if (column >= 0 && column < columns && cells[at] !== undefined) cells[at] = '9';
      }
    }
  };
  for (const { items } of drawings) {
    for (const { lines, label } of laidOnServer(items, paper)) {
      for (const [x, y] of lines.flatMap(({ points }) => points))
        mark({ x, y, width: 0, height: 0 });
      if (label) mark(label.box);
    }
  }
  return { ...paper, cells: cells.join('') };
}

/** What a drawing of the tutor's is, in words for itself: only what it said, or what it is under. */
function itemInWords(item: DrawnItem): string {
  const words = placesOf(item).flatMap((place) =>
    place.in === 'words' && place.text ? [JSON.stringify(place.text.slice(0, 80))] : [],
  );
  const { number, label, kind } = item;
  return [
    number ? `${number}: ${kind}` : kind,
    ...(words.length > 0 ? [`at ${words.join(' and ')}`] : []),
    ...(label ? [`saying ${JSON.stringify(label)}`] : []),
  ].join(' ');
}

/** For the tutor, about pages it has drawn on. */
export const describeOwn = (drawings: readonly TutorDrawing[]): string =>
  `What is drawn in turquoise is yours, from before, and not the learner's. ${drawings
    .map(
      ({ id, pageNum, items }) =>
        `On PDF page ${pageNum} (drawingId=${id}): ${items.map(itemInWords).join('; ')}.`,
    )
    .join(' ')}`;
