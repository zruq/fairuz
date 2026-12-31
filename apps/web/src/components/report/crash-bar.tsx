import { Trans } from '@lingui/react/macro';
import { dismissCrash, openReport, useCrash } from '../../state/report.ts';
import { Button } from '../ui/button.tsx';
import { WarningIcon } from '../ui/icons.tsx';
import { Message } from '../ui/message.tsx';

/** After Fairuz or its window ended by itself: once, and it sends nothing. */
export function CrashBar() {
  const crash = useCrash((s) => s.crash);
  return (
    <div role="status" className="fairuz-message-place fixed bottom-5 z-30">
      {crash ? (
        <Message
          sign={<WarningIcon size={16} />}
          action={
            <Button
              onClick={() => {
                dismissCrash();
                void openReport('problem', { afterFailure: true });
              }}
            >
              <Trans comment="Button: tells the maker of Fairuz that it closed by itself">
                Report it
              </Trans>
            </Button>
          }
          onDismiss={dismissCrash}
        >
          {crash === 'app' ? (
            <Trans>Fairuz closed unexpectedly last time.</Trans>
          ) : (
            <Trans>Fairuz stopped unexpectedly and started again.</Trans>
          )}
        </Message>
      ) : null}
    </div>
  );
}
