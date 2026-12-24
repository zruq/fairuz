import type { Making, PluginItem } from '@fairuz/contracts';
import { quoteUntrustedTitle } from '../providers/untrusted-title.ts';

/**
 * What the tutor is told while it makes something with the learner over several replies. It
 * takes several turns and can take days: questions, sometimes a quiz, then the thing itself. The recipe
 * came with the first of them, so each later turn says again what is next and how far the quiz is,
 * instead of counting on the model to remember or on the learner to use a button.
 */

/** A quiz that was made on the way, as the server has it. */
export interface QuizOnTheWay {
  /** Its name and ids, ready for a prompt. */
  quiz: string;
  /** Null when it is not submitted yet. */
  finishedRunId: string | null;
  started: boolean;
}

/** `redoes` when one from an earlier try is there. */
export function makingPointer(
  { called, meanwhile, quizIsIn }: Making,
  onTheWay: QuizOnTheWay | null,
  redoes = false,
): string {
  const making = `You are still making this learner’s ${called} in this chat; ${redoes ? 'the one that is saved is from an earlier try' : 'nothing is saved yet'}. There is no hurry, and they may talk about other things meanwhile: if this message is about something else, just answer it.`;
  if (!onTheWay) return `[${making} ${meanwhile}]`;
  const { quiz, finishedRunId, started } = onTheWay;
  if (finishedRunId === null) {
    return `[${making} They have the starting quiz ${quiz} and have ${started ? 'started but not submitted it' : 'not started it'}. Do not make another one, ask its questions here or remind them of it. If they say they are done, tell them to submit it first. If they would rather have the ${called} without it, make it.]`;
  }
  return withDecision(
    `[${making} They have now finished the starting quiz ${quiz}: if they say so or ask to go on, read it with get_quiz_results (runId=${finishedRunId}) and make the ${called} in this reply.]`,
    quizIsIn,
  );
}

/** Only the tutor knows which of them a new quiz is for. */
export const severalPointer = (all: readonly Making[]): string =>
  `[When you make a starting quiz now, say in its skillId what it is for: ${all.map(({ called, skillId }) => `${skillId} for the ${called}`).join(', ')}.]`;

/** The learner finished the quiz after it was made without that. */
export const lateQuizPointer = (
  { called, quizIsIn }: Making,
  { quiz, finishedRunId }: QuizOnTheWay,
): string =>
  withDecision(
    `[They have now finished the starting quiz ${quiz}, after you made the ${called} without it. If they say so or want the ${called} changed, read it with get_quiz_results (runId=${finishedRunId}).]`,
    quizIsIn,
  );

/** With how a finished quiz decides what is made, where that is said. */
export const withDecision = (pointer: string, quizIsIn: string): string =>
  quizIsIn ? `${pointer}\n[${quizIsIn}]` : pointer;

/** What it is made with needs the recipe first: some models go by the names of tools alone. */
export const needsRecipe = ({ called, skillId }: Making, getRecipe: string): string =>
  `Nothing was saved: this chat does not have the recipe for a ${called} yet. Call ${getRecipe} with skillId ${skillId} and go by it. What the learner has told you already still counts, so do not ask it again.`;

/** Guessing the answers it just asked for would make the questions pointless. */
export const waitsForAnswers = ({ called }: Making): string =>
  `You asked the learner questions in this reply. Write what stands above them if you have not, and end your turn: make the ${called} once they have answered.`;

type Left = Pick<PluginItem, 'id' | 'title' | 'learnerUpdatedAt'>;
const names = (items: readonly Left[]): string =>
  items
    .map(
      ({ id, title, learnerUpdatedAt }) =>
        `${quoteUntrustedTitle(title)} (itemId=${id}${learnerUpdatedAt ? ', which they have changed themselves since: read it first, and keep what they changed' : ''})`,
    )
    .join(', ');

/** What an earlier try of a reply made is there, though the reply is gone. */
export const earlierTryPointer = (left: readonly Left[]): string =>
  `[In a reply that is no longer in this chat, such as an earlier try of this one, you made ${names(left)}. That is still there. If they want the same thing now, make it again under that itemId and keep what still fits: a second one would leave both.]`;

/** The same, where the tutor makes another one all the same. */
export const anotherOne = (left: readonly Left[]): string =>
  `Nothing was saved: a reply that is no longer in this chat already made ${names(left)}. Pass that itemId to make it again. If they want another one beside it, send this once more as it is.`;
