import { Trans } from '@lingui/react/macro';
import type { OfficeState } from '@fairuz/contracts';
import { ProgressBar } from './ui/progress-bar.tsx';

/** How far setting up LibreOffice is. */
export function OfficeProgress({ state }: { state: OfficeState | undefined }) {
  const unpacking = state?.phase === 'unpacking';
  return (
    <div role="status" className="flex min-w-0 flex-1 items-center gap-2 text-xs">
      <span className="shrink-0 text-stone-600">
        {unpacking ? (
          <Trans>Setting up LibreOffice…</Trans>
        ) : (
          <Trans>Downloading LibreOffice…</Trans>
        )}
      </span>
      <ProgressBar fraction={state?.fraction ?? 0} unknown={unpacking} />
    </div>
  );
}
