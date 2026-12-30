import { z } from 'zod';

/**
 * The text of a file that is not a PDF, laid out for the window. It comes in parts: the files
 * a book is made of, or one for anything else. A page of it is a piece of that text, cut once when
 * the file is added.
 */

/**
 * A passage of that text: its part, and how many characters come before its two ends, not counting
 * spaces. No text size, window or later layout can move it.
 */
export const TextPlaceSchema = z.object({
  part: z.number().int().nonnegative(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  /** For one picture: which it is, from 0, of all those in its part. */
  picture: z.number().int().nonnegative().optional(),
});
export type TextPlace = z.infer<typeof TextPlaceSchema>;

/** What “Find in this file” found in the text, in order. */
export const FoundInTextSchema = z.object({
  places: z.array(TextPlaceSchema),
  /** There are more than these. */
  more: z.boolean(),
});
export type FoundInText = z.infer<typeof FoundInTextSchema>;

/**
 * Where the server has the texts. What follows says which one, and shows that the server gave out
 * the address: a frame with a stranger's book in it must not learn the token that opens the rest.
 */
export const READING_PATH = '/reading/';

/** Where something starts: a part, and the characters before it there. */
export const TextStartSchema = z.object({
  part: z.number().int().nonnegative(),
  at: z.number().int().nonnegative(),
  /**
   * How many pictures of the part come before it, where that matters: several can follow each other
   * without a letter between them. Left out, it is after all those with as many letters before.
   */
  picture: z.number().int().nonnegative().optional(),
});
export type TextStart = z.infer<typeof TextStartSchema>;

/** The same within a part. */
const PointSchema = TextStartSchema.omit({ part: true }).required();
export type TextPoint = z.infer<typeof PointSchema>;

export const PageSizeSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
});
export type PageSize = z.infer<typeof PageSizeSchema>;

/**
 * A table: a CSV file, or a sheet of a workbook. Each of its parts is a page with some of its rows.
 * Widths are in sizes of its letters (`TABLE_LETTERS`), and the same in all of its parts.
 */
export const ReadingSheetSchema = z.object({
  /** The first of its parts, and how many there are. */
  part: z.number().int().nonnegative(),
  parts: z.number().int().positive(),
  isRtl: z.boolean(),
  /** How wide the column with the numbers of the rows is. */
  numbersWidth: z.number().positive(),
  columns: z.array(
    z.object({
      /** What a spreadsheet calls it, such as `B`. */
      letter: z.string(),
      /** What the header calls it. Empty when it says nothing. */
      name: z.string(),
      width: z.number().positive(),
    }),
  ),
  /** Of a very large one, only the first rows and columns are on pages. */
  shown: z.object({ rows: z.number().int(), columns: z.number().int() }),
  all: z.object({ rows: z.number().int(), columns: z.number().int() }),
});
export type ReadingSheet = z.infer<typeof ReadingSheetSchema>;

export const ReadingTextSchema = z.object({
  /** Where the server has the parts, and what they show. It opens nothing else. */
  root: z.string().min(1),
  parts: z.array(
    z.object({
      /** Characters in it, not counting spaces. */
      length: z.number().int().nonnegative(),
      /** What a link to a place in it names, and where that is. */
      ids: z.record(z.string(), PointSchema),
      /** For one that is a page of a fixed size, as in a comic: that size, in CSS pixels. */
      page: PageSizeSchema.nullable(),
    }),
  ),
  outline: z.array(
    TextStartSchema.required().extend({ title: z.string(), level: z.number().int().min(1) }),
  ),
  /** Where each of its pages begins. */
  pageStarts: z.array(TextStartSchema.required()),
  /** Where the pages of the printed book begin, for one that says so. */
  printedPages: z.array(TextStartSchema.required().extend({ label: z.string() })),
  /** For one that is a table, in order. */
  sheets: z.array(ReadingSheetSchema).default([]),
});
export type ReadingText = z.infer<typeof ReadingTextSchema>;

/** One part, without anything that could run. The frame it is shown in adds the rest. */
export const ReadingPartSchema = z.object({
  /** Where the part is among the file's own, which relative addresses in it start from. */
  path: z.string().min(1),
  /** Attributes of its `<html>`. */
  root: z.record(z.string(), z.string()),
  /** Its styles. */
  head: z.string(),
  /** Its `<body>`, tag included. */
  body: z.string(),
  /** See `ReadingText`. */
  page: PageSizeSchema.nullable(),
  /** Whether it is a page of a table, which is as wide as its columns are. */
  isTable: z.boolean().default(false),
});
export type ReadingPart = z.infer<typeof ReadingPartSchema>;

/** What `\s` finds, for a UTF-16 code: a book has millions of them. */
export function isSpace(code: number): boolean {
  if (code < 0x80) return code === 0x20 || (code >= 0x09 && code <= 0x0d);
  return (
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

/** How many characters a text has, not counting spaces. */
export function lengthWithoutSpaces(text: string): number {
  let length = 0;
  for (let i = 0; i < text.length; i++) if (!isSpace(text.charCodeAt(i))) length += 1;
  return length;
}

/** Elements whose text nobody sees, and which do not count in a place. */
export const UNCOUNTED_ELEMENTS: ReadonlySet<string> = new Set(['style', 'script', 'template']);

export const startOfPlace = ({ part, start, picture }: TextPlace): TextStart => ({
  part,
  at: start,
  ...(picture === undefined ? {} : { picture }),
});

export function compareStarts(a: TextStart, b: TextStart): number {
  if (a.part !== b.part || a.at !== b.at) return a.part - b.part || a.at - b.at;
  if (a.picture === b.picture) return 0;
  return (a.picture ?? Infinity) < (b.picture ?? Infinity) ? -1 : 1;
}

/** The last of some places in order that is not after another, or -1. */
export function lastStartBefore(starts: readonly TextStart[], place: TextStart): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (compareStarts(starts[middle]!, place) <= 0) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** The page a place is on. */
export const pageOfPlace = (pageStarts: readonly TextStart[], place: TextStart): number =>
  Math.max(0, lastStartBefore(pageStarts, place)) + 1;

const TOP: TextPoint = { at: 0, picture: 0 };

/** Where an `id` is in its part. One that is not there, or none, is the beginning. */
export const pointOf = (ids: Readonly<Record<string, TextPoint>>, id: string | null): TextPoint =>
  // The names are a stranger's: `constructor` is one of them only if the file has it.
  (id !== null && Object.hasOwn(ids, id) && ids[id]) || TOP;

/** A place in a file as its links name it: one of its parts, and an `id` within it if any. */
export interface Place {
  source: number;
  id: string | null;
}

/**
 * A link to another place in the file. The `.invalid` ending belongs to nobody, ever, so it can
 * lead nowhere even if one stayed behind.
 */
export const PLACE_ADDRESS = 'https://place.invalid/';

export function addressOf({ source, id }: Place): string {
  return `${PLACE_ADDRESS}${source}${id === null ? '' : `#${encodeURIComponent(id)}`}`;
}

/** Null for an address that is not a place. */
export function placeAt(address: string): Place | null {
  if (!address.startsWith(PLACE_ADDRESS)) return null;
  const [source, id] = address.slice(PLACE_ADDRESS.length).split('#');
  const index = Number(source);
  if (!Number.isInteger(index)) return null;
  return { source: index, id: id === undefined ? null : decoded(id) };
}

/** Percent signs undone where they were put on purpose, and left alone elsewhere. */
export function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
