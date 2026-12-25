import type * as next from 'fairuz/next';
import type { DaySource, EntryProps, PickDayProps, StartEntryProps } from 'fairuz/next';
import { changeDays as change, changeFreeDays } from '../../components/days/change-days.ts';
import { DaysContext } from '../../components/days/days-context.ts';
import * as parts from '../../components/days/popups.tsx';
import { sourcesShown, useDaySources } from '../../components/days/use-day-sources.ts';
import { useDaysState } from '../../components/days/use-days-state.ts';
import { DayPicker } from '../../components/ui/day-picker.tsx';
import { getDayNow, ownNow } from '../../state/use-day-now.ts';
import { keepDaysFree } from '../../state/use-workbench-data.ts';
import { theApp } from './the-app.ts';

/** What has days, for plugins that show it: the same that Projects Home shows. */

export function useDays(): readonly DaySource[] | undefined {
  const { sources, isReady } = useDaySources();
  return isReady ? sources : undefined;
}

export const getNow: typeof next.getNow = async () => ownNow(await getDayNow(theApp().queryClient));

const find = (sourceId: string) => sourcesShown().find(({ id }) => id === sourceId);

export const changeDays: typeof next.changeDays = (sourceId, what) => {
  const ids = what.kind === 'move' ? what.ids : [what.id];
  const from = find(sourceId)?.entries.filter(({ id }) => ids.includes(id)) ?? [];
  const days = from.flatMap(({ day }) => day ?? []);
  return change(theApp().queryClient, sourceId, what, days);
};

export const keepDayFree: typeof next.keepDayFree = async (day, isFree, itemId) => {
  const days = typeof day === 'string' ? [day] : [...new Set(day)];
  if (days.length === 0) return;
  const { queryClient } = theApp();
  if (itemId === undefined) await changeFreeDays(queryClient, days, isFree);
  else await keepDaysFree(queryClient, { days, isFree, cameWith: itemId });
};

export function PickDay({ days, ...of }: PickDayProps) {
  return <DayPicker {...of} days={days && new Set(days)} />;
}

export function openDays(sourceId: string): void {
  const source = find(sourceId);
  if (source) parts.openSource(source);
}

function useEntry({ sourceId, entryId }: EntryProps) {
  const { sources } = useDaySources();
  const source = sources.find(({ id }) => id === sourceId);
  const entry = source?.entries.find(({ id }) => id === entryId);
  return source && entry ? { source, entry } : null;
}

export function StartEntry({ variant, className, ...of }: StartEntryProps) {
  const found = useEntry(of);
  return found ? <parts.StartEntry {...found} variant={variant} className={className} /> : null;
}

export function EntryFacts({ className, ...of }: EntryProps) {
  const found = useEntry(of);
  const state = useDaysState();
  return found ? (
    <DaysContext value={state}>
      <parts.EntryFacts {...found} className={className} />
    </DaysContext>
  ) : null;
}

export function EntryDetails({ className, ...of }: EntryProps) {
  const found = useEntry(of);
  const state = useDaysState();
  return found ? (
    <DaysContext value={state}>
      <div className={className}>
        <parts.EntryDetails {...found} />
      </div>
    </DaysContext>
  ) : null;
}
