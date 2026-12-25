import { isPluginOn } from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import type { Plugin } from '../../plugins/plugin.ts';
import { useSettingsData, useUpdateSettingsMutation } from '../../state/use-workbench-data.ts';
import { Switch } from '../ui/switch.tsx';

/** Turns one that comes with Fairuz on and off, which counts at once. */
export function useOurSwitch({ id, name }: Plugin) {
  const { t } = useLingui();
  const { settings } = useSettingsData();
  const updateSettings = useUpdateSettingsMutation();
  const isOn = isPluginOn(settings.plugins, id);
  return {
    isOn,
    saveFailed: updateSettings.isError,
    control: (
      <Switch
        label={t(name)}
        checked={isOn}
        onChange={(next) => updateSettings.mutate({ plugins: { [id]: next } })}
      />
    ),
  };
}
