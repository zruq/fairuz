import type { MessageDescriptor } from '@lingui/core';
import { msg, ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  type ProviderDescriptor,
  type ProviderId,
  type ProviderSetupState,
} from '@fairuz/contracts';
import { useIsFetching } from '@tanstack/react-query';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { describeServerMessage } from '../../lib/server-messages.ts';
import { connectAi, useConnectAiStore } from '../../state/connect-ai.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { isProviderReady } from '../../state/provider-selection.ts';
import { useDefaultAi } from '../../state/chat-ai.ts';
import { useLookAgain } from '../../state/use-look-again.ts';
import {
  useEffectiveProvider,
  useProviderSetupMutation,
  useProviderSetupStates,
  useProvidersData,
  useRefreshProviders,
  useUpdateSettingsMutation,
} from '../../state/use-workbench-data.ts';
import { ModelSelector } from '../composer/model-selector.tsx';
import {
  DOUBLE_CLICK_MS,
  OllamaRoom,
  RawDetail,
  SignInCode,
  useElapsed,
  useIsOllama,
} from '../settings/setup-parts.tsx';
import { Button } from '../ui/button.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { ProviderIcon } from '../ui/provider-icon.tsx';
import './ai-picker.css';

/** What of the learner's each one uses. */
const ACCOUNTS: Record<ProviderId, MessageDescriptor> = {
  antigravity_cli: msg`Your Google account`,
  claude_code: msg({
    message: 'Your Claude Pro or Max plan',
    comment: 'Claude Pro and Claude Max are names of paid subscription plans; keep them as is',
  }),
  codex_cli: msg`Your ChatGPT account`,
  opencode: msg({
    message: 'Your API keys or local models',
    comment: 'What the app OpenCode uses to reach an AI. Local models run on this computer',
  }),
};

/**
 * The AI the learner already uses, as answers to a question. One click on an account does all of it:
 * its app is set up, the sign-in page opens, and `onConnected` follows. Everything else about
 * providers is in Settings.
 */
