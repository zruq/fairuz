import { ph } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useFormatters } from '../../i18n/format.ts';
import { RpcError } from '../../lib/server-messages.ts';
import type { useOfficeMutation } from '../../state/use-workbench-data.ts';
import { Button } from '../ui/button.tsx';

/** Slides, Word files and older tables need LibreOffice. It comes while the learner goes on. */
export function OfficeStep({
  downloadMb,
  change,
  onLeaveOut,
}: {
  /** Null where Fairuz cannot set it up. */
  downloadMb: number | null;
  change: ReturnType<typeof useOfficeMutation>;
  /** Goes on without those files. */
  onLeaveOut: () => void;
}) {
  const format = useFormatters();
  const { error } = change;
  const wasStopped = error instanceof RpcError && error.notice.code === 'setup_install_stopped';
  return (
    <>
      <h1>
        <Trans>Some of your files need LibreOffice</Trans>
      </h1>
      <p className="mt-4 text-base text-pretty text-stone-700">
        {downloadMb === null ? (
          <Trans>It’s free. Install the latest version from libreoffice.org, then come back.</Trans>
        ) : (
          <Trans>It’s free, and Fairuz sets it up for you while you go on.</Trans>
        )}
      </p>
      {error && !wasStopped ? (
        <p role="alert" className="mt-3 text-sm text-pretty text-red-700">
          {error.message}
        </p>
      ) : null}
      <div className={`mt-7 flex flex-wrap gap-2 ${downloadMb === null ? '-ms-4' : ''}`}>
        {downloadMb === null ? null : (
          <Button
            variant="primary"
            disabled={change.isPending}
            focusableWhenDisabled
            onClick={() => change.mutate('setUp')}
          >
            <Trans comment="Button; downloadMb is a number of megabytes">
              Download ({ph({ downloadMb: format.number(downloadMb) })} MB)
            </Trans>
          </Button>
        )}
        <Button variant="ghost" onClick={onLeaveOut}>
          <Trans comment="Button: goes on without the files that need LibreOffice">
            Leave them out
          </Trans>
        </Button>
      </div>
    </>
  );
}
