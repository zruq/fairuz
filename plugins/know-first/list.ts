import { nameKeys, type PlaceOnPage } from 'fairuz';
import { z } from 'zod';

/**
 * What to know first: the contents of a book or a course, with what it takes for granted
 * standing before the part that needs it. It is saved by the names that the tutor writes it with, so
 * that it can read one and write it again as a whole.
 */

const MAX_PARTS = 40;
const MAX_NEEDS = 6;
const MAX_NOTES = 8;
const MAX_READINGS = 3;
const NOTE_MAX_CHARS = 600;

/** Models sometimes send a list or an object as JSON text. */
export function parsed(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/** Models send a name as a number when it looks like one: chapter 4, the year 1513, “1984”. */
const text = (maxChars?: number) => {
  const words = z.string().trim().min(1);
  return z.preprocess(
    (value) => (typeof value === 'number' ? String(value) : value),
    maxChars ? words.max(maxChars) : words,
  );
};
/** Models leave out what does not apply, or send it empty. */
const optionalText = text().optional().catch(undefined);
const page = z.coerce.number().int().positive();
const listOf = <T extends z.ZodType>(item: T, max: number, min = 0) =>
  z.preprocess((value) => parsed(value) ?? [], z.array(item).min(min).max(max));

/** Named by where it is, and drawn here: models know that better than the shape of a coast. */
const PlaceSchema = z.object({
  name: text(60),
  lat: z.coerce.number().min(-85).max(85),
  lon: z.coerce.number().min(-180).max(180),
  about: optionalText,
});
export type Place = z.infer<typeof PlaceSchema>;

const EventSchema = z.object({
  when: text(40),
  what: text(200),
});

const label = text(60);

const ChartSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('bars'),
    /** What the numbers count, such as “hours”. */
    unit: optionalText,
    /** What each bar is made of, from its start. One when it has no parts. */
    parts: listOf(label, 4, 1),
    rows: listOf(z.object({ label, values: listOf(z.coerce.number().min(0), 4, 1) }), 8, 1),
  }),
  z.object({
    kind: z.literal('lines'),
    x: label,
    y: label,
    lines: listOf(
      z.object({
        name: label,
        points: listOf(z.tuple([z.coerce.number(), z.coerce.number()]), 200, 2),
      }),
      4,
      1,
    ),
  }),
]);
export type Chart = z.infer<typeof ChartSchema>;
export type Bars = Extract<Chart, { kind: 'bars' }>;
export type Lines = Extract<Chart, { kind: 'lines' }>;

const ReadingSchema = z.object({
  title: text(),
  author: optionalText,
  /** Which part of it, and how much that is: “chapters 2 and 3, about 110 pages”. */
  part: optionalText,
  /** How to read it for this book, or why this one. */
  why: optionalText,
  /** For whom: someone who had it once, or who never did. */
  suits: z.enum(['again', 'new']).optional().catch(undefined),
  /** A free copy the author or publisher gives. */
  address: z
    .url({ protocol: /^https?$/ })
    .optional()
    .catch(undefined),
  /** The file it is in, once it is in the project. */
  resourceId: optionalText,
});
export type Reading = z.infer<typeof ReadingSchema>;

/** What a need can have in place of something to learn. */
interface SaidOrShown {
  told?: string;
  places?: readonly unknown[];
  dates?: readonly unknown[];
  chart?: unknown;
}

/** Whether it is said right there, rather than something to have learned. */
export const isTold = ({ told, places, dates, chart }: SaidOrShown): boolean =>
  Boolean(told) || Boolean(chart) || Boolean(places?.length || dates?.length);

const NeedSchema = z
  .object({
    id: z.string().min(1),
    name: text(100),
    /** The part of the subject that the book uses. */
    uses: optionalText,
    /** All there is to know of it, where a few sentences are enough. */
    told: optionalText,
    places: listOf(PlaceSchema, 12).optional(),
    dates: listOf(EventSchema, 8).optional(),
    chart: z.preprocess(parsed, ChartSchema.nullish()),
    readings: listOf(ReadingSchema, MAX_READINGS),
    /** The learner has it. */
    known: z.boolean().catch(false).default(false),
  })
  .refine(
    (need) => need.uses || isTold(need),
    'Say which part of it the book uses (`uses`), or say it all in `told`',
  )
  .refine(
    (need) => !need.uses || !isTold(need),
    'It is either something to learn or something said right there. Leave out `uses` to say or show it here, or leave out `told`, `places`, `dates` and `chart` to have it learned',
  )
  .refine(
    ({ chart }) =>
      chart?.kind !== 'bars' || chart.rows.every((row) => row.values.length === chart.parts.length),
    'Each row of bars needs one value for each of `parts`',
  );
export type Need = z.infer<typeof NeedSchema>;

const share = z.coerce.number().min(0).max(1);
const AreaSchema = z.object({
  x: share,
  y: share,
  width: share.positive(),
  height: share.positive(),
});

/** Something small, said in the margin of the page that needs it. */
const NoteSchema = z.object({
  id: z.string().min(1),
  name: text(100),
  pageNum: page,
  firstWords: optionalText,
  lastWords: optionalText,
  bbox: z.preprocess(parsed, AreaSchema).optional().catch(undefined),
  picture: page.optional().catch(undefined),
  text: z.string().trim().min(1).max(NOTE_MAX_CHARS),
});
export type Note = z.infer<typeof NoteSchema>;

