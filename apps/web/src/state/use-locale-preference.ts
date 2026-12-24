import type { UiLocalePreference } from '@fairuz/contracts';
import { useEffect } from 'react';
import { useLocaleStore, watchSystemLocale } from '../lib/locale.ts';
import { useSettingsData, useUpdateSettingsMutation } from './use-workbench-data.ts';

/**
 * UI language lives in server settings (the server owns state); a local cache only avoids a flash
 * of the wrong language on startup. Server sync is mounted once in the root route via
 * `useLocaleSettingsSync`; any component can call this to read or change the preference.
 */
export function useLocalePreference() {
  const updateSettings = useUpdateSettingsMutation();
  const preference = useLocaleStore((s) => s.preference);
  const resolved = useLocaleStore((s) => s.resolved);
  const setPreference = useLocaleStore((s) => s.setPreference);

  function choose(next: UiLocalePreference) {
    setPreference(next);
    updateSettings.mutate({ locale: next });
  }

  return { preference, resolved, choose, saveFailed: updateSettings.isError };
}

/** Applies the server's saved language once settings load, and follows OS changes on `system`. */
export function useLocaleSettingsSync(): void {
  const { settings, isReady } = useSettingsData();
  const preference = useLocaleStore((s) => s.preference);
  const setPreference = useLocaleStore((s) => s.setPreference);

  // Server settings win once they load.
  useEffect(() => {
    if (isReady && settings.locale !== useLocaleStore.getState().preference) {
      setPreference(settings.locale);
    }
  }, [isReady, settings.locale, setPreference]);

  useEffect(() => {
    if (preference !== 'system') return;
    return watchSystemLocale(() => setPreference('system'));
  }, [preference, setPreference]);
}
