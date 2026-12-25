import { useQueryClient } from '@tanstack/react-query';
import type { DayChange, ShownDayEntry } from 'fairuz/next';
import { useMemo } from 'react';
import { useDayFormat } from '../../lib/day-format.ts';
import { changeDays } from './change-days.ts';
import type { ShownSource } from './day-sources.ts';
import type { DaysState } from './days-context.ts';
import { readDay } from './days.ts';
import { useDaySources } from './use-day-sources.ts';

/** The days of everything there is, and what is done with it. */
export function useDaysState({ withoutOver = false } = {}): DaysState & { isSettled: boolean } {
  const format = useDayFormat();
  const { sources: all, now, isSettled } = useDaySources();
  const queryClient = useQueryClient();
  const { today } = now;
  const sources = useMemo(
    () => (withoutOver ? all.filter(({ isOver }) => !isOver) : all),
    [all, withoutOver],
  );
  const on = useMemo(() => (day: string) => readDay(sources, day, now), [sources, now]);
  // That it failed is said for every mutation in one place.
  const change = (source: ShownSource, entry: ShownDayEntry, what: DayChange) =>
    void changeDays(queryClient, source.id, what, entry.day ? [entry.day] : []).catch(
      () => undefined,
    );
  return {
    isSettled,
    today,
    format,
    sources,
    on,
    next:
      on(today)
        .sheets.flatMap((s) => s.entries)
        .find((e) => !e.isDone) ?? null,
    setDone: (source, entry, isDone) =>
      change(source, entry, { kind: 'tick', id: entry.id, isDone }),
    move: (source, entry, day) => change(source, entry, { kind: 'move', ids: [entry.id], day }),
  };
}
