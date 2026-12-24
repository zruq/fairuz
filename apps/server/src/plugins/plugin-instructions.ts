import type { PluginItem, PluginManifest } from '@fairuz/contracts';
import { quoteUntrustedTitle } from '../providers/untrusted-title.ts';

/** What the system prompt says of the plugins that are on. */
export const pluginInstructions = (on: readonly PluginManifest[]): string =>
  on.map(({ instructions }) => (instructions ? ` ${instructions}` : '')).join('');

const MOST_ITEMS_NAMED = 5;

/**
 * What the tutor does by itself with what plugins saved in a project: the names of those there
 * are, the last changed first, and what their plugin says to do with them. Without it the tutor
 * would only learn that there is one by looking. `items` are those that are shown.
 */
export function pluginItemsPointer(
  on: readonly PluginManifest[],
  items: readonly PluginItem[],
): string | null {
  const lines = on.flatMap(({ id, aboutItems = {} }) =>
    Object.entries(aboutItems).flatMap(([kind, { plural, instructions }]) => {
      const its = items
        .filter((item) => item.pluginId === id && item.kind === kind)
        .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, MOST_ITEMS_NAMED);
      if (its.length === 0) return [];
      const names = its.map(
        ({ id: itemId, title }) => `${quoteUntrustedTitle(title)} (itemId=${itemId})`,
      );
      return [`[${plural} in this project: ${names.join(', ')}. ${instructions}]`];
    }),
  );
  return lines.join('\n') || null;
}

/**
 * For a session that still has an earlier prompt: what is different since, for each plugin. `before`
 * are the ones that were on, as they were, or null when that is not known anymore, as after a
 * restart. Then it says how things are. `all` is what there is now, on or off.
 */
export function changedPlugins(
  all: readonly PluginManifest[],
  before: readonly PluginManifest[] | null,
  isOn: (pluginId: string) => boolean,
): string | null {
  const now = new Map(all.map((plugin) => [plugin.id, plugin]));
  // One that was removed is off like any other.
  const removed = (before ?? []).filter(({ id }) => !now.has(id));
  const lines = [...all, ...removed].flatMap((plugin) => {
    const was = before?.find(({ id }) => id === plugin.id);
    const is = now.has(plugin.id) && isOn(plugin.id) ? plugin : undefined;
    if (!hasSomething(was ?? plugin) && !hasSomething(is ?? plugin)) return [];
    if (before && JSON.stringify(was) === JSON.stringify(is)) return [];

    const { name, instructions } = is ?? was ?? plugin;
    const tools = namesOf(is);
    const gone = namesOf(was ?? (is ? undefined : plugin)).filter((tool) => !tools.includes(tool));
    const lost = gone.length > 0 ? `${gone.join(', ')} ${gone.length > 1 ? 'are' : 'is'} gone` : '';
    if (!is) {
      return [`[The plugin ${name} is off now${lost && `: ${lost}`}. Go on without it.]`];
    }
    const has = [tools.length > 0 ? `you have ${tools.join(', ')}` : '', lost].filter(Boolean);
    const what = `${was ? 'was changed' : 'is on'}${has.length > 0 ? `: ${has.join('; ')}` : ''}`;
    return [`[The plugin ${name} ${what}.${instructions ? ` ${instructions}` : ''}]`];
  });
  return lines.length > 0 ? lines.join('\n') : null;
}

const namesOf = (plugin?: PluginManifest) => (plugin?.tools ?? []).map(({ name }) => name);

/** Nothing for the tutor changes with one that gives it nothing. */
const hasSomething = ({ tools = [], instructions }: PluginManifest) =>
  tools.length > 0 || Boolean(instructions);
