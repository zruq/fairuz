import { currentChatKey, type ForChat, workbenchStore } from './workbench-store.ts';

/**
 * Puts something in the message box of the chat that is open, for the learner to write about. The one
 * way in from all that is not a chat: it never sends anything, and what they have written there stays.
 */
export function toChat(what: ForChat): void {
  const chats = workbenchStore.getState();
  chats.putInBox(currentChatKey(chats), what);
}
