/** Two presses this close together are one double click. */
const DOUBLE_MS = 500;

let pressedAt = Number.NEGATIVE_INFINITY;

/**
 * Whether a press comes right after one that took the learner on, in something read together or an
 * offer. The button of that press can be another one by then: Skip where Next was, Start where Done
 * was, the one of a study plan item, or Remember for a line they have not read.
 */
export const isSecondPress = (now = performance.now()): boolean => now - pressedAt < DOUBLE_MS;

/** A press took the learner on. */
export function notePress(now = performance.now()): void {
  pressedAt = now;
}
