import { Trans } from '@lingui/react/macro';
import { type ThreadError, threadErrorText } from '../../lib/server-messages.ts';
import { useNow } from '../../lib/use-now.ts';
import { canReport, openReport } from '../../state/report.ts';
import { Button } from '../ui/button.tsx';
import { RetryIcon } from '../ui/icons.tsx';

/** In place of a reply that failed: why, what can be done, and a way to report it. */
export function TurnFailure({
  error,
  canRetry,
  onRetry,
  onDismiss,
}: {
  error: ThreadError;
  canRetry: boolean;
  /** Left out when there is no message to send again. */
  onRetry: (() => void) | undefined;
  onDismiss: () => void;
}) {
  const { detail, isFault } = error;
  const text = threadErrorText(error, useNow());
  const showsReport = isFault && canReport();
  return (
    <div className="fairuz-on-red rounded-sheet bg-red-50 p-1 ps-3 text-xs text-red-800">
      <div className="flex items-start justify-between gap-2">
        <p dir="auto" className="min-w-0 py-1.5 break-words">
          {text}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {onRetry ? (
            <Button icon={<RetryIcon size={12} />} disabled={!canRetry} onClick={onRetry}>
              <Trans>Retry</Trans>
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onDismiss}>
            <Trans>Dismiss</Trans>
          </Button>
        </div>
      </div>
      {detail || showsReport ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 pe-2 pb-1.5">
          {detail ? (
            <details className="min-w-0 open:w-full">
              <summary className="w-fit cursor-pointer select-none">
                <Trans>Technical details</Trans>
              </summary>
              <pre
                dir="ltr"
                className="mt-1 text-start font-mono text-2xs break-words whitespace-pre-wrap"
              >
                {detail}
              </pre>
            </details>
          ) : null}
          {showsReport ? (
            <button
              type="button"
              onClick={() =>
                void openReport('problem', {
                  afterFailure: true,
                  ...(detail ? { said: detail } : {}),
                })
              }
              className="cursor-pointer rounded underline underline-offset-2"
            >
              <Trans>Report a problem</Trans>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
