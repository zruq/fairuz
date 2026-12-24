import type { DaySource } from 'fairuz/next';
import { createContext, useContext, useState } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { CalendarState } from './calendar-context';
import { addDays, monthAfter, monthBefore, monthOf } from './days';

export const VIEWS = ['week', 'month', 'agenda'] as const;
export type CalendarView = (typeof VIEWS)[number];

interface CalendarLook {
  view: CalendarView;
  /** What is hidden, by its id, until the app closes. */
  hidden: ReadonlySet<string>;
}

/** The calendar opens as it was last looked at. */
export const useCalendarLook = create<CalendarLook>()(
  persist((): CalendarLook => ({ view: 'week', hidden: new Set() }), {
    name: 'fairuz.calendar',
    storage: createJSONStorage(() => window.localStorage),
    partialize: ({ view }) => ({ view }),
    merge: (saved, current) => {
      const view = VIEWS.find((v) => v === (saved as Partial<CalendarLook> | undefined)?.view);
      return view ? { ...current, view } : current;
    },
  }),
);

/** Which days the learner looks at, and how. */
export interface CalendarViewState {
  view: CalendarView;
  setView: (view: CalendarView) => void;
  /** The day the week or month shown is around. */
  cursor: string;
  /** First day of the week shown. */
  first: string;
  /** First day of the first small month. */
  month: string;
  /** Goes a week or a month back (-1) or on (1). */
  step: (by: number) => void;
  goToday: () => void;
  /** Shows a day without leaving the view, if the view can show it. */
  jump: (day: string) => void;
  /**
   * The day the agenda was last asked to go to, until the view changes; a new object each time, so
   * the same day can be asked for twice.
   */
  target: { day: string } | null;
  openWeek: (day: string) => void;
  isHidden: (source: DaySource) => boolean;
  toggle: (source: DaySource) => void;
}

export const CalendarViewContext = createContext<CalendarViewState | null>(null);

export function useCalendarView(): CalendarViewState {
  const value = useContext(CalendarViewContext);
  if (!value) throw new Error('useCalendarView needs a CalendarViewContext');
  return value;
}

export function useCalendarViewState({
  today,
  format,
  all,
}: Pick<CalendarState, 'today' | 'format' | 'all'>): CalendarViewState {
  const { view, hidden } = useCalendarLook();
  // Null follows today, also past midnight.
  const [cursorDay, setCursor] = useState<string | null>(null);
  const [firstMonth, setFirstMonth] = useState<string | null>(null);
  const [target, setTarget] = useState<{ day: string } | null>(null);
  const cursor = cursorDay ?? today;
  const month = firstMonth ?? monthOf(today);

  const setView = (next: CalendarView) => {
    useCalendarLook.setState({ view: next });
    setTarget(null);
  };
  /** The small months only move when the day is in neither, so that they stay under the mouse. */
  const goTo = (day: string) => {
    setCursor(day);
    if (![month, monthAfter(month)].includes(monthOf(day))) setFirstMonth(monthOf(day));
  };

  return {
    view,
    setView,
    cursor,
    first: format.weekStart(cursor),
    month,
    step: (by) =>
      goTo(
        view === 'month'
          ? by < 0
            ? monthBefore(cursor)
            : monthAfter(cursor)
          : addDays(cursor, by * 7),
      ),
    goToday: () => {
      setCursor(null);
      setFirstMonth(null);
      setTarget({ day: today });
    },
    jump: (day) => {
      goTo(day);
      if (view !== 'agenda') return;
      // The agenda starts today.
      if (day < today) setView('week');
      else setTarget({ day });
    },
    target,
    openWeek: (day) => {
      goTo(day);
      setView('week');
    },
    // The only project cannot be hidden, nor stay so once the others are gone.
    isHidden: ({ id }) => all.length > 1 && hidden.has(id),
    toggle: ({ id }) => {
      const next = new Set(hidden);
      if (!next.delete(id)) next.add(id);
      useCalendarLook.setState({ hidden: next });
    },
  };
}
