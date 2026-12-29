import { ph } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ProviderId } from '@fairuz/contracts';
import { inShownOrder, providerShortName } from '../../lib/provider-names.ts';
import { useLookAgain } from '../../state/use-look-again.ts';
import {
  useEffectiveProvider,
  useProviderSetupStates,
  useRefreshProviders,
  useUpdateSettingsMutation,
} from '../../state/use-workbench-data.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { Button } from '../ui/button.tsx';
import { ProviderRow } from './provider-row.tsx';
import { SaveFailed } from './settings-section.tsx';

/** Every AI the learner can study with, and which one is their tutor. */
export function ProviderList() {
  const connected = useWorkbenchStore((s) => s.connection.status === 'connected');
  const { effectiveProviderId, providers, settings, isChecking } = useEffectiveProvider();
  const setupStates = useProviderSetupStates();
  const refreshProviders = useRefreshProviders();
  useLookAgain();
  const updateSettings = useUpdateSettingsMutation();
  // The learner's choice stopped working, and another provider quietly answers in its place.
  const chosenId = settings.preferredProviderId;
  const standIn =
    chosenId && effectiveProviderId && chosenId !== effectiveProviderId && providers.length > 0
      ? {
          id: effectiveProviderId,
          chosen: providerShortName(chosenId),
          current: providerShortName(effectiveProviderId),
        }
      : null;

  function choose(providerId: ProviderId) {
    updateSettings.mutate({ preferredProviderId: providerId });
  }

  if (providers.length === 0) {
    return (
      <div className="py-4 text-sm text-stone-600">
        {!connected ? (
          <Trans>Your AI providers appear here once Fairuz is connected.</Trans>
        ) : isChecking ? (
          <Trans>Looking for AI apps on this computer…</Trans>
        ) : (
          // The window says what went wrong.
          <Button variant="secondary" onClick={() => void refreshProviders()}>
            <Trans context="AI providers">Check again</Trans>
          </Button>
        )}
      </div>
    );
  }

  return (
    <div>
      {standIn ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-sm text-amber-900">
            <Trans comment="chosen and current are names of AI services, e.g. Claude and ChatGPT">
              You chose {ph({ chosen: standIn.chosen })}, but it isn’t ready.{' '}
              {ph({ current: standIn.current })} answers until it is.
            </Trans>
          </p>
          <Button variant="secondary" onClick={() => choose(standIn.id)}>
            <Trans comment="Button that stops waiting for the chosen AI service. current is the name of the one answering now, e.g. ChatGPT">
              Keep {ph({ current: standIn.current })}
            </Trans>
          </Button>
        </div>
      ) : !effectiveProviderId ? (
        <p className="mb-3 text-sm text-amber-900">
          <Trans>
            Set one of these up to start. If you already pay for one, sign in to that one.
          </Trans>
        </p>
      ) : null}

      <ul>
        {inShownOrder(providers).map((provider) => (
          <ProviderRow
            key={provider.id}
            provider={provider}
            setupState={setupStates.find((state) => state.providerId === provider.id)}
            isSelected={effectiveProviderId === provider.id}
            onSelect={() => choose(provider.id)}
          />
        ))}
      </ul>

      {updateSettings.isError ? <SaveFailed /> : null}
    </div>
  );
}
