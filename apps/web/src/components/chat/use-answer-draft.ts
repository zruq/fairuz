import { type AnswerRef, type LearnerQuestion, type ThreadMessage } from '@fairuz/contracts';
import { useMemo, useState } from 'react';
import {
  type AnswerDraft,
  answersToDrafts,
  draftToAnswer,
  EMPTY_DRAFT,
  inlineQuestion,
  isAskingDay,
  typeAnswer,
} from '../../lib/question-answers.ts';
import { getQuestionDraft, setQuestionDraft } from '../../state/question-drafts.ts';

export interface AnswerInProgress {
  question: LearnerQuestion;
  draft: AnswerDraft;
  /** Something is ticked, which goes out with the next message. */
  hasPicked: boolean;
  /** It was answered with something that has a day, and that is what is asked now. */
  asksDay: boolean;
  /** Part of it is on screen as picked, and goes out with the words in the message box. */
  hasPart: boolean;
  change: (draft: AnswerDraft) => void;
  /** The answer with this picked. */
  with: (draft: AnswerDraft) => AnswerRef;
  /** The answer with what is picked and what the learner wrote themselves. */
  withWords: (words: string) => AnswerRef;
}

/**
 * What the learner picked for a question that is asked alone. It is kept outside the
 * question, because what is ticked goes out with the words in the message box. Null when the reply
 * asks nothing, or something that takes a card.
 */
export function useAnswerDraft(reply: ThreadMessage | null | undefined): AnswerInProgress | null {
  const [changed, setChanged] = useState<{ replyId: string; draft: AnswerDraft } | null>(null);
  const question = reply ? inlineQuestion(reply.steps) : null;
  const replyId = reply?.id;
  const kept = useMemo(() => (replyId ? getQuestionDraft(replyId) : null), [replyId]);
  if (!reply || !question) return null;
  const draft =
    changed?.replyId === reply.id
      ? changed.draft
      : (answersToDrafts([question], kept)[0] ?? EMPTY_DRAFT);
  const answer = (given: AnswerDraft): AnswerRef => ({
    messageId: reply.id,
    answers: [draftToAnswer(question, given)],
  });
  const hasPicked = question.multiple && draft.picked.length > 0;
  const asksDay = isAskingDay(question, draft);
  return {
    question,
    draft,
    hasPicked,
    asksDay,
    hasPart: hasPicked || asksDay || draft.day !== null,
    change: (next) => {
      setChanged({ replyId: reply.id, draft: next });
      setQuestionDraft(reply.threadId, reply.id, [draftToAnswer(question, next)]);
    },
    with: answer,
    // As words that stand beside what is picked, so that a day stays.
    withWords: (words) =>
      answer(words ? typeAnswer({ ...draft, typed: words }, words, question) : draft),
  };
}
