import { posix } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { Parser } from 'htmlparser2';
import { ZipFiles, ZipProblem } from '../documents/zip-files.ts';
import { isLocked } from '../office/convert.ts';
import { userError } from '../user-error.ts';
import { dateOf, type DateStyle, dateStyleOf, padDates } from './dates.ts';
import {
  columnOf,
  KIND,
  type Kind,
  type RawRow,
  Room,
  saysMissing,
  type Sheet,
  sheetOf,
  tooLarge,
} from './sheet.ts';

/**
 * Reads the sheets of an `.xlsx` file: a zip with XML in it. Only values are read. A formula counts as
 * the result that was saved with it and is never worked out, macros and links to other files are
 * not looked at, and the reader knows no entities of a file's own.
 */

/** Of everything that is read of a file. XML takes several times what is in the cells. */
const MOST_BYTES = 600 * 1024 * 1024;
const MOST_ENTRIES = 20_000;
/** Read before others get a turn. */
const PIECE = 1024 * 1024;
const MOST_COLUMNS = 16_384;
/** Together with their pages, what can be shown of a file. */
const MOST_SHEETS = 1000;
/** Excel takes 31 signs. */
const LONGEST_TITLE = 100;
/** Merged areas that are kept. The tutor is told of a few, and how many there are. */
const MOST_MERGED = 10_000;
const AREA = /^\$?[A-Z]{1,3}\$?\d{1,7}:\$?[A-Z]{1,3}\$?\d{1,7}$/;

const unreadable = (why: string) => userError('file_unreadable', {}, `Workbook not opened: ${why}`);

/** The parts of the zip. Each is unpacked when it is needed, and forgotten after that. */
class Parts {
  private readonly zip: ZipFiles;
  /** Some programs write another case than they name. */
  private readonly inAnyCase: ReadonlyMap<string, string>;

  constructor(bytes: Uint8Array) {
    try {
      this.zip = new ZipFiles(bytes, { mostBytes: MOST_BYTES, mostFiles: MOST_ENTRIES });
    } catch (err) {
      throw asNotice(err);
    }
    this.inAnyCase = new Map(this.zip.names.map((name) => [name.toLowerCase(), name]));
  }

  /** Null for one that is not there. */
  async read(path: string): Promise<Uint8Array | null> {
    const place = this.zip.has(path) ? path : withoutCodes(path);
    const name = this.zip.has(place) ? place : this.inAnyCase.get(place.toLowerCase());
    if (name === undefined) return null;
    return this.zip.read(name).catch((err: unknown) => {
      throw asNotice(err);
    });
  }
}

function asNotice(err: unknown): unknown {
  if (!(err instanceof ZipProblem)) return err;
  return err.isTooLarge ? tooLarge(err.message) : unreadable(err.message);
}

/** A space in an address can be written as `%20`. */
function withoutCodes(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

interface Handler {
  open?: (name: string, attributes: Record<string, string>) => void;
  text?: (text: string) => void;
  close?: (name: string) => void;
}

/** Goes through some XML, piece by piece. Names come without their prefix. */
async function walk(bytes: Uint8Array, handler: Handler): Promise<void> {
  const isUtf16 =
    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const decoder = new TextDecoder(
    isUtf16 ? (bytes[0] === 0xff ? 'utf-16le' : 'utf-16be') : 'utf-8',
  );
  const bare = (name: string) => name.slice(name.indexOf(':') + 1);
  let depth = 0;
  let isWhole = false;
  const parser = new Parser(
    {
      onopentag: (name, attributes) => {
        // There is one element around all, so what comes after it is not from who made the file.
        if (isWhole) throw unreadable('something behind the end of a part');
        depth += 1;
        handler.open?.(bare(name), attributes);
      },
      ontext: (text) => handler.text?.(text),
      onclosetag: (name) => {
        depth -= 1;
        if (depth === 0) isWhole = true;
        handler.close?.(bare(name));
      },
    },
    { xmlMode: true },
  );
  for (let at = 0; at < bytes.length; at += PIECE) {
    parser.write(decoder.decode(bytes.subarray(at, at + PIECE), { stream: true }));
    await setImmediate();
  }
  parser.write(decoder.decode());
  // Before the parser ends: that closes what is still open.
  if (!isWhole) throw unreadable('a part of it is cut off');
  parser.end();
}

/** `r:id` and the like, whatever the prefix is. */
const attributeOf = (attributes: Record<string, string>, name: string): string | undefined =>
  attributes[name] ?? Object.entries(attributes).find(([key]) => key.endsWith(`:${name}`))?.[1];
const isOn = (value: string | undefined): boolean => value === '1' || value === 'true';

/** What a part refers to, by id: the path in the zip and the kind of thing. */
async function linksOf(
  parts: Parts,
  path: string,
): Promise<Map<string, { path: string; type: string }>> {
  const links = new Map<string, { path: string; type: string }>();
  const folder = posix.dirname(path);
  const bytes = await parts.read(posix.join(folder, '_rels', `${posix.basename(path)}.rels`));
  if (!bytes) return links;
  await walk(bytes, {
    open: (name, { Id, Target, Type, TargetMode }) => {
      if (name !== 'Relationship' || !Id || !Target || TargetMode === 'External') return;
      const target = Target.replaceAll('\\', '/');
      const to = posix.normalize(target.startsWith('/') ? target.slice(1) : `${folder}/${target}`);
      links.set(Id, { path: to, type: Type?.split('/').at(-1) ?? '' });
    },
  });
  return links;
}

/** Characters that XML can't have are written as their number. */
const withCharacters = (text: string): string =>
  text.includes('_x')
    ? text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, code: string) =>
        String.fromCharCode(parseInt(code, 16)),
      )
    : text;
