import { dayOf, type Now } from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useToday } from '../lib/day-format.ts';
import { freeDaysQueryOptions, useFreeDaysData } from './use-workbench-data.ts';

/**
 * What days depend on: the learner's day, and those they keep free. Null until those are loaded, for
 * what would be on the wrong day without them.
 */
export function useLoadedNow(): Now | null {
  const now = useDayNow();
  return useFreeDaysData().isReady ? now : null;
}

/** The same with no days kept free until then. */
export function useDayNow(): Now {
  const today = useToday();
  const { freeDays } = useFreeDaysData();
  return useMemo(() => ({ today, freeDays }), [today, freeDays]);
}

/** For what is no component. Free days that are known already are not asked for again. */
export async function getDayNow(queryClient: QueryClient): Promise<Now> {
  const freeDays = await queryClient.fetchQuery({ ...freeDaysQueryOptions, staleTime: Infinity });
  return { today: dayOf(new Date()), freeDays };
}

/** A plugin only ever gets one of its own: it may change it. */
export const ownNow = ({ today, freeDays }: Now): Now => ({ today, freeDays: [...freeDays] });
