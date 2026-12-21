import { z } from 'zod';
import type { MessageStep } from './domain.ts';
import { parseIfJson } from './lenient.ts';
import { FILE_TITLE_MAX_CHARS } from './project-setup.ts';
import { plainLineSchema } from './remembering.ts';

/** Better titles for files in a project that is set up, as the tutor suggests them in a setup. */

export const SUGGEST_FILE_TITLES_TOOL = 'suggest_file_titles';

export const SuggestFileTitlesToolInputSchema = z.object({
  /** Only for the files that need one. */
  fileTitles: z.preprocess(
    parseIfJson,
    z
      .array(
        z.object({
          resourceId: z.string().min(1),
          // They accept what they see, so there is nothing in it that they do not see.
          title: plainLineSchema(FILE_TITLE_MAX_CHARS),
        }),
      )
      .min(1)
      .max(50),
  ),
});
export type SuggestedTitle = z.infer<typeof SuggestFileTitlesToolInputSchema>['fileTitles'][number];

/** The titles a reply suggests, read from its steps. */
export function titlesSuggested(steps: readonly MessageStep[]): SuggestedTitle[] {
  const titles = steps
    .filter((step) => !step.isError && step.toolName === SUGGEST_FILE_TITLES_TOOL)
    .flatMap(
      ({ input }) => SuggestFileTitlesToolInputSchema.safeParse(input).data?.fileTitles ?? [],
    );
  // The last one for each file: it can send them one after the other.
  return [...new Map(titles.map((each) => [each.resourceId, each])).values()];
}
