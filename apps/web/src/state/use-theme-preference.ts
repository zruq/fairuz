import type { ThemePreference } from '@fairuz/contracts';
import { useEffect } from 'react';
import { useThemeStore, watchSystemTheme } from '../lib/theme.ts';
import { useSettingsData, useUpdateSettingsMutation } from './use-workbench-data.ts';

/**
 * Theme preference lives in server settings (the server owns state); a local cache only avoids a
 * flash of the wrong theme on startup. Server sync is mounted once in the root route via
 * `useThemeSettingsSync`; any component can call this to read or change the preference.
 */
export function useThemePreference() {
  const updateSettings = useUpdateSettingsMutation();
  const preference = useThemeStore((s) => s.preference);
  const resolved = useThemeStore((s) => s.resolved);
  const setPreference = useThemeStore((s) => s.setPreference);

  function choose(next: ThemePreference) {
    setPreference(next);
    updateSettings.mutate({ theme: next });
  }

  return { preference, resolved, choose, saveFailed: updateSettings.isError };
}

/** Applies the server's saved theme once settings load, and follows OS changes on `system`. */
export function useThemeSettingsSync(): void {
  const { settings, isReady } = useSettingsData();
  const preference = useThemeStore((s) => s.preference);
  const setPreference = useThemeStore((s) => s.setPreference);

  // Server settings win once they load.
  useEffect(() => {
    if (isReady && settings.theme !== useThemeStore.getState().preference) {
      setPreference(settings.theme);
    }
  }, [isReady, settings.theme, setPreference]);

  useEffect(() => {
    if (preference !== 'system') return;
    return watchSystemTheme(() => setPreference('system'));
  }, [preference, setPreference]);
}
