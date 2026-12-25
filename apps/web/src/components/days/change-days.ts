import { dayOf, isPluginOn } from '@fairuz/contracts';
import { MutationObserver, type QueryClient, useQueryClient } from '@tanstack/react-query';
import type { DayChange } from 'fairuz/next';
import { create } from 'zustand';
import { changedByLearner } from '../../plugins/items/change-item.ts';
import type { ItemData, ItemKind } from '../../plugins/plugin.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { allPlugins, isRunning } from '../../plugins/plugins.ts';
import { itemOfPlugins } from '../../state/plugin-items.ts';
import { settingsQueryOptions } from '../../state/query-options.ts';
import { untilSaved } from '../../state/work-under-way.ts';
import { getDayNow } from '../../state/use-day-now.ts';
import { getReadyRpcClient, keepDaysFree } from '../../state/use-workbench-data.ts';
import { keepFocus, type Place } from './focus-place.ts';
import {
  changedData,
  describeMove,
  isGone,
  type Moved,
  notPossible,
  useItemsWithDays,
} from './item-source.tsx';
import type { PlacesChanged } from './day-sources.ts';
import { useDaySources, useMovedByFreeDays } from './use-day-sources.ts';

/** What was changed in an item, and what is in it before and after, to go back. As JSON. */
interface ChangedInItem extends PlacesChanged {
  itemId: string;
  before: string;
  after: string;
  action: Moved | { kind: 'ticked'; name: string; isDone: boolean };
}

interface LastChange {
  /** Kept free or used again, and all that were kept free until then. */
  freeDays: { days: readonly string[]; isFree: boolean; before: readonly string[] } | null;
  item: ChangedInItem | null;
  place: Place;
}
const NO_PLACE: Place = { sourceId: null, items: [], days: [] };
export const NO_CHANGE: LastChange = { freeDays: null, item: null, place: NO_PLACE };

/**
 * The last change made to what is on which day, which can be undone. It stays until the app closes and
 * belongs to no page: Projects Home and the page of a plugin show the same one.
 */
export const lastChange = create<LastChange>(() => NO_CHANGE);

/** What is known already, unless something changed since. Nothing on screen may show days. */
const known = { staleTime: Infinity } as const;

/**
 * Moves or ticks something, as the learner did. When it fails, the change before can still be undone.
 * A tick is taken back by hand, so it only has an Undo when an entry other than a deadline is gone
 * after it.
 */
export async function changeDays(
  queryClient: QueryClient,
  sourceId: string,
  change: DayChange,
  from: readonly string[] = [],
): Promise<void> {
  const ids = change.kind === 'move' ? change.ids : [change.id];
  const to = change.kind === 'move' ? change.day : dayOf(new Date());
  const place = { sourceId, items: [...ids], days: [to, ...from] };
  const giveFocus = keepFocus(place);
  const item = await changeItemDays(queryClient, sourceId, change);
  if (change.kind === 'move' || item) lastChange.setState({ ...NO_CHANGE, item, place }, true);
  giveFocus();
}

/** What is there now is asked, and not what was on screen. */
async function changeItemDays(
  queryClient: QueryClient,
  itemId: string,
  change: DayChange,
): Promise<ChangedInItem | null> {
  const now = await getDayNow(queryClient);
  const { before, after, made } = await saveItem(queryClient, itemId, (of, data) =>
    changedData(of, data, change, now),
  );
  if (before === after) return null;
  if (change.kind === 'move') return { itemId, before, after, ...describeMove(made, change) };
  if (!isGone(made)) return null;
  const { isDone } = change;
  const name = made.was.find(({ id }) => id === change.id)?.title ?? '';
  const action = { kind: 'ticked' as const, name, isDone };
  return { itemId, before, after, action, nowOut: [], nowIn: [] };
}

/** An item in the sidebar: only those have days. */
async function findItem(queryClient: QueryClient, itemId: string) {
  const loaded = itemOfPlugins(queryClient, itemId)?.item;
  if (loaded) return loaded;
  const { item } = await getReadyRpcClient()
    .getPluginItem(itemId)
    .catch((err: unknown) => {
      const isGone = err instanceof RpcError && err.notice.code === 'plugin_item_not_found';
      throw isGone ? notPossible() : err;
    });
  if (item.inNote || !item.projectId) throw notPossible();
  return item;
}

/**
 * Saves what the learner did outside the view of an item, and says in the app when that failed. Gives
 * what is in it before and after, as JSON, and all that `change` made.
 */
