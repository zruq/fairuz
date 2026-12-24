import type { Reaction } from '@fairuz/contracts';
import { create } from 'zustand';

export interface ShownReaction {
  /** The reply it belongs to. */
  turnId: string;
  reaction: Reaction;
  /** When it came, by `performance.now()`. */
  at: number;
}

/**
 * What the tutor's mark is playing, by chat. An entry goes once it was played, and is kept
 * nowhere else, so a chat opened later shows the logo.
 */
export const useReactions = create<Record<string, ShownReaction>>()(() => ({}));

export function showReaction(threadId: string, turnId: string, reaction: Reaction): void {
  useReactions.setState({ [threadId]: { turnId, reaction, at: performance.now() } });
}

export function endReaction(threadId: string, turnId: string): void {
  useReactions.setState((state) => {
    if (state[threadId]?.turnId !== turnId) return state;
    const { [threadId]: _, ...others } = state;
    return others;
  }, true);
}
