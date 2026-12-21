import { z } from 'zod';
import { DrewSchema, type MessageStep } from './domain.ts';
import { parseIfJson, withoutBlanks } from './lenient.ts';
import { PassageSchema, PictureNumberSchema } from './primitives.ts';
import { SpotSchema } from './spots.ts';
import { unwrapToolOutput } from './tools.ts';

/** What the tutor draws on the pages of a file, to show what it means. */

export const DRAW_ON_PAGE_TOOL = 'draw_on_page';
export const MAX_DRAWN_ITEMS = 12;
/** A few words. More of them belong in the reply. */
export const MAX_DRAWN_LABEL = 45;
/** So much of a reply after a second look says that the drawing is as it should be. */
export const REPLY_BEGINS_CHARS = 120;
export const MOST_BEND = 0.6;
const MAX_CURVE_POINTS = 24;

export const SIDES = ['above', 'below', 'left', 'right'] as const;
export const SideSchema = z.enum(SIDES);
export type Side = z.infer<typeof SideSchema>;

const share = z.number().min(0).max(1);
/** A part of a page or a picture, in shares of its width and height. For a point, both sides are 0. */
export const SharesSchema = z.object({ x: share, y: share, width: share, height: share });
export type Shares = z.infer<typeof SharesSchema>;

const index = z.number().int().nonnegative();
/** Where something is that is drawn on, or from or to. */
export const DrawnPlaceSchema = z.discriminatedUnion('in', [
  /** Words: a box for each line of a PDF, letters of a text. `text` is what they say. */
  z.object({ in: z.literal('words'), spot: SpotSchema, text: z.string().max(400) }),
  /** On a page that keeps its shape. */
  z.object({ in: z.literal('page'), box: SharesSchema }),
  /** On a picture in a text, and goes with it. `at`: the letters before it in its part. */
  z.object({ in: z.literal('picture'), part: index, picture: index, at: index, box: SharesSchema }),
]);
export type DrawnPlace = z.infer<typeof DrawnPlaceSchema>;

const said = {
  /** Shown on the page, and the reply speaks of it by it. */
  number: z.number().int().min(1).max(9).optional(),
  label: z.string().min(1).max(MAX_DRAWN_LABEL).optional(),
  side: SideSchema.optional(),
};
const ABOUT_ONE = ['ring', 'frame', 'underline', 'tick', 'label'] as const;
const BETWEEN = ['arrow', 'line'] as const;

export const DrawnItemSchema = z.discriminatedUnion('kind', [
  z.object({ ...said, kind: z.enum(ABOUT_ONE), on: DrawnPlaceSchema }),
  z.object({
    ...said,
    kind: z.enum(BETWEEN),
    /** Null for an arrow that only points at something. */
    from: DrawnPlaceSchema.nullable(),
    to: DrawnPlaceSchema,
    /** How far it bows to its left, as a share of its length. 0 is straight. */
    bend: z.number().min(-MOST_BEND).max(MOST_BEND),
  }),
  z.object({
    ...said,
    kind: z.literal('curve'),
    through: z.array(DrawnPlaceSchema).min(2).max(MAX_CURVE_POINTS),
  }),
]);
export type DrawnItem = z.infer<typeof DrawnItemSchema>;

/**
 * What is drawn on that keeps its shape, and how much is printed where on it, on a coarse grid: 0
 * for empty paper to 9, row by row. Labels go where it is emptiest, at any size and without anybody
 * looking at pixels again.
 */
export const DrawnPaperSchema = z.object({
  /** A picture in a text. Null for a page. */
  picture: z.object({ part: index, picture: index }).nullable(),
  /** Its height by its width. */
  aspect: z.number().positive().max(100),
  columns: z.number().int().positive().max(200),
  cells: z.string().regex(/^\d+$/).max(40_000),
});
export type DrawnPaper = z.infer<typeof DrawnPaperSchema>;

export const DrawingStateSchema = z.enum([
  /** It goes away when the learner reads on, and can be shown again. */
  'pointed',
  /** It stays on the page: the learner asked for it, or kept it. */
  'kept',
  /** The learner took it off, and can bring it back. */
  'removed',
  /** The tutor drew another one in its place. It comes back if the reply that did is redone. */
  'replaced',
]);
export type DrawingState = z.infer<typeof DrawingStateSchema>;

/** What was drawn at once: on one page, in the order it is drawn. */
export const TutorDrawingSchema = z.object({
  id: z.string().min(1),
  resourceId: z.string().min(1),
  pageNum: z.number().int().positive(),
  /** The chat it was drawn in. Null once that is gone. */
  threadId: z.string().min(1).nullable(),
  state: DrawingStateSchema,
  items: z.array(DrawnItemSchema).min(1).max(MAX_DRAWN_ITEMS),
  /** The page or the pictures it is on. None for what is only on words of a text. */
  papers: z.array(DrawnPaperSchema),
  createdAt: z.string().min(1),
});
export type TutorDrawing = z.infer<typeof TutorDrawingSchema>;

/** The places that an item names, in order. */
export function placesOf(item: DrawnItem): DrawnPlace[] {
  switch (item.kind) {
    case 'curve':
      return item.through;
    case 'arrow':
    case 'line':
      return item.from ? [item.from, item.to] : [item.to];
    default:
      return [item.on];
  }
}

