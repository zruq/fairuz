/**
 * Parts of a text one under the other, of which only those near the screen are there. The height
 * of the others is a guess, from how many characters they have.
 */

export interface PartHeights {
  /** Characters in each part. */
  lengths: readonly number[];
  /** Measured, for parts that have been on screen since the text last changed its size. */
  measured: ReadonlyMap<number, number>;
  /** Height of a character, on average, until any part has been measured. */
  usual: number;
  /** The height of each part that is a page of a fixed size, and null for the others. */
  fixed?: ReadonlyArray<number | null>;
}

export interface TextColumn {
  /** Where each part begins, and where the last one ends. */
  tops: number[];
  height: number;
}

/** Room that a part takes besides its text: a heading, and the space at its end. */
const PART_EXTRA = 120;

export function layOutParts({ lengths, measured, usual, fixed = [] }: PartHeights): TextColumn {
  let characters = 0;
  let height = 0;
  for (const [part, own] of measured) {
    if (fixed[part]) continue;
    characters += lengths[part] ?? 0;
    height += Math.max(0, own - PART_EXTRA);
  }
  // A cover or two say nothing about the text.
  const each = characters > 1000 ? height / characters : usual;
  const tops = [0];
  lengths.forEach((length, part) => {
    const own = fixed[part] ?? measured.get(part) ?? PART_EXTRA + length * each;
    tops.push(tops[part]! + Math.round(own));
  });
  return { tops, height: tops.at(-1)! };
}

/** The part at a height of the column. */
export function partAt({ tops }: TextColumn, y: number): number {
  let low = 0;
  let high = tops.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (tops[middle]! <= y) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, low - 1);
}

/** The parts to have ready: those on screen, and those that a few screens more would bring. */
export function partsNear(
  column: TextColumn,
  top: number,
  viewHeight: number,
  ahead: number,
): { first: number; last: number } {
  const first = partAt(column, Math.max(0, top - viewHeight * ahead));
  const last = partAt(column, Math.max(0, top + viewHeight * (1 + ahead) - 1));
  return { first, last };
}
