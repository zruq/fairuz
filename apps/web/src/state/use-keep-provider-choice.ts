import { useEffect } from 'react';
import { providerToAdopt } from './provider-selection.ts';
import {
  useProvidersData,
  useSettingsData,
  useUpdateSettingsMutation,
} from './use-workbench-data.ts';

/**
 * Until the learner picks a tutor, the first one that is ready becomes their choice. Otherwise it
 * would change by itself whenever another AI app gets installed or signed in. Mounted once, in the
 * root route.
 */
export function useKeepProviderChoice(): void {
  const { providers, isReady: providersReady } = useProvidersData();
  const { settings, isReady: settingsReady } = useSettingsData();
  const { mutate, isError } = useUpdateSettingsMutation();
  const adopted =
    providersReady && settingsReady && !isError ? providerToAdopt({ providers, settings }) : null;
  useEffect(() => {
    if (adopted) mutate({ preferredProviderId: adopted });
  }, [adopted, mutate]);
}
