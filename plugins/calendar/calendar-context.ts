import {
  changeDays,
  type DayChange,
  type DaySource,
  keepDayFree,
  type Now,
  type ShownDayEntry,
  useNow,
} from 'fairuz/next';
import { createContext, useContext, useMemo } from 'react';
import { type Days, readDays } from './days';
import { type Format, useFormat } from './format';

/** What is planned on which day, and what can be done with it. */
export interface CalendarState {
  today: string;
  now: Now;
  format: Format;

  /** All there is, also what is hidden; `sources` and `days` leave that out. */
  all: readonly DaySource[];
  sources: readonly DaySource[];
  days: Days;
  /** The next thing to do today. Compared as it is: two sources can use the same id. */
  next: ShownDayEntry | null;

  setDone: (source: DaySource, entry: ShownDayEntry, isDone: boolean) => void;
  move: (source: DaySource, entries: readonly ShownDayEntry[], day: string) => void;
  /** For every project. */
  keepFree: (day: string) => void;
  studyAgain: (day: string) => void;
}

export const CalendarContext = createContext<CalendarState | null>(null);

export function useCalendar(): CalendarState {
  const value = useContext(CalendarContext);
  if (!value) throw new Error('useCalendar needs a CalendarContext');
  return value;
}

/** `hidden` leaves some out, unless there is only one. */
export function useCalendarState(
  all: readonly DaySource[],
  hidden?: ReadonlySet<string>,
): CalendarState {
  const format = useFormat();
  const now = useNow();
  const { today } = now;
  const sources = useMemo(
    () => (hidden && all.length > 1 ? all.filter(({ id }) => !hidden.has(id)) : all),
    [all, hidden],
  );
  const days = useMemo(() => readDays(sources, now), [sources, now]);

  // Fairuz says it when a change could not be made.
  const change = ({ id }: DaySource, what: DayChange) =>
    void changeDays(id, what).catch(() => undefined);
  const keep = (day: string, isFree: boolean) =>
    void keepDayFree(day, isFree).catch(() => undefined);
  return {
    today,
    now,
    format,
    all,
    sources,
    days,
    next:
      days
        .on(today)
        .sheets.flatMap((s) => s.entries)
        .find((e) => !e.isDone) ?? null,
    setDone: (source, { id }, isDone) => change(source, { kind: 'tick', id, isDone }),
    move: (source, entries, day) =>
      change(source, { kind: 'move', ids: entries.map((e) => e.id), day }),
    keepFree: (day) => keep(day, true),
    studyAgain: (day) => keep(day, false),
  };
}
