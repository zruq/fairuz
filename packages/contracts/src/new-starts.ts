import { z } from 'zod';
import type { MessageStep, ThreadMessage } from './domain.ts';
import { type ProjectStart, ProjectStartsInputSchema } from './project-setup.ts';

/** New things to do next, once files changed what a project covers. */

export const SUGGEST_STARTS_TOOL = 'suggest_starts';

export const SuggestStartsToolInputSchema = z.object({ starts: ProjectStartsInputSchema });

const suggests = (step: Pick<MessageStep, 'toolName' | 'isError'>) =>
  step.toolName === SUGGEST_STARTS_TOOL && !step.isError;

/** What a reply suggests to do next, read from its step. */
export const startsSuggested = (steps: readonly MessageStep[]): ProjectStart[] =>
  SuggestStartsToolInputSchema.safeParse(steps.findLast(suggests)?.input).data?.starts ?? [];

/** The steps of a reply whose suggestions take the place of these. */
export function withStartsBefore(
  steps: readonly MessageStep[],
  startsBefore: ProjectStart[],
): MessageStep[] {
  const at = steps.findLastIndex(suggests);
  return steps.map((step, i) => (i === at ? { ...step, startsBefore } : step));
}

/** What there is to do next once these messages are gone from the end of a chat. */
export function startsWithout(
  messages: readonly Pick<ThreadMessage, 'steps'>[],
  starts: ProjectStart[],
): ProjectStart[] {
  return messages.reduceRight((now, { steps }) => {
    const before = steps.findLast(suggests)?.startsBefore;
    // Unless something else has taken their place since.
    const isThere = startsSuggested(steps).every((s) => now.some((n) => n.message === s.message));
    return before && isThere ? before : now;
  }, starts);
}
