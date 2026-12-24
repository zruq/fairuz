import { Trans } from '@lingui/react/macro';
import type { MarginNote, NormalizedBBox } from '@fairuz/contracts';
import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react';
import { useNoteLabel } from '../pdf/passage-labels.ts';
import { usePlaceBeside } from '../pdf/use-place-beside.ts';
import { RichMarkdown } from '../rich-markdown.tsx';
import { Button } from '../ui/button.tsx';
import { ChatIcon, TrashIcon } from '../ui/icons.tsx';

/** What the tutor says about a passage, and what the learner said. */
export function MarginNoteText({ note: { text, said } }: { note: MarginNote }) {
  return (
    <>
      <NoteWords>{text}</NoteWords>
      <LearnersWords>{said}</LearnersWords>
    </>
  );
}

export function NoteWords({ children }: { children: string }) {
  return (
    <div dir="auto" className="text-sm leading-relaxed text-stone-900">
      <RichMarkdown content={children} className="fairuz-prose-inherit" />
    </div>
  );
}

/** What the learner said there, if anything. */
export function LearnersWords({ children }: { children: string }) {
  if (!children) return null;
  return (
    <div className="mt-2 border-t border-stone-200 pt-2 text-sm leading-relaxed text-stone-600">
      <p className="text-2xs font-medium">
        <Trans comment="Over the learner’s own words in a note in the margin">You said</Trans>
      </p>
      <div dir="auto">
        <RichMarkdown content={children} className="fairuz-prose-inherit" />
      </div>
    </div>
  );
}

/** Beside a passage that the tutor left a note at, in place of what can be done with a passage. */
export function MarginNoteCard({
  children,
  bbox,
  lastLine,
  viewport,
  busy,
  onAsk,
  onRemove,
  isDrawn = false,
  pluginId = null,
}: {
  /** What it says. */
  children: ReactNode;
  /** With buttons of its own maybe, which these are not among. */
  isDrawn?: boolean;
  /** Of an item of this plugin. */
  pluginId?: string | null;
  bbox: NormalizedBBox;
  lastLine: NormalizedBBox | undefined;
  viewport: RefObject<HTMLElement | null>;
  busy: boolean;
  onAsk: () => void;
  onRemove: () => void;
}) {
  const noteLabel = useNoteLabel();
  const { ref, style } = usePlaceBeside(bbox, lastLine, viewport);
  // A button in it can go with what it did. The keyboard then has what is left of the card.
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    if (hadFocus.current && document.activeElement === document.body) {
      ref.current?.focus({ preventScroll: true });
    }
  });
  return (
    <div
      ref={ref}
      role="group"
      tabIndex={-1}
      onFocusCapture={() => {
        hadFocus.current = true;
      }}
      onBlurCapture={({ currentTarget, relatedTarget }) => {
        hadFocus.current = currentTarget.contains(relatedTarget);
      }}
      aria-label={noteLabel({ marginNote: { text: '', said: '', pluginId } })}
      style={{ ...style, width: 'min(24rem, calc(100% - 1rem))' }}
      className="fairuz-sheet absolute z-20 max-h-80 overflow-y-auto px-4 pt-3 pb-1.5 outline-none"
    >
      {children}
      <div
        className={`flex gap-0.5 ${isDrawn ? '-mx-4 mt-3 border-t border-stone-200 px-2 pt-1' : '-mx-2 mt-1'}`}
      >
        <Button
          variant="ghost"
          icon={<ChatIcon size={14} />}
          aria-disabled={busy || undefined}
          onClick={onAsk}
        >
          <Trans context="ask the tutor">Ask</Trans>
        </Button>
        <Button
          variant="ghost"
          icon={<TrashIcon size={14} />}
          aria-disabled={busy || undefined}
          onClick={onRemove}
        >
          <Trans>Remove</Trans>
        </Button>
      </div>
    </div>
  );
}
