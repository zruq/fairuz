import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { isPluginOn, type PluginItemType } from '@fairuz/contracts';
import { useMutation } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  getReadyRpcClient,
  useSettingsData,
  useUpdateSettingsMutation,
} from '../state/use-workbench-data.ts';
import type { HomeWidget, PageButtonPlace, PassageButton, Plugin, PluginPage } from './plugin.ts';
import { restartWindow } from './added/restart.ts';
import { allPlugins, isAdded, isRunning, kindsOf, type NamedKind } from './plugins.ts';

/** The plugins that are on. */
export function usePlugins(): readonly Plugin[] {
  const { plugins } = useSettingsData().settings;
  const all = allPlugins();
  return useMemo(
    () => all.filter(({ id }) => isRunning(id) && isPluginOn(plugins, id)),
    [all, plugins],
  );
}

/** Turns a plugin off where it stopped. The code of one from outside goes with the window. */
export function useTurnOff(pluginId: string) {
  const updateSettings = useUpdateSettingsMutation();
  const turnOffAdded = useMutation({
    mutationFn: async () => {
      await getReadyRpcClient().turnOffPlugin(pluginId);
      await restartWindow({ without: pluginId });
    },
  });
  return {
    isPending: updateSettings.isPending || turnOffAdded.isPending,
    turnOff: () => {
      if (isAdded(pluginId)) turnOffAdded.mutate();
      else updateSettings.mutate({ plugins: { [pluginId]: false } });
    },
  };
}

/** The kinds of items that can be made and opened. */
export function useItemKinds() {
  const plugins = usePlugins();
  return useMemo(() => kindsOf(plugins), [plugins]);
}

/** The name of a plugin, also of one that is off. Its id where nothing is known of it any more. */
export function usePluginName(): (pluginId: string) => string {
  const { t } = useLingui();
  return (pluginId) => {
    const plugin = allPlugins().find(({ id }) => id === pluginId);
    return plugin ? t(plugin.name) : pluginId;
  };
}

/** Why an item can't be opened: its plugin is off. Null when that is not why. */
export function usePluginOffText(): (item: Pick<PluginItemType, 'pluginId'>) => string | null {
  const { t } = useLingui();
  const on = usePlugins();
  return ({ pluginId }) => {
    const plugin = allPlugins().find(({ id }) => id === pluginId);
    if (!plugin || on.includes(plugin)) return null;
    return t({
      message: `“${ph({ name: t(plugin.name) })}” is turned off in Settings.`,
      comment: '{name} is a plugin of the app, e.g. “Whiteboards”',
    });
  };
}

/**
 * What is drawn on by hand: steps of study plans and answers in quizzes. Null without a plugin
 * for that, and then they are done on paper.
 */
export function useDrawing(): NamedKind | null {
  return kindsOf(usePlugins().filter(({ drawing }) => drawing)).find(isForDrawing) ?? null;
}

const isForDrawing = ({ pluginId, kind }: NamedKind) =>
  allPlugins().some(({ id, drawing }) => id === pluginId && drawing === kind);

/** What plugins do with a passage that the learner selected. */
export function usePassageButtons(): (PassageButton & { pluginId: string; name: string })[] {
  const plugins = usePlugins();
  return useMemo(
    () =>
      plugins.flatMap(({ id: pluginId, selection = {} }) =>
        Object.entries(selection).map(([name, button]) => ({ ...button, pluginId, name })),
      ),
    [plugins],
  );
}

/** The plugins with a page that has a button in this place. */
export function usePagesWithButton(place: PageButtonPlace): (Plugin & { page: PluginPage })[] {
  return usePlugins().filter(
    (plugin): plugin is Plugin & { page: PluginPage } =>
      plugin.page?.buttons?.includes(place) ?? false,
  );
}

/** The plugins with something for Projects Home. */
export function useHomeWidgets(): (Plugin & { homeWidget: HomeWidget })[] {
  return usePlugins().filter(
    (plugin): plugin is Plugin & { homeWidget: HomeWidget } => plugin.homeWidget !== undefined,
  );
}
