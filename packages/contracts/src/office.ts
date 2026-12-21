import { z } from 'zod';

/** LibreOffice, which lays out slides and Word files, and how far setting it up is. */
export const OfficeStateSchema = z.object({
  phase: z.enum(['missing', 'downloading', 'unpacking', 'ready']),
  /** Of the download, 0 to 1. */
  fraction: z.number().min(0).max(1).default(0),
  /** What setting it up downloads. Null where Fairuz cannot set it up. */
  downloadMb: z.number().positive().nullable(),
  /** Fairuz set it up, so it can take it away again. */
  isOwn: z.boolean(),
});
export type OfficeState = z.infer<typeof OfficeStateSchema>;
