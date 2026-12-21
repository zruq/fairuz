import { z } from 'zod';

/**
 * Messages between the local server and the desktop shell about what has to be laid out: only
 * Electron can do that, and only the server reads and keeps files. The server puts everything that
 * is needed in a folder of its own, and the shell works from there, in a window nobody sees.
 */

/** The only addresses such a window can load anything from. */
export const PRINT_SCHEME = 'fairuz-print';

/** A name in the job's folder, made up by the server: never one from a book. */
const FileNameSchema = z.string().regex(/^[a-z0-9]+$/);

/** Addresses within a book, and the files in the job's folder that answer for them. */
export const LaidOutFilesSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+$/),
  folder: z.string().min(1),
  files: z.record(z.string(), z.object({ name: FileNameSchema, type: z.string().min(1) })),
});
export type LaidOutFiles = z.infer<typeof LaidOutFilesSchema>;

/** Speaker's notes, to go under their slides. */
export const PagePrinterRequestSchema = LaidOutFilesSchema.extend({
  kind: z.literal('page_printer.request'),
  /** What to print, as addresses in `files`. The first becomes `0.pdf` in the folder, and so on. */
  sources: z.array(z.string().min(1)).min(1),
});
export type PagePrinterRequest = z.infer<typeof PagePrinterRequestSchema>;

export const PagePrinterReplySchema = z.object({
  kind: z.literal('page_printer.reply'),
  id: z.string().min(1),
  /** Null when everything was printed; otherwise what went wrong, for the log. */
  error: z.string().nullable(),
});
export type PagePrinterReply = z.infer<typeof PagePrinterReplySchema>;
