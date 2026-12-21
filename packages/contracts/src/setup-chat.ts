import type { ThreadMessage } from './domain.ts';
import { isUnspoken, type SetupProposal, setupProposed } from './project-setup.ts';
import { questionsAsked } from './questions.ts';

/** Where the chat stands in which a project is set up, read from its messages. */

/** The learner has written since: what the tutor made of files that came in does not count. */
export const hasSpoken = (
  messages: readonly Pick<ThreadMessage, 'role' | 'content' | 'skillId'>[],
): boolean => messages.some((m) => m.role === 'user' && !isUnspoken(m));

/**
 * The proposal that waits for the learner. What they write ends it, and so does another proposal or
 * a question. A reply without either, about files that came in later, leaves it as it is. One they
 * accepted stands until they write: what the tutor still proposed after it comes too late.
 */
export function standingProposal(
  chat: readonly ThreadMessage[],
  acceptedReplyId: string | null = null,
): { reply: ThreadMessage; proposal: SetupProposal } | null {
  const accepted = chat.findIndex(({ id }) => id === acceptedReplyId) + 1;
  const messages =
    accepted > 0 && !hasSpoken(chat.slice(accepted)) ? chat.slice(0, accepted) : chat;
  const index = messages.findLastIndex(
    ({ steps }) => setupProposed(steps) !== null || questionsAsked(steps).length > 0,
  );
  const reply = messages[index];
  const proposal = reply && setupProposed(reply.steps);
  return proposal && !hasSpoken(messages.slice(index + 1)) ? { reply, proposal } : null;
}
