import { cutTo } from '../cut-to.ts';
import { escapeHtml, type SourceDocument } from '../documents/source-document.ts';
import type { SavedSheet } from '../texts/saved-text.ts';
import { aboutSheet, headerOf } from './about.ts';
import {
  isNothing,
  KIND,
  letterOf,
  MOST_FOR_PYTHON,
  type Row,
  type Sheet,
  tooLarge,
} from './sheet.ts';

/**
 * Makes pages of the sheets of a file: a part of the text for each, with as many rows as fit. A page
 * shows the letters of the columns, the numbers of the rows and the header, also where the header is
 * on a page before. These are signs beside the table (`data-sign`): the window draws them and the
 * tutor reads them, but they are no letters of the file, so that search finds a header once.
 */

/** About what the pages of other texts have. */
const PAGE_CHARACTERS = 2200;
/** With fewer rows, the pages of a wide table would be little but its header. */
const LEAST_ROWS_ON_PAGE = 12;
const MOST_ROWS_ON_PAGE = 100;
/** But no page is longer than this, unless a single row is. */
const MOST_CHARACTERS_ON_PAGE = 8000;
/** Nobody reads more than these row by row. Python has all of it. */
const MOST_PAGES = 1000;
const MOST_COLUMNS = 100;
/** A cell of Excel can have 32,767 characters. */
const LONGEST_CELL = 2000;
/**
 * Of all names of columns together, where they are there again. In the answers to a survey they are
 * whole questions, and the rows would not fit on the page any more.
 */
const LONGEST_HEAD = 1500;

/** Widths of a column, in sizes of its letters. */
const NARROWEST = 3.5;
const WIDEST = 26;
const PADDING = 1.15;

/** What a cell shows. A spreadsheet has 15 digits, so 0.1 + 0.2 is 0.3 there. */
function shownIn({ title }: Sheet, text: string, kind: string): string {
  if (title !== null && kind === KIND.number) return String(Number(Number(text).toPrecision(15)));
  return cutTo(text, LONGEST_CELL);
}

/** About how wide letters are in the font of a table (Onest), measured on 2026-12-30. */
const WIDTHS: ReadonlyArray<[RegExp, number]> = [
  [/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60]/g, 1],
  [/[سشصضطظ]/g, 1],
  [/[mwMW]/g, 0.92],
  [/[\dA-LN-VX-ZÀ-ÝΑ-ΩА-Я]/g, 0.68],
  [/[.,:;'|]/g, 0.28],
];
const USUAL_WIDTH = 0.58;
/** A word is never cut in two for a hair: some are wider than their letters say. */
const SPARE = 0.3;
function lengthOf(text: string): number {
  let width = 0;
  let left = text.length;
  for (const [letters, each] of WIDTHS) {
    const count = text.match(letters)?.length ?? 0;
    width += count * each;
    left -= count;
  }
  return width + left * USUAL_WIDTH;
}

/** Numbers must not break into two lines. Words may, so a few long ones don't make a column wide. */
function widthOf(cells: ReadonlyArray<{ text: string; kind: string }>, name: string): number {
  const whole: number[] = [];
  // The header is bold.
  let least = Math.max(0, ...name.split(/\s+/).map(lengthOf)) * 1.08 + SPARE;
  for (const { text, kind } of cells) {
    if (isNothing(kind)) continue;
    if (kind === KIND.text) {
      for (const line of text.split('\n')) whole.push(lengthOf(line));
      const longest = Math.max(...text.split(/\s+/, 50).map(lengthOf));
      least = Math.max(least, longest + SPARE);
    } else least = Math.max(least, lengthOf(text));
  }
  whole.sort((a, b) => a - b);
  const most = whole[Math.floor(whole.length * 0.95)] ?? 0;
  const width = Math.min(WIDEST, Math.max(least, most) + PADDING);
  return Math.round(Math.max(NARROWEST, width) * 10) / 10;
}

const sign = (text: string) =>
  `<th data-sign="${escapeHtml(text.replace(/\s+/g, ' ').trim())}"></th>`;

/** The whole of a sheet, as `pandas.read_csv` opens it. All rows are as wide. */
function csvOf({ rows, width }: Sheet): string {
  const field = (text: string) =>
    /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  const csv = rows
    .map(({ cells, kinds }) => {
      // pandas takes " NA" for a word, and then the whole column for text.
      const line = cells
        .map((text, i) => field(kinds[i] === KIND.text ? text : text.trim()))
        .join(',');
      // pandas passes over an empty line, and a column of its own can have an empty cell.
      return width === 1 && line === '' ? '""' : line;
    })
    .join('\n')
    .concat('\n');
  if (csv.length > MOST_FOR_PYTHON) {
    throw tooLarge(`more than ${MOST_FOR_PYTHON} characters as CSV`);
  }
  return csv;
}

interface MadeSheet {
  bodies: string[];
  saved: Omit<SavedSheet, 'part'>;
}

/** Where each page ends, by how many rows come before that. */
function cutRows(
  rows: readonly Row[],
  weightOf: (row: Row) => number,
  { headRow, mostPages }: { headRow: Row | undefined; mostPages: number },
): number[] {
  const ends: number[] = [];
  let from = 0;
  let weight = 0;
  let headWeight = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const own = weightOf(row);
    const onPage = i - from;
    const isFull =
      onPage === MOST_ROWS_ON_PAGE ||
      weight + own > MOST_CHARACTERS_ON_PAGE ||
      (weight + own > PAGE_CHARACTERS && onPage >= LEAST_ROWS_ON_PAGE);
    if (onPage > 0 && isFull) {
      ends.push(i);
      if (ends.length === mostPages) return ends;
      from = i;
      weight = headWeight;
    }
    weight += own;
    // It is on every page after its own.
    if (row === headRow) headWeight = Math.min(own, LONGEST_HEAD);
  }
  return [...ends, rows.length];
}