export function AiPicker({
  isCompact = false,
  onBusy,
  onConnected,
  children,
}: {
  /** In a chat beside a document, where there is less room and the message box has the model. */
  isCompact?: boolean;
  onBusy?: (isBusy: boolean) => void;
  onConnected?: () => void;
  /** Under the accounts, while none of them is being connected. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const { effectiveProviderId, providers, isChecking } = useEffectiveProvider();
  const { lookedAt } = useProvidersData();
  const { ai, choose: chooseAi } = useDefaultAi();
  const isOllama = useIsOllama(ai);
  const { connecting, connected, failed } = useConnectAiStore();
  const setups = useProviderSetupStates();
  const { mutate: setUp } = useProviderSetupMutation();
  const { mutate: updateSettings } = useUpdateSettingsMutation();
  const refreshProviders = useRefreshProviders();

  const running = setups.find(({ phase }) => phase === 'running')?.providerId;
  const busyId = connecting?.providerId ?? running ?? null;
  const choose = (providerId: ProviderId) => updateSettings({ preferredProviderId: providerId });
  // Those connected before this was on screen are nothing new.
  const [connectedBefore] = useState(connected);
  const tellConnected = useEffectEvent(() => onConnected?.());
  useEffect(() => {
    if (connected && connected !== connectedBefore) tellConnected();
  }, [connected, connectedBefore]);
  useEffect(() => onBusy?.(busyId !== null), [busyId, onBusy]);

  // A model of another account was picked: its row has the picker now, and gets the keyboard back.
  const rows = useRef<HTMLDivElement>(null);
  const movesOn = useRef(false);
  useEffect(() => {
    if (!movesOn.current) return;
    movesOn.current = false;
    rows.current?.querySelector<HTMLElement>('[data-chosen] .fairuz-field')?.focus();
  }, [effectiveProviderId]);

  useLookAgain();

  if (providers.length === 0) {
    return (
      <p className="ai-looking">
        {isChecking ? (
          <Trans>Looking for AI apps on this computer…</Trans>
        ) : (
          // The window says what went wrong.
          <button type="button" className="ai-link" onClick={() => void refreshProviders()}>
            <Trans context="AI providers">Check again</Trans>
          </button>
        )}
      </p>
    );
  }
  const isChosen = (id: ProviderId) => busyId === null && effectiveProviderId === id;
  /** Only of the one that is chosen: listing the models of a CLI starts it. */
  const modelOf = ({ id, capabilities }: ProviderDescriptor) =>
    !isCompact && isChosen(id) && ai?.providerId === id && capabilities.modelSelection ? (
      <ModelSelector
        variant="field"
        ai={ai}
        onChoose={(picked) => {
          movesOn.current = picked.providerId !== id;
          chooseAi(picked);
        }}
      />
    ) : null;
  return (
    <div className="ai" data-compact={isCompact || undefined}>
      <div ref={rows} role="group" aria-label={t`AI providers`} className="ai-rows">
        {providers.map((provider) => {
          const { id } = provider;
          return (
            <Account
              key={provider.id}
              provider={provider}
              setup={setups.find(({ providerId }) => providerId === provider.id)}
              lookedAt={lookedAt}
              problem={failed?.providerId === provider.id ? failed.message : null}
              isCompact={isCompact}
              isChosen={isChosen(provider.id)}
              isOllama={isChosen(provider.id) && isOllama}
              model={modelOf(provider)}
              isBusy={busyId === provider.id}
              isAway={busyId !== null && busyId !== provider.id}
              onChoose={() => choose(provider.id)}
              onConnect={(step) => connectAi(id, step)}
              onLookAgain={() => void refreshProviders()}
              onCode={(code) => setUp({ kind: 'submitCode', providerId: id, code })}
              onStop={() => {
                // Stop stands where the row was clicked: a double click must not reach it.
                if (Date.now() - (connecting?.since ?? 0) < DOUBLE_CLICK_MS) return;
                setUp({ kind: 'cancel', providerId: id });
              }}
            />
          );
        })}
      </div>
      {busyId ? null : children}
    </div>
  );
}

function Account({
  provider,
  setup,
  lookedAt,
  problem,
  isCompact,
  isChosen,
  isOllama,
  model,
  isBusy,
  isAway,
  onChoose,
  onConnect,
  onLookAgain,
  onCode,
  onStop,
}: {
  provider: ProviderDescriptor;
  setup: ProviderSetupState | undefined;
  /** When the provider was last looked at. */
  lookedAt: number;
  /** Why it did not start. */
  problem: string | null;
  isCompact: boolean;
  isChosen: boolean;
  /** A model of Ollama answers. */
  isOllama: boolean;
  /** Which model of it answers, to change. */
  model: ReactNode;
  isBusy: boolean;
  isAway: boolean;
  onChoose: () => void;
  onConnect: (step: 'install' | 'sign_in') => void;
  onLookAgain: () => void;
  onCode: (code: string) => void;
  onStop: () => void;
}) {
  const { t } = useLingui();
  const { id, health } = provider;
  const isReady = isProviderReady(provider);
  const isRunning = setup?.phase === 'running';
  const isLooking = useIsFetching({ queryKey: queryKeys.providers }) > 0;
  const hasSucceeded = setup?.phase === 'succeeded';
  // It was set up or signed in to, and the look after that failed: what is known is from before.
  const isOutdated = hasSucceeded && Date.parse(setup.updatedAt) > lookedAt;
  // One that is there but does not start is mended by its installer.
  const isMissing = !isOutdated && (health.authStatus === 'missing_binary' || !health.available);
  const canSetUp = isMissing && provider.setup?.canInstall === true;
  const canSignIn =
    !canSetUp &&
    !isOutdated &&
    health.authStatus === 'unauthenticated' &&
    provider.setup?.canSignIn === true;
  // Its check failed, this system has no installer for it, or the next step is one for a terminal.
  const canLookAgain = !isReady && !canSetUp && !canSignIn;
  const hasFailed = !isBusy && !isAway && !isReady && setup?.phase === 'failed';
  // It went well, and still it does not answer.
  const told = isOutdated
    ? setup.message
    : hasSucceeded || health.authStatus === 'unknown' || health.command
      ? (health.detail ?? setup?.message)
      : null;

  const stop =
    isBusy && isRunning ? (
      <Button variant="ghost" onClick={onStop}>
        <Trans>Stop</Trans>
      </Button>
    ) : null;
  let state: ReactNode;
  // The model says that it is ready, too.
  if (isBusy || model) state = null;
  else if (isReady) state = <Ready />;
  else if (canSetUp) state = <Trans comment="An AI that Fairuz can install">Set up</Trans>;
  else if (canSignIn) state = <Trans>Sign in</Trans>;
  else if (isLooking || health.authStatus === 'checking') state = <Trans>Checking…</Trans>;
  else state = <Trans context="AI providers">Check again</Trans>;

  return (
    <Row
      id={id}
      name={provider.displayName}
      isCompact={isCompact}
      isChosen={isChosen || isBusy}
      isAway={isAway}
      isBusy={isBusy}
      state={state}
      beside={stop ?? model}
      onPick={() => {
        if (isReady) onChoose();
        else if (canSetUp) onConnect('install');
        else if (canSignIn) onConnect('sign_in');
        else if (canLookAgain) onLookAgain();
      }}
      more={
        isBusy && isRunning ? (
          <>
            {setup.signInUrl ? (
              <p>
                <a
                  href={setup.signInUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ai-link"
                >
                  <Trans comment="Link to a sign-in page that should have opened in the browser">
                    The page didn’t open?
                  </Trans>
                </a>
              </p>
            ) : null}
            {setup.acceptsCode ? <SignInCode isSending={false} onSubmit={onCode} /> : null}
          </>
        ) : isOllama ? (
          <p>
            <OllamaRoom />
          </p>
        ) : !isReady && (problem || hasFailed) ? (
          <div role="alert">
            <p className="ai-problem">
              {problem ?? (setup?.message ? describeServerMessage(setup.message) : null)}
            </p>
            <RawDetail text={problem ? undefined : setup?.message?.detail} />
            {setup?.operation === 'install' && provider.setup?.installCommand ? (
              <>
                <p className="mt-2">
                  <Trans>Or run the official installer in a terminal:</Trans>
                </p>
                <code dir="ltr">{provider.setup.installCommand}</code>
              </>
            ) : null}
          </div>
        ) : !isReady && !isBusy && !isAway && told ? (
          <>
            <p>{describeServerMessage(told)}</p>
            {health.command && !isOutdated ? <code dir="ltr">{health.command}</code> : null}
          </>
        ) : !isReady && !isBusy && !isAway && provider.setup?.guideUrl ? (
          <p>
            <a
              href={provider.setup.guideUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ai-link"
            >
              <Trans comment="Link to the page of an AI app that says how to install it">
                How to install it
              </Trans>
            </a>
          </p>
        ) : null
      }
    >
      {isBusy ? <Progress setup={setup} /> : t(ACCOUNTS[id])}
    </Row>
  );
}

function Ready() {
  return (
    <>
      <CheckIcon size={14} />
      <Trans context="provider status">Ready</Trans>
    </>
  );
}

function Progress({ setup }: { setup: ProviderSetupState | undefined }) {
  const format = useFormatters();
  const isInstalling = setup?.phase === 'running' && setup.operation === 'install';
  const elapsed = useElapsed(setup?.startedAt, isInstalling);
  if (isInstalling) {
    const { message } = setup;
    const megabytes = message?.code === 'setup_installing' ? message.params.downloadMb : null;
    return (
      <>
        {typeof megabytes === 'number' ? (
          <Trans comment="While an AI app is installed; size is a number of megabytes">
            Setting it up, only this once: about {ph({ size: format.number(megabytes) })} MB
          </Trans>
        ) : (
          <Trans comment="While an AI app is installed">Setting it up, only this once</Trans>
        )}
        {elapsed ? (
          // Outside the live announcement: a screen reader should not read out every second.
          <span aria-live="off" dir="ltr" className="ai-time">
            {elapsed}
          </span>
        ) : null}
      </>
    );
  }
  if (setup?.phase === 'running' && setup.operation === 'sign_in') {
    return <Trans>Sign in in your browser</Trans>;
  }
  return <Trans>Checking…</Trans>;
}

/** One answer: a line that is a button as a whole. */
function Row({
  id,
  name,
  isCompact,
  isChosen,
  isAway,
  isBusy = false,
  state,
  beside,
  more,
  onPick,
  children,
}: {
  id: ProviderId;
  name: string;
  isCompact: boolean;
  isChosen: boolean;
  /** Another one is being connected. */
  isAway: boolean;
  isBusy?: boolean;
  state: ReactNode;
  /** A button of its own in the same line. */
  beside?: ReactNode;
  /** Under it, for what has buttons of its own. */
  more?: ReactNode;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <div className="ai-row" data-chosen={isChosen || undefined} data-away={isAway || undefined}>
      <div className="ai-line">
        <button
          type="button"
          // Not `disabled`, which would take the keyboard's focus away.
          aria-disabled={isBusy || isAway || undefined}
          aria-pressed={isChosen}
          onClick={() => {
            if (!isBusy && !isAway) onPick();
          }}
          className="ai-pick"
        >
          <ProviderIcon providerId={id} size={isCompact ? 18 : 24} />
          <span className="min-w-0 flex-1">
            <strong>{name}</strong>
            <small role="status">{children}</small>
          </span>
          {state ? <span className="ai-state">{state}</span> : null}
        </button>
        {beside}
      </div>
      {more ? <div className="ai-more">{more}</div> : null}
    </div>
  );
}
