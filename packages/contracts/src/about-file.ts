import { z } from 'zod';
import type { AboutChange, MessageStep, Resource, ThreadMessage } from './domain.ts';
import { parseIfJson } from './lenient.ts';
import { FILE_ABOUT_MAX_CHARS } from './project-setup.ts';
import { plainTextSchema } from './remembering.ts';

/** What is known about a file, which the tutor keeps for its other chats. */

export const NOTE_ABOUT_FILES_TOOL = 'note_about_files';

/** What could lead somewhere from every later chat: an address, also of a mail, or a Markdown link. */
const LINK = /:\/\/|\bwww\.|\bmailto:|\S@\S+\.\S|\][([]/i;

export const NoteAboutFilesToolInputSchema = z.object({
  files: z.preprocess(
    parseIfJson,
    z
      .array(
        z.object({
          resourceId: z.string().min(1),
          /** All that the tutor has noted on it, as it is from now on. */
          about: plainTextSchema(FILE_ABOUT_MAX_CHARS).refine((text) => !LINK.test(text), {
            message: 'Plain text only, without links',
          }),
        }),
      )
      .min(1)
      .max(50),
  ),
});
export type NoteAboutFilesToolInput = z.infer<typeof NoteAboutFilesToolInputSchema>;

type Known = Pick<Resource, 'aboutOwn' | 'aboutNoted'>;

/** All that is known about a file: first what the learner left there, then what the tutor noted. */
export const aboutFile = ({ aboutOwn, aboutNoted }: Known): string =>
  [aboutOwn, aboutNoted].filter(Boolean).join('\n');

/** How much the tutor can note beside what the learner left there. */
export const roomToNote = ({ aboutOwn }: Known): number =>
  aboutOwn ? Math.max(0, FILE_ABOUT_MAX_CHARS - aboutOwn.length - 1) : FILE_ABOUT_MAX_CHARS;

const writes = (step: Pick<MessageStep, 'toolName' | 'isError'>) =>
  step.toolName === NOTE_ABOUT_FILES_TOOL && !step.isError;

/** What a reply noted about files, its last word on each, where that is not what `noted` says. */
export function aboutWritten(
  steps: readonly MessageStep[],
  noted: (resourceId: string) => string,
): AboutChange[] {
  const files = steps
    .filter(writes)
    .flatMap(({ input }) => NoteAboutFilesToolInputSchema.safeParse(input).data?.files ?? []);
  const last = new Map(files.map(({ resourceId, about }) => [resourceId, about]));
  return [...last]
    .map(([resourceId, to]) => ({ resourceId, from: noted(resourceId), to }))
    .filter(({ from, to }) => from !== to);
}

/** The steps of a reply that is saved together with these changes. */
export function withAboutChanges(
  steps: readonly MessageStep[],
  aboutChanges: AboutChange[],
): MessageStep[] {
  if (aboutChanges.length === 0) return [...steps];
  const at = steps.findLastIndex(writes);
  return steps.map((step, i) => (i === at ? { ...step, aboutChanges } : step));
}

/** What a reply changed about files, for the rows under it that say so and take it back. */
export const aboutChangesOf = (steps: readonly MessageStep[]): AboutChange[] =>
  steps.flatMap(({ aboutChanges }) => aboutChanges ?? []);

/**
 * What the tutor's notes say again once these messages are gone from the end of a chat, by the file.
 * What was written over since stays.
 */
export function aboutWithout(
  messages: readonly Pick<ThreadMessage, 'steps'>[],
  noted: (resourceId: string) => string | undefined,
): Map<string, string> {
  const now = new Map<string, string>();
  for (const { steps } of messages.toReversed()) {
    for (const { resourceId, from, to } of aboutChangesOf(steps)) {
      if ((now.get(resourceId) ?? noted(resourceId)) === to) now.set(resourceId, from);
    }
  }
  return now;
}