// oxlint-disable-next-line no-control-regex
const CONTROLS = /[\0-\u0008\u000b\u000c\u000e-\u001f]/g;
const cleaned = (text: string): string =>
  withCharacters(text).replace(/\r\n?/g, '\n').replace(CONTROLS, '');

/** Collects the text of a string, which can be in pieces. How its signs are read out is no part of it. */
class Words {
  private words = '';
  private isIn = false;
  private isRead = 0;

  open(name: string): void {
    if (name === 'rPh') this.isRead += 1;
    if (name === 't') this.isIn = this.isRead === 0;
  }
  text(text: string): void {
    if (this.isIn) this.words += text;
  }
  close(name: string): void {
    if (name === 'rPh') this.isRead -= 1;
    if (name === 't') this.isIn = false;
  }
  take(): string {
    const { words } = this;
    this.words = '';
    return cleaned(words);
  }
}

async function readStrings(bytes: Uint8Array | null): Promise<string[]> {
  const strings: string[] = [];
  if (!bytes) return strings;
  const words = new Words();
  await walk(bytes, {
    open: (name) => words.open(name),
    text: (text) => words.text(text),
    close: (name) => {
      words.close(name);
      if (name === 'si') strings.push(words.take());
    },
  });
  return strings;
}

/** For each style of a cell, whether it shows a number as a date. */
async function readStyles(bytes: Uint8Array | null): Promise<Array<DateStyle | null>> {
  const styles: Array<DateStyle | null> = [];
  if (!bytes) return styles;
  const own = new Map<number, string>();
  let isOfCells = false;
  await walk(bytes, {
    open: (name, attributes) => {
      if (name === 'numFmt')
        own.set(Number(attributes['numFmtId']), attributes['formatCode'] ?? '');
      else if (name === 'cellXfs') isOfCells = true;
      else if (name === 'xf' && isOfCells) {
        const id = Number(attributes['numFmtId'] ?? 0);
        styles.push(dateStyleOf(id, own.get(id)));
      }
    },
    close: (name) => {
      if (name === 'cellXfs') isOfCells = false;
    },
  });
  return styles;
}

interface Cell {
  column: number;
  type: string;
  style: number;
  value: string;
  formula: string | null;
}

interface Shared {
  strings: readonly string[];
  styles: ReadonlyArray<DateStyle | null>;
  countsFrom1904: boolean;
  room: Room;
}

/** What a cell shows, as a CSV file would have it. */
function contentOf(cell: Cell, { strings, styles, countsFrom1904 }: Shared): [string, Kind] {
  const { type, formula } = cell;
  const value = type === 'str' || type === 'inlineStr' ? cell.value : cell.value.trim();
  const asText = (text: string): [string, Kind] => {
    if (!text.trim()) return ['', KIND.empty];
    return [text, saysMissing(text.trim()) ? KIND.missing : KIND.text];
  };
  if (type === 'inlineStr') return asText(value);
  if (!value) {
    // To leave it empty would say that there is nothing, and there is something nobody knows.
    if (formula !== null && type !== 'str') return [`=${formula || '…'}`, KIND.error];
    return ['', KIND.empty];
  }
  switch (type) {
    case 's': {
      const text = strings[Number(value)];
      if (text === undefined) throw unreadable('a text that is not there');
      return asText(text);
    }
    case 'str':
      return asText(cleaned(value));
    case 'b':
      return [isOn(value) ? 'TRUE' : 'FALSE', KIND.truth];
    case 'e':
      return [value, saysMissing(value) ? KIND.missing : KIND.error];
    case 'd':
      return [value.replace('T', ' ').replace(/ 00:00:00(?:\.0+)?$|Z$/, ''), KIND.date];
    default: {
      const number = Number(value);
      if (!Number.isFinite(number)) throw unreadable('a number that is none');
      const style = styles[cell.style];
      const date = style ? dateOf(number, style, countsFrom1904) : null;
      // In the shortest way that means the same number: 0.045 is saved as 4.4999999999999998E-2.
      return date ?? [String(number === 0 ? 0 : number), KIND.number];
    }
  }
}

