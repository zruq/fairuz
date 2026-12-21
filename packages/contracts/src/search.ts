import { z } from 'zod';
import { NonThreadPrimitiveSchema } from './artifacts.ts';
import { STEP_TARGET_KINDS } from './domain.ts';
import { PluginItemTypeSchema } from './plugin-items.ts';

/** Results of the search palette. Excerpts are plain text; the window marks the matches. */

export const SEARCH_QUERY_MAX_CHARS = 300;

/** Pages of one PDF listed at most: more than anyone looks through, a rarer word finds it sooner. */
export const SEARCH_PDF_PAGES_MAX = 300;

/** Lines of the tables of contents, and notes and chats, listed at most: the best of them. */
export const SEARCH_LIST_MAX = 50;

/** A page of the project's PDFs that fits a query, for the tutor's `search_pages`. */
export const PageSearchHitSchema = z.object({
  resourceId: z.string().min(1),
  pageNum: z.number().int().positive(),
  excerpt: z.string(),
});
export type PageSearchHit = z.infer<typeof PageSearchHitSchema>;

/** The pages of one PDF that fit a query. */
export const PdfPageHitsSchema = z.object({
  resourceId: z.string().min(1),
  /** How many pages fit; `hits` holds the best few, or all of them in page order. */
  total: z.number().int().nonnegative(),
  hits: z.array(z.object({ pageNum: z.number().int().positive(), excerpt: z.string() })),
});
export type PdfPageHits = z.infer<typeof PdfPageHitsSchema>;

/** A line of a PDF's table of contents. */
export const ContentsHitSchema = z.object({
  resourceId: z.string().min(1),
  pageNum: z.number().int().positive(),
  title: z.string().min(1),
});
export type ContentsHit = z.infer<typeof ContentsHitSchema>;

export const SearchItemKindSchema = z.enum([
  'note',
  'highlight',
  'chat',
  'artifact',
  'plugin_item',
]);
export type SearchItemKind = z.infer<typeof SearchItemKindSchema>;

/** A note, highlight, chat, saved item or item of a plugin. */
export const SearchItemHitSchema = z.object({
  kind: SearchItemKindSchema,
  id: z.string().min(1),
  /** Its stored title; for a highlight, the highlighted passage. */
  title: z.string(),
  /** Where the query is in its text; null when only the title fits. */
  excerpt: z.string().nullable(),
  /** Chats: the message the excerpt is from. */
  messageId: z.string().min(1).nullable(),
  /** Highlights: where they are. */
  resourceId: z.string().min(1).nullable(),
  pageNum: z.number().int().positive().nullable(),
  /** Saved items: what kind of study aid. */
  primitive: NonThreadPrimitiveSchema.nullable(),
  /** Items of a plugin: which one, and what they are there. */
  plugin: PluginItemTypeSchema.nullable(),
});
export type SearchItemHit = z.infer<typeof SearchItemHitSchema>;

/** Pages of a PDF that search cannot find anything on. */
export const UnsearchablePagesSchema = z.object({
  resourceId: z.string().min(1),
  /** Their text is still to be read. */
  notReadYet: z.number().int().nonnegative(),
  /** Their text could not be read: the PDF's file is missing, changed or damaged. */
  notReadable: z.number().int().nonnegative(),
  /** Scans: they hold pictures of text. */
  withoutText: z.number().int().nonnegative(),
});
export type UnsearchablePages = z.infer<typeof UnsearchablePagesSchema>;

export const ProjectSearchResultSchema = z.object({
  /** PDFs whose title fits. */
  pdfs: z.array(z.string().min(1)),
  contents: z.array(ContentsHitSchema),
  pages: z.array(PdfPageHitsSchema),
  items: z.array(SearchItemHitSchema),
  unsearchable: z.array(UnsearchablePagesSchema),
});
export type ProjectSearchResult = z.infer<typeof ProjectSearchResultSchema>;

/** Something the learner worked on lately. */
export const RecentItemSchema = z.object({
  kind: z.enum(STEP_TARGET_KINDS),
  id: z.string().min(1),
  title: z.string(),
  /** PDFs: the last page shown. */
  pageNum: z.number().int().positive().nullable(),
  primitive: NonThreadPrimitiveSchema.nullable(),
  plugin: PluginItemTypeSchema.nullable(),
});
export type RecentItem = z.infer<typeof RecentItemSchema>;
