import type { Artifact, Thread, ThreadMessage } from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { messageAsSeen } from '../tools/chat-tools.ts';

export const CHAT_MAX_CHARS = 16_000;
/** So that a text pasted into the chat does not push out what was said about it. */
export const MESSAGE_MAX_CHARS = 4_000;

/** The messages of a chat, after those of the chat it is a side chat of, up to where it left it. */
function withParents(db: FairuzDatabase, thread: Thread): ThreadMessage[] {
  const messages = db.listMessages(thread.id);
  const parent = thread.parentThreadId ? db.getThread(thread.parentThreadId) : null;
  if (!parent || parent.projectId !== thread.projectId) return messages;
  const before = withParents(db, parent);
  const left = before.findIndex(({ id }) => id === thread.parentMessageId);
  return [...before.slice(0, left + 1), ...messages];
}

/**
 * What the learner and the tutor said until the tutor made this quiz, the last of it when it is
 * long. As they saw it: without the recipes and pointers that go to the tutor.
 */
export function saidBeforeQuiz(db: FairuzDatabase, quiz: Artifact, thread: Thread): string {
  const messages = withParents(db, thread);
  const made = messages.findLastIndex(({ artifactIds }) => artifactIds.includes(quiz.id));
  const said: string[] = [];
  let left = CHAT_MAX_CHARS;
  for (const message of messages.slice(0, made + 1).reverse()) {
    const { text, passages } = messageAsSeen(db, quiz.projectId, message);
    const words = [
      text.length > MESSAGE_MAX_CHARS ? `${text.slice(0, MESSAGE_MAX_CHARS)}…` : text,
      ...passages.map((passage) => `(With this passage: “${passage.text}”)`),
    ]
      .filter(Boolean)
      .join('\n');
    if (!words) continue;
    left -= words.length;
    if (left < 0) break;
    said.unshift(`${message.role === 'user' ? 'Learner' : 'Tutor'}: ${words}`);
  }
  // A cut can leave half of a character, which a service may refuse.
  return said.join('\n\n').toWellFormed();
}
