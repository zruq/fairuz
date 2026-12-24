import { type RefObject, useEffect } from 'react';
import { create } from 'zustand';
import { showMatches } from '../lib/text-matches.ts';

/** How long a note may take to appear before its match is given up on. */
const WAIT_MS = 5_000;

/** The place in a chat or note a search result was opened for. */
export interface TextMatch {
  kind: 'chat' | 'note';
  id: string;
  /** Chats: the message it is in. */
  messageId: string | null;
  query: string;
}

interface ShownMatchState {
  waiting: TextMatch | null;
  show: (match: TextMatch) => void;
  done: (match: TextMatch) => void;
}

export const useShownMatch = create<ShownMatchState>()((set) => ({
  waiting: null,
  show: (match) => set({ waiting: { ...match } }),
  done: (match) => set((state) => (state.waiting === match ? { waiting: null } : state)),
}));

/**
 * Brings the match a chat or note was opened for into view, as soon as its text is on screen.
 * `makeWay` stops what else keeps the scroll position, or shows matches of its own, and `onShown` is
 * told once it is in view.
 */
export function useShowMatch(
  item: { kind: TextMatch['kind']; id: string | undefined },
  rootRef: RefObject<HTMLElement | null>,
  makeWay?: () => void,
  onShown?: () => void,
) {
  const { kind, id } = item;
  const match = useShownMatch((s) =>
    s.waiting?.kind === kind && s.waiting.id === id ? s.waiting : null,
  );
  const done = useShownMatch((s) => s.done);

  useEffect(() => {
    const root = rootRef.current;
    if (!match || !root) return;
    const show = () => {
      if (match.kind === 'note') {
        const text = root.querySelector('.ProseMirror');
        if (!text || !showMatches(text, match.query)) return false;
        makeWay?.();
        return true;
      }
      const message = root.querySelector(
        `[data-message-id="${CSS.escape(match.messageId ?? '')}"]`,
      );
      if (!message) return false;
      makeWay?.();
      // The match may be in a formula, which is not looked through.
      if (!showMatches(message, match.query)) message.scrollIntoView({ block: 'start' });
      onShown?.();
      return true;
    };
    if (show()) {
      done(match);
      return;
    }
    const observer = new MutationObserver(() => {
      if (show()) done(match);
    });
    observer.observe(root, { childList: true, subtree: true });
    const timer = window.setTimeout(() => done(match), WAIT_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [match, rootRef, makeWay, onShown, done]);
}
