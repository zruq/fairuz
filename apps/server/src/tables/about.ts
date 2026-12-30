import { cutTo } from '../cut-to.ts';
import { isNothing, KIND, type Kind, letterOf, type Row, type Sheet } from './sheet.ts';
import { isCode, isMonth, looksLikeNumber, type NumberSigns, orderOf, signsOf } from './values.ts';

/** What the tutor is told of a sheet, so that it need not print the table to know what is in it. */
export interface AboutSheet {
  /** How many rows of data there are, without the header. */
  rows: number;
  /** What a spreadsheet calls the first of them. */
  firstRow: number | null;
  /** What `pandas.read_csv` has to be told besides the file, so that it reads the values right. */
  options: string[];
  columns: AboutColumn[];
  notes: string[];
}

export interface AboutColumn {
  column: string;
  /** What the header calls it. */
  name?: string;
  type: string;
  /** How many of its cells have nothing in them. */
  empty?: number;
  note?: string;
}

/** Rows that are looked at to find the header. */
const SAMPLE_ROWS = 200;
const LONGEST_NAME = 60;
const LONGEST_EXAMPLE = 20;
/** Cells and areas that are named one by one. */
const MOST_NAMED = 3;
const MOST_AREAS = 10;

/** Rows that sum up the others: with them, a total is counted twice. */
const SUMS_UP =
  /^(?:(?:grand |sub-?|sous-)?(?:totals?|totaux)|sums?|sommes?|moyennes?|averages?|means?|مجموع|المجموع|الإجمالي|إجمالي|المعدل|المتوسط)(?![\p{L}\p{M}])/iu;

const short = (text: string, longest: number): string => cutTo(text.replace(/\s+/g, ' '), longest);
const quoted = (text: string) => `“${short(text.trim(), LONGEST_EXAMPLE)}”`;

/** The kind that most cells of a column have, of those with something in them. */
function mainKind(counts: ReadonlyMap<string, number>): string | undefined {
  return [...counts].toSorted(([, a], [, b]) => b - a)[0]?.[0];
}

function countKinds(rows: readonly Row[], column: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { kinds } of rows) {
    const kind = kinds[column];
    if (!isNothing(kind)) counts.set(kind!, (counts.get(kind!) ?? 0) + 1);
  }
  return counts;
}

const isYear = (text: string): boolean => /^(?:1[5-9]|20|21)\d\d$/.test(text.trim());

/**
 * The row with the names of the columns, by its place among the rows: the first that is about as
 * wide as the others, below any titles. Null for a table that begins with its data.
 */
export function headerOf({ rows, width }: Pick<Sheet, 'rows' | 'width'>): {
  first: number;
  header: number | null;
} {
  const filled = (row: Row) => row.kinds.length - row.kinds.split(KIND.empty).length + 1;
  const end = (row: Row) => row.kinds.trimEnd().length;
  const sample = rows.slice(0, SAMPLE_ROWS);
  const usual = (of: (row: Row) => number) =>
    sample.map(of).sort((a, b) => a - b)[Math.floor(sample.length / 2)] ?? 0;
  const [usuallyFilled, usualEnd] = [usual(filled), usual(end)];
  // Above the names of the rows a header is often empty. Titles are short, and stand at the left.
  const isWhole = (row: Row) => {
    if (filled(row) >= usuallyFilled) return true;
    const isLikeHeader = isNothing(row.kinds[0]) && filled(row) === usuallyFilled - 1;
    return end(row) >= usualEnd && (isLikeHeader || filled(row) >= usuallyFilled * 0.6);
  };
  const first = Math.max(0, sample.findIndex(isWhole));
  const row = rows[first];
  if (!row) return { first: 0, header: null };
  const below = rows.slice(first + 1, first + SAMPLE_ROWS);
  for (let column = 0; column < width; column++) {
    const kind = row.kinds[column] as Kind;
    // Some months are numbers and some are text, by the zero in front.
    if (isMonth(row.cells[column]!) && isDigits(below, column)) return { first, header: null };
    if (isNothing(kind) || kind === KIND.text) continue;
    if (kind === KIND.number && isYear(row.cells[column]!)) continue;
    // A number above others is one of them. Above words, it can be a name.
    if (below.length === 0 || mainKind(countKinds(below, column)) === kind) {
      return { first, header: null };
    }
  }
  return { first, header: first };
}

