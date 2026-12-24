/** What the tutor is told when something the learner finished comes to it by itself. */

/**
 * For a finished quiz whose result decides what comes next. Without this the tutor goes over
 * every mistake, adds exercises to them, and forgets what it wanted to know.
 */
export const quizNextStepPointer = (nextStep?: string): string =>
  `[You made this quiz to decide what comes next${nextStep ? `: ${JSON.stringify(nextStep)}` : ', which this chat says'}. When they or Fairuz tell you that they finished it, or they ask to go on: read the answers, say in a sentence or two what they show, and take that next step in this same reply. Before it, set right at most the two mistakes it rests on, the ones they were sure about first; name the others and when you will come back to them. No list of every mistake, no exercises on them and no further questions, unless the answers leave open what should come next. Judge a written answer that has no grade yet yourself.]`;

/**
 * In place of words of the learner's, when a result goes to the tutor by itself. What it is
 * the result of, and what it was for, stands before it.
 */
export const RESULT_CAME_IN =
  '[The learner has written nothing: Fairuz tells you that they have just finished this, because what comes next depends on it. Take the next step you planned for it now, in this same reply, as if they had asked you to go on. When this chat does not say what that was, look it up in what they finished. Do not thank them for telling you: they did not.]';

/**
 * The same for what they worked on in this chat. The tutor closes it by
 * the recipe it works by.
 */
export const partTickedOff = (called: string): string =>
  `[The learner has written nothing: Fairuz tells you that they have just ticked this ${called} off. Close it now, as your recipe says for when they are done.]`;

/** The same turn once it is history. */
export const RESULT_HAD_COME_IN =
  '[The learner had written nothing here: Fairuz told you that they had finished this.]';

/**
 * For quizzes that were finished while nobody wrote in the chat they were made in. What the
 * learner writes now comes first: they did not ask about the quiz.
 */
export const finishedQuizzesPointer = (quizzes: readonly string[]): string =>
  `[Since their last message here they finished ${quizzes.join(' and ')}. Unless all of it was right, read their answers with get_quiz_results before you reply, and flag what they misunderstood or keep getting wrong with log_mistake; leave single slips. Then answer what they write now. Bring the quiz up yourself in one sentence at most, and only when it matters for that or shows something important.]`;
