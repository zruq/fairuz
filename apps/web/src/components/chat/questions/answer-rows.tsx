import { useLingui } from '@lingui/react/macro';
import { type ReactNode, useId, useState } from 'react';
import { PenIcon } from '../../ui/icons.tsx';

type Mark = 'one' | 'several' | 'more';

/** What stands before an answer: a round dot to pick one, or a box to tick. */
function RowMark({ mark, on }: { mark: Mark; on: boolean }) {
  if (mark === 'more') return <PenIcon size={14} className="mx-px mt-0.75" />;
  return (
    <span
      aria-hidden
      data-checked={on || undefined}
      className={`${mark === 'one' ? 'fairuz-radio' : 'fairuz-checkbox'} pointer-events-none mt-0.5`}
    />
  );
}

export const ANSWER_ROWS = '[data-row]:not(:disabled)';

export function AnswerRow({
  mark,
  on,
  disabled,
  tabStop = true,
  onPick,
  children,
}: {
  mark: Mark;
  on: boolean;
  disabled: boolean;
  /** Tab stops here; the arrow keys reach the other answers. */
  tabStop?: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-row
      tabIndex={tabStop ? 0 : -1}
      role={mark === 'one' ? 'radio' : mark === 'several' ? 'checkbox' : undefined}
      aria-checked={mark === 'more' ? undefined : on}
      disabled={disabled}
      onClick={onPick}
      className={`fairuz-row items-start gap-2.5 px-2 py-2 ${mark === 'more' ? 'text-quiet' : ''}`}
    >
      <RowMark mark={mark} on={on} />
      <span dir="auto" className="min-w-0 flex-1 [text-align:-webkit-match-parent]">
        {children}
      </span>
    </button>
  );
}

/**
 * The last row, for an answer that is not among those offered. It turns into a field where it
 * stands, set like the learner's other writing.
 */
export function OwnWords({
  mark,
  typed,
  disabled,
  alone,
  onType,
  onEnter,
}: {
  mark: Mark;
  typed: string;
  disabled: boolean;
  /** Nothing else is offered, so the field is open from the start. */
  alone: boolean;
  onType: (typed: string) => void;
  onEnter: () => void;
}) {
  const { t } = useLingui();
  const id = useId();
  const [open, setOpen] = useState(alone || typed !== '');
  const label = t({
    message: 'In my own words',
    comment: 'Last of the answers to a question from the tutor: type another answer',
  });
  if (!open) {
    return (
      <AnswerRow
        mark={mark}
        on={false}
        disabled={disabled}
        onPick={() => {
          setOpen(true);
          requestAnimationFrame(() => document.getElementById(id)?.focus());
        }}
      >
        {label}
      </AnswerRow>
    );
  }
  return (
    <div className={`flex items-start gap-2.5 ${alone ? '' : 'px-2 py-1'}`}>
      {alone ? null : (
        <span className="mt-1.5 flex shrink-0">
          <RowMark mark={mark} on={typed.trim() !== ''} />
        </span>
      )}
      <textarea
        id={id}
        rows={1}
        // Empty, it follows the interface, so the placeholder starts on the right side.
        dir={typed ? 'auto' : undefined}
        value={typed}
        maxLength={2000}
        disabled={disabled}
        aria-label={label}
        placeholder={alone ? t`Type your answer` : label}
        onChange={(e) => onType(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (typed.trim()) onEnter();
          } else if (e.key === 'Escape' && !alone && !typed) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className="fairuz-field fairuz-answer-text field-sizing-content max-h-40 min-w-0 flex-1 resize-none placeholder:font-sans placeholder:text-sm"
      />
    </div>
  );
}
