import { Trans } from '@lingui/react/macro';
import type { StartupState } from '@fairuz/contracts';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { describeServerMessage } from '../lib/server-messages.ts';
import { useUpdateState } from '../state/update-state.ts';
import { useStartupState } from '../state/use-startup-state.ts';
import { FairuzMark } from './brand/fairuz-mark.tsx';
import { ReportButton } from './report/report-button.tsx';
import { Button } from './ui/button.tsx';
import { UpdateButton, UpdateStatus } from './updates/update-control.tsx';

/** Shows the workbench once the local server is ready, and until then what it is doing. */
export function BootGate({ children }: { children: ReactNode }) {
  const state = useStartupState();
  const ready = state?.phase === 'ready';
  const [opened, setOpened] = useState(ready);
  if (ready && !opened) setOpened(true);
  if (!ready && !opened) return <BootScreen state={state} />;
  return (
    <>
      {children}
      {/* The server stopped by itself. The workbench stays: it may hold text that is not saved. */}
      {ready
        ? null
        : createPortal(
            <Cover>
              <BootScreen state={state} />
            </Cover>,
            document.body,
          )}
    </>
  );
}

/** Covers the whole page, open dialogs included, and takes the keyboard from it. */
function Cover({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => e.preventDefault()}
      className="m-0 h-screen max-h-none w-screen max-w-none border-0 p-0 outline-none"
    >
      {children}
    </dialog>
  );
}

type NotReady = Exclude<StartupState, { phase: 'ready' }>;

/** Failures that have nothing to do with the files, or that opening the folder can't help with. */
const HIDE_FOLDER = new Set(['startup_stopped', 'startup_disk_full', 'startup_data_busy']);

/** What they can settle themselves, and nobody else for them. */
const NO_FAULT = new Set(['startup_data_too_new', 'startup_disk_full', 'startup_data_busy']);

function BootScreen({ state }: { state: NotReady | null }) {
  // This is what there is to see now. Without a state, the shell has only not answered yet.
  const isKnown = state !== null;
  useEffect(() => {
    if (isKnown) window.fairuz?.look?.uncover?.();
  }, [isKnown]);
  return (
    <BareWindow isWorking={state !== null && state.phase !== 'failed'}>
      {state?.phase === 'failed' ? <Failure error={state.error} /> : <Progress state={state} />}
    </BareWindow>
  );
}

/** The window without the workbench. */
export function BareWindow({
  isWorking = false,
  children,
}: {
  isWorking?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex h-screen flex-col bg-stone-100 text-stone-900">
      <div className="app-titlebar h-12 shrink-0" />
      <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 overflow-y-auto px-6 pb-12">
        <FairuzMark size={48} working={isWorking} />
        {children}
      </main>
    </div>
  );
}

function Progress({ state }: { state: NotReady | null }) {
  return (
    <p role="status" className="min-h-5 text-sm text-stone-600">
      {state?.phase === 'backing_up' ? (
        <Trans>Backing up your data…</Trans>
      ) : state?.phase === 'migrating' ? (
        <Trans>Updating your data for this version…</Trans>
      ) : (
        <span className="sr-only">
          <Trans>Opening Fairuz…</Trans>
        </span>
      )}
    </p>
  );
}

function Failure({ error }: { error: Extract<StartupState, { phase: 'failed' }>['error'] }) {
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-5">
      <p role="alert" className="text-center text-sm text-balance">
        {describeServerMessage(error)}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {error.code === 'startup_data_too_new' ? null : (
          <Button variant="primary" onClick={() => void window.fairuz?.retryStartup()}>
            <Trans>Try again</Trans>
          </Button>
        )}
        {HIDE_FOLDER.has(error.code) ? null : (
          <Button onClick={() => void window.fairuz?.openFolder?.()}>
            <Trans>Open data folder</Trans>
          </Button>
        )}
        {NO_FAULT.has(error.code) ? null : <ReportButton />}
      </div>
      <BootUpdate canCheck={error.code === 'startup_data_too_new'} />
      {error.detail ? (
        <details className="w-full text-2xs text-stone-600">
          <summary className="cursor-pointer text-center select-none">
            <Trans>Technical details</Trans>
          </summary>
          <pre
            dir="ltr"
            className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-stone-200 bg-white p-3 text-start font-mono text-2xs break-words whitespace-pre-wrap select-text"
          >
            {error.detail}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

/** A new version may be what fixes the failure, and Settings are out of reach. */
function BootUpdate({ canCheck }: { canCheck: boolean }) {
  const shown = useUpdateState(
    ({ state }) => 'version' in state || (canCheck && state.phase !== 'off'),
  );
  if (!shown) return null;
  return (
    <div className="flex flex-col items-center gap-3 text-center text-sm text-stone-600">
      <p>
        <UpdateStatus />
      </p>
      {/* The server that would know what a restart interrupts is gone. */}
      <UpdateButton confirm={false} />
    </div>
  );
}
