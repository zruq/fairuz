import { useOurSwitch } from '../../components/settings/plugin-switch.tsx';
import type { Plugin } from '../plugin.ts';
import { ourPlugins } from '../plugins.ts';

/** For tests: the switches of Settings, without the rest of it. */
export const PluginSwitches = () => ourPlugins().map((p) => <One key={p.id} plugin={p} />);

const One = ({ plugin }: { plugin: Plugin }) => useOurSwitch(plugin).control;
