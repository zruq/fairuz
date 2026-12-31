import { msg } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { isDay, type PluginItemDetail, type WorkPart } from '@fairuz/contracts';
import { useMemo } from 'react';
import type { DayChange, Now, ShownDayEntry, StartEntryProps } from 'fairuz/next';
import { i18n } from '../../i18n/i18n.ts';
import { writeDown } from '../../plugins/added/errors.ts';
import { openTab } from '../../plugins/api/going.ts';
import { StartWork, useWork } from '../../plugins/api/work.tsx';
import { copyOf, isItemData, itemForPlugin, savedData } from '../../plugins/items/item-content.ts';
import { workPartsOf } from '../../plugins/items/work-parts.ts';
import type { ItemData, ItemKind } from '../../plugins/plugin.ts';
import { PluginPart } from '../../plugins/plugin-part.tsx';
import { itemKind } from '../../plugins/plugins.ts';
import { itemDisplayTitle } from '../../lib/default-titles.ts';
import { usePages } from '../../lib/pages-text.ts';
import { usePlugins } from '../../plugins/use-plugins.ts';
import { useItemsOfPlugins } from '../../state/plugin-items.ts';
import { ownNow } from '../../state/use-day-now.ts';
import { useStartName } from '../guide/step-parts.tsx';
import { Button } from '../ui/button.tsx';
import {
  type FoundSource,
  hueOf,
  isOver,
  type PlacesChanged,
  placesChanged,
  readEntries,
} from './day-sources.ts';

/** An item of a plugin among what has days: what its `days` gives, and what is done with it. */

type DaysOfItem = Pick<FoundSource, 'entries' | 'time' | 'hasStopped'>;

const NOTHING: DaysOfItem = { entries: [], time: null, hasStopped: false };

/** The items of all plugins that are on and have days, with what is in them. */
export function useItemsWithDays() {
  const plugins = usePlugins();
  const ids = useMemo(
    () =>
      plugins
        .filter(({ items = {} }) => Object.values(items).some(({ next }) => next?.days))
        .map(({ id }) => id),
    [plugins],
  );
  return useItemsOfPlugins(ids);
}

/** What a plugin gave for an item, for as long as nothing has changed that it depends on. */
const given = new WeakMap<PluginItemDetail, { by: ItemKind; key: string; days: DaysOfItem }>();

/** Null for an item that has no days, or that only a newer version of its plugin can read. */
export function itemSource(
  detail: PluginItemDetail,
  project: { name: string; place: number },
  now: Now,
): FoundSource | null {
  const { item } = detail;
  const kind = itemKind(item);
  if (!kind?.next?.days || !item.projectId || (item.dataVersion ?? 0) > kind.version) return null;
  // What it says is in the language of the app.
  const key = [i18n.locale, now.today, ...now.freeDays].join(' ');
  let last = given.get(detail);
  if (last?.by !== kind || last.key !== key) {
    last = { by: kind, key, days: askFor(detail, kind, now) };
    given.set(detail, last);
  }
  return {
    ...last.days,
    id: item.id,
    projectId: item.projectId,
    projectName: project.name,
    title: itemDisplayTitle(item),
    hue: hueOf(project.place),
    isOver: isOver(last.days.entries, now.today),
  };
}

function askFor({ item, data }: PluginItemDetail, kind: ItemKind, now: Now): DaysOfItem {
  try {
    const saved = savedData(kind, data, item.dataVersion);
    if (!saved) return NOTHING;
    const { problem, ...days } = entriesOf(kind, saved, now);
    if (problem !== undefined) say(problem, item.pluginId);
    return { ...days, hasStopped: false };
  } catch (err) {
    say(err, item.pluginId);
    return { ...NOTHING, hasStopped: true };
  }
}

/** Throws when the plugin does. */
function entriesOf(kind: ItemKind, data: ItemData, now: Now) {
  const { days, changeDay } = kind.next!;
  return readEntries(days!(copyOf(data), ownNow(now)), now, !!changeDay);
}

function say(err: unknown, pluginId: string): void {
  console.error('[fairuz] a plugin failed with the days of an item:', err);
  writeDown(err, { pluginId });
}

/** Whether they can do this with what is there now. */
export function isPossible(
  entries: readonly ShownDayEntry[],
  change: DayChange,
  { today }: Now,
): boolean {
  const find = (id: string) => entries.find((entry) => entry.id === id);
  if (change.kind === 'tick') return find(change.id)?.canTick ?? false;
  const { ids, day } = change;
  return (
    isDay(day) &&
    day >= today &&
    ids.length > 0 &&
    ids.map(find).every((entry) => entry?.canMove && (!entry.until || day <= entry.until))
  );
}

/** Said when it can't be done, whoever it was that refused. */
export const notPossible = () =>
  new Error(
    i18n._(msg`This could not be changed. It may be different by now, or the day has passed.`),
  );

/** What was in an item and what is in it now, as days show it. */
interface EntriesOfChange {
  was: readonly ShownDayEntry[];
  is: readonly ShownDayEntry[];
}

/**
 * What the data is once they did this. Throws, in their words, when that can't be. What the plugin
 * gives is read as it will be from then on: what would leave no days to show is a mistake of the
 * plugin, and is not saved over what they have. Nothing has to be asked of the plugin after that.
 */
