import { Trans } from '@lingui/react/macro';
import { canReport, openReport } from '../../state/report.ts';
import { Button } from '../ui/button.tsx';

/** On a screen that is there because something failed. */
export function ReportButton() {
  if (!canReport()) return null;
  return (
    <Button onClick={() => void openReport('problem', { afterFailure: true })}>
      <Trans>Report a problem</Trans>
    </Button>
  );
}
