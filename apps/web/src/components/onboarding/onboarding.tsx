import { isUnspoken, standingProposal } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Trans } from '@lingui/react/macro';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { ACCEPTED_FILES, addressesIn, needsOffice } from '../../lib/file-intake.ts';
import { filesChosen, type Incoming } from '../../lib/incoming-files.ts';
import { RestoreButton } from '../backup/restore-button.tsx';
import {
  bringFiles,
  followingInto,
  leaveOutFiles,
  useFollowingFiles,
} from '../../state/following-files.ts';
import { useNewProject } from '../../state/new-project.ts';
import { setupChoices } from '../../state/setup-drafts.ts';
import {
  useEffectiveProvider,
  useOfficeMutation,
  useOfficeState,
  useProjectsData,
  useResourcesData,
  useSettingsData,
  useThreadDetailData,
} from '../../state/use-workbench-data.ts';
import { useFileDrop } from '../add-files/use-file-drop.ts';
import { OfficeProgress } from '../office-progress.tsx';
import { Button } from '../ui/button.tsx';
import { GiveUpDialog } from './give-up-dialog.tsx';
import { OfficeStep } from './office-step.tsx';
import './onboarding.css';
import { Problem } from './problem.tsx';
import { ReadingStatus, useHasSpoken } from './reading-status.tsx';
import { type NuqtaMode, Ring } from './ring.tsx';
import { SetupModel } from './setup-model.tsx';
import { SetupExit, SetupStep, useIsSettingUp } from './setup-step.tsx';
import { TutorStep } from './tutor-step.tsx';
import { useNewProjectFlow } from './use-new-project-flow.ts';

/** Long enough to see the file land under the arc. */
const LAND_MS = 950;
/** How long the tutor waits for the rest of the files once it has one, and for a first one. */
const REST_WAIT_MS = 8_000;
const FIRST_WAIT_MS = 20_000;

/**
 * Making a project: its files, a tutor for whom has none, and that tutor setting it up.
 * Then the mark goes up into the header as the logo, and the project opens under it. Without any
 * project, Projects Home is the first of these steps.
 */
