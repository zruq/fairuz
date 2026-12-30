import type { SavedSheet } from '../texts/saved-text.ts';
import type { AboutColumn } from './about.ts';

/** Columns and tables that are described in one answer. The tutor can print the names of more. */
const MOST_COLUMNS = 150;
const MOST_SHEETS = 30;

/** What the tutor is told of a table: how to open all of it in Python, and what is in it. */
export interface TableForTutor {
  /** Where it is once the file was given to `run_python_sandbox`. */
  path: string;
  sheet?: string;
  pages: string;
  rows: number;
  /** In a spreadsheet, the first row of data has this number. */
  dataBeginsInRow?: number;
  /** Opens it with the values as they are meant. */
  read: string;
  columns: AboutColumn[];
  moreColumns?: number;
  notes?: string[];
}

export const tablePath = (resourceId: string, index: number): string =>
  `/files/${resourceId}-${index + 1}.csv`;

/** `sheets` with where each is among those of its file, which is in its path. */
export function tablesForTutor(
  resourceId: string,
  sheets: ReadonlyArray<{
    index: number;
    sheet: SavedSheet & { pages: { first: number; last: number } };
  }>,
): { tables: TableForTutor[]; moreTables?: number } {
  let left = MOST_COLUMNS;
  const tables = sheets.slice(0, MOST_SHEETS).map(({ index, sheet }): TableForTutor => {
    const { title, pages, about, shown, all } = sheet;
    const path = tablePath(resourceId, index);
    const columns = about.columns.slice(0, left);
    left -= columns.length;
    const more = about.columns.length - columns.length;
    const notes = [...about.notes];
    if (shown.rows < all.rows || shown.columns < all.columns) {
      notes.push(
        `Its pages show only the first ${shown.rows} of ${all.rows} rows and ${shown.columns} of ${all.columns} columns, also to the learner. Python has all of it.`,
      );
    }
    return {
      path,
      ...(title ? { sheet: title } : {}),
      pages: pages.first === pages.last ? String(pages.first) : `${pages.first}–${pages.last}`,
      rows: about.rows,
      ...(about.firstRow === null ? {} : { dataBeginsInRow: about.firstRow }),
      read: `pd.read_csv(${[`'${path}'`, ...about.options].join(', ')})`,
      columns,
      ...(more > 0 ? { moreColumns: more } : {}),
      ...(notes.length > 0 ? { notes } : {}),
    };
  });
  return {
    tables,
    ...(sheets.length > tables.length ? { moreTables: sheets.length - tables.length } : {}),
  };
}
