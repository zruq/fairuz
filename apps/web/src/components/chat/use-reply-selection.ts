import { type RefObject, useEffect, useState } from 'react';
import { selectedRange, wordsIn } from '../../lib/copy-formulas.ts';
import { clampQuote, fragmentToQuoteText } from '../../lib/side-chat.ts';
import { placeInReply } from '../../lib/text-matches.ts';

export interface ReplySelection {
  /** The tutor reply the selection sits in. */
  messageId: string;
  /** The words as Markdown, all of them. */
  markdown: string;
  /** As they read, for the clipboard. */
  text: string;
  /** Which place with these words it is, when they come earlier too. */
  place?: string;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const GAP = 6;
/** From the edges of the chat. */
export const MARGIN = 8;

/**
 * Where a bar goes for a selection made of `lines`, inside `bounds`: under its last line in view,
 * or over the first when there is no room below. Null when none of it is in view.
 */
export function placeSelectionBar(
  lines: readonly Box[],
  bounds: Box,
  bar: { width: number; height: number },
): { left: number; top: number } | null {
  const seen = lines.filter(
    (line) => line.bottom > bounds.top && line.top < bounds.bottom && line.right - line.left > 1,
  );
  const first = seen[0];
  const last = seen.at(-1);
  if (!first || !last) return null;
  const middle = (last.left + last.right) / 2 - bar.width / 2;
  const below = last.bottom + GAP;
  const hasRoom = below + bar.height <= bounds.bottom - GAP;
  return {
    left: Math.max(bounds.left + MARGIN, Math.min(middle, bounds.right - bar.width - MARGIN)),
    top: Math.max(bounds.top + GAP, hasRoom ? below : first.top - GAP - bar.height),
  };
}

/** The `[data-reply-id]` element `node` sits in, inside `root`. */
function replyElementOf(node: Node | null, root: HTMLElement): HTMLElement | null {
  const el = node instanceof Element ? node : (node?.parentElement ?? null);
  const reply = el?.closest<HTMLElement>('[data-reply-id]') ?? null;
  return reply && root.contains(reply) ? reply : null;
}

/**
 * Tracks a text selection inside one tutor reply within `rootRef`, for what can be done with it.
 * A selection spanning two messages, or outside replies, yields null.
 */
export function useReplySelection(
  rootRef: RefObject<HTMLElement | null>,
  enabled: boolean,
): [ReplySelection | null, () => void] {
  const [selection, setSelection] = useState<ReplySelection | null>(null);

  useEffect(() => {
    if (!enabled) {
      setSelection(null);
      return;
    }
    let frame = 0;
    // Wait for the mouse to let go, so the bar does not chase a selection being dragged.
    let dragging = false;
    const read = () => {
      if (dragging) return;
      const root = rootRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelection(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const startReply = replyElementOf(range.startContainer, root);
      const endReply = replyElementOf(range.endContainer, root);
      const messageId = startReply?.dataset.replyId;
      if (!startReply || startReply !== endReply || !messageId) {
        setSelection(null);
        return;
      }
      const selected = selectedRange(range);
      const words = wordsIn(selected);
      const markdown = fragmentToQuoteText(words);
      setSelection(
        markdown
          ? {
              messageId,
              markdown,
              text: fragmentToQuoteText(words, { plain: true }),
              place: placeInReply(startReply, clampQuote(markdown), selected),
            }
          : null,
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    document.addEventListener('selectionchange', schedule);
    // The selection's place on screen moves with the timeline.
    const root = rootRef.current;
    root?.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !(e.target instanceof Node) || !root?.contains(e.target)) return;
      dragging = true;
      setSelection(null);
    };
    const onPointerUp = () => {
      if (!dragging) return;
      dragging = false;
      schedule();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerUp);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerUp);
      cancelAnimationFrame(frame);
      document.removeEventListener('selectionchange', schedule);
      root?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [rootRef, enabled]);

  const clear = () => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };
  return [selection, clear];
}
