import { PAGE_MAX_CHARS, PAGE_SAVED_MAX_CHARS } from '@fairuz/contracts';
import type { ItemData } from 'fairuz';
import { z } from 'zod';

/** What an item holds: the page Fairuz wrote, and what it remembers of the learner. */
const PageDataSchema = z.object({
  page: z.string().min(1).max(PAGE_MAX_CHARS),
  /** What was written on it when it was tried last. */
  text: z.string().catch(''),
  /** The passage of a file it is about. */
  about: z
    .object({
      fileId: z.string().min(1),
      page: z.number().int().positive(),
      passage: z.string().optional(),
    })
    .nullable()
    .catch(null),
  /** What Fairuz does once they are done with it, if that depends on how it went. */
  nextStep: z.string().nullable().catch(null),
  /**
   * The next steps that Fairuz has gone on with already, so that coming to the end again does not use
   * up more of their plan. Another one counts once more. All of them, as Undo brings an older one back.
   */
  takenSteps: z.array(z.string()).catch([]),
  /** As JSON, which only the page understands. This is the learner's work, all else is Fairuz's. */
  saved: z.string().max(PAGE_SAVED_MAX_CHARS).nullable().catch(null),
});
export type PageData = z.infer<typeof PageDataSchema>;

/** Null when nothing is in the item, as after the making of it was undone. */
export const readPage = (data: ItemData | null): PageData | null =>
  PageDataSchema.safeParse(data).data ?? null;

/**
 * What is on it in words, for search, the export and the tutor. How it is made and what it remembers
 * is for the tutor alone, which has `interactive_read` for that.
 */
export const describePage = (data: ItemData): string => readPage(data)?.text ?? '';

/** Undo and Redo change the page. What it remembers stays, whichever page it was saved by. */
export const keepWhatWasSaved = (
  now: ItemData,
  _from: ItemData | null,
  to: ItemData | null,
): ItemData | null => {
  const page = readPage(now);
  return to && { ...to, saved: page?.saved ?? null, takenSteps: page?.takenSteps ?? [] };
};
