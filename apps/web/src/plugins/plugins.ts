import { OWN_DATA_KIND, PLUGIN_ITEM_TITLE_MAX_CHARS, type PluginItemType } from '@fairuz/contracts';
import { guarded } from './guarded.tsx';
import type { DataFormat, ItemKind, Plugin } from './plugin.ts';

let ours: readonly Plugin[] = [];
let plugins = ours;

/** Every plugin there is, also those that are off. */
export const allPlugins = () => plugins;

/** One from outside. Without its code only its words are there, for what it saved and did. */
export interface LoadedPlugin {
  plugin: Plugin;
  isRunning: boolean;
}

/** The ones that come with Fairuz: once, before anything asks. They use the app, so it is there first. */
export function setOurs(all: readonly Plugin[]): void {
  ours = all.map(guarded);
  plugins = ours;
}

/** Those from outside, and whether each runs in this window. */
const added = new Map<string, boolean>();
let areThere = false;

/** Once, before anything asks. Null for one that nothing is known of. */
export function addPlugins(others: readonly (LoadedPlugin | null)[]): void {
  areThere = others.length > 0;
  const known = others.filter((other) => other !== null);
  for (const { plugin, isRunning } of known) added.set(plugin.id, isRunning);
  plugins = [...plugins, ...known.map(({ plugin }) => guarded(plugin))];
}

/** The ones that come with Fairuz. */
export const ourPlugins = () => plugins.filter(({ id }) => !added.has(id));

/** Only one from outside is there without its code. */
export const isRunning = (pluginId: string) => added.get(pluginId) !== false;
export const isAdded = (pluginId: string) => added.has(pluginId);
/** Whether the code of one from outside is in this window, whatever became of its folder since. */
export const isLoaded = (pluginId: string) => added.get(pluginId) === true;
/** Also when nothing is known of any: somebody may be mending it. */
export const hasAdded = () => areThere;
export const areAddedRunning = () => [...added.values()].includes(true);

/** For tests. Returns what puts the real ones back. */
export function replacePlugins(others: readonly Plugin[]): () => void {
  plugins = others.map(guarded);
  return () => {
    plugins = ours;
  };
}

/** What the plugin of an item says about it, also when it is off. Null when there is none like it. */
export function itemKind({ pluginId, kind }: PluginItemType): ItemKind | null {
  return plugins.find(({ id }) => id === pluginId)?.items?.[kind] ?? null;
}

/** Without a word about it in its code, what a plugin keeps for itself has only had one format. */
export const ownFormat = ({ ownData }: Plugin): DataFormat => ownData ?? { version: 1 };

/** Whose format it is. Undefined for the one of a plugin that says nothing about it. */
export const pluginOf = (format: DataFormat): string | undefined =>
  plugins.find(({ items = {}, ownData }) => [ownData, ...Object.values(items)].includes(format))
    ?.id;

/** The same for the data of an item, also for what a plugin keeps for itself. */
export function formatOf(item: PluginItemType): DataFormat | null {
  if (item.kind !== OWN_DATA_KIND) return itemKind(item);
  const plugin = plugins.find(({ id }) => id === item.pluginId);
  return plugin ? ownFormat(plugin) : null;
}

/** What an item in a note is saved as: its caption, or the name its plugin has for one without. */
export function titleInNote(type: PluginItemType, caption: string): string {
  const title = caption.trim().slice(0, PLUGIN_ITEM_TITLE_MAX_CHARS).trim();
  return title || (itemKind(type)?.inNote?.defaultTitle ?? type.kind);
}

/** A kind of item and what it is saved as. */
export interface NamedKind extends PluginItemType {
  is: ItemKind;
}

export const kindsOf = (list: readonly Plugin[]): NamedKind[] =>
  list.flatMap(({ id: pluginId, items }) =>
    Object.entries(items ?? {}).map(([kind, is]) => ({ pluginId, kind, is })),
  );
