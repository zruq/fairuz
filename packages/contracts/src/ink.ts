import { z } from 'zod';
import { TextSettingsSchema } from './text-style.ts';

/** What the learner draws on the pages of a file. */

export const INK_COLORS = [
  'black',
  'brown',
  'red',
  'orange',
  'yellow',
  'grey',
  'green',
  'blue',
  'violet',
  'pink',
] as const;
export const InkColorSchema = z.enum(INK_COLORS);
export type InkColor = z.infer<typeof InkColorSchema>;

/**
 * Each ink on white paper: at least 3 to 1 against it, and told apart from the others and from the
 * turquoise of the tutor.
 */
export const INK_ON_PAPER: Readonly<Record<InkColor, string>> = {
  black: '#1b2a30',
  brown: '#7a4a2b',
  red: '#c22f2a',
  orange: '#d9620f',
  yellow: '#a67a00',
  grey: '#7c7874',
  green: '#2f8a3a',
  blue: '#1f4bb8',
  violet: '#6a3fc0',
  pink: '#d6377c',
};

/** Fine, medium and bold, in thousandths of the width of the page, or of the column of a text. */
export const INK_SIZES = [2.5, 4.2, 7.4] as const;

export const MAX_POINTS_PER_STROKE = 20_000;
export const MAX_STROKES_PER_CHANGE = 2_000;

const share = z.number().min(0).max(1);
/** Far more than the longest chapter, in widths of its column. */
const far = z.number().min(-1e6).max(1e6);

/**
 * Where the pen was, from the top left corner of what it drew on, and how hard it was pressed. On a
 * page: shares of its width and its height. In a text (`InkPlace`): shares of a width, both of them.
 */
export const InkPointSchema = z.tuple([far, far, share]);
export type InkPoint = z.infer<typeof InkPointSchema>;

/**
 * The measures that a chapter of running text was laid out at when somebody drew in it. It keeps
 * them, and so its lines, and is only made larger or smaller as a whole.
 */
export const ChapterLayoutSchema = TextSettingsSchema.extend({
  /** What the sizes of the book are multiplied by. */
  ratio: z.number().min(0.1).max(10),
  /** Of its document, with the space beside the text. */
  width: z.number().min(50).max(20_000),
  /** Pictures are not taller than most of the window. */
  windowHeight: z.number().min(1).max(20_000),
  /** Pixels of the screen for one of CSS. Lines are broken in those of the screen. */
  density: z.number().min(0.1).max(20),
});
export type ChapterLayout = z.infer<typeof ChapterLayoutSchema>;

const letter = z.number().int().nonnegative();

/**
 * The letter next to the middle of a stroke, and where that was. If it is elsewhere one day, the
 * chapter was laid out in another way after all, and the stroke goes with the letter.
 */
export const InkNearSchema = z.object({ at: letter, x: far, y: far });

/** What a stroke is on in running text, which has no pages that keep their shape. */
export const InkPlaceSchema = z.discriminatedUnion('in', [
  /** All of it is on one picture, and goes with it: the text flows. In shares of its width. */
  z.object({ in: z.literal('picture'), part: letter, picture: letter }),
  /** In shares of the widest that the column gets at the size of `layout` (`TEXT_COLUMN`). */
  z.object({
    in: z.literal('chapter'),
    part: letter,
    layout: ChapterLayoutSchema,
    /** The letters it lies over, or beside: from the first to after the last. */
    start: letter,
    end: letter,
    near: InkNearSchema.nullable(),
  }),
]);
export type InkPlace = z.infer<typeof InkPlaceSchema>;

/** Thicker than any pen. On a small picture in a text, a stroke is thick for what it is on. */
const MOST_SIZE = 50;
const fitsPage = ({ size, points }: { size: number; points: readonly InkPoint[] }): boolean =>
  size <= MOST_SIZE && points.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1);

/**
 * One stroke, as the hand made it: what is drawn is worked out from its points (`ink-line.ts`), so
 * that a better line can be drawn one day without touching what is saved. Anything but `free` was
 * tidied, and has the corners of its shape instead.
 */
export const InkStrokeSchema = z
  .object({
    id: z.string().min(1).max(64),
    /** In a text, the page of what is under its first point. */
    pageNum: z.number().int().positive(),
    /** Null for a page that keeps its shape. */
    on: InkPlaceSchema.nullable().default(null),
    kind: z.enum(['free', 'line', 'arrow', 'round', 'box']),
    color: InkColorSchema,
    /** In thousandths of what its points are shares of. */
    size: z.number().positive().max(1000),
    /** Whether a pen told how hard it was pressed. A mouse can't. */
    felt: z.boolean(),
    points: z.array(InkPointSchema).min(1).max(MAX_POINTS_PER_STROKE),
    createdAt: z.string().min(1),
  })
  .refine((stroke) => stroke.on !== null || fitsPage(stroke), {
    message: 'A stroke on a page ends at its edge',
    path: ['points'],
  });
export type InkStroke = z.infer<typeof InkStrokeSchema>;

/** What a window calls itself, so that it can tell its own changes from those of others. */
export const InkWindowSchema = z.string().min(1).max(64);

/** What was drawn and what was erased at once. An erased stroke comes back by being added. */
export const InkChangeSchema = z.object({
  add: z.array(InkStrokeSchema).max(MAX_STROKES_PER_CHANGE).default([]),
  remove: z.array(z.string().min(1).max(64)).max(MAX_STROKES_PER_CHANGE).default([]),
});
export type InkChange = z.infer<typeof InkChangeSchema>;