async function readSheet(bytes: Uint8Array, title: string, shared: Shared): Promise<Sheet> {
  const rows: RawRow[] = [];
  const merged: string[] = [];
  const words = new Words();
  let isRtl = false;
  let unsolved = 0;
  let row: RawRow | null = null;
  let cell: Cell | null = null;
  let within: 'v' | 'f' | null = null;
  let lastRow = 0;
  let lastColumn = -1;

  await walk(bytes, {
    open: (name, attributes) => {
      switch (name) {
        case 'sheetView':
          isRtl ||= isOn(attributes['rightToLeft']);
          break;
        case 'row': {
          const number = Number(attributes['r'] ?? lastRow + 1);
          if (!Number.isInteger(number) || number < 1) throw unreadable('a row without a place');
          row = { number, columns: [], cells: [], kinds: [] };
          lastRow = number;
          lastColumn = -1;
          break;
        }
        case 'c': {
          const { r, t = 'n', s = '0' } = attributes;
          const column = r === undefined ? lastColumn + 1 : columnOf(r);
          if (column === null || column >= MOST_COLUMNS) throw unreadable('a cell without a place');
          lastColumn = column;
          cell = { column, type: t, style: Number(s), value: '', formula: null };
          break;
        }
        case 'v':
        case 'f':
          within = name;
          if (cell && name === 'f') cell.formula = '';
          break;
        case 'mergeCell':
          // It is told to the tutor as it is, so it can be nothing but an area.
          if (merged.length < MOST_MERGED && AREA.test(attributes['ref'] ?? '')) {
            merged.push(attributes['ref']!);
          }
          break;
        default:
          if (cell) words.open(name);
      }
    },
    text: (text) => {
      if (!cell) return;
      if (within === 'v') cell.value += text;
      else if (within === 'f') cell.formula += text;
      else words.text(text);
    },
    close: (name) => {
      if (name === 'v' || name === 'f') within = null;
      else if (name === 'c' && cell) {
        const inline = words.take();
        if (cell.type === 'inlineStr') cell.value = inline;
        const [text, kind] = contentOf(cell, shared);
        if (kind !== KIND.empty && row) {
          shared.room.take(text);
          row.columns.push(cell.column);
          row.cells.push(text);
          row.kinds.push(kind);
          if (kind === KIND.error && text.startsWith('=')) unsolved += 1;
        }
        cell = null;
      } else if (name === 'row' && row) {
        if (row.cells.length > 0) {
          shared.room.takeRow();
          rows.push(row);
        }
        row = null;
      } else if (cell) words.close(name);
    },
  });
  padDates(rows);
  return sheetOf(rows, shared.room, { title, isRtl, merged, unsolved });
}

/** The sheets that somebody sees when they open the file, and how many are hidden. */
export async function readWorkbook(
  bytes: Uint8Array,
): Promise<{ sheets: Sheet[]; hidden: number }> {
  if (await isLocked(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), '.xlsx')) {
    throw userError('file_locked', {}, 'The workbook has a password');
  }
  const parts = new Parts(bytes);
  const start = [...(await linksOf(parts, '')).values()].find(
    ({ type }) => type === 'officeDocument',
  );
  const path = start?.path ?? 'xl/workbook.xml';
  const book = await parts.read(path);
  if (!book) throw unreadable('no workbook in it');
  const links = await linksOf(parts, path);

  const listed: Array<{ title: string; id: string; isHidden: boolean }> = [];
  let countsFrom1904 = false;
  await walk(book, {
    open: (name, attributes) => {
      if (name === 'workbookPr') countsFrom1904 = isOn(attributes['date1904']);
      if (name !== 'sheet') return;
      const isHidden = (attributes['state'] ?? 'visible') !== 'visible';
      const id = attributeOf(attributes, 'id') ?? '';
      const title = cleaned(attributes['name'] ?? '')
        .replace(/\s+/g, ' ')
        .slice(0, LONGEST_TITLE);
      listed.push({ title, id, isHidden });
    },
  });

  const read = async (type: string) => {
    const link = [...links.values()].find((one) => one.type === type);
    return link ? parts.read(link.path) : null;
  };
  const shared: Shared = {
    strings: await readStrings(await read('sharedStrings')),
    styles: await readStyles(await read('styles')),
    countsFrom1904,
    room: new Room(),
  };
  const sheets: Sheet[] = [];
  let hidden = 0;
  if (listed.length > MOST_SHEETS) throw tooLarge(`${listed.length} sheets`);
  const seen = new Set<string>();
  for (const { title, id, isHidden } of listed) {
    const link = links.get(id);
    // One can also be a chart.
    if (link?.type !== 'worksheet') continue;
    if (seen.has(link.path)) throw unreadable('one sheet listed twice');
    seen.add(link.path);
    if (isHidden) {
      hidden += 1;
      continue;
    }
    const sheet = await parts.read(link.path);
    if (!sheet) throw unreadable('a sheet that is not there');
    const made = await readSheet(sheet, title, shared);
    if (made.rows.length > 0) sheets.push(made);
  }
  if (sheets.length === 0) throw unreadable('nothing in it');
  return { sheets, hidden };
}
