import { Trans } from '@lingui/react/macro';
import { dismissCrash, openReport, useCrash } from '../../state/report.ts';
import { Button } from '../ui/button.tsx';

/** After Fairuz or its window ended by itself: once, and it sends nothing. */
export function CrashBar() {
  const crash = useCrash((s) => s.crash);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-4"
    >
      {crash ? (
        <div className="fairuz-message pointer-events-auto gap-0.5">
          <p className="me-2 py-1">
            {crash === 'app' ? (
              <Trans>Fairuz closed unexpectedly last time.</Trans>
            ) : (
              <Trans>Fairuz stopped unexpectedly and started again.</Trans>
            )}
          </p>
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
          <Button variant="ghost" onClick={dismissCrash}>
            <Trans>Dismiss</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
