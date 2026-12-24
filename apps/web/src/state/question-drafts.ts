import { type AnswerRef, hasAnswer } from '@fairuz/contracts';
import { z } from 'zod';

type Answers = AnswerRef['answers'];

const KEY = 'fairuz.question-drafts';
/** Cards left behind when a chat went on without them are forgotten after this many. */
const MAX_KEPT = 30;

const DraftSchema = z.object({
  replyId: z.string(),
  threadId: z.string(),
  answers: z.array(z.array(z.string())),
});
type Draft = z.infer<typeof DraftSchema>;

/** Answers picked in a question card and not sent yet: kept for a reload, or another chat first. */
function read(): Draft[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as unknown;
    return z.array(DraftSchema).catch([]).parse(stored);
  } catch {
    return [];
  }
}

function write(drafts: readonly Draft[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(drafts.slice(-MAX_KEPT)));
  } catch {
    // Without storage they last as long as the card is on screen.
  }
}

export function getQuestionDraft(replyId: string): Answers | null {
  return read().find((d) => d.replyId === replyId)?.answers ?? null;
}

export function setQuestionDraft(threadId: string, replyId: string, answers: Answers): void {
  const others = read().filter((d) => d.replyId !== replyId);
  write(hasAnswer(answers) ? [...others, { replyId, threadId, answers }] : others);
}

export function clearQuestionDraft(replyId: string): void {
  write(read().filter((d) => d.replyId !== replyId));
}

export function clearChatQuestionDrafts(threadId: string): void {
  write(read().filter((d) => d.threadId !== threadId));
}