function makeSheet(sheet: Sheet, mostPages: number): MadeSheet {
  const { title, rows, firstColumn, isRtl } = sheet;
  const width = Math.min(sheet.width, MOST_COLUMNS);
  const { header } = headerOf(sheet);
  const headRow = header === null ? undefined : rows[header];
  const textOf = (row: Row, column: number) =>
    shownIn(sheet, row.cells[column]!, row.kinds[column]!);

  const weightOf = (row: Row) => {
    let weight = 6;
    for (let column = 0; column < width; column++) weight += textOf(row, column).length + 3;
    return weight;
  };
  const ends = cutRows(rows, weightOf, { headRow, mostPages });
  const shown = rows.slice(0, ends.at(-1));

  const longestName = Math.max(12, Math.floor(LONGEST_HEAD / width));
  const columns = Array.from({ length: width }, (_, column) => {
    const whole = headRow ? textOf(headRow, column).replace(/\s+/g, ' ').trim() : '';
    const name = cutTo(whole, longestName);
    // Titles are wider than the columns they stand in, and go over the cells after them.
    const own = header === null ? shown : shown.slice(header + 1);
    const cells = own.map((row) => ({ text: textOf(row, column), kind: row.kinds[column]! }));
    return { letter: letterOf(firstColumn + column), name, width: widthOf(cells, whole) };
  });

  const cellsOf = (row: Row): string => {
    const end = row.kinds.slice(0, width).trimEnd().length;
    let html = '';
    for (let column = 0; column < width; column++) {
      const kind = row.kinds[column]!;
      const text = textOf(row, column);
      const isWord = isNothing(kind) || kind === KIND.text;
      if (kind === KIND.text && column === end - 1 && end < width) {
        // Nothing comes after it: it can go over the empty cells, as in a spreadsheet.
        if (lengthOf(text) + PADDING > columns[column]!.width) {
          return `${html}<td colspan="${width - column}">${escapeHtml(text)}</td>`;
        }
      }
      html += `<td${isWord ? '' : ' class="n"'}>${escapeHtml(text)}</td>`;
    }
    return html;
  };

  const lastNumber = String(shown.at(-1)?.number ?? 1);
  const numbersWidth = Math.round(Math.max(2.4, lengthOf(lastNumber) + PADDING) * 10) / 10;
  const widths = [numbersWidth, ...columns.map((column) => column.width)];
  const wide = widths.reduce((sum, one) => sum + one, 0);
  const cols = widths.map((one) => `<col style="width:${one}em">`).join('');
  const letters = `<tr>${sign('')}${columns.map(({ letter }) => sign(letter)).join('')}</tr>`;
  const again =
    headRow &&
    `<tr class="head">${sign(String(headRow.number))}${columns.map(({ name }) => sign(name)).join('')}</tr>`;

  const bodies = ends.map((end, page) => {
    const from = ends[page - 1] ?? 0;
    const heading =
      page === 0 && title?.trim() ? `<caption><h2>${escapeHtml(title)}</h2></caption>` : '';
    const place = `${page === 0 ? 'first' : 'more'}${page === ends.length - 1 ? ' last' : ''}`;
    const head = letters + (header !== null && header < from ? again : '');
    const lines = rows.slice(from, end).map((row) => {
      const isHead = row === headRow ? ' class="head"' : '';
      return `<tr${isHead}>${sign(String(row.number))}${cellsOf(row)}</tr>`;
    });
    return `<table class="${place}" dir="${isRtl ? 'rtl' : 'ltr'}" style="width:${wide.toFixed(1)}em">${heading}<colgroup>${cols}</colgroup><thead>${head}</thead><tbody>${lines.join('')}</tbody></table>`;
  });

  return {
    bodies,
    saved: {
      title,
      parts: bodies.length,
      isRtl,
      numbersWidth,
      columns,
      shown: { rows: shown.length, columns: width },
      all: { rows: rows.length, columns: sheet.width },
      csv: csvOf(sheet),
      about: aboutSheet(sheet),
    },
  };
}

/** The text of a file with one or more tables. */
export function tableDocument({
  sheets,
  hidden,
}: {
  sheets: readonly Sheet[];
  hidden: number;
}): SourceDocument {
  const mostPages = Math.max(1, Math.floor(MOST_PAGES / sheets.length));
  const sources: SourceDocument['sources'] = [];
  const outline: SourceDocument['outline'] = [];
  const saved = sheets.map((sheet, i): SavedSheet => {
    const made = makeSheet(sheet, mostPages);
    const part = sources.length;
    if (sheet.title?.trim()) {
      outline.push({ title: sheet.title.trim(), level: 1, place: { source: part, id: null } });
    }
    for (const body of made.bodies) {
      const html = `<!doctype html><html><head></head><body>${body}</body></html>`;
      sources.push({ path: `${i + 1}.html`, html, page: null, isTable: true });
    }
    return { ...made.saved, part };
  });
  const [first] = saved;
  if (first && hidden > 0) {
    first.about.notes.push(
      `The workbook has ${hidden === 1 ? 'a hidden sheet, which is' : `${hidden} hidden sheets, which are`} left out here.`,
    );
  }
  return { sources, assets: new Map(), outline, printedPages: [], sheets: saved };
}
