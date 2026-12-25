/** What the tutor wants to speak first about, once it can. `tries` it was found busy. */
export interface WaitingGreeting {
  threadId: string | null;
  tries: number;
}

export const NOT_WAITING: WaitingGreeting = { threadId: null, tries: 0 };

/** How it stands once the server has answered for a chat. `asked` is how it stood before that. */
export function afterGreeting(
  now: WaitingGreeting,
  asked: WaitingGreeting,
  threadId: string,
  isHeard: boolean,
): WaitingGreeting {
  const isWaiting = now.threadId === threadId;
  if (!isHeard) return { threadId, tries: isWaiting ? now.tries + 1 : 1 };
  // They can have gone on meanwhile, to a step that waits for a greeting of its own.
  return isWaiting && now === asked ? NOT_WAITING : now;
}
