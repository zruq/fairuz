import { z } from 'zod';
import type { MessageStep, PurposeChange, ThreadMessage } from './domain.ts';
import { PROJECT_PURPOSE_MAX_CHARS } from './project-setup.ts';
import { editorTextSchema } from './remembering.ts';

/** What a project is for, which the tutor keeps up to date. */

export const UPDATE_PURPOSE_TOOL = 'update_purpose';

export const UpdatePurposeToolInputSchema = z.object({
  /** All of it, as it is from now on. The learner may have written it in paragraphs and lists. */
  purpose: editorTextSchema(PROJECT_PURPOSE_MAX_CHARS),
});
export type UpdatePurposeToolInput = z.infer<typeof UpdatePurposeToolInputSchema>;

const writes = (step: Pick<MessageStep, 'toolName' | 'isError'>) =>
  step.toolName === UPDATE_PURPOSE_TOOL && !step.isError;

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean).join(' ');

/** What a reply wants it to say instead of `now`: its last word on it. Null when that is the same. */
export function purposeWritten(steps: readonly MessageStep[], now: string): string | null {
  const input = UpdatePurposeToolInputSchema.safeParse(steps.findLast(writes)?.input);
  return input.success && wordsOf(input.data.purpose) !== wordsOf(now) ? input.data.purpose : null;
}

/** The steps of a reply that is saved together with this change. */
export function withPurposeChange(
  steps: readonly MessageStep[],
  purposeChange: PurposeChange,
): MessageStep[] {
  const at = steps.findLastIndex(writes);
  return steps.map((step, i) => (i === at ? { ...step, purposeChange } : step));
}

/** What a reply changed, for the row under it that says so and takes it back. */
export const purposeChangeOf = (steps: readonly MessageStep[]): PurposeChange | null =>
  steps.findLast(({ purposeChange }) => purposeChange)?.purposeChange ?? null;

/** What it says once these messages are gone from the end of a chat, and their changes with them. */
export function purposeWithout(
  messages: readonly Pick<ThreadMessage, 'steps'>[],
  purpose: string,
): string {
  return messages.reduceRight((now, { steps }) => {
    const change = purposeChangeOf(steps);
    return change?.to === now ? change.from : now;
  }, purpose);
}

/** Whether what a chat last did about this text was to replace it, so that somebody put it back. */
export function isPurposeTakenBack(
  messages: readonly Pick<ThreadMessage, 'steps'>[],
  purpose: string,
): boolean {
  return (
    messages
      .map(({ steps }) => purposeChangeOf(steps))
      .findLast((change) => change?.from === purpose || change?.to === purpose)?.from === purpose
  );
}
