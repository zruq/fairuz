import type { PluginItemDetail } from '@fairuz/contracts';
import { useLingui } from '@lingui/react';
import type { Now, Standing } from 'fairuz/next';
import { useMemo } from 'react';
import { i18n } from '../../i18n/i18n.ts';
import { itemDisplayTitle } from '../../lib/default-titles.ts';
import { writeDown } from '../../plugins/added/errors.ts';
import { copyOf, savedData } from '../../plugins/items/item-content.ts';
import type { ItemKind } from '../../plugins/plugin.ts';
import { itemKind } from '../../plugins/plugins.ts';
import { usePlugins } from '../../plugins/use-plugins.ts';
import { useItemsOfPlugins } from '../../state/plugin-items.ts';

/** Of more dots there is nothing to see in a line, and longer words are cut there anyway. */
export const MAX_DOTS = 100;
const MAX_OF = 40;
const MAX_TEXT = 60;

/** How somebody stands with something of a project, with a key for what it is of. */
export interface StandingOf extends Standing {
  key: string;
  projectId: string;
  /** What it is of, which only a line with several says. */
  title: string;
}

/** What a plugin said of an item, for as long as nothing has changed that it depends on. */
const said = new WeakMap<PluginItemDetail, { by: ItemKind; key: string; is: StandingOf | null }>();

function standingOfItem(detail: PluginItemDetail, now: Now): StandingOf | null {
  const kind = itemKind(detail.item);
  if (!kind?.next?.standing || (detail.item.dataVersion ?? 0) > kind.version) return null;
  // What it says is in the language of the app.
  const key = [i18n.locale, now.today, ...now.freeDays].join(' ');
  let last = said.get(detail);
  if (last?.by !== kind || last.key !== key) {
    const { id, projectId } = detail.item;
    const is = projectId && askFor(detail, kind, now);
    const title = itemDisplayTitle(detail.item);
    last = { by: kind, key, is: is ? { ...is, key: id, projectId, title } : null };
    said.set(detail, last);
  }
  return last.is;
}

/** When the plugin fails, only this item has nothing. */
function askFor({ item, data }: PluginItemDetail, kind: ItemKind, now: Now): Standing | null {
  try {
    const saved = savedData(kind, data, item.dataVersion);
    const own = { ...now, freeDays: [...now.freeDays] };
    const given = saved && kind.next!.standing!(copyOf(saved), own);
    if (!given) return null;
    const { of, text, dots = [] } = given;
    const isText = (value: unknown) => typeof value === 'string' && value.trim() !== '';
    if (!isText(of) || !isText(text) || !Array.isArray(dots)) {
      throw new TypeError('standing: it has a text in `of` and in `text`, and `dots` are a list.');
    }
    return {
      of: of.slice(0, MAX_OF),
      text: text.slice(0, MAX_TEXT),
      dots: dots.slice(0, MAX_DOTS),
    };
  } catch (err) {
    console.error('[fairuz] a plugin could not say how somebody stands with an item:', err);
    writeDown(err, { pluginId: item.pluginId });
    return null;
  }
}

/** Of all projects: what the items of plugins that are on say. */
export function useStandings(now: Now) {
  const plugins = usePlugins();
  const ids = useMemo(
    () =>
      plugins
        .filter(({ items = {} }) => Object.values(items).some(({ next }) => next?.standing))
        .map(({ id }) => id),
    [plugins],
  );
  const { items, isSettled } = useItemsOfPlugins(ids);
  // Drawn again when the language changes.
  useLingui();
  return { standings: standingsOf(items, now), isSettled };
}

/** Those of last time: what is made of them is kept for as long as the list is the same. */
let last: readonly StandingOf[] = [];

function standingsOf(items: readonly PluginItemDetail[], now: Now): readonly StandingOf[] {
  const all = items
    .filter(({ item }) => !item.inNote)
    .toSorted((a, b) => a.item.createdAt.localeCompare(b.item.createdAt))
    .flatMap((detail) => standingOfItem(detail, now) ?? []);
  if (all.length !== last.length || all.some((one, i) => one !== last[i])) last = all;
  return last;
}
