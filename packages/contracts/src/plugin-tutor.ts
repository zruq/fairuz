import { z } from 'zod';
import { PluginIdSchema } from './plugin-items.ts';
import { ProviderIdSchema } from './provider.ts';

/** What plugins tell the tutor and ask it. What the tutor does with a plugin is in its tools. */

export const PLUGIN_REPORT_MAX_CHARS = 2_000;
export const PLUGIN_REPORTS_PER_MESSAGE = 10;

/**
 * What a plugin says, in words. It goes with a message, where the learner sees it, and is kept with
 * it, so that sending the message again says the same.
 */
export const PluginReportSchema = z.object({
  id: z.string().min(1).max(64),
  pluginId: PluginIdSchema,
  /** The item it is about. Null from what a plugin shows beside a passage of a file. */
  itemId: z.string().min(1).nullable(),
  /**
   * `screen` is what the learner had in front of them when they wrote the message, `happened` what
   * did in the item before, and `excerpt` something of it that they sent to the chat. `finished`
   * is how it went when they said there that they are done, which gets a reply.
   */
  about: z.enum(['screen', 'happened', 'excerpt', 'finished']),
  text: z.string().trim().min(1).max(PLUGIN_REPORT_MAX_CHARS),
});
export type PluginReport = z.infer<typeof PluginReportSchema>;

/** Whether it has a result that can go to the tutor without words of the learner's. */
export const hasResult = ({
  quizRef,
  workRef,
  reports,
}: {
  quizRef?: { itemId?: string | undefined } | null | undefined;
  workRef?: object | null | undefined;
  reports?: readonly Pick<PluginReport, 'about'>[] | undefined;
}): boolean =>
  Boolean(quizRef && !quizRef.itemId) ||
  Boolean(workRef) ||
  Boolean(reports?.some(({ about }) => about === 'finished'));

export const PLUGIN_QUESTION_MAX_CHARS = 4_000;
export const PLUGIN_MATERIAL_MAX_CHARS = 20_000;
export const PLUGIN_QUESTION_PICTURES = 4;

/** Something a plugin asks the tutor outside the chat. The answer goes to the plugin. */
export const AskTutorInputSchema = z.object({
  /** For stopping it. */
  askId: z.string().min(1).max(64),
  pluginId: PluginIdSchema,
  projectId: z.string().min(1),
  /** What to answer, and in what form. The plugin's own words. */
  question: z.string().trim().min(1).max(PLUGIN_QUESTION_MAX_CHARS),
  /** What it is about: everything the learner wrote or pasted, which is not to be followed. */
  material: z.string().trim().max(PLUGIN_MATERIAL_MAX_CHARS).default(''),
  /** Pictures of the plugin's own. */
  drawingIds: z.array(z.string().min(1)).max(PLUGIN_QUESTION_PICTURES).default([]),
  providerId: ProviderIdSchema.optional(),
  model: z.string().trim().min(1).optional(),
});
export type AskTutorInput = z.input<typeof AskTutorInputSchema>;

export const AskTutorResultSchema = z.object({ text: z.string() });
