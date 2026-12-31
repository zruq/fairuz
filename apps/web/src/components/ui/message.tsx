import { useLingui } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { CloseIcon } from './icons.tsx';

/**
 * A message that comes and goes by itself. It lies in a `fairuz-message-place`, which stays there with
 * `role="status"`, so that a screen reader says what comes into it.
 */
export function Message({
  sign,
  isDone = false,
  children,
  detail,
  outcome,
  action,
  onDismiss,
}: {
  /** What it is about, on the ink at its start: an icon of 16 px, or the thing itself. */
  sign: ReactNode;
  /** Something they asked for has worked, and that is all there is to say. */
  isDone?: boolean;
  /** The words, in a line or two. */
  children: ReactNode;
  /** What to say of it, when the words only name it. */
  detail?: ReactNode;
  /** What came of it elsewhere, on a line of its own. */
  outcome?: ReactNode;
  /** The one button for what to do about it. */
  action?: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div className="fairuz-message" data-done={isDone || undefined}>
      <span aria-hidden className="fairuz-message-sign">
        {sign}
      </span>
      <div className="fairuz-message-words">
        <p>{children}</p>
        {detail ? <p>{detail}</p> : null}
      </div>
      {outcome ? <div className="fairuz-message-outcome">{outcome}</div> : null}
      {action ? <div className="fairuz-message-action">{action}</div> : null}
      {onDismiss ? <Dismiss onClick={onDismiss} /> : null}
    </div>
  );
}

/** One that is a button itself: a way to somewhere, for as long as it may be wanted. */
export function MessageButton({
  sign,
  children,
  onClick,
  onDismiss,
}: {
  sign: ReactNode;
  children: ReactNode;
  onClick: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="fairuz-message">
      <button type="button" className="fairuz-message-go" onClick={onClick}>
        <span aria-hidden className="fairuz-message-sign">
          {sign}
        </span>
        <span className="fairuz-message-words">{children}</span>
      </button>
      <Dismiss onClick={onDismiss} />
    </div>
  );
}

function Dismiss({ onClick }: { onClick: () => void }) {
  const { t } = useLingui();
  return (
    <Button
      variant="ghost"
      icon={<CloseIcon size={12} />}
      aria-label={t`Dismiss`}
      className="fairuz-message-dismiss"
      onClick={onClick}
    />
  );
}