export function changedData(
  { kind, pluginId }: { kind: ItemKind; pluginId: string },
  data: ItemData | null,
  change: DayChange,
  now: Now,
): EntriesOfChange & { after: ItemData } {
  const ask = <T,>(what: () => T): T => {
    try {
      return what();
    } catch (err) {
      say(err, pluginId);
      throw notPossible();
    }
  };
  if (!data) throw notPossible();
  const was = ask(() => entriesOf(kind, data, now));
  if (!isPossible(was.entries, change, now)) throw notPossible();
  return ask(() => {
    const after: unknown = kind.next!.changeDay!(copyOf(data), change, ownNow(now));
    if (!isItemData(after)) throw new TypeError('`changeDay` gave no data of an item.');
    const is = entriesOf(kind, after, now);
    if (is.problem !== undefined && was.problem === undefined) throw is.problem;
    // What is ticked off can be all there was, and then a plugin may have nothing more to show.
    const mayBeGone = change.kind === 'tick' && change.isDone;
    if (is.entries.length === 0 && !mayBeGone) {
      throw new Error('changeDay: `days` gives no entries for the data it gave.');
    }
    return { after, was: was.entries, is: is.entries };
  });
}

/**
 * What of the work is no longer there after a tick, so that it can't be taken back by hand. That a
 * deadline goes with what it was for is how it should be.
 */
export const isGone = ({ was, is }: EntriesOfChange): boolean =>
  was.some(({ id, isDeadline }) => !isDeadline && !is.some((entry) => entry.id === id));

/** That something was moved: `name` is the first of it, and `more` others went along. */
export interface Moved {
  kind: 'moved';
  name: string;
  more: number;
  day: string;
  /** Where the first of them was until then. */
  from: string | null;
  /** What comes after it has other days as well, such as the later steps of a topic. */
  later: boolean;
}

/** What moving something did, for the learner. */
export function describeMove(
  { was: before, is: now }: EntriesOfChange,
  { ids, day }: Extract<DayChange, { kind: 'move' }>,
): { action: Moved } & PlacesChanged {
  const was = new Map(before.map((e) => [e.id, e]));
  const first = was.get(ids[0]!);
  const name = (now.find((e) => e.id === ids[0]) ?? first)?.title ?? '';
  // Such as the later steps of a topic.
  const later = now.some(({ id, day: its, isDone }) => {
    const last = was.get(id)?.day;
    return !isDone && !ids.includes(id) && last && its && its !== last;
  });
  return {
    action: { kind: 'moved', name, more: ids.length - 1, day, from: first?.day ?? null, later },
    ...placesChanged(before, now),
  };
}

// ─── What is drawn of it ─────────────────────────────────────────────────────────────────────────

function useItem(itemId: string): PluginItemDetail | undefined {
  return useItemsWithDays().items.find(({ item }) => item.id === itemId);
}

/** The part of an item with the id of an entry, which its button then begins. */
const partOf = (detail: PluginItemDetail, entryId: string): WorkPart | null => {
  const kind = itemKind(detail.item);
  if (!kind?.next?.work) return null;
  const { parts } = partsNow(detail, kind);
  return parts.find(({ id }) => id === entryId) ?? null;
};
const partsGiven = new WeakMap<PluginItemDetail, { by: ItemKind; parts: WorkPart[] }>();
function partsNow(detail: PluginItemDetail, kind: ItemKind): { parts: WorkPart[] } {
  let last = partsGiven.get(detail);
  if (last?.by !== kind) {
    last = { by: kind, parts: [] };
    try {
      const saved = savedData(kind, detail.data, detail.item.dataVersion);
      // What is wrong with one was said when the item was saved.
      if (saved) last.parts = workPartsOf(kind, copyOf(saved)).parts;
    } catch (err) {
      say(err, detail.item.pluginId);
    }
    partsGiven.set(detail, last);
  }
  return last;
}

/** Whether what an item has on a day can be worked on with the tutor. */
export function useIsPart(): (itemId: string, entryId: string) => boolean {
  const { items } = useItemsWithDays();
  return (itemId, entryId) => {
    const detail = items.find(({ item }) => item.id === itemId);
    return detail !== undefined && partOf(detail, entryId) !== null;
  };
}

/** The pages it is about, where that is known, by their names in the open project. */
export function EntryPages({ sourceId, entryId }: { sourceId: string; entryId: string }) {
  const detail = useItem(sourceId);
  const pagesText = usePages();
  const pages = detail && partOf(detail, entryId)?.pages;
  return pages ? <span className="shrink-0 tabular-nums">{pagesText(pages)}</span> : null;
}

/** Begins the entry with the tutor where it can be worked on. What has no such part opens. */
export function StartItem({ sourceId, entryId, ...button }: StartEntryProps) {
  const detail = useItem(sourceId);
  const begun = useWork(sourceId);
  const startName = useStartName();
  if (!detail?.item.projectId) return null;
  const { id, projectId } = detail.item;
  const part = partOf(detail, entryId);
  if (part) {
    const isGoing = begun?.get(entryId)?.isUnderWay ?? false;
    const label = startName({ title: part.title, isGoing });
    return <StartWork itemId={id} partId={entryId} aria-label={label} {...button} />;
  }
  return (
    <Button {...button} onClick={() => void openTab(projectId, { kind: 'plugin_item', id })}>
      <Trans>Open</Trans>
    </Button>
  );
}

/** What the plugin has to say of an entry, if it has. */
export function MoreOfItem({ sourceId, entryId }: { sourceId: string; entryId: string }) {
  const detail = useItem(sourceId);
  const kind = detail && itemKind(detail.item);
  const DayView = kind?.next?.DayView;
  if (!detail || !DayView) return null;
  const { item, data } = detail;
  const saved = savedData(kind, data, item.dataVersion);
  return saved ? (
    <PluginPart pluginId={item.pluginId}>
      <DayView item={itemForPlugin(item)} data={copyOf(saved)} entryId={entryId} />
    </PluginPart>
  ) : null;
}
