import { z } from 'zod';

/**
 * What the project's own page shows that its lists do not say: how each chat and quiz stands,
 * and what was read on which day.
 */

/** How one question of a quiz stands. While it is being taken it says no more than `answered`. */
export const QuizMarkSchema = z.enum(['right', 'partly', 'missed', 'answered', 'open']);
export type QuizMark = z.infer<typeof QuizMarkSchema>;

export const ProjectOverviewSchema = z.object({
  chats: z.array(
    z.object({
      threadId: z.string().min(1),
      /** What was said last, on one line of Markdown: only its formulas are more than plain text. */
      lastWords: z.string(),
      /** The question of the tutor's that it ends with, and that has no answer. */
      question: z.string().min(1).nullable(),
    }),
  ),
  /** Quizzes that were begun, in the sitting that each shows. */
  quizzes: z.array(
    z.object({
      artifactId: z.string().min(1),
      marks: z.array(QuizMarkSchema),
      isSubmitted: z.boolean(),
    }),
  ),
  /** The pages of a file that were open longest on a day, without the ones only passed by. */
  reading: z.array(
    z.object({
      resourceId: z.string().min(1),
      /** The learner's own day, as `2026-12-26`. */
      day: z.string().min(1),
      from: z.number().int().positive(),
      to: z.number().int().positive(),
    }),
  ),
});
export type ProjectOverview = z.infer<typeof ProjectOverviewSchema>;
export type ReadingDay = ProjectOverview['reading'][number];
