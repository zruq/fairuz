import type { PluginItemDetail, Project } from '@fairuz/contracts';
import { useLingui } from '@lingui/react';
import { useMemo } from 'react';
import { useDayNow } from '../../state/use-day-now.ts';
import { useFreeDaysData, useProjectsData } from '../../state/use-workbench-data.ts';
import { type PlacesChanged, placesChanged, type ShownSource, together } from './day-sources.ts';
import { itemSource, useItemsWithDays } from './item-source.tsx';

/** Everything that has days, in all projects: items of plugins that are on. */
export function useDaySources() {
  const now = useDayNow();
  const free = useFreeDaysData();
  const items = useItemsWithDays();
  const { projects, query } = useProjectsData();
  const { i18n } = useLingui();
  return {
    now,
    sources: sourcesOf(items.items, projects, now.today, now.freeDays, i18n.locale),
    isReady: free.isReady && items.isSettled && query.data !== undefined,
    /** They came, or could not be read. */
    isSettled: free.isSettled && items.isSettled && !query.isPending,
  };
}

type Asked = readonly [
  items: readonly PluginItemDetail[],
  projects: readonly Project[],
  today: string,
  freeDays: readonly string[],
  locale: string,
];

/** Each part of an entry on screen asks for them, and they are the same for all. */
let last: { asked: Asked; sources: readonly ShownSource[] } | null = null;

/** Those that were shown last, for calls outside of React. */
export const sourcesShown = (): readonly ShownSource[] => last?.sources ?? [];

function sourcesOf(...asked: Asked): readonly ShownSource[] {
  const [items, projects, today, freeDays] = asked;
  if (!last?.asked.every((one, i) => isSame(one, asked[i]!))) {
    last = { asked, sources: makeSources(items, projects, today, freeDays) };
  }
  return last.sources;
}

/** Each has lists of its own, with the same things in them. */
const isSame = (one: Asked[number], other: Asked[number]) =>
  one === other ||
  (Array.isArray(one) &&
    one.length === other.length &&
    one.every((thing, i) => thing === (other as readonly unknown[])[i]));

function makeSources(
  items: readonly PluginItemDetail[],
  projects: readonly Project[],
  today: string,
  freeDays: readonly string[],
): readonly ShownSource[] {
  const now = { today, freeDays };
  const inOrder = projects.toSorted(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  const ofItems = items.toSorted((a, b) => a.item.createdAt.localeCompare(b.item.createdAt));
  return together(
    ofItems
      .flatMap((detail) => {
        const place = inOrder.findIndex(({ id }) => id === detail.item.projectId);
        const project = inOrder[place];
        const source = project && itemSource(detail, { name: project.name, place }, now);
        return source ? [{ ...source, place }] : [];
      })
      .toSorted((a, b) => a.place - b.place),
  ).map(({ place: _place, ...source }) => source);
}

/**
 * What other days kept free have moved, by what it is from: nobody changed anything of that, so it is
 * worked out from how it would be with the days from before.
 */
export function useMovedByFreeDays(
  before: readonly string[] | null,
): readonly (PlacesChanged & { name: string })[] {
  const { sources, now } = useDaySources();
  const { items } = useItemsWithDays();
  const { projects } = useProjectsData();
  return useMemo(() => {
    if (!before) return [];
    const was = makeSources(items, projects, now.today, before);
    return sources.map(({ id, name, entries }) => ({
      name,
      ...placesChanged(was.find((source) => source.id === id)?.entries ?? [], entries),
    }));
  }, [before, items, projects, sources, now.today]);
}