const isOnText = (place: DrawnPlace) => place.in === 'words' && place.spot.in === 'text';

/**
 * Whether an item is on such a paper. Words of a text are on none: they go where the text goes. On a
 * page that a text lays out itself, they have a place all the same.
 */
export function isOnPaper(item: DrawnItem, { picture }: Pick<DrawnPaper, 'picture'>): boolean {
  return placesOf(item).every((place) => {
    if (!picture) return place.in === 'page' || (place.in === 'words' && !isOnText(place));
    const { part, picture: which } = picture;
    return place.in === 'picture' && place.part === part && place.picture === which;
  });
}

/** Its few words on the page, or the words it is drawn on, for lists and screen readers. */
export function wordsOfDrawing({ items }: Pick<TutorDrawing, 'items'>): string[] {
  const labels = items.flatMap(({ label }) => label ?? []);
  if (labels.length > 0) return labels;
  return items.flatMap((item) =>
    placesOf(item).flatMap((place) => (place.in === 'words' && place.text ? [place.text] : [])),
  );
}

// --- What the tutor says to draw ---

const pixel = z.coerce.number().min(-100_000).max(100_000);
const pair = (value: unknown) => (Array.isArray(value) ? value.map(parseIfJson) : value);
const PixelPointSchema = z.preprocess(pair, z.tuple([pixel, pixel]));

/**
 * What a place is named by. Words are exact, so what stands beside them says nothing more. Pixels
 * are of the picture that the tutor looked at.
 */
export const DrawPlaceInputSchema = z.preprocess(
  (value) => withoutBlanks(parseIfJson(value)),
  z.union([
    PassageSchema,
    /** Left, top, right, bottom. */
    z.object({ box: z.preprocess(parseIfJson, z.tuple([pixel, pixel, pixel, pixel])) }),
    z.object({ point: z.preprocess(parseIfJson, PixelPointSchema) }),
    /** All of a picture in a text, by its number on the page. */
    z.object({ picture: PictureNumberSchema }),
  ]),
);
export type DrawPlaceInput = z.infer<typeof DrawPlaceInputSchema>;

const spoken = {
  number: z.coerce.number().int().min(1).max(9).optional().catch(undefined),
  label: z
    .string()
    .trim()
    .max(MAX_DRAWN_LABEL, 'A label is a few words. Say the rest in your reply.')
    .optional(),
  side: SideSchema.optional().catch(undefined),
};
const asPoint = (value: unknown) => {
  const point = parseIfJson(value);
  return Array.isArray(point) ? { point } : point;
};

export const DrawItemInputSchema = z.preprocess(
  (value) => withoutBlanks(parseIfJson(value)),
  z.discriminatedUnion('draw', [
    z.object({ ...spoken, draw: z.enum(ABOUT_ONE), on: DrawPlaceInputSchema }),
    z.object({
      ...spoken,
      draw: z.enum(BETWEEN),
      from: DrawPlaceInputSchema.optional(),
      to: DrawPlaceInputSchema,
      bend: z.coerce
        .number()
        .catch(0)
        .default(0)
        .transform((bend) => Math.max(-MOST_BEND, Math.min(MOST_BEND, bend))),
    }),
    z.object({
      ...spoken,
      draw: z.literal('curve'),
      through: z.preprocess(
        parseIfJson,
        z.array(z.preprocess(asPoint, DrawPlaceInputSchema)).min(2).max(MAX_CURVE_POINTS),
      ),
    }),
  ]),
);
export type DrawItemInput = z.infer<typeof DrawItemInputSchema>;

export const DrawOnPageToolInputSchema = z.object({
  resourceId: z.string().min(1),
  pageNum: z.coerce.number().int().positive(),
  /** Each is read by itself: one that makes no sense does not keep the others from being drawn. */
  items: z.preprocess((value) => parseIfJson(value) ?? [], z.array(z.unknown())),
  /** The picture that pixels are of, when it was not all of the page. */
  cropId: z.string().trim().nullish(),
  /** The learner asked for the drawing, so it stays. */
  asked: z.preprocess(parseIfJson, z.boolean().nullish()),
  /** The drawing that this one takes the place of, after a second look. */
  instead: z.string().trim().nullish(),
});
export type DrawOnPageToolInput = z.infer<typeof DrawOnPageToolInputSchema>;

/**
 * What a reply drew, for the row under it and for the numbers in its words, and the drawing that it
 * took back.
 */
export function drawnInResult(
  toolName: string,
  output: unknown,
): Pick<MessageStep, 'drew'> & { takenBack?: string } {
  if (toolName !== DRAW_ON_PAGE_TOOL) return {};
  const result = unwrapToolOutput(output);
  const drew = DrewSchema.safeParse(result?.drew);
  const takenBack = result?.takenBack;
  return {
    ...(drew.success ? { drew: drew.data } : {}),
    ...(typeof takenBack === 'string' ? { takenBack } : {}),
  };
}

const FIRST_IN_CIRCLE = 0x2460;
/** A number as the tutor writes it in a reply: ① to ⑨. */
export const inCircle = (number: number): string =>
  String.fromCharCode(FIRST_IN_CIRCLE + number - 1);
export const IN_CIRCLE = /[\u2460-\u2468]/g;
export const outOfCircle = (letter: string): number => letter.charCodeAt(0) - FIRST_IN_CIRCLE + 1;
