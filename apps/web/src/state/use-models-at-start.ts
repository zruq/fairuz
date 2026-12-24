import { useQuery } from '@tanstack/react-query';
import { providerModelsQueryOptions } from './query-options.ts';
import { useEffectiveProvider, useRpcReady, useSettingsData } from './use-workbench-data.ts';

/**
 * Asks the provider in use for its models as soon as it is known, so the model button can name the
 * one that answers before the picker was ever opened. This starts the provider's CLI, so the other
 * ones are asked when the picker opens. Mounted once, in the root route.
 */
export function useModelsAtStart(): void {
  const ready = useRpcReady();
  const { effectiveProviderId, activeProvider } = useEffectiveProvider();
  // Before the settings are in, the provider in use is a guess.
  const { isSettled } = useSettingsData();
  // Nobody asked for this, so never where it could end in a sign-in.
  const isSignedIn = activeProvider?.health.authStatus === 'ready';
  useQuery(providerModelsQueryOptions(effectiveProviderId, ready && isSettled && isSignedIn));
}
