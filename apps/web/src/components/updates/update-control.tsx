import type { MessageDescriptor } from '@lingui/core';
import { msg, ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { UpdateError, UpdateState } from '@fairuz/contracts';
import { useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { type RestartCost, restartCosts, useUpdateState } from '../../state/update-state.ts';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';

const ERRORS = {
  offline: msg`Couldn’t reach GitHub. Check your internet connection and try again.`,
  check_failed: msg`Couldn’t look for a new version. Try again later.`,
  download_failed: msg`The download didn’t finish. Check your internet connection and try again.`,
  download_damaged: msg`The download was damaged. Try again.`,
  disk_full: msg`There isn’t enough free disk space for the update.`,
  install_failed: msg`The update couldn’t be installed.`,
} satisfies Record<UpdateError, MessageDescriptor>;

const COSTS = {
  turn: msg`Work in progress will be stopped.`,
  install: msg`An installation is still running and will be stopped.`,
  signIn: msg`A sign-in is still open and will be stopped.`,
  backup: msg`A backup isn’t done yet and will be stopped.`,
} satisfies Record<RestartCost, MessageDescriptor>;

/** Where updating stands, in words. Nothing to say yet renders nothing. */
export function UpdateStatus() {
  const { t } = useLingui();
  const state = useUpdateState((s) => s.state);
  const error = 'error' in state ? state.error : undefined;
  return (
    <>
      <span role="status">
        {state.phase === 'up_to_date' ? (
          <Trans>You have the latest version.</Trans>
        ) : state.phase === 'available' ? (
          <Trans>Fairuz {ph({ version: state.version })} is available.</Trans>
        ) : state.phase === 'downloading' ? (
          <Trans>Downloading Fairuz {ph({ version: state.version })}…</Trans>
        ) : state.phase === 'ready' || state.phase === 'installing' ? (
          <Trans>Fairuz {ph({ version: state.version })} is ready to install.</Trans>
        ) : null}
        {error ? <span className="text-red-700"> {t(ERRORS[error])}</span> : null}
      </span>
      {'version' in state && !needsBrowser(state) ? (
        <>
          {' '}
          <button
            type="button"
            onClick={() => void window.fairuz?.updates?.openReleasePage()}
            className="cursor-pointer underline underline-offset-2 hover:text-stone-950"
          >
            {error === 'install_failed' ? (
              <Trans>Open download page</Trans>
            ) : (
              <Trans>What’s new</Trans>
            )}
          </button>
        </>
      ) : null}
    </>
  );
}

function needsBrowser(state: UpdateState): boolean {
  return state.phase === 'available' && !state.canInstall;
}

/** The next step. `confirm` asks first when a restart would stop something. */
export function UpdateButton({ confirm = true }: { confirm?: boolean }) {
  const { t } = useLingui();
  const { number } = useFormatters();
  const state = useUpdateState((s) => s.state);
  const [costs, setCosts] = useState<RestartCost[] | null>(null);
  const updates = window.fairuz?.updates;
  if (!updates) return null;

  const restart = async () => {
    const found = confirm ? await restartCosts() : [];
    if (found.length > 0) setCosts(found);
    else await updates.install();
  };

  if (state.phase === 'off') return null;
  if (state.phase === 'downloading') {
    return (
      <span className="text-sm text-stone-600 tabular-nums">
        {number(state.percent / 100, { style: 'percent' })}
      </span>
    );
  }
  if (state.phase === 'available') {
    return state.canInstall ? (
      <Button variant="primary" onClick={() => void updates.download()}>
        <Trans>Download</Trans>
      </Button>
    ) : (
      <Button variant="primary" onClick={() => void updates.openReleasePage()}>
        <Trans>Open download page</Trans>
      </Button>
    );
  }
  if (state.phase === 'ready' || state.phase === 'installing') {
    return (
      <>
        <Button
          variant="primary"
          busy={state.phase === 'installing'}
          disabled={state.phase === 'installing'}
          onClick={() => void restart()}
        >
          {state.phase === 'installing' ? <Trans>Restarting…</Trans> : <Trans>Restart</Trans>}
        </Button>
        <DialogRoot
          open={costs !== null}
          onOpenChange={(open) => {
            if (open) return;
            setCosts(null);
            void updates.postpone();
          }}
        >
          <DialogContent title={t`Restart now?`}>
            <ul className="space-y-1.5 text-sm text-stone-700">
              {costs?.map((cost) => (
                <li key={cost}>{t(COSTS[cost])}</li>
              ))}
            </ul>
            <DialogFooter>
              <DialogClose
                render={
                  <Button variant="ghost">
                    <Trans>Go back</Trans>
                  </Button>
                }
              />
              <Button
                variant="primary"
                onClick={() => {
                  setCosts(null);
                  void updates.install();
                }}
              >
                <Trans>Restart anyway</Trans>
              </Button>
            </DialogFooter>
          </DialogContent>
        </DialogRoot>
      </>
    );
  }
  return (
    <Button
      busy={state.phase === 'checking'}
      disabled={state.phase === 'checking'}
      onClick={() => void updates.check()}
    >
      {state.phase === 'checking' ? <Trans>Checking…</Trans> : <Trans>Check for updates</Trans>}
    </Button>
  );
}
