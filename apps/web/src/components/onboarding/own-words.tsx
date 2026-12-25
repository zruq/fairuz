import { useLingui } from '@lingui/react/macro';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { Button } from '../ui/button.tsx';
import { ArrowUpIcon } from '../ui/icons.tsx';

/**
 * An answer in the learner's own words: the last bubble of those they can pick, as large as what is
 * in it, and the message itself once it is sent. Its button is there once there is something to send.
 */
export function OwnWords({
  words,
  placeholder,
  canSend,
  isMain,
  takesFocus,
  bubbleRef,
  onWords,
  onSend,
  children,
}: {
  words: string;
  placeholder: string;
  canSend: boolean;
  /** Nothing else answers it, or only a way out: there is room for a sentence. */
  isMain: boolean;
  takesFocus: boolean;
  bubbleRef: RefObject<HTMLDivElement | null>;
  onWords: (words: string) => void;
  onSend: () => void;
  /** What can be picked instead, when writing comes first. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (takesFocus) field.current?.focus({ preventScroll: true });
  }, [takesFocus]);
  // On one line the bubble is a pill, and its button a circle. On more it is a box with corners.
  const [isTall, setIsTall] = useState(isMain);
  useEffect(() => {
    const box = field.current;
    if (!box) return;
    const line = parseFloat(getComputedStyle(box).lineHeight);
    const observer = new ResizeObserver(() => setIsTall(box.clientHeight > 2 * line));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="own-words">
      <div
        ref={bubbleRef}
        className="own-bubble"
        data-main={isMain || undefined}
        data-tall={isTall || undefined}
        // Beside the words is in the bubble too.
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          field.current?.focus();
        }}
      >
        {/* Never narrower than what it says when it is empty. */}
        <span aria-hidden className="own-least">
          {placeholder}
        </span>
        <textarea
          ref={field}
          rows={1}
          // Empty, it follows the interface, so the placeholder starts on the right side.
          dir={words ? 'auto' : undefined}
          aria-label={t`Message`}
          placeholder={placeholder}
          value={words}
          maxLength={4000}
          onChange={(e) => onWords(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.key !== 'Enter' || e.shiftKey) return;
            e.preventDefault();
            if (canSend) onSend();
          }}
        />
        {canSend ? (
          <Button
            variant="primary"
            icon={<ArrowUpIcon size={14} />}
            aria-label={t({ message: 'Send', context: 'answers to the tutor’s questions' })}
            onClick={onSend}
          />
        ) : null}
      </div>
      {children}
    </div>
  );
}
