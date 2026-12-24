import type { GuidedReading } from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from './query-keys.ts';

/** Puts a reading in the list of its project, in place of how it was. A chat has only one. */
export function cacheGuidedReading(queryClient: QueryClient, reading: GuidedReading): void {
  queryClient.setQueryData<GuidedReading[]>(
    queryKeys.guidedReadings(reading.projectId),
    (prev) => prev && [...prev.filter(({ threadId }) => threadId !== reading.threadId), reading],
  );
}
