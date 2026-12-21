import { z } from 'zod';
import { type MergedTopic, MergedTopicSchema, type MessageStep, ThreadSchema } from './domain.ts';
import { TopicNameSchema } from './primitives.ts';
import { unwrapToolOutput } from './tools.ts';

/** What the questions of a project are about, across its quizzes. */

export const MERGE_TOPICS_TOOL = 'merge_topics';

export const MergeTopicsToolInputSchema = z.object({
  topic: TopicNameSchema,
  /** The topic it is another name of. */
  into: TopicNameSchema,
});
export type MergeTopicsToolInput = z.infer<typeof MergeTopicsToolInputSchema>;

export const TopicSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /**
   * What it was called elsewhere; questions keep the name they were written with. `sameAs` is what
   * a name was merged into, which can be another name of the topic itself.
   */
  otherNames: z.array(
    z.object({ id: z.string().min(1), name: z.string().min(1), sameAs: z.string().min(1) }),
  ),
});
export type Topic = z.infer<typeof TopicSchema>;

/** What the learner did on one idea, wherever that was. */
export const TopicRecordSchema = z.object({
  /** What it is called now: a name that was merged into another goes by that one. */
  name: z.string().min(1),
  /** The marked answers to quiz questions on it, the last one last. */
  answers: z.array(z.object({ isRight: z.boolean(), answeredAt: z.string().min(1) })),
  /** Those that are still open, by the id of their page. */
  mistakes: z.array(
    z.object({
      artifactId: z.string().min(1),
      title: z.string().min(1),
      /** What they said that showed it, of what is not cleared up yet. */
      said: z.string().min(1).nullable(),
    }),
  ),
  /** The chats about it, the last one first. */
  chats: z.array(
    ThreadSchema.pick({ id: true, title: true, scope: true, resourceId: true, pageNum: true }),
  ),
});
export type TopicRecord = z.infer<typeof TopicRecordSchema>;

/** A chat is about so many ideas at the most. More of them would say nothing. */
export const MAX_TOPICS_OF_CHAT = 3;

/** What a reply merged, for the line under it that says so and takes it back. */
export function mergedInResult(toolName: string, output: unknown): Pick<MessageStep, 'merged'> {
  if (toolName !== MERGE_TOPICS_TOOL) return {};
  const merged = MergedTopicSchema.safeParse(unwrapToolOutput(output)?.merged);
  return merged.success ? { merged: merged.data } : {};
}

/** What the steps of a reply merged, each once: the tutor can ask for the same merge again. */
export function mergesOf(steps: readonly MessageStep[]): MergedTopic[] {
  const merges = steps.flatMap((step) => step.merged ?? []);
  return [...new Map(merges.map((merged) => [merged.topicId, merged])).values()];
}
