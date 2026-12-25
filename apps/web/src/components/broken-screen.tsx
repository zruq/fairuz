import { Trans } from '@lingui/react/macro';
import type { ErrorComponentProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { restartBrokenWindow } from '../plugins/added/restart.ts';
import { areAddedRunning } from '../plugins/plugins.ts';
import { BareWindow } from './boot-screen.tsx';
import { ReportButton } from './report/report-button.tsx';
import { Button } from './ui/button.tsx';

/**
 * Instead of the whole window, when something in it threw and nothing around that caught it. Both
 * ways on begin from the start, as nobody knows what is left of what was running.
 */
export function BrokenScreen() {
  return (
    <BareWindow>
      <Broken onRetry={() => window.location.reload()}>
        {/* The address leads back to where it broke, so there is a way that does not. */}
        <Button
          onClick={() => {
            window.location.hash = '#/';
            window.location.reload();
          }}
        >
          <Trans>All projects</Trans>
        </Button>
        {areAddedRunning() ? (
          <Button onClick={() => void restartBrokenWindow(false)}>
            <Trans>Start without added plugins</Trans>
          </Button>
        ) : null}
      </Broken>
    </BareWindow>
  );
}

/** Instead of a page that has its own address, such as Settings, or of what is in a tab. */
export function BrokenPage({ reset }: Pick<ErrorComponentProps, 'reset'>) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 p-6">
      <Broken onRetry={reset} />
    </div>
  );
}

function Broken({ onRetry, children }: { onRetry: () => void; children?: ReactNode }) {
  return (
    <>
      <p role="alert" className="text-center text-sm text-balance">
        <Trans>Something went wrong.</Trans>
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="primary" onClick={onRetry}>
          <Trans>Try again</Trans>
        </Button>
        {children}
        <ReportButton />
      </div>
    </>
  );
}
