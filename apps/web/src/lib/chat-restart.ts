import {
  isUnspoken,
  PROJECT_SETUP_SKILL,
  type ThreadDetailResult,
  type ThreadMessage,
} from '@fairuz/contracts';

/**
 * Applies a rewound chat (a `thread.updated` event, or a retry/edit/regenerate result) to the
 * cached one. The rewound chat ends with the re-run learner message; a fast reply to that turn
 * can be saved, and pushed, before the result arrives, so keep it instead of dropping it.
 */
export function mergeRewoundThreadDetail(
  prev: ThreadDetailResult | undefined,
  next: ThreadDetailResult,
): ThreadDetailResult {
  const restartedTurnId = next.messages.at(-1)?.turnId ?? null;
  if (!prev || !restartedTurnId) return next;
  const known = new Set(next.messages.map((m) => m.id));
  const lateReplies = prev.messages.filter(
    (m) => !known.has(m.id) && m.role === 'assistant' && m.turnId === restartedTurnId,
  );
  return lateReplies.length > 0 ? { ...next, messages: [...next.messages, ...lateReplies] } : next;
}

/**
 * The learner message Retry re-runs: the chat's last message, when it is theirs (no reply). Not one
 * that only told the tutor of new files: nobody waits for it, and the next message tells it.
 */
export function findUnansweredMessage(messages: readonly ThreadMessage[]): ThreadMessage | null {
  const last = messages.at(-1);
  if (last?.role !== 'user') return null;
  const isNewsOfFiles = isUnspoken(last) && last.skillId === PROJECT_SETUP_SKILL;
  return isNewsOfFiles && messages.length > 1 ? null : last;
}

/** The reply Regenerate replaces: the chat's last message, when it is the tutor's. */
export function findRegeneratableReply(messages: readonly ThreadMessage[]): ThreadMessage | null {
  const last = messages.at(-1);
  if (last?.role !== 'assistant') return null;
  return messages.some((m) => m.role === 'user') ? last : null;
}
