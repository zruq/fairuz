import { useLocation, useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import {
  pluginOfPage,
  pluginPage,
  settingsAt,
  type SettingsPlace,
} from '../lib/workbench-search.ts';
import { useShownLocation } from '../lib/shown-location.ts';
import type { Plugin } from '../plugins/plugin.ts';
import { usePlugins } from '../plugins/use-plugins.ts';
import { useTabActions } from './use-workbench-tabs.ts';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Settings was opened from the page of this plugin, which closing it returns to. */
    fromPlugin?: string;
  }
}

/** Opens Settings, and goes back to where the learner was. */
export function useSettingsNavigation() {
  const navigate = useNavigate();
  const { goToFocused } = useTabActions();
  const onPlugin = useLocation({ select: (loc) => pluginOfPage(loc.pathname) ?? undefined });
  const isInSettings = useLocation({ select: (loc) => loc.pathname === '/settings' });
  const fromPlugin = useShownLocation().state.fromPlugin;
  // It can have been turned off just now.
  const cameFrom: Plugin | null = usePlugins().find(({ id }) => id === fromPlugin) ?? null;

  const openSettings = useCallback(
    (place?: SettingsPlace) => {
      void navigate({
        ...settingsAt(place),
        search: (prev) => prev,
        // From one page of Settings to another, it is still the same way back.
        state: (prev) => (isInSettings ? prev : { ...prev, fromPlugin: onPlugin }),
      });
    },
    [isInSettings, navigate, onPlugin],
  );

  const leaveSettings = useCallback(() => {
    if (cameFrom) void navigate({ ...pluginPage(cameFrom.id), search: (prev) => prev });
    else goToFocused();
  }, [cameFrom, goToFocused, navigate]);

  return { cameFrom, openSettings, leaveSettings };
}
