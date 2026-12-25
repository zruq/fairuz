import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { SetAside } from '@fairuz/contracts';
import { useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { describeServerMessage } from '../../lib/server-messages.ts';
import { useBackupMutation, useBackupState } from '../../state/backup.ts';
import { RestoreButton } from '../backup/restore-button.tsx';
import { DeleteDialog } from '../delete-with-contents.tsx';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';
import { ProgressBar } from '../ui/progress-bar.tsx';
import { SettingRow } from './settings-section.tsx';

/** Everything of theirs in one file, and back from one. Only the desktop app can. */
export function BackupSettings() {
  const state = useBackupState();
  if (!window.fairuz?.chooseBackupPlace || !state) return null;
  return (
    <>
      <SaveRow />
      <SettingRow
        label={<Trans comment="A setting: puts a backup back">Restore</Trans>}
        hint={<Trans>Takes the place of what is in Fairuz now.</Trans>}
      >
        <RestoreButton>
          <Trans>Choose a backup…</Trans>
        </RestoreButton>
      </SettingRow>
      {state.setAside.map((one) => (
        <SetAsideRow key={one.id} one={one} />
      ))}
    </>
  );
}

function SaveRow() {
  const { t } = useLingui();
  const { date } = useFormatters();
  const state = useBackupState();
  const change = useBackupMutation();
  const job = state?.job?.kind === 'save' ? state.job : null;
  const problem = state?.problem?.kind === 'save' ? describeServerMessage(state.problem.error) : '';
  const missing = state?.missing ?? 0;
  const last = state?.lastSavedAt;
  return (
    <SettingRow
      label={<Trans comment="A setting: saves everything as one file">Backup</Trans>}
      hint={
        <>
          <Trans>Has all your work and files. Anyone who opens it can read it.</Trans>
          {last ? (
            <span className="block">
              <Trans comment="The last backup">
                Last one: {ph({ date: date(last, { dateStyle: 'medium', timeStyle: 'short' }) })}
              </Trans>
            </span>
          ) : null}
          {missing > 0 ? (
            <span role="alert" className="block text-amber-900">
              {t({
                message: plural(
                  { missing },
                  {
                    one: '# file is missing in Fairuz, so it is not in the backup.',
                    other: '# files are missing in Fairuz, so they are not in the backup.',
                  },
                ),
              })}
            </span>
          ) : null}
        </>
      }
      error={change.error?.message ?? (problem || undefined)}
    >
      <div className="flex items-center gap-2">
        {job ? (
          <span role="status" className="flex w-40 items-center gap-2 text-xs text-stone-600">
            <Trans>Saving…</Trans>
            <ProgressBar fraction={job.fraction} />
          </span>
        ) : null}
        {/* One button, so that the keyboard stays where it is. */}
        <Button
          disabled={change.isPending}
          focusableWhenDisabled
          onClick={() => change.mutate({ kind: job ? 'stop' : 'save' })}
        >
          {job ? <Trans>Stop</Trans> : <Trans>Save a backup…</Trans>}
        </Button>
      </div>
    </SettingRow>
  );
}

/** What there was before a backup took its place. */
function SetAsideRow({ one }: { one: SetAside }) {
  const { t } = useLingui();
  const { date, number } = useFormatters();
  const change = useBackupMutation();
  const [asks, setAsks] = useState<'goBack' | 'delete' | null>(null);
  const on = date(one.at, { dateStyle: 'medium', timeStyle: 'short' });
  const size =
    one.bytes < 1e9
      ? number(Math.max(1, Math.round(one.bytes / 1e6)), { style: 'unit', unit: 'megabyte' })
      : number(one.bytes / 1e9, { style: 'unit', unit: 'gigabyte', maximumFractionDigits: 1 });
  const projects = t({
    message: plural({ projects: one.projects }, { one: '# project', other: '# projects' }),
  });
  const close = () => {
    setAsks(null);
    change.reset();
  };
  return (
    <SettingRow
      label={
        <Trans comment="What was in Fairuz until a backup took its place">
          Set aside on {ph({ date: on })}
        </Trans>
      }
      hint={`${projects} · ${size}`}
    >
      <div className="flex gap-1.5">
        <Button variant="ghost" onClick={() => setAsks('delete')}>
          <Trans>Delete…</Trans>
        </Button>
        <Button onClick={() => setAsks('goBack')}>
          <Trans comment="Button: back to what was in Fairuz before a backup took its place">
            Go back to it…
          </Trans>
        </Button>
      </div>
      {asks === 'delete' ? (
        <DeleteDialog
          title={t`Delete what was set aside?`}
          description={[
            t({
              message: plural(
                { projects: one.projects },
                {
                  one: 'The # project from then, with its files and chats, can’t be brought back.',
                  other:
                    'The # projects from then, with their files and chats, can’t be brought back.',
                },
              ),
            }),
          ]}
          isReady
          isPending={change.isPending}
          error={change.error}
          confirm={<Trans>Delete</Trans>}
          onConfirm={() => change.mutate({ kind: 'delete', id: one.id }, { onSuccess: close })}
          onClose={close}
        />
      ) : null}
      <DialogRoot open={asks === 'goBack'} onOpenChange={(open) => (open ? undefined : close())}>
        <DialogContent
          title={t`Go back to what you had on ${ph({ date: on })}?`}
          description={t`What is in Fairuz now is set aside in its place, so nothing is lost.`}
        >
          {change.error ? (
            <p role="alert" className="text-sm text-red-700">
              {change.error.message}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose
              render={
                <Button variant="ghost">
                  <Trans>Cancel</Trans>
                </Button>
              }
            />
            <Button
              variant="primary"
              busy={change.isPending}
              disabled={change.isPending}
              focusableWhenDisabled
              onClick={() => change.mutate({ kind: 'goBack', id: one.id }, { onSuccess: close })}
            >
              <Trans>Go back</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </SettingRow>
  );
}
