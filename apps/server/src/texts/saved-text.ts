import { promisify } from 'node:util';
import { gunzip, gzipSync } from 'node:zlib';
import {
  compareStarts,
  pointOf,
  ReadingPartSchema,
  ReadingSheetSchema,
  type ReadingText,
  ReadingTextSchema,
  type Stretch,
  StretchSchema,
  type TextStart,
} from '@fairuz/contracts';
import { z } from 'zod';
import { bodyOf, type MeasuredPart, placeAmong } from '../documents/reading-text.ts';
import type { SourceDocument } from '../documents/source-document.ts';
import { cutPart } from './cuts.ts';
import { writePart } from './written.ts';

export const SAVED_TEXT_ENDING = '.text.gz';

const count = z.number().int().nonnegative();
const SavedPartSchema = ReadingPartSchema.extend({
  // What they are called goes into the window's HTML as it is.
  root: z
    .object({ class: z.string(), lang: z.string(), dir: z.string(), id: z.string() })
    .partial(),
  text: z.string(),
  ids: ReadingTextSchema.shape.parts.element.shape.ids,
  pictures: z.array(count),
  /** What of it nobody can see (see `unseen-text.ts` in the shell). The tutor never gets it. */
  unseen: z.array(StretchSchema),
});
export interface SavedPart extends MeasuredPart {
  unseen: Stretch[];
}

/** What `tables/about.ts` writes. It goes into code that the tutor is told to run. */
const READ_OPTION =
  /^(?:skiprows=\d+|header=(?:None|\d+)|decimal=','|thousands='[.,]'|dtype=\{\d+: str(?:, \d+: str)*\}|parse_dates=\[\d+(?:, \d+)*\]|date_format='mixed'|dayfirst=True)$/;

const AboutSheetSchema = z.object({
  rows: count,
  firstRow: count.nullable(),
  options: z.array(z.string().regex(READ_OPTION)),
  columns: z.array(
    z.object({
      column: z.string(),
      name: z.string().optional(),
      type: z.string(),
      empty: count.optional(),
      note: z.string().optional(),
    }),
  ),
  notes: z.array(z.string()),
});

/** A table with all that is in it. Its pages are for reading, and this is for Python. */
const SavedSheetSchema = ReadingSheetSchema.extend({
  /** What the workbook calls it. A CSV file has no name in it. */
  title: z.string().nullable(),
  csv: z.string(),
  /** What the tutor is told of it (`tables/about.ts`). */
  about: AboutSheetSchema,
});
export type SavedSheet = z.infer<typeof SavedSheetSchema>;

/**
 * The text of a file as it was read when it was added. It is kept, beside the file itself, because
 * everything that refers to the text counts its letters: a later Fairuz may read files better, and
 * must not move what is there already.
 */
const SavedTextSchema = z.object({
  version: z.literal(1),
  parts: z.array(SavedPartSchema).min(1),
  outline: ReadingTextSchema.shape.outline,
  printedPages: ReadingTextSchema.shape.printedPages,
  sheets: z.array(SavedSheetSchema).default([]),
});
export interface SavedText {
  version: 1;
  parts: SavedPart[];
  outline: ReadingText['outline'];
  printedPages: ReadingText['printedPages'];
  sheets: SavedSheet[];
}

/** `unseen` is what cannot be seen of each part, when that is known. */
export function textOf(
  document: SourceDocument,
  parts: readonly MeasuredPart[],
  unseen: ReadonlyArray<readonly Stretch[]> = [],
): SavedText {
  const startOf = (place: { source: number; id: string | null }): Required<TextStart> => {
    const { source, id } = placeAmong(parts, place);
    return { part: source, ...pointOf(parts[source]?.ids ?? {}, id) };
  };
  const outline: SavedText['outline'] = [];
  // A heading that leads nowhere itself starts where the one after it does.
  let next: Required<TextStart> | null = null;
  for (const { title, level, place } of document.outline.toReversed()) {
    next = place ? startOf(place) : next;
    if (next) outline.push({ title, level, ...next });
  }
  return {
    version: 1,
    parts: parts.map((part, i) => ({ ...part, unseen: [...(unseen[i] ?? [])] })),
    outline: outline.toReversed(),
    printedPages: document.printedPages
      .map(({ label, place }) => ({ label, ...startOf(place) }))
      .sort(compareStarts),
    sheets: document.sheets ?? [],
  };
}

export const packText = (text: SavedText): Buffer => gzipSync(JSON.stringify(text));
/** A text that takes more than this is none: the longest books take a few megabytes. */
const MOST_BYTES = 256 * 1024 * 1024;

/** Throws for one that is damaged. It can also come out of somebody else's backup. */
export async function unpackText(bytes: Uint8Array): Promise<SavedText> {
  const text = await promisify(gunzip)(bytes, { maxOutputLength: MOST_BYTES });
  return SavedTextSchema.parse(JSON.parse(text.toString('utf8'))) as SavedText;
}

/** The pages of a text, cut once: where each begins, and what the printed book calls it. */
export function cutText({ parts, printedPages }: SavedText): {
  starts: Array<Required<TextStart>>;
  labels: string[];
} {
  const starts: Array<Required<TextStart>> = [];
  const labels: string[] = [];
  let label = '';
  parts.forEach((part, index) => {
    const { page, isTable, body, unseen, pictures } = part;
    const printed = printedPages.filter((one) => one.part === index);
    // A chapter without any, in a book that has them, is not in the printed one.
    const before = printed.length > 0 ? label : '';
    if (page || isTable) {
      starts.push({ part: index, at: 0, picture: 0 });
      labels.push(printed[0]?.label ?? '');
      return;
    }
    const written = writePart(bodyOf(body), unseen);
    const isEmpty = !written.markdown && pictures.length === 0;
    if (isEmpty && !(parts.length === 1 || (index === parts.length - 1 && starts.length === 0))) {
      return;
    }
    for (const cut of cutPart(written, { printed, label: before })) {
      starts.push({ part: index, ...cut.start });
      labels.push(cut.label);
    }
    label = printed.at(-1)?.label ?? label;
  });
  return { starts, labels: labels.some(Boolean) ? labels : [] };
}
