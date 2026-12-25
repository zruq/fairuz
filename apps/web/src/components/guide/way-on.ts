import {
  isPartUnderWay,
  kindOfStep,
  type PartWork,
  stepIndexOf,
  type WorkPart,
} from '@fairuz/contracts';

export type WayOn<Next> =
  /** What the step is done in is not on screen; `isNew` when it is not there yet. */
  | { kind: 'open'; isNew: boolean }
  | { kind: 'check' }
  | { kind: 'next'; stepId: string }
  | { kind: 'done' }
  /** What comes after it, once it is done. */
  | { kind: 'start'; next: Next };

/** The one way on from where the learner is. Null when the step itself has it. */
export function wayOn<Next>({
  part,
  place,
  next,
  isOnScreen,
  isReplying,
  isTickedByQuiz = false,
}: {
  part: WorkPart;
  place: PartWork;
  /** What to go on with after it, if there is something. */
  next: Next | null;
  isOnScreen: boolean;
  isReplying: boolean;
  /** Handing in the quiz of its last step ticks it off, as in study plans. */
  isTickedByQuiz?: boolean;
}): WayOn<Next> | null {
  if (!isPartUnderWay(part, place)) return next && { kind: 'start', next };
  const { steps } = part;
  const at = stepIndexOf(part, place);
  const step = steps[at]!;
  const kind = kindOfStep(step);
  const { review, noteId, boardId } = place;
  if (!isOnScreen) {
    const isNew = (kind === 'note' && !noteId) || (kind === 'drawing' && !boardId);
    return { kind: 'open', isNew };
  }
  // The tutor can look at it and say nothing about whether it is right: that is an answer too.
  const isLookedAt = review !== null && !(review === 'asked' && isReplying);
  if (step.isHandedIn && !isLookedAt) return { kind: 'check' };
  // Nothing was wrong, so there is nothing to correct.
  const after = steps.find((s, i) => i > at && !(s.isToCorrect && review === 'right'));
  if (after) return { kind: 'next', stepId: after.id };
  return kind === 'quiz' && isTickedByQuiz ? null : { kind: 'done' };
}
