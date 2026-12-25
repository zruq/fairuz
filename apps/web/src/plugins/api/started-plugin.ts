import type { Plugin } from '../plugin.ts';
import { allPlugins } from '../plugins.ts';

/** The plugin that asks. It is not known yet while its own file is being read. */
export function startedPlugin(pluginId: string): Plugin {
  const found = allPlugins().find(({ id }) => id === pluginId);
  if (!found)
    throw new Error('This plugin has not started yet. Call this from a component or later.');
  return found;
}
