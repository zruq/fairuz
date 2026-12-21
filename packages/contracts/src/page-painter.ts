import { z } from 'zod';
import { ChapterLayoutSchema, InkNearSchema } from './ink.ts';
import { LaidOutFilesSchema } from './page-printer.ts';

/**
 * What the shell does for files with a text of their own, which are never turned into a PDF:
 * it draws a page or a picture of one, and tells which of its text nobody can see. See
 * `page-printer.ts`.
 */

/** A picture is made at most this much larger than what it shows. */
export const MOST_SCALE = 5;

/**
 * A chapter that keeps its lines, laid out as the window does: in a frame, at the density of
 * the screen that it was drawn on. What is shown is a piece of it, with all of the column.
 */
const ChapterPieceSchema = ChapterLayoutSchema.pick({ width: true, density: true }).extend({
  /** The width that the places of its ink are shares of, in CSS pixels. */
  unit: z.number().positive(),
  /** The letters of the piece, from the first to after the last, and its pictures. */
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  pictures: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]),
  /** Left free above and below, in CSS pixels. */
  room: z.number().nonnegative(),
});
export type ChapterPiece = z.infer<typeof ChapterPieceSchema>;

/** What was drawn in one go, or on one picture. */
const PaintedInkSchema = z.object({
  /** The picture it is on, of all those in what is painted. Null for what is on the chapter. */
  picture: z.number().int().nonnegative().nullable(),
  near: InkNearSchema.nullable(),
  /** SVG paths, and what they lie within, in thousandths of the width that it is measured in. */
  paths: z.string(),
  bounds: z.object({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() }),
});
export type PaintedInk = z.infer<typeof PaintedInkSchema>;

const PaintWorkSchema = z.object({
  kind: z.literal('paint'),
  /** What to draw, as an address in `files`: all of it, as tall as it is. */
  source: z.string().min(1),
  /** How wide it is laid out, in CSS pixels. */
  width: z.number().int().positive().max(4000),
  /** Pixels of the picture for one of those, unless its longer side gets longer than `longest`. */
  scale: z.number().positive().max(MOST_SCALE),
  longest: z.number().int().positive().max(4000),
  /** …but never fewer pixels than this: what is too tall for it is cut off. */
  least: z.number().min(0).max(1),
  chapter: ChapterPieceSchema.optional(),
  ink: z.array(PaintedInkSchema).optional(),
});
export type PaintWork = z.infer<typeof PaintWorkSchema>;

const LookWorkSchema = z.object({
  kind: z.literal('look'),
  sources: z.array(z.string().min(1)).min(1),
});

export const PagePainterRequestSchema = LaidOutFilesSchema.extend({
  kind: z.literal('page_painter.request'),
  work: z.discriminatedUnion('kind', [PaintWorkSchema, LookWorkSchema]),
});
export type PagePainterRequest = z.infer<typeof PagePainterRequestSchema>;

/** A stretch of a text, in characters without spaces: from the first to after the last. */
export const StretchSchema = z.tuple([z.number().int().min(0), z.number().int().min(0)]);
export type Stretch = z.infer<typeof StretchSchema>;

/** The picture is in the job's folder by this name. */
export const PAINTED_FILE = 'painted.png';

export const PagePainterReplySchema = z.object({
  kind: z.literal('page_painter.reply'),
  id: z.string().min(1),
  /** Null when it was done; otherwise what went wrong, for the log. */
  error: z.string().nullable(),
  /** For `look`: what cannot be seen of each source. Null for one where that could not be told. */
  unseen: z.array(z.array(StretchSchema).nullable()).default([]),
});
export type PagePainterReply = z.infer<typeof PagePainterReplySchema>;
