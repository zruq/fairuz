import { z } from 'zod';
import { createDrafts } from './drafts.ts';

/**
 * The sent message that is being changed in each chat, and how it reads by now. A chat moves
 * between its tab and the side of a page, and gives way to another one, without closing it.
 */
export const useMessageEdits = createDrafts(
  'fairuz.message-edits',
  z.object({ messageId: z.string(), text: z.string().optional() }),
);

export const startMessageEdit = (threadId: string, messageId: string): void =>
  useMessageEdits.setState({ [threadId]: { messageId } });

export const keepMessageEdit = (threadId: string, messageId: string, text: string): void =>
  useMessageEdits.setState({ [threadId]: { messageId, text } });

export function endMessageEdit(threadId: string): void {
  const { [threadId]: _ended, ...others } = useMessageEdits.getState();
  useMessageEdits.setState(others, true);
}
