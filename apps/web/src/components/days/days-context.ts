import { createContext, useContext } from 'react';
import type { ShownDayEntry } from 'fairuz/next';
import type { DayFormat } from '../../lib/day-format.ts';
import type { ShownSource } from './day-sources.ts';
import type { DayInfo } from './days.ts';

/** What is on which day, and what can be done with it: wherever core shows days. */
export interface DaysState {
  today: string;
  format: DayFormat;

  sources: readonly ShownSource[];
  on: (day: string) => DayInfo;
  /** The next thing to do today. Compared as it is: two sources can use the same id. */
  next: ShownDayEntry | null;

  setDone: (source: ShownSource, entry: ShownDayEntry, isDone: boolean) => void;
  move: (source: ShownSource, entry: ShownDayEntry, day: string) => void;
}

export const DaysContext = createContext<DaysState | null>(null);

export function useDaysHere(): DaysState {
  const value = useContext(DaysContext);
  if (!value) throw new Error('useDaysHere needs a DaysContext');
  return value;
}