/** What the comma and the point mean in the numbers of a sheet, by all that can mean only one thing. */
function readSigns(all: readonly NumberSigns[]): Pick<NumberSigns, 'comma' | 'point'> {
  const has = (sign: 'comma' | 'point', meaning: 'decimal' | 'groups') =>
    all.some((signs) => signs[sign] === meaning);
  const decide = (sign: 'comma' | 'point', other: 'comma' | 'point') => {
    const [decimal, groups] = [has(sign, 'decimal'), has(sign, 'groups')];
    if (decimal !== groups) return decimal ? 'decimal' : 'groups';
    // The two never mean the same.
    if (!decimal && has(other, 'decimal') && !has(other, 'groups')) return 'groups';
    return 'unclear';
  };
  const comma = decide('comma', 'point');
  const point = decide('point', 'comma');
  if (comma === 'groups' && point === 'groups') return { comma: 'unclear', point: 'unclear' };
  // Without a comma anywhere, 1.250 is what it is in every program: a little more than one.
  if (!all.some((signs) => signs.comma !== null) && point === 'unclear') {
    return { comma, point: has('point', 'groups') ? 'unclear' : 'decimal' };
  }
  return { comma, point };
}

/** Whether pandas has to be told that a column is text: else it makes numbers of a code. */
const isDigits = (rows: readonly Row[], column: number): boolean =>
  rows.every(({ cells, kinds }) => isNothing(kinds[column]) || looksLikeNumber(cells[column]!));

const NAMES: Record<string, string> = {
  [KIND.number]: 'numbers',
  [KIND.date]: 'dates',
  [KIND.time]: 'times or durations',
  [KIND.truth]: 'true or false',
  [KIND.error]: 'errors',
};

const WHY = {
  somethingElse:
    'pandas reads all of a column as text when one of its cells is something else than the rest. Decide what to do with those cells first, and say so to the learner when it changes a result.',
  savedAsText:
    'Numbers saved as text: a spreadsheet leaves them out of its sums, and pandas counts them.',
  spaces: 'Take spaces between thousands out first, then make numbers of the column.',
  unclearNumber:
    'In a number such as 1,250 the sign can stand before decimals or between thousands, and nothing in the file says which. Find it out from what the numbers are about, or ask the learner.',
  pointAmongCommas:
    'The call reads numbers with a comma. A column with points stays text: use pd.to_numeric for it.',
  unclearDate:
    'A date such as 03/04/2024 can begin with the day or the month, and nothing in the file says which. Find it out from what the dates are about, or ask the learner.',
  yearFirst:
    'Dates that begin with the year, in a file where others begin with the day: the call leaves them as text. Use pd.to_datetime for them, without dayfirst.',
  zones:
    'Times that are not all from the same time zone, or that change with summer time: the call leaves them as text. Use pd.to_datetime with utc=True for them.',
  time: 'Times are read as text. pd.to_timedelta makes durations of them.',
};

/** How a date is written: with a time or without, and with what between its numbers. */
const shapeOf = (date: string): string =>
  date.replace(/\d+/g, (digits) => (digits.length > 2 ? '0000' : '0')).replace(/[ap]m$/i, 'M');
/** How far a time is from that of Greenwich, where it says so. */
const zoneOf = (date: string): string => /:\d.*?(Z|[+-]\d{2}:?\d{2})$/.exec(date)?.[1] ?? '';

