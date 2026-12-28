import type { MessageDescriptor } from '@lingui/core';
import { msg, ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type {
  ProviderAccount,
  ProviderDescriptor,
  ProviderId,
  ProviderSetupState,
  SetupProviderId,
} from '@fairuz/contracts';
import { useIsFetching } from '@tanstack/react-query';
import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';
import { PROVIDER_AUTH_LABELS } from '../../lib/labels.ts';
import { isAwaitingRecheck } from '../../lib/provider-setup.ts';
import { describeServerMessage } from '../../lib/server-messages.ts';
import { useDefaultAi } from '../../state/chat-ai.ts';
import { isProviderReady } from '../../state/provider-selection.ts';
import { queryKeys } from '../../state/query-keys.ts';
import {
  useProviderSetupMutation,
  useProvidersData,
  useRefreshProviders,
} from '../../state/use-workbench-data.ts';
import { ModelSelector } from '../composer/model-selector.tsx';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';
import { WarningIcon } from '../ui/icons.tsx';
import { ProviderIcon } from '../ui/provider-icon.tsx';
import {
  DOUBLE_CLICK_MS,
  OllamaRoom,
  RawDetail,
  SignInCode,
  TerminalCommand,
  useElapsed,
  useIsOllama,
} from './setup-parts.tsx';

/** What a learner needs to know to pick a provider, in their words rather than the CLI's. */
const TAGLINES: Record<ProviderId, MessageDescriptor> = {
  claude_code: msg({
    message: 'Uses your Claude Pro or Max plan.',
    comment: 'Claude Pro and Claude Max are names of paid subscription plans; keep them as is',
  }),
  codex_cli: msg`Uses your ChatGPT account.`,
  antigravity_cli: msg`Uses your Google account.`,
  opencode: msg({
    message: 'Uses the services and local models you connected to it.',
    comment: 'About OpenCode, an app that reaches many AI services, and models on this computer',
  }),
};

/** The app of each account, which signs out with it and can be uninstalled. */
export const TOOLS: Record<SetupProviderId, string> = {
  antigravity_cli: 'Antigravity',
  claude_code: 'Claude Code',
  codex_cli: 'Codex',
  opencode: 'OpenCode',
};

/**
 * One AI the learner can study with. A ready one can be chosen; the others offer their next step
 * (install, sign in) in the same place.
 */
export function ProviderRow({
  provider,
  setupState,
  isSelected,
  onSelect,
}: {
  provider: ProviderDescriptor;
  setupState: ProviderSetupState | undefined;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const { t } = useLingui();
  const setupAction = useProviderSetupMutation();
  const refreshProviders = useRefreshProviders();
  const [checking, setChecking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const stepStartedAt = useRef(0);
  /** When they asked to be signed out or to uninstall it, until it is known what came of it. */
  const [leavingSince, setLeavingSince] = useState<number | null>(null);
  /** The app said that it signed out, and is signed in. */
  const [isStillIn, setIsStillIn] = useState(false);

  const { ai, choose: chooseAi } = useDefaultAi();
  const ready = isProviderReady(provider);
  const isOllama = useIsOllama(ai);
  const { authStatus, warnings, detail, command } = provider.health;
  const radioId = useId();
  const setup = provider.setup;
  const running = setupState?.phase === 'running';
  const { id: setupId, displayName: name } = provider;
  const tool = TOOLS[setupId];
  const line = t(TAGLINES[provider.id]);

  // A step just succeeded and the re-check it triggers has not come back: `health` is still the
  // old one, so its button would offer the step that just finished (Install next to "installed").
  const providersFetching = useIsFetching({ queryKey: queryKeys.providers }) > 0;
  const { lookedAt } = useProvidersData();
  const awaitingRecheck = isAwaitingRecheck({ setup: setupState, providersFetching, lookedAt });
  // Installers download silently, so a running clock is the only sign of life for ten minutes.
  const elapsed = useElapsed(setupState?.startedAt, running && setupState?.operation === 'install');

  const idle = !running && !awaitingRecheck;
  const showInstall = idle && !!setup?.canInstall && authStatus === 'missing_binary';
  const showSignIn = idle && !!setup?.canSignIn && authStatus === 'unauthenticated';
  // The CLI is there but its check failed (crashed, hung, or an unexpected answer): say why and
  // offer another look, or a fresh install when it would not even start. The same where the next step
  // is one for a terminal.
  const showRecheck = idle && (authStatus === 'unknown' || command !== undefined);
  const showSignOut = idle && !!setup?.canSignIn && authStatus === 'ready';
  const showUninstall = idle && !!setup?.canUninstall;
  const canCancel =
    running && (setupState?.operation === 'install' || setupState?.operation === 'sign_in');
  const showReinstall = showRecheck && !!setup?.canInstall && !provider.health.available;
  // No second request while one is on its way (the server also joins a duplicate install).
  const pending = setupAction.isPending;
  // A finished step's message is worth showing until the card is ready to use.
  const showSetupMessage =
    !!setupState?.message &&
    setupState.phase !== 'idle' &&
    (running || setupState.phase === 'failed' || !ready);

  // What the check found, when the row's own buttons do not already say it.
  const showHealthDetail = authStatus === 'unknown' || (idle && command !== undefined);

  function run(
    action:
      | { kind: 'install' }
      | { kind: 'signIn' }
      | { kind: 'signOut' }
      | { kind: 'uninstall' }
      | { kind: 'cancel' }
      | { kind: 'submitCode'; code: string },
  ) {
    if (action.kind === 'cancel') {
      if (Date.now() - stepStartedAt.current < DOUBLE_CLICK_MS) return;
    } else if (action.kind !== 'submitCode') {
      stepStartedAt.current = Date.now();
    }
    setActionError(null);
    setIsStillIn(false);
    setupAction.mutate(
      { ...action, providerId: setupId },
      {
        onError: (err) => {
          setLeavingSince(null);
          setActionError(err instanceof Error ? err.message : t`Action failed. Try again.`);
        },
      },
    );
  }

  // Signing out and uninstalling take their buttons away. Once it is known what came of it, the keyboard
  // goes on at the one that signs in or installs again, or at one of these when nothing has changed.
  const wayBack = useRef<HTMLButtonElement>(null);
  const signOut = useRef<HTMLButtonElement>(null);
  const uninstall = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (leavingSince === null || !setupState) return;
    const endedAt = Date.parse(setupState.updatedAt);
    const isOver =
      setupState.phase === 'failed' || (setupState.phase === 'succeeded' && lookedAt >= endedAt);
    if (endedAt < leavingSince || !isOver) return;
    setLeavingSince(null);
    const { operation, phase } = setupState;
    setIsStillIn(operation === 'sign_out' && phase === 'succeeded' && ready);
    if (document.activeElement !== document.body) return;
    const own = operation === 'uninstall' ? uninstall.current : signOut.current;
    (wayBack.current ?? own ?? signOut.current)?.focus();
  }, [leavingSince, lookedAt, ready, setupState]);

  function leave(kind: 'signOut' | 'uninstall') {
    setLeavingSince(Date.now());
    run({ kind });
  }

  function checkAgain() {
    setChecking(true);
    void refreshProviders().finally(() => setChecking(false));
  }

  return (
    <li className="set-ai" data-chosen={isSelected ? '' : undefined}>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="relative flex min-w-52 flex-1 items-center gap-3">
          {/* No radio until it can be chosen; its place is kept so the logos line up. */}
          <span className="flex size-4 shrink-0 items-center justify-center">
            {ready ? (
              <input
                id={radioId}
                type="radio"
                name="active-provider"
                aria-label={t({
                  message: `Use ${ph({ provider: name })}`,
                  comment: 'Radio button that makes this AI tool the active one',
                })}
                checked={isSelected}
                onChange={onSelect}
                className="fairuz-radio"
              />
            ) : null}
          </span>
          <span className={ready ? '' : 'opacity-60'}>
            <ProviderIcon providerId={provider.id} size={20} />
          </span>
          <span className="min-w-0">
            <label
              htmlFor={radioId}
              className={`block text-sm font-medium text-stone-950 ${
                // All of its place, but for what can be pressed in there.
                ready && !isSelected ? 'cursor-pointer after:absolute after:inset-0' : ''
              }`}
            >
              {name}
            </label>
            <span className="flex flex-wrap gap-x-3 text-xs text-stone-600">
              <span>
                {ready && provider.health.account ? (
                  <Account account={provider.health.account} />
                ) : (
                  line
                )}
              </span>
              {showSignOut ? (
                <AsksFirst
                  ref={signOut}
                  does={t`Sign out`}
                  label={t`Sign out of ${ph({ account: name })}`}
                  title={t`Sign out of ${ph({ account: name })}?`}
                  onYes={() => leave('signOut')}
                >
                  <p>
                    <Trans comment="tool is the app behind the account, such as Claude Code">
                      You’ll also be signed out of {ph({ tool })} in the terminal.
                    </Trans>
                  </p>
                </AsksFirst>
              ) : null}
              {showUninstall ? (
                <AsksFirst
                  ref={uninstall}
                  does={t`Uninstall`}
                  label={t`Uninstall ${ph({ tool })}`}
                  title={t`Uninstall ${ph({ tool })}?`}
                  onYes={() => leave('uninstall')}
                >
                  {tool === name ? null : (
                    <p>
                      <Trans comment="e.g. “Codex is the app that Fairuz uses for ChatGPT.”">
                        {ph({ tool })} is the app that Fairuz uses for {ph({ account: name })}.
                      </Trans>
                    </p>
                  )}
                  <p>
                    <Trans comment="Before an AI app is uninstalled, such as Codex">
                      Other apps on this computer won’t be able to use it either. Your chats and
                      your sign-in stay.
                    </Trans>
                  </p>
                </AsksFirst>
              ) : null}
            </span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2 ps-15 sm:ps-0">
          {showInstall ? (
            <Button
              ref={wayBack}
              disabled={pending}
              focusableWhenDisabled
              onClick={() => run({ kind: 'install' })}
            >
              <Trans context="provider setup button">Install</Trans>
            </Button>
          ) : showSignIn ? (
            <Button
              ref={wayBack}
              disabled={pending}
              focusableWhenDisabled
              onClick={() => run({ kind: 'signIn' })}
            >
              <Trans>Sign in</Trans>
            </Button>
          ) : canCancel ? (
            <Button
              variant="ghost"
              disabled={pending}
              focusableWhenDisabled
              onClick={() => run({ kind: 'cancel' })}
            >
              <Trans>Cancel</Trans>
            </Button>
          ) : showRecheck ? (
            <>
              {showReinstall ? (
                <Button
                  variant="secondary"
                  disabled={pending || checking}
                  focusableWhenDisabled
                  onClick={() => run({ kind: 'install' })}
                >
                  <Trans>Reinstall</Trans>
                </Button>
              ) : null}
              <Button
                variant="ghost"
                disabled={checking}
                focusableWhenDisabled
                onClick={checkAgain}
              >
                {checking ? (
                  <Trans>Checking…</Trans>
                ) : (
                  <Trans context="AI providers">Check again</Trans>
                )}
              </Button>
            </>
          ) : awaitingRecheck ? (
            <span className="text-xs text-stone-600">
              <Trans>Checking…</Trans>
            </span>
          ) : ready ? null : (
            <span className="text-xs text-stone-600">{t(PROVIDER_AUTH_LABELS[authStatus])}</span>
          )}
          {isSelected && ai && provider.capabilities.modelSelection ? (
            <ModelSelector variant="field" ai={ai} onChoose={chooseAi} />
          ) : null}
        </div>
      </div>

      {showHealthDetail && detail ? (
        <div className="mt-1.5 ms-15 text-xs text-stone-600">
          <p>{describeServerMessage(detail)}</p>
          <RawDetail text={detail.detail} />
          {command ? <TerminalCommand command={command} /> : null}
        </div>
      ) : null}

      {isSelected && isOllama ? (
        <p className="mt-1.5 ms-15 text-xs text-stone-600">
          <OllamaRoom />
        </p>
      ) : null}

      {/* Always there: a screen reader only announces what changes inside it. */}
      <div role="status">
        {showSetupMessage && setupState?.message ? (
          <div
            className={`mt-2 ms-15 rounded-lg px-3 py-2 text-xs ${
              setupState.phase === 'failed'
                ? 'bg-red-50 text-red-900'
                : 'bg-stone-100 text-stone-700'
            }`}
          >
            <p>{describeServerMessage(setupState.message)}</p>
            <RawDetail text={setupState.message.detail} />
            {elapsed ? (
              // Outside the live announcement: a screen reader should not read out every second.
              <p aria-live="off" className="mt-1 text-stone-600">
                <Trans comment="How long an install has been running, e.g. “Running for 2:05”">
                  Running for{' '}
                  <span dir="ltr" className="tabular-nums">
                    {elapsed}
                  </span>
                </Trans>
              </p>
            ) : null}
            {running && setupState.signInUrl ? (
              <p className="mt-1">
                <Trans>
                  Browser didn’t open?{' '}
                  <a
                    href={setupState.signInUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-stone-900 underline underline-offset-2"
                  >
                    Open the sign-in page
                  </a>
                </Trans>
              </p>
            ) : null}
            {running && setupState.acceptsCode ? (
              <SignInCode
                isSending={pending}
                onSubmit={(code) => run({ kind: 'submitCode', code })}
              />
            ) : null}
          </div>
        ) : null}
      </div>

      {isStillIn && ready ? (
        <p role="alert" className="mt-2 ms-15 text-xs text-stone-700">
          <Trans comment="After signing out changed nothing. account is an AI service, such as Claude">
            {ph({ account: name })} is still signed in. It may be using a key that is set on this
            computer.
          </Trans>
        </p>
      ) : null}

      {actionError ? (
        <p role="alert" className="mt-2 ms-15 text-xs text-red-800">
          {actionError}
        </p>
      ) : null}

      {showInstall && setup?.installCommand ? (
        <details className="mt-1.5 ms-15 text-xs text-stone-600">
          <summary className="cursor-pointer select-none">
            <Trans>Manual install</Trans>
          </summary>
          <p className="mt-1">
            <Trans>Or run the official installer in a terminal:</Trans>
          </p>
          <TerminalCommand command={setup.installCommand} />
        </details>
      ) : null}

      {authStatus === 'missing_binary' && setup?.guideUrl ? (
        <p className="mt-1.5 ms-15 text-xs text-stone-600">
          <a
            href={setup.guideUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            <Trans comment="Link to the page of an AI app that says how to install it">
              How to install it
            </Trans>
          </a>
        </p>
      ) : null}

      {warnings.length > 0 ? (
        <div className="mt-2 ms-15 space-y-1 text-xs text-amber-900">
          {warnings.map((warning, index) => (
            <p key={index} className="flex gap-1.5">
              <WarningIcon size={13} className="mt-0.5 shrink-0" />
              {describeServerMessage(warning)}
            </p>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** Vendors write their plans as `max` or `team_plus`. They are names, the same in every language. */
const planName = (plan: string) =>
  plan.charAt(0).toUpperCase() + plan.slice(1).replaceAll(/[_-]+/g, ' ');

function Account({ account: { email, plan } }: { account: ProviderAccount }) {
  const address = email ? <bdi className="wrap-anywhere">{email}</bdi> : null;
  if (!plan) return address;
  const name = <bdi>{planName(plan)}</bdi>;
  return address ? (
    <Trans comment="The account of an AI service: its email address, then the name of the plan, such as Max">
      {address}, {name} plan
    </Trans>
  ) : (
    <Trans comment="The name of a paid plan of an AI service, such as Max">{name} plan</Trans>
  );
}

/** A small button under the name, for what reaches further than Fairuz. */
function AsksFirst({
  ref,
  does,
  label,
  title,
  children,
  onYes,
}: {
  ref: Ref<HTMLButtonElement>;
  /** On the button, and again on the one that says yes. */
  does: string;
  /** Read out for the button. */
  label: string;
  title: string;
  children: ReactNode;
  onYes: () => void;
}) {
  const [asks, setAsks] = useState(false);
  const saidYes = useRef(false);
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        onClick={() => {
          // Asked again before the last answer was carried out: only the new one counts.
          saidYes.current = false;
          setAsks(true);
        }}
        className="relative z-1 cursor-pointer rounded underline underline-offset-2 hover:text-stone-950"
      >
        {does}
      </button>
      <DialogRoot
        open={asks}
        onOpenChange={setAsks}
        // Not before the question is gone: this can be done at once, and take away the button that the
        // keyboard goes back to.
        onOpenChangeComplete={(isOpen) => {
          if (isOpen || !saidYes.current) return;
          saidYes.current = false;
          onYes();
        }}
      >
        <DialogContent title={title}>
          <div className="space-y-2 text-sm text-pretty text-stone-700">{children}</div>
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
                saidYes.current = true;
                setAsks(false);
              }}
            >
              {does}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </>
  );
}
