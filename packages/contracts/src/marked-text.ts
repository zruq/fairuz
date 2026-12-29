import { z } from 'zod';

/** Whole sentences of a file, and which words in them are highlighted. */
export const MarkedTextSchema = z.object({
  /** On one line, with “…” where a sentence goes on for too long. */
  text: z.string().min(1),
  /** In order, though one can be inside another. */
  highlights: z
    .array(
      z.object({
        id: z.string().min(1),
        from: z.number().int().nonnegative(),
        /** After its last character. */
        to: z.number().int().positive(),
      }),
    )
    .min(1),
});
export type MarkedText = z.infer<typeof MarkedTextSchema>;