const PartSchema = z.object({
  id: z.string().min(1),
  /** As the book counts: “4”, or “4–8” for some that go together. */
  number: optionalText,
  title: text(),
  /** The page of the file it begins on. */
  pageNum: page.optional().catch(undefined),
  resourceId: optionalText,
  /** Where to begin reading. */
  begins: z.boolean().catch(false).default(false),
  /** When to read it, or what only matters from here on. */
  remark: optionalText,
  /** What it takes for granted. */
  needs: listOf(NeedSchema, MAX_NEEDS),
  notes: listOf(NoteSchema, MAX_NOTES),
});
export type Part = z.infer<typeof PartSchema>;

export const ListSchema = z.object({
  book: z.object({ title: text(), author: optionalText }),
  /** The file it is about. A part can be in another. */
  resourceId: optionalText,
  parts: z
    .preprocess((parts) => withIds(parsed(parts)), z.array(PartSchema).min(1).max(MAX_PARTS))
    .transform(withOneBeginning),
  /** The subjects that the learner was offered to have remembered, whatever they said. */
  remembered: z.array(z.string()).catch([]).default([]),
});
export type List = z.infer<typeof ListSchema>;

/** What is saved in an item. Null when there is nothing in it. */
export const listIn = (data: object | null): List | null => ListSchema.safeParse(data).data ?? null;

/** The file that a part is in. */
export const fileOf = (
  { resourceId }: Pick<List, 'resourceId'>,
  part: Pick<Part, 'resourceId'>,
): string | undefined => part.resourceId ?? resourceId;

/** Where on its page a note belongs. Words are exact, and an area is not. */
export const placeOf = ({ firstWords, lastWords, picture, bbox }: Note): PlaceOnPage | undefined =>
  firstWords ? [firstWords, lastWords].filter(Boolean).join(' … ') : picture ? { picture } : bbox;

export const missingIn = ({ needs }: Pick<Part, 'needs'>): Need[] =>
  needs.filter((need) => !need.known && !isTold(need));

/** Where to begin reading. */
export const beginningOf = ({ parts }: Pick<List, 'parts'>): number =>
  Math.max(
    0,
    parts.findIndex(({ begins }) => begins),
  );

/** What is missing for the part to begin with. What others need, later or skipped, holds nobody up. */
export function missingAtFirst(list: Pick<List, 'parts'>): Need[] {
  const first = list.parts[beginningOf(list)];
  return first ? missingIn(first) : [];
}

// ─── What the learner does with it ──────────────────────────────────────────────────────────────

const withNeeds = (list: List, change: (need: Need) => Need): List => ({
  ...list,
  parts: list.parts.map((part) => ({ ...part, needs: part.needs.map(change) })),
});

export const withKnown = (list: List, needId: string, known: boolean): List =>
  withNeeds(list, (need) => (need.id === needId ? { ...need, known } : need));

/** There is more than one “Abstract Algebra”. One without an author can be any of them. */
export const isSameBook = (
  a: Pick<Reading, 'title' | 'author'>,
  b: Pick<Reading, 'title' | 'author'>,
): boolean => a.title === b.title && (a.author === b.author || !a.author || !b.author);

/** A recommended reading is in the project now, wherever it is recommended. */
export const withReading = (list: List, reading: Reading, resourceId: string): List =>
  withNeeds(list, (need) => ({
    ...need,
    readings: need.readings.map((one) => (isSameBook(one, reading) ? { ...one, resourceId } : one)),
  }));

/** They were asked whether to remember these, whatever they said. */
export const withAsked = (list: List, needIds: readonly string[]): List => ({
  ...list,
  remembered: [...new Set([...list.remembered, ...needIds])],
});

// ─── What models leave out ──────────────────────────────────────────────────────────────────────

function withOneBeginning(parts: Part[]): Part[] {
  const at = beginningOf({ parts });
  return parts.map((part, i) =>
    part.begins === (i === at) ? part : { ...part, begins: i === at },
  );
}

/** Gives parts, needs and notes that have none an id made from their name, the same each time. */
function withIds(raw: unknown): unknown {
  const taken = new Set<string>();
  const entry = (value: unknown, name: 'title' | 'name'): unknown => {
    if (!value || typeof value !== 'object') return value;
    const own = value as Record<string, unknown>;
    const said = typeof own.id === 'string' ? own.id.trim() : '';
    const called = own[name];
    const [key = ''] =
      typeof called === 'string' || typeof called === 'number' ? nameKeys(String(called)) : [];
    const wanted = said || key.replaceAll(' ', '-') || name;
    let id = wanted;
    for (let n = 2; taken.has(id); n++) id = `${wanted}-${n}`;
    taken.add(id);
    return { ...own, id };
  };
  const all = (value: unknown, name: 'title' | 'name'): unknown => {
    const list = parsed(value);
    return Array.isArray(list) ? list.map((one) => entry(one, name)) : list;
  };
  if (!Array.isArray(raw)) return raw;
  return (all(raw, 'title') as unknown[]).map((part) =>
    part && typeof part === 'object'
      ? {
          ...part,
          needs: all((part as Record<string, unknown>).needs, 'name'),
          notes: all((part as Record<string, unknown>).notes, 'name'),
        }
      : part,
  );
}
