import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, useMemo } from 'react';
import { renderRichInline } from '../../../lib/rich-text.ts';
import { directionOfText } from '../../../lib/text-direction.ts';
import { FairuzMark } from '../../brand/fairuz-mark.tsx';
import { Button } from '../../ui/button.tsx';

/** A line with its formulas drawn. */
export function Words({ text }: { text: string }) {
  const { i18n } = useLingui();
  const html = useMemo(() => ({ __html: renderRichInline(text) }), [text, i18n.locale]);
  return <span className="mistake-words" dangerouslySetInnerHTML={html} />;
}

/** The tutor's words, with its mark in the margin. */
export function Said({
  children,
  end,
  isWorking = false,
}: {
  children: ReactNode;
  /** A button after what it says. */
  end?: ReactNode;
  isWorking?: boolean;
}) {
  return (
    <div className="mistake-said" role="status">
      <FairuzMark size={16} working={isWorking} className="text-stone-700" />
      <p dir="auto">{children}</p>
      {end}
    </div>
  );
}

/** What the learner wrote or said, in the face of their own writing. */
export function Quote({
  children,
  isWrong = false,
  label,
}: {
  children: string;
  isWrong?: boolean;
  label?: string;
}) {
  return (
    <p className="mistake-quote" dir={directionOfText(children)} data-wrong={isWrong || undefined}>
      {label ? <span className="sr-only">{label} </span> : null}
      <Words text={children} />
    </p>
  );
}

/** Why something could not be done, in place of what would have come of it. */
export function Problem({ error }: { error: unknown }) {
  const { t } = useLingui();
  return (
    <p role="alert" className="mistake-problem">
      {error instanceof Error ? error.message : t`Something went wrong. Try again.`}
    </p>
  );
}

export function WritingField({
  label,
  placeholder,
  value,
  onChange,
  isBusy,
  canSend,
  isOneLine = false,
  onFocus,
  onLeave,
  onSend,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  isBusy: boolean;
  canSend: boolean;
  /** Enter hands it in. */
  isOneLine?: boolean;
  onFocus?: () => void;
  onLeave?: () => void;
  onSend: () => void;
}) {
  const isReady = canSend && !isBusy && value.trim() !== '';
  return (
    <div className="fairuz-field mistake-field" data-one-line={isOneLine || undefined}>
      <textarea
        aria-label={label}
        dir="auto"
        rows={isOneLine ? 1 : 2}
        maxLength={isOneLine ? 300 : 2000}
        value={value}
        placeholder={placeholder}
        readOnly={isBusy}
        onFocus={onFocus}
        onBlur={onLeave}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          if (!isOneLine && !event.ctrlKey && !event.metaKey) return;
          event.preventDefault();
          if (isReady) onSend();
        }}
      />
      <Button busy={isBusy} disabled={!isReady} focusableWhenDisabled onClick={onSend}>
        <Trans comment="Button: has what the learner wrote looked at">Check</Trans>
      </Button>
    </div>
  );
}
