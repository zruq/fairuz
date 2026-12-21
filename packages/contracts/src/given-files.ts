import { z } from 'zod';

/**
 * Messages between the desktop shell and the local server about files the learner picked or dropped.
 *
 * The window never says where a file is, or anything running in it could have any file read. The
 * shell knows the place from the file itself, tells the server, and gives the window an id for it.
 */
export const GivenFileIdSchema = z.string().regex(/^file_[0-9a-f]{32}$/);

export const GiveFileRequestSchema = z.object({
  kind: z.literal('give_file.request'),
  id: z.string().min(1),
  path: z.string().min(1),
  /** A file to read, or a place to save to. The id is good for nothing else. */
  use: z.enum(['read', 'save']).default('read'),
});
export type GiveFileRequest = z.infer<typeof GiveFileRequestSchema>;

export const GiveFileReplySchema = z.object({
  kind: z.literal('give_file.reply'),
  id: z.string().min(1),
  fileId: GivenFileIdSchema,
});
export type GiveFileReply = z.infer<typeof GiveFileReplySchema>;
