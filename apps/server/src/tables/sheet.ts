import { userError } from '../user-error.ts';

/** What a CSV file or a sheet of a workbook has in it, before anything is made of it. */
export interface Sheet {
  /** The name of the sheet. A CSV file has none. */
  title: string | null;
  isRtl: boolean;
  /** Only those with something in them, in order. */
  rows: Row[];
  /** Which column the first cell of each row is in, from 0. The empty ones before it are left out. */
  firstColumn: number;
  /** Cells in each row. */
  width: number;
  /** Areas that were made one cell, such as `A2:A4`. What they hold is in the first cell only. */
  merged: string[];
  /** Formulas that were saved without a result. */
  unsolved: number;
}

export interface Row {
  /** As a spreadsheet counts them, from 1. */
  number: number;
  /** As a CSV file has them: a number with a point, a date as 2024-03-15. */
  cells: string[];
  /** The kind of each cell, a letter each. */
  kinds: string;
}

export const KIND = {
  empty: ' ',
  /** A word that says there is nothing, such as NA. pandas reads it as nothing, too. */
  missing: '?',
  number: 'n',
  date: 'd',
  time: 't',
  truth: 'b',
  error: 'e',
  text: 's',
} as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/** Whether pandas makes nothing of it. */
export const isNothing = (kind: string | undefined): boolean =>
  kind === undefined || kind === KIND.empty || kind === KIND.missing;

/** Those that `pandas.read_csv` takes for nothing by itself. */
const MISSING = new Set(
  '#N/A|#N/A N/A|#NA|-1.#IND|-1.#QNAN|-NaN|-nan|1.#IND|1.#QNAN|<NA>|N/A|NA|NULL|NaN|None|n/a|nan|null'.split(
    '|',
  ),
);
export const saysMissing = (text: string): boolean => MISSING.has(text);

/** Of all cells of a file. */
export const MOST_CHARACTERS = 20_000_000;
/**
 * What Python is given in one call at most. No table is kept that is larger as CSV, so each one can be
 * calculated with. It is more than is read, because a value such as `12,5` gets quotes there.
 */
export const MOST_FOR_PYTHON = 30_000_000;
/** As many as a sheet of Excel can have. */
const MOST_ROWS = 1_048_576;
const MOST_CELLS = 5_000_000;

/** Counts what is read of a file, and stops it when it is too much. */
export class Room {
  private characters = 0;
  private rows = 0;
  private cells = 0;

  /** For a cell. The sign after it counts as well. */
  take(text: string): void {
    this.characters += text.length + 1;
    if (this.characters > MOST_CHARACTERS)
      throw tooLarge(`more than ${MOST_CHARACTERS} characters`);
  }

  takeRow(): void {
    this.rows += 1;
    if (this.rows > MOST_ROWS) throw tooLarge(`more than ${MOST_ROWS} rows`);
  }

  /** All cells of a sheet, with the empty ones between two that are far apart. */
  takeSheet(rows: number, width: number): void {
    this.cells += rows * width;
    if (this.cells > MOST_CELLS) throw tooLarge(`more than ${MOST_CELLS} cells`);
  }
}

export const tooLarge = (why: string) => userError('table_too_large', {}, `A table with ${why}`);

/**
 * A row while it is read: only the cells with something in them, and which column each is in. With a
 * place for the empty ones, a small file with one cell far to the right in each row would take
 * minutes and gigabytes.
 */
export interface RawRow {
  number: number;
  columns: number[];
  cells: string[];
  kinds: Kind[];
}

/** Puts the rows of a sheet in order, all as wide, without the empty columns around them. */
export function sheetOf(
  raw: readonly RawRow[],
  room: Room,
  about: Pick<Sheet, 'title' | 'isRtl' | 'merged' | 'unsolved'>,
): Sheet {
  let first = Infinity;
  let last = -1;
  for (const { columns } of raw) {
    for (const column of columns) {
      if (column < first) first = column;
      if (column > last) last = column;
    }
  }
  const width = Math.max(0, last - first + 1);
  room.takeSheet(raw.length, width);
  const rows = raw.map(({ number, columns, cells, kinds }): Row => {
    const all: string[] = [];
    const allKinds: Kind[] = [];
    for (let i = 0; i < width; i++) {
      all.push('');
      allKinds.push(KIND.empty);
    }
    columns.forEach((column, i) => {
      all[column - first] = cells[i]!;
      allKinds[column - first] = kinds[i]!;
    });
    return { number, cells: all, kinds: allKinds.join('') };
  });
  rows.sort((a, b) => a.number - b.number);
  return { ...about, rows, firstColumn: width > 0 ? first : 0, width };
}

/** The name of a column in a spreadsheet, from 0: A, B, … Z, AA. */
export function letterOf(column: number): string {
  let name = '';
  for (let left = column + 1; left > 0; left = Math.floor((left - 1) / 26)) {
    name = String.fromCharCode(65 + ((left - 1) % 26)) + name;
  }
  return name;
}

/** The column that a name such as `AB12` begins with, from 0, or null for no such name. */
export function columnOf(name: string): number | null {
  const letters = /^\$?([A-Z]{1,3})\$?\d+$/.exec(name)?.[1];
  if (!letters) return null;
  return letters.split('').reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}
