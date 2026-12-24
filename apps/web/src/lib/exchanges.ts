import type { ThreadMessage } from '@fairuz/contracts';

/** What the learner said, with all that the tutor answered to it. */
export interface Exchange {
  /** Of the message it begins with. */
  id: string;
  messages: ThreadMessage[];
}

/** A chat in the parts it is read in: one for each message of the learner's. */
export function toExchanges(messages: readonly ThreadMessage[]): Exchange[] {
  const exchanges: Exchange[] = [];
  for (const message of messages) {
    const last = exchanges.at(-1);
    if (last && message.role !== 'user') last.messages.push(message);
    else exchanges.push({ id: message.id, messages: [message] });
  }
  return exchanges;
}