/** What is in a sheet, and how pandas reads it right. */
export function aboutSheet(sheet: Sheet): AboutSheet {
  const { rows, width, firstColumn } = sheet;
  const { first, header } = headerOf(sheet);
  const data = rows.slice(header === null ? first : first + 1);
  const nameOf = (row: Row, column: number) => `${letterOf(firstColumn + column)}${row.number}`;

  const kinds = Array.from({ length: width }, (_, column) => {
    const counts = countKinds(data, column);
    const filled = [...counts.values()].reduce((sum, count) => sum + count, 0);
    const main = mainKind(counts);
    // Half of a column being numbers makes it one of numbers, where something is wrong with some.
    const isMain = main !== undefined && counts.get(main)! * 2 >= filled;
    return { filled, main: isMain ? main : filled > 0 ? KIND.text : undefined };
  });

  const cellsOf = (column: number, kind: Kind) =>
    data.filter((row) => row.kinds[column] === kind).map((row) => row.cells[column]!.trim());
  const othersIn = kinds.map(({ main }, column) =>
    data.filter((row) => row.kinds[column] !== main && !isNothing(row.kinds[column])),
  );
  const wouldBeNumbers = kinds.map(
    ({ main }, column) =>
      (main === KIND.text || (main === KIND.number && othersIn[column]!.length > 0)) &&
      isDigits(data, column),
  );
  const isDigitsAsText = kinds.map(
    ({ main }, column) =>
      wouldBeNumbers[column]! &&
      (main === KIND.text || othersIn[column]!.some((row) => isCode(row.cells[column]!))),
  );
  // Beside 09.2023, the point in 10.2023 says nothing about the numbers of other columns.
  const isOnlyMonth = (text: string, column: number) => isDigitsAsText[column]! && isMonth(text);
  const signsIn = kinds.map(({ main }, column) =>
    main === KIND.number
      ? cellsOf(column, KIND.number).flatMap((text) =>
          isOnlyMonth(text, column) ? [] : (signsOf(text) ?? []),
        )
      : [],
  );
  const signs = readSigns(signsIn.flat());
  const ordersIn = kinds.map(
    ({ main }, column) =>
      new Set(main === KIND.date ? cellsOf(column, KIND.date).map(orderOf) : []),
  );
  const hasDay = ordersIn.some((orders) => orders.has('day'));
  const hasMonth = ordersIn.some((orders) => orders.has('month'));

  const text: number[] = [];
  const dates: number[] = [];
  /** What the call has to say of the numbers. */
  const needs: { comma: boolean; groups: ',' | '.' | null } = { comma: false, groups: null };
  /** Said once, however many columns it is about. */
  const explained = new Set<string>();

  const columns = kinds.map(({ filled, main }, column): AboutColumn => {
    const name = header === null ? '' : rows[header]!.cells[column]!;
    const about: AboutColumn = {
      column: letterOf(firstColumn + column),
      ...(name ? { name: short(name, LONGEST_NAME) } : {}),
      type: main === undefined ? 'empty' : (NAMES[main] ?? 'text'),
      ...(filled > 0 && filled < data.length ? { empty: data.length - filled } : {}),
    };
    if (main === undefined) return about;
    const others = othersIn[column]!;
    if (isDigitsAsText[column]) {
      text.push(column);
      return { ...about, type: 'digits as text' };
    }
    if (main === KIND.text) return about;

    const notes: string[] = [];
    const exampleWith = (sign: RegExp) =>
      quoted(cellsOf(column, main as Kind).find((cell) => sign.test(cell)) ?? '');
    const isUnclear = (what: RegExp, why: string) => {
      notes.push(`${exampleWith(what)} is unclear, so it is left as text`);
      explained.add(why);
      text.push(column);
    };

    if (others.length > 0) {
      const named = others
        .slice(0, MOST_NAMED)
        .map((row) => `${nameOf(row, column)} ${quoted(row.cells[column]!)}`);
      const rest = others.length > named.length ? ` and ${others.length - named.length} more` : '';
      const where = `${named.join(', ')}${rest}`;
      notes.push(wouldBeNumbers[column] ? `saved as text: ${where}` : `something else in ${where}`);
      explained.add(wouldBeNumbers[column] ? WHY.savedAsText : WHY.somethingElse);
    }

    if (main === KIND.number) {
      const own = signsIn[column]!;
      const usesComma = own.some(({ comma }) => comma !== null);
      const usesPoint = own.some(({ point }) => point !== null);
      if (!usesComma && !usesPoint) about.type = 'whole numbers';
      if (own.some(({ hasSpaces }) => hasSpaces)) {
        notes.push(`spaces between thousands, as in ${exampleWith(/[ \u00a0\u202f]/)}`);
        explained.add(WHY.spaces);
      }
      if (usesComma && signs.comma === 'unclear') isUnclear(/,/, WHY.unclearNumber);
      else if (usesPoint && signs.point === 'unclear') isUnclear(/\./, WHY.unclearNumber);
      else {
        if (usesComma && signs.comma === 'decimal') needs.comma = true;
        if (usesComma && signs.comma === 'groups') needs.groups = ',';
        if (usesPoint && signs.point === 'groups')
          Object.assign(needs, { comma: true, groups: '.' });
        if (usesPoint && signs.point === 'decimal' && signs.comma === 'decimal') {
          notes.push(`a point before decimals, as in ${exampleWith(/\./)}`);
          explained.add(WHY.pointAmongCommas);
        }
      }
    }

    if (main === KIND.date) {
      const orders = ordersIn[column]!;
      const isAmbiguous = orders.has('unclear') && hasDay === hasMonth;
      const isMixed = hasDay && hasMonth && (orders.has('day') || orders.has('month'));
      const zones = new Set(cellsOf(column, KIND.date).map(zoneOf));
      if (isAmbiguous || isMixed) isUnclear(/^\d{1,2}\D/, WHY.unclearDate);
      else if (zones.size > 1) {
        notes.push('left as text');
        explained.add(WHY.zones);
        text.push(column);
      } else if (orders.has('year') && (hasDay || orders.size > 1)) {
        // Told that days come first, pandas takes the 4th of March out of 2024-04-03, too.
        notes.push('left as text');
        explained.add(WHY.yearFirst);
        text.push(column);
      } else dates.push(column);
    }
    if (main === KIND.time) explained.add(WHY.time);
    return notes.length > 0 ? { ...about, note: notes.join('; ') } : about;
  });

  if (needs.groups) {
    // Without the signs between its digits, `1.2.3` would be a number as well.
    for (let column = 0; column < width; column++) {
      const isClean = data.every(
        (row) => row.kinds[column] === KIND.number || isNothing(row.kinds[column]),
      );
      const isAllDigits = data.every(
        ({ cells, kinds: of }) => isNothing(of[column]) || /^[\s\d.,+-]+$/.test(cells[column]!),
      );
      if (!isClean && isAllDigits && !text.includes(column) && !dates.includes(column)) {
        text.push(column);
      }
    }
    text.sort((a, b) => a - b);
  }

  const options = [
    ...(header === null
      ? [...(first > 0 ? [`skiprows=${first}`] : []), 'header=None']
      : header > 0
        ? [`header=${header}`]
        : []),
    ...(needs.comma ? ["decimal=','"] : []),
    ...(needs.groups ? [`thousands='${needs.groups}'`] : []),
    ...(text.length > 0 ? [`dtype={${text.map((column) => `${column}: str`).join(', ')}}`] : []),
    ...(dates.length > 0 ? [`parse_dates=[${dates.join(', ')}]`] : []),
    // It goes by the first date of a column, and leaves all as text when another is written differently.
    ...(dates.some((column) => new Set(cellsOf(column, KIND.date).map(shapeOf)).size > 1)
      ? ["date_format='mixed'"]
      : []),
    ...(dates.length > 0 && hasDay ? ['dayfirst=True'] : []),
  ];

  return {
    rows: data.length,
    firstRow: data[0]?.number ?? null,
    options,
    columns,
    notes: [...explained, ...notesOn(sheet, { first, header, data })],
  };
}

