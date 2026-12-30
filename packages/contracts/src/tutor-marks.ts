import { z } from 'zod';
import { MarkedPassagesSchema, type MessageStep } from './domain.ts';
import { parseIfJson, withoutBlanks } from './lenient.ts';
import { MARGIN_NOTE_MAX_CHARS } from './plugin-items.ts';
import { NormalizedBBoxSchema, PassageSchema, PictureNumberSchema } from './primitives.ts';
import { unwrapToolOutput } from './tools.ts';

/** The passages the tutor marks in a file when the learner asks for it. */

export const MARK_PASSAGES_TOOL = 'mark_passages';
export const MAX_MARKS_PER_CALL = 30;
/** All of a file can be taken off at once. */
export const MAX_MARKS_PER_CHANGE = 5000;

/** Models fill in fields they mean to leave out, and one such mark would refuse all the others. */
function whatIsSaid(mark: unknown): unknown {
  const said = withoutBlanks(mark) as Record<string, unknown> | null;
  if (!said || typeof said !== 'object') return mark;
  // Words are exact, so an area or a picture beside them says nothing more.
  if (said.firstWords !== undefined) {
    delete said.bbox;
    delete said.picture;
  }
  return said;
}

/**
 * On one page: a passage by its words, or what has no text to go by. That is a part of the page in a
 * PDF, and a picture in a file with a text of its own: which it is of those on the page, from 1.
 */
export const TutorMarkInputSchema = z.preprocess(
  whatIsSaid,
  z.union([
    PassageSchema.extend({ pageNum: z.number().int().positive() }),
    z.object({ pageNum: z.number().int().positive(), bbox: NormalizedBBoxSchema }),
    z.object({ pageNum: z.number().int().positive(), picture: PictureNumberSchema }),
  ]),
);
export type TutorMarkInput = z.infer<typeof TutorMarkInputSchema>;
/** How many a plugin can have looked for at once. */
export const MAX_PASSAGES_CHECKED = 1000;

export const MarkPassagesToolInputSchema = z
  .object({
    resourceId: z.string().min(1),
    marks: z.preprocess(
      (value) => parseIfJson(value) ?? [],
      z.array(TutorMarkInputSchema).max(MAX_MARKS_PER_CALL),
    ),
    /** Takes off the marks the tutor made in this file before; alone, it only does that. */
    replace: z.boolean().default(false),
  })
  .refine(({ marks, replace }) => marks.length > 0 || replace, {
    message: 'Pass the marks to make, or `replace: true` to take yours off',
  });
export type MarkPassagesToolInput = z.infer<typeof MarkPassagesToolInputSchema>;

/** What the tutor says at a passage, where the passage is. */
export const COMMENT_ON_PASSAGES_TOOL = 'comment_on_passages';

export const CommentOnPassagesToolInputSchema = z
  .object({
    resourceId: z.string().min(1),
    /** Each is read by itself: one that makes no sense does not keep the others from being written. */
    comments: z.preprocess((value) => parseIfJson(value) ?? [], z.array(z.unknown())),
    /** Comments of the tutor's to take off, by their `cropId`. */
    remove: z.preprocess((value) => parseIfJson(value) ?? [], z.array(z.string().min(1))),
  })
  .refine(({ comments, remove }) => comments.length + remove.length > 0, {
    message: 'Pass the comments to write, or in `remove` those to take off',
  });

/** One comment, on words, an area or a picture, or with the `cropId` of one that is there. */
export const TutorCommentInputSchema = z.preprocess(
  (value) => withoutBlanks(parseIfJson(value)),
  z.object({
    cropId: z.string().min(1).optional(),
    pageNum: z.coerce.number().int().positive().optional(),
    ...PassageSchema.partial().shape,
    bbox: z.preprocess(parseIfJson, NormalizedBBoxSchema).optional().catch(undefined),
    picture: PictureNumberSchema.optional().catch(undefined),
    comment: z.string().trim().min(1).max(MARGIN_NOTE_MAX_CHARS).optional(),
    theySaid: z.string().trim().min(1).max(MARGIN_NOTE_MAX_CHARS).optional(),
  }),
);
export type TutorCommentInput = z.infer<typeof TutorCommentInputSchema>;

/** The tools whose marks have a row under the reply. */
const MADE_BY: Record<string, string | undefined> = {
  [MARK_PASSAGES_TOOL]: 'marked',
  [COMMENT_ON_PASSAGES_TOOL]: 'commented',
};

/**
 * What a reply marked, for the row under it that shows the marks and takes them off, and how many
 * earlier marks it took off itself.
 */
export function marksInResult(
  toolName: string,
  output: unknown,
): Pick<MessageStep, 'marked' | 'unmarked'> {
  const key = MADE_BY[toolName];
  if (!key) return {};
  const result = unwrapToolOutput(output);
  const list = result?.[key];
  const made = Array.isArray(list) ? (list as unknown[]) : [];
  // The same passage named twice is one mark.
  const cropIds = new Set(made.map((mark) => (mark as { cropId?: unknown } | null)?.cropId));
  const marked = MarkedPassagesSchema.safeParse({
    resourceId: result?.resourceId,
    cropIds: [...cropIds],
  });
  const removed = result?.removed;
  return {
    ...(marked.success ? { marked: marked.data } : {}),
    ...(typeof removed === 'number' && removed > 0 ? { unmarked: removed } : {}),
  };
}
