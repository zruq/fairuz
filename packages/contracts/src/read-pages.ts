import { z } from 'zod';

/**
 * Pages whose text was read from their picture, because the file has none there or a wrong
 * one. What is read is kept with its place, so that such a page can be selected and searched.
 */

const ShareSchema = z.number().min(0).max(1);
/** A word and its box, as shares of the page from its top left corner. */
export const ReadWordSchema = z.tuple([
  z.string().min(1),
  ShareSchema,
  ShareSchema,
  ShareSchema,
  ShareSchema,
]);
export type ReadWord = z.infer<typeof ReadWordSchema>;

/** Line by line, in the order they are read. */
export const ReadLinesSchema = z.array(z.array(ReadWordSchema));
export type ReadLines = z.infer<typeof ReadLinesSchema>;

export const ReadPageSchema = z.object({
  pageNum: z.number().int().positive(),
  /** The file's own text there is right, and these words are what its pictures have besides. */
  adds: z.boolean(),
  lines: ReadLinesSchema,
});
export type ReadPage = z.infer<typeof ReadPageSchema>;

/** How many pages the window asks for at once. */
export const READ_PAGES_PER_CALL = 40;

export const ReadPagesStateSchema = z.object({
  /** Pages that were read from their picture, and had something on them. */
  pageNums: z.array(z.number().int().positive()),
  /** How many are still to be read. */
  left: z.number().int().nonnegative(),
});
export type ReadPagesState = z.infer<typeof ReadPagesStateSchema>;

/** How many pages of a file a plugin can ask the text of at once. */
export const MAX_PAGE_TEXTS = 20;

/**
 * Where the words of a page are from: its file, or a picture of the page that was read, so that they
 * can be wrong. `not yet` when the page is to be read and was not.
 */
export const PageTextSchema = z.object({
  text: z.string(),
  textFrom: z.enum(['file', 'picture', 'none', 'not yet']),
});
export type PageText = z.infer<typeof PageTextSchema>;