function notesOn(
  { rows, merged, unsolved }: Sheet,
  { first, header, data }: { first: number; header: number | null; data: readonly Row[] },
): string[] {
  const notes: string[] = [];
  if (first > 0) {
    const titles = first === 1 ? 'One row stands' : `${first} rows stand`;
    notes.push(
      `${titles} above the header, such as a title or names for groups of columns. The call leaves that out.`,
    );
  }
  if (header === null) {
    notes.push('The table seems to have no header: it begins with data.');
  }
  const from = rows[header ?? first]?.number ?? 0;
  const gaps = (rows.at(-1)?.number ?? 0) - from + 1 - (rows.length - (header ?? first));
  if (gaps > 0) {
    notes.push(
      `${gaps === 1 ? 'One empty row is' : `${gaps} empty rows are`} not in the CSV. If there are several tables, one below the other, an empty row is likely to stand between them: look at the pages.`,
    );
  }
  const sums = data.filter((row) => {
    const label = row.cells.find((_, column) => row.kinds[column] === KIND.text);
    return label !== undefined && SUMS_UP.test(label.trim());
  });
  // Many of them are something that the table is about.
  if (sums.length > 0 && sums.length <= MOST_AREAS && sums.length * 2 < data.length) {
    const named = sums.map(({ number }) => number).join(', ');
    notes.push(
      `Row ${named} seems to sum up others. Leave such rows out when you calculate with the rest.`,
    );
  }
  const inData = merged.filter((area) => Number(/\d+$/.exec(area)?.[0]) >= from);
  if (inData.length > 0) {
    const rest = inData.length > MOST_AREAS ? ` and ${inData.length - MOST_AREAS} more` : '';
    notes.push(
      `Merged cells: ${inData.slice(0, MOST_AREAS).join(', ')}${rest}. Only the first cell of each has the value, and the others are empty.`,
    );
  }
  if (unsolved > 0) {
    notes.push(
      `Formulas saved without a result: ${unsolved}. Their cells have the formula itself, as text. Whoever has the file gets the results by opening and saving it in a spreadsheet program.`,
    );
  }
  return notes;
}
