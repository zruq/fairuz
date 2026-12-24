import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { queryKeys } from './query-keys.ts';
import { useSettingsData, useUpdateSettingsMutation } from './use-workbench-data.ts';

/** The languages that spelling is checked in, and those there are. Null where the system decides. */
export function useSpelling() {
  const shell = window.fairuz?.spelling;
  const { settings } = useSettingsData();
  const update = useUpdateSettingsMutation();
  const { data: languages } = useQuery({
    queryKey: queryKeys.spellingLanguages,
    queryFn: () => shell!.languages(),
    enabled: shell !== undefined,
    staleTime: Infinity,
  });
  if (!languages) return null;
  return {
    offered: languages.offered,
    chosen: settings.spelling ?? languages.usual,
    choose: (spelling: string[]) => update.mutate({ spelling }),
    saveFailed: update.isError,
  };
}

/** Has the browser check what the settings say. Mounted once, in the root route. */
export function useSpellingSync(): void {
  const { settings, isReady } = useSettingsData();
  useEffect(() => {
    if (isReady) void window.fairuz?.spelling?.check(settings.spelling);
  }, [isReady, settings.spelling]);
}