async function saveItem<Made extends { after: ItemData }>(
  queryClient: QueryClient,
  itemId: string,
  change: (of: { pluginId: string; kind: ItemKind }, data: ItemData | null) => Made,
): Promise<{ before: string; after: string; made: Made }> {
  const mutationFn = async () => {
    const item = await findItem(queryClient, itemId);
    const { plugins } = await queryClient.fetchQuery({ ...settingsQueryOptions(true), ...known });
    const plugin = allPlugins().find(({ id }) => id === item.pluginId);
    const kind = plugin?.items?.[item.kind];
    // What is of a plugin that is off is out of sight, and stays as it is.
    if (!kind || !isRunning(plugin.id) || !isPluginOn(plugins, plugin.id)) throw notPossible();
    let made!: Made;
    const { before, after } = await untilSaved(
      changedByLearner(queryClient, plugin, { kind: item.kind, itemId }, (data) => {
        made = change({ pluginId: plugin.id, kind }, data);
        return made.after;
      }),
      plugin.id,
    );
    return { before: JSON.stringify(before), after: JSON.stringify(after), made };
  };
  return new MutationObserver(queryClient, { mutationFn }).mutate();
}

/** Keeps days free for every project, or uses them again. */
export async function changeFreeDays(
  queryClient: QueryClient,
  days: readonly string[],
  isFree: boolean,
): Promise<void> {
  const place = { ...NO_PLACE, days };
  const giveFocus = keepFocus(place);
  const { freeDays: is, changed } = await keepDaysFree(queryClient, { days, isFree });
  // All was like that already, as with a second click: then the last change is another.
  if (changed.length > 0) {
    const before = isFree ? is.filter((day) => !changed.includes(day)) : [...is, ...changed];
    const freeDays = { days: changed, isFree, before: before.toSorted() };
    lastChange.setState({ ...NO_CHANGE, freeDays, place }, true);
  }
  giveFocus();
}

/** What is being undone or dismissed, so that a second click does not do it again. */
let settling: LastChange | null = null;

/** What the last change did, until it is undone, dismissed or changed over. Null when nothing is left. */
export function useLastChange() {
  const queryClient = useQueryClient();
  const last = lastChange();
  const { now, sources } = useDaySources();
  const moved = useMovedByFreeDays(last.freeDays?.before ?? null);
  const { items } = useItemsWithDays();
  const isAsLeft = last.freeDays?.days.some(
    (day) => day >= now.today && now.freeDays.includes(day) === last.freeDays!.isFree,
  );
  const freeDays = isAsLeft ? last.freeDays : null;
  const isThere = items.some(
    ({ item, data }) => item.id === last.item?.itemId && data === last.item.after,
  );
  const item = isThere ? last.item : null;
  if (!freeDays && !item) return null;

  const settle = async (how: 'undo' | 'dismiss') => {
    if (settling === last) return;
    settling = last;
    try {
      await settleOnce(how);
    } finally {
      if (settling === last) settling = null;
    }
  };
  const settleOnce = async (how: 'undo' | 'dismiss') => {
    const giveFocus = keepFocus(last.place);
    if (freeDays && how === 'undo') {
      const days = freeDays.days.filter((day) => day >= now.today);
      await keepDaysFree(queryClient, { days, isFree: !freeDays.isFree });
    }
    if (item && how === 'undo') {
      await saveItem(queryClient, item.itemId, (_of, data) => {
        // Somebody changed it in this moment.
        if (JSON.stringify(data) !== item.after) throw notPossible();
        return { after: JSON.parse(item.before) as ItemData };
      });
    }
    // There can be another by now.
    if (lastChange.getState() === last) lastChange.setState(NO_CHANGE, true);
    giveFocus();
  };
  const nameOf = (id: string) => sources.find((source) => source.id === id)?.name ?? '';
  const places: (PlacesChanged & { name: string })[] = [
    ...(freeDays ? moved : []),
    ...(item ? [{ ...item, name: nameOf(item.itemId) }] : []),
  ];
  return {
    freeDays,
    item,
    /** What fits again, whatever it is from, and by that what no longer does. */
    nowIn: places.flatMap(({ nowIn }) => nowIn),
    out: places.flatMap(({ name, nowOut }) => (nowOut.length > 0 ? [{ name, nowOut }] : [])),
    // That it failed is said for every mutation in one place.
    undo: () => void settle('undo').catch(() => undefined),
    dismiss: () => void settle('dismiss').catch(() => undefined),
  };
}
