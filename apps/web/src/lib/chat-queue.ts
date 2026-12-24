import type { ThreadMessage } from '@fairuz/contracts';

export interface QueueState {
  /** The chat is sending a message or the tutor is replying. */
  replying: boolean;
  /** The chat's last message, if any. */
  last: Pick<ThreadMessage, 'role' | 'stopReason'> | null;
  /** The chat shows an error from its last turn. */
  hasError: boolean;
}

interface QueuedFirst {
  sendNow: boolean;
  held?: boolean;
}

/**
 * Whether the queue waits on the learner: the chat is idle but its last turn got no reply (a
 * reload), was stopped or failed, or the message is from before a restart. Messages then go out only
 * through Send now.
 */
export function isQueuePaused(
  { replying, last, hasError }: QueueState,
  next: QueuedFirst | null,
): boolean {
  // What was written until a Stop is saved as a reply.
  const isAnswered = last?.role === 'assistant' && last.stopReason !== 'cancelled';
  return !replying && (!isAnswered || hasError || Boolean(next?.held));
}

/** Whether the first queued message may go out now. */
export function canSendQueued(state: QueueState, next: QueuedFirst | null): boolean {
  if (!next || state.replying) return false;
  return next.sendNow || !isQueuePaused(state, next);
}