export function Onboarding() {
  const {
    step,
    files,
    reading,
    opening,
    problem,
    projectId,
    started,
    threadId,
    goTo,
    add,
    leaveOut,
  } = useNewProject();
  const { settings } = useSettingsData();
  const { effectiveProviderId, needsProviderSetup } = useEffectiveProvider();
  const { projects } = useProjectsData();
  const { resources } = useResourcesData(projectId ?? undefined);
  const { messages } = useThreadDetailData(threadId ?? undefined);
  const following = useFollowingFiles(followingInto(projectId));
  const queryClient = useQueryClient();
  const { make, open, accept, startSetup, stopReading, reviewSetup, skip, cancel } =
    useNewProjectFlow();
  const isSettingUp = useIsSettingUp();
  const picker = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [connecting, setConnecting] = useState(false);
  const [givingUp, setGivingUp] = useState(false);
  const [choosingModel, setChoosingModel] = useState(false);
  const hasTutor = effectiveProviderId !== null;
  const hasFiles = files.length > 0;

  const officeFiles = files.filter(({ item }) => needsOffice(item)).length;
  const { data: office, isPending: findingOffice } = useOfficeState(officeFiles > 0);
  const changeOffice = useOfficeMutation();
  const officePhase = officeFiles > 0 ? office?.phase : undefined;
  const officeWaits = following.some(needsOffice);
  const asksOffice = officePhase === 'missing' && officeWaits && !opening;
  const settingUpOffice = officePhase === 'downloading' || officePhase === 'unpacking';

  const take = (incoming: Promise<Incoming>) => {
    if (!opening) void add(incoming);
  };
  const takeLinks = (links: string[]) => take(Promise.resolve({ files: [], unopened: [], links }));
  const dragging = useFileDrop('window', take, !opening);
  usePastedLinks(takeLinks);
  const choose = () => picker.current?.click();
  const openFailed = () => void open(useNewProject.getState().threadId ?? undefined);
  /** What they said is lost with the project. The files are still where they were. */
  const hasAnswered = messages.some((m) => m.role === 'user' && !isUnspoken(m));
  const giveUp = () => {
    setGivingUp(false);
    if (settingUpOffice) changeOffice.mutate('stop');
    void cancel();
  };

  const toSetup = useCallback(() => goTo('setup'), [goTo]);
  const goOn = async () => {
    if (!(await make())) return;
    goTo(settings.onboarding === 'new' || needsProviderSetup ? 'tutor' : 'setup');
  };
  // The file lands, then the next question comes; nothing to press in between.
  const landed =
    step === 'files' &&
    hasFiles &&
    !reading &&
    !problem?.notMade &&
    !(officeFiles > 0 && findingOffice);
  const land = useEffectEvent(() => void goOn());
  useEffect(() => {
    if (!landed) return;
    const timer = window.setTimeout(land, LAND_MS);
    return () => window.clearTimeout(timer);
  }, [landed]);

  // Whether there is a tutor is only known once they have been looked for.
  useEffect(() => {
    if (step === 'setup' && needsProviderSetup && !started) goTo('tutor');
  }, [step, needsProviderSetup, started, goTo]);

  // Files that wait for LibreOffice go on once it is on its way.
  useEffect(() => {
    if (projectId && officePhase && officePhase !== 'missing') bringFiles(queryClient, projectId);
  }, [projectId, officePhase, queryClient]);

  // The tutor starts with what is there, and is told of what is still coming.
  const hasSome = resources.length > 0;
  const mayStart =
    step === 'setup' && !started && hasTutor && !asksOffice && !opening && !choosingModel;
  const hasAll = !reading && following.length === 0;
  const hasAllButOffice = hasSome && !reading && following.every(needsOffice);
  const start = useEffectEvent(() => void startSetup());
  useEffect(() => {
    if (!mayStart) return;
    if (hasAll || hasAllButOffice) {
      start();
      return;
    }
    const timer = window.setTimeout(start, hasSome ? REST_WAIT_MS : FIRST_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [mayStart, hasAll, hasAllButOffice, hasSome]);

  // Those that come in once it has proposed a setup can change it: it has a look, and decides. While
  // it works or waits for an answer, it is told with that.
  const standing = standingProposal(messages);
  const lastAsked = messages.findLast(({ role }) => role === 'user')?.createdAt ?? '';
  const late = resources.flatMap(({ id, createdAt }) => (createdAt > lastAsked ? [id] : [])).join();
  const mayReview =
    step === 'setup' &&
    standing !== null &&
    late !== '' &&
    (hasAll || hasAllButOffice) &&
    !isSettingUp &&
    !asksOffice &&
    !opening;
  const reviewed = useRef('');
  const review = useEffectEvent(() => {
    if (!standing) return;
    // Once for the same files and proposal: it can have heard of them already, or have failed.
    const asked = `${standing.reply.id} ${late}`;
    if (reviewed.current === asked) return;
    reviewed.current = asked;
    void reviewSetup(standing.reply.id, standing.proposal);
  });
  useEffect(() => {
    if (mayReview) review();
  }, [mayReview, late, standing?.reply.id]);

  // Before the tutor speaks there is only the mark, reading. It steps aside for the talk.
  const hasSpoken = useHasSpoken();
  const isQuiet = step === 'setup' && !asksOffice && !hasSpoken;
  // A new question is read out, unless its own field took the focus. One that comes while the model
  // picker is open waits until that is closed: what is typed there is not an answer.
  const isUnread = useRef(false);
  useEffect(() => {
    isUnread.current = true;
  }, [step, asksOffice, isQuiet]);
  useEffect(() => {
    if (choosingModel || !isUnread.current) return;
    isUnread.current = false;
    const next = panel.current;
    if (next && !next.contains(document.activeElement)) next.focus({ preventScroll: true });
  }, [step, asksOffice, isQuiet, choosingModel]);

  const waits = step === 'setup' && (!started || isSettingUp);
  const mode: NuqtaMode =
    reading || opening || (step === 'tutor' && connecting) || (waits && !hasSome)
      ? 'busy'
      : step === 'files' && !hasFiles
        ? 'looking'
        : waits
          ? 'reading'
          : 'waiting';
  // Without another project there is nowhere to go back to from the first step.
  const canCancel = projectId !== null || projects.length > 0;

  return (
    <div
      className="onboarding"
      data-quiet={isQuiet || undefined}
      data-aside={(step !== 'files' && !isQuiet) || undefined}
    >
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept={ACCEPTED_FILES}
        onChange={(e) => {
          if (e.target.files?.length) take(filesChosen(e.target.files));
          // The same file can be chosen again.
          e.target.value = '';
        }}
      />
      <Ring mode={mode} dragging={dragging} onChoose={choose} />

      {step === 'files' ? (
        <div className="onboarding-first">
          {hasFiles || reading ? null : (
            <>
              <h1>
                <Trans>Drop in what you want to learn from</Trans>
              </h1>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="primary" onClick={choose}>
                  <Trans>Choose files</Trans>
                </Button>
                <Button variant="ghost" disabled={opening} onClick={() => void goOn()}>
                  <Trans>Start without a file</Trans>
                </Button>
              </div>
            </>
          )}
          <Problem />
          {hasFiles && problem?.notMade ? (
            <Button disabled={opening} onClick={() => void goOn()}>
              <Trans>Try again</Trans>
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="onboarding-caption">
            {isQuiet ? (
              <>
                <ReadingStatus onFailed={openFailed} />
                <Problem />
              </>
            ) : null}
            <div className="onboarding-tools">
              {step === 'setup' ? (
                <SetupModel
                  hasSpoken={hasSpoken}
                  onChoosing={setChoosingModel}
                  onStop={stopReading}
                />
              ) : null}
              <Button variant="ghost" disabled={opening} focusableWhenDisabled onClick={choose}>
                {hasFiles ? <Trans>Add another file</Trans> : <Trans>Add a file</Trans>}
              </Button>
            </div>
            {settingUpOffice ? (
              <div className="onboarding-wait">
                <OfficeProgress state={office} />
                <Button variant="ghost" onClick={() => changeOffice.mutate('stop')}>
                  <Trans>Stop</Trans>
                </Button>
              </div>
            ) : null}
          </div>
          {isQuiet ? null : (
            <div
              key={asksOffice ? 'office' : step}
              ref={panel}
              tabIndex={-1}
              className={
                step === 'setup' && !asksOffice
                  ? 'onboarding-panel onboarding-talk'
                  : 'onboarding-panel'
              }
            >
              <Problem />
              {asksOffice ? (
                <OfficeStep
                  downloadMb={office?.downloadMb ?? null}
                  change={changeOffice}
                  onLeaveOut={() => {
                    leaveOut(needsOffice);
                    if (projectId) leaveOutFiles(projectId, needsOffice);
                  }}
                />
              ) : step === 'tutor' ? (
                <TutorStep
                  hasTutor={hasTutor}
                  opening={opening}
                  onBusy={setConnecting}
                  onNext={toSetup}
                />
              ) : (
                <SetupStep isChoosing={choosingModel} onFailed={openFailed} onAccept={accept} />
              )}
            </div>
          )}
        </>
      )}
      <div className="onboarding-exits">
        {canCancel ? (
          <Button
            variant="ghost"
            disabled={opening}
            onClick={() => (hasAnswered ? setGivingUp(true) : giveUp())}
          >
            <Trans>Cancel</Trans>
          </Button>
        ) : null}
        {!canCancel && !hasFiles && !reading ? <RestoreButton variant="ghost" /> : null}
        {step === 'setup' ? (
          <SetupExit onSkip={() => void skip()} onAccept={accept} />
        ) : step === 'tutor' ? (
          <Button disabled={opening} onClick={() => void skip()}>
            <Trans comment="Button: opens the new project without the tutor setting it up">
              Skip
            </Trans>
          </Button>
        ) : null}
      </div>
      {givingUp && projectId ? (
        <GiveUpDialog
          name={
            standing
              ? setupChoices(standing.reply.id, standing.proposal).name
              : (projects.find(({ id }) => id === projectId)?.name ?? '')
          }
          onConfirm={giveUp}
          onClose={() => setGivingUp(false)}
        />
      ) : null}
      <p role="status" className="sr-only">
        {opening ? <Trans>Opening your project…</Trans> : null}
      </p>
    </div>
  );
}

/** A link pasted anywhere but in a field, where it would be text. */
function usePastedLinks(onLinks: (links: string[]) => void): void {
  const takeLinks = useEffectEvent(onLinks);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const { target } = e;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable]')) {
        return;
      }
      const links = addressesIn(e.clipboardData?.getData('text') ?? '');
      if (links.length > 0) takeLinks(links);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, []);
}
