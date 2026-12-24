import type { ProviderDescriptor, ProviderSetupState, SetupProviderId } from '@fairuz/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import { create } from 'zustand';
import { isProviderReady } from './provider-selection.ts';
import { providersQueryOptions } from './query-options.ts';
import {
  useProviderSetupMutation,
  useProviderSetupStates,
  useRpcReady,
  useUpdateSettingsMutation,
} from './use-workbench-data.ts';

type ConnectStep = 'install' | 'sign_in';

/** The account the learner picked, and how far connecting it is. */
export interface Connecting {
  providerId: SetupProviderId;
  step: ConnectStep;
  /** When this step was asked for. */
  since: number;
}

/** What comes after a step: another one, the end, or nothing more that Fairuz can do by itself. */
export type NextStep = 'wait' | 'sign_in' | 'connected' | 'give_up';

/** Whether the provider was looked at since the step ended, which tells what it led to. */
export type Look = 'awaited' | 'done' | 'failed';

/**
 * Installing leads to signing in, and that to an AI that can be used, without a click in between.
 */
export function nextStep({
  connecting,
  provider,
  setup,
  look,
}: {
  connecting: Connecting;
  provider: ProviderDescriptor;
  setup: ProviderSetupState | undefined;
  look: Look;
}): NextStep {
  if (setup?.operation !== connecting.step) {
    // It speaks of what was before this, or the learner has begun something else in Settings.
    const isLater = Date.parse(setup?.startedAt ?? '') > connecting.since;
    return isLater ? 'give_up' : 'wait';
  }
  // The end of an earlier try, until this one has begun.
  if (Date.parse(setup.updatedAt) < connecting.since) return 'wait';
  if (setup.phase === 'failed' || setup.phase === 'cancelled') return 'give_up';
  if (setup.phase !== 'succeeded' || look === 'awaited') return 'wait';
  // Nobody knows what it led to. The learner can have it looked at again.
  if (look === 'failed') return 'give_up';
  const { available, authStatus } = provider.health;
  if (authStatus === 'checking') return 'wait';
  // An app that was only just installed is hardly signed in when it cannot say.
  const isSignInNext =
    provider.setup?.canSignIn === true &&
    (authStatus === 'unauthenticated' || (available && authStatus === 'unknown'));
  if (connecting.step === 'install' && isSignInNext) return 'sign_in';
  return isProviderReady(provider) ? 'connected' : 'give_up';
}

interface ConnectAiState {
  connecting: Connecting | null;
  /** The last one that was connected this way. Another object each time. */
  connected: { providerId: SetupProviderId } | null;
  /** Why the last try did not even start. */
  failed: { providerId: SetupProviderId; message: string } | null;
}
export const useConnectAiStore = create<ConnectAiState>()(() => ({
  connecting: null,
  connected: null,
  failed: null,
}));

/** One click on an account sets its app up, signs in, and makes it the one that answers. */
export const connectAi = (providerId: SetupProviderId, step: ConnectStep): void =>
  useConnectAiStore.setState({
    connecting: { providerId, step, since: Date.now() },
    failed: null,
  });

/**
 * Leads from one step to the next, wherever the learner is by then: skipping the first steps does
 * not stop it, nor does the question that goes as soon as somebody can answer. Mounted once, in the
 * root route.
 */
export function useConnectAi(): void {
  const connecting = useConnectAiStore((s) => s.connecting);
  const { data, dataUpdatedAt, errorUpdatedAt, isFetching } = useQuery(
    providersQueryOptions(useRpcReady()),
  );
  const setups = useProviderSetupStates();
  const { mutate } = useProviderSetupMutation();
  const { mutate: updateSettings } = useUpdateSettingsMutation();

  useEffect(() => {
    if (!connecting) return;
    const { providerId, step } = connecting;
    mutate(
      { kind: step === 'install' ? 'install' : 'signIn', providerId },
      {
        onError: ({ message }) =>
          useConnectAiStore.setState({ connecting: null, failed: { providerId, message } }),
      },
    );
  }, [connecting, mutate]);

  const provider = data?.providers.find(({ id }) => id === connecting?.providerId);
  const setup = setups.find(({ providerId }) => providerId === connecting?.providerId);
  const goOn = useEffectEvent(() => {
    if (!connecting || !provider) return;
    const { providerId } = connecting;
    const endedAt = Date.parse(setup?.updatedAt ?? '');
    let look: Look = 'awaited';
    if (!isFetching && dataUpdatedAt >= endedAt) look = 'done';
    else if (!isFetching && errorUpdatedAt >= endedAt) look = 'failed';
    const next = nextStep({ connecting, provider, setup, look });
    if (next === 'sign_in') connectAi(providerId, 'sign_in');
    else if (next === 'give_up') useConnectAiStore.setState({ connecting: null });
    else if (next === 'connected') {
      updateSettings({ preferredProviderId: providerId });
      useConnectAiStore.setState({ connecting: null, connected: { providerId } });
    }
  });
  useEffect(() => {
    goOn();
  }, [connecting, provider, setup, isFetching, dataUpdatedAt, errorUpdatedAt]);
}
