import { useThreadDetailData } from '../../../state/use-workbench-data.ts';
import { useChatPlacement, useTabActions } from '../../../state/use-workbench-tabs.ts';
import { DRAFT_CHAT_ID } from '../../../state/workbench-tabs.ts';
import { newChatKey } from '../../../state/workbench-store.ts';

/**
 * Where the questions of a quiz are asked about: in a chat of their own, so that the one
 * beside the quiz, often the one that made it, stays about what it was. While that chat is open,
 * the next question goes there too.
 */
export function useAskChat(projectId: string, artifactId: string) {
  const { chat, chatKey } = useChatPlacement();
  const { newChat } = useTabActions();
  const isNew = chat.id === DRAFT_CHAT_ID;
  const { messages } = useThreadDetailData(isNew ? undefined : chat.id);
  const isHere =
    isNew || messages.some((m) => m.quizRef?.artifactId === artifactId && m.quizRef.itemId);

  /** Shows the chat and returns the key of its message box. */
  return function showAskChat(): string {
    if (isHere) return chatKey;
    newChat();
    return newChatKey(projectId);
  };
}
