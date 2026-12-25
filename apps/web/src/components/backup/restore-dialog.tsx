import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { BackupAbout, BackupState } from '@fairuz/contracts';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { describeServerMessage } from '../../lib/server-messages.ts';
import { readSettingsPlace } from '../../lib/workbench-search.ts';
import {
  isSeen,
  markSeen,
  useBackupMutation,
  useBackupState,
  useRestoring,
} from '../../state/backup.ts';
import { useProjectsData } from '../../state/use-workbench-data.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { Button } from '../ui/button.tsx';
import { DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';
import { ProgressBar } from '../ui/progress-bar.tsx';

/**
 * Says what is in a backup before it takes the place of everything, and how far that is. Also when
 * the last start could not put one in place.
 */
export function RestoreDialog() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { offered } = useRestoring();
  const state = useBackupState();
  const change = useBackupMutation();
  const [, setClosed] = useState(0);
  const job = state?.job?.kind === 'restore' ? state.job : null;
  const problem = state?.problem?.kind === 'restore' ? state.problem : null;
  const found = offered && 'found' in offered ? offered.found : null;
  const error =
    offered && 'error' in offered
      ? offered.error
      : problem && !isSeen(problem)
        ? problem.error
        : null;
  useFailedSave(state?.problem?.kind === 'save' ? state.problem : null);

  // What is open here may not be in what comes.
  const isComing = job?.fraction === 1;
  useEffect(() => {
    if (isComing) void navigate({ to: '/', search: {}, replace: true });
  }, [isComing, navigate]);

  const close = () => {
    if (problem) markSeen(problem);
    setClosed((times) => times + 1);
    change.reset();
    useRestoring.setState({ offered: null });
  };
  const isOpen = job !== null || found !== null || error !== null;
  return (
    <DialogRoot
      open={isOpen}
      onOpenChange={(next) => {
        if (!next && !job && !change.isPending) close();
      }}
    >
      <DialogContent
        title={job ? t`Restoring…` : found ? t`Restore this backup?` : t`Restore a backup`}
      >
        <div className="space-y-2 text-sm text-stone-700">
          {found && !error ? <About about={found.about} /> : null}
          {error ? (
            <p role="alert" className="text-red-700">
              {describeServerMessage(error)}
            </p>
          ) : null}
          {change.error ? (
            <p role="alert" className="text-red-700">
              {change.error.message}
            </p>
          ) : null}
        </div>
        <DialogFooter className="items-center">
          {job ? (
            <div className="me-auto flex min-w-0 flex-1 items-center">
              <ProgressBar fraction={job.fraction} />
            </div>
          ) : null}
          {job ? (
            <Button
              variant="ghost"
              disabled={isComing}
              onClick={() => change.mutate({ kind: 'stop' })}
            >
              <Trans>Stop</Trans>
            </Button>
          ) : (
            <Button variant="ghost" disabled={change.isPending} onClick={close}>
              {found && !error ? <Trans>Cancel</Trans> : <Trans>Close</Trans>}
            </Button>
          )}
          {found && !error && !job ? (
            <Button
              variant="primary"
              busy={change.isPending}
              disabled={change.isPending}
              focusableWhenDisabled
              onClick={() => change.mutate({ kind: 'restore', fileId: found.fileId })}
            >
              <Trans comment="Button: puts a backup in the place of everything in Fairuz">
                Restore
              </Trans>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}

/** A backup that failed while they were elsewhere, or that the end of the app has cut off. */
function useFailedSave(problem: NonNullable<BackupState['problem']> | null): void {
  const { t } = useLingui();
  // That page says it itself.
  const isShown = useLocation({
    select: ({ pathname, hash }) =>
      pathname === '/settings' && readSettingsPlace(hash).page === 'general',
  });
  const setGlobalError = useWorkbenchStore((s) => s.setGlobalError);
  useEffect(() => {
    if (!problem || isSeen(problem)) return;
    markSeen(problem);
    if (isShown) return;
    const reason = describeServerMessage(problem.error);
    // Minutes can have passed since they asked for it.
    const isNamed = problem.error.code === 'backup_cut_off';
    setGlobalError(isNamed ? reason : t`The backup wasn’t saved. ${ph({ reason })}`);
  }, [problem, isShown, setGlobalError, t]);
}

function About({ about }: { about: BackupAbout }) {
  const { t } = useLingui();
  const format = useFormatters();
  const { projects } = useProjectsData();
  const date = format.date(about.madeAt, { dateStyle: 'long', timeStyle: 'short' });
  const missing = about.missing.length;
  return (
    <>
      <p>
        {t({
          message: plural(
            { projects: about.projects },
            {
              one: `It is from ${ph({ date })}, with # project.`,
              other: `It is from ${ph({ date })}, with # projects.`,
            },
          ),
          comment: 'About a backup file',
        })}
      </p>
      {missing > 0 ? (
        <p>
          {t({
            message: plural(
              { missing },
              {
                one: '# file was already missing when it was made.',
                other: '# files were already missing when it was made.',
              },
            ),
            comment: 'About a backup file',
          })}
        </p>
      ) : null}
      {projects.length > 0 ? (
        <p>
          <Trans>
            It takes the place of everything in Fairuz. What you have now is set aside: you can go
            back to it in Settings.
          </Trans>
        </p>
      ) : null}
    </>
  );
}
