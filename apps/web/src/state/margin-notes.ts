import type { MarginNoteOnPage } from '@fairuz/contracts';
import { skipToken, useQuery } from '@tanstack/react-query';
import { queryKeys } from './query-keys.ts';
import { getReadyRpcClient, useRpcReady } from './use-workbench-data.ts';

/** The notes that items of plugins have on the pages of a project's files now. */
export function useMarginNotesData(projectId: string | null | undefined): {
  notes: readonly MarginNoteOnPage[] | undefined;
  isError: boolean;
  isLoading: boolean;
} {
  const ready = useRpcReady();
  const { data, isError, isLoading } = useQuery({
    queryKey: queryKeys.marginNotes(projectId),
    queryFn: ready && projectId ? () => getReadyRpcClient().listMarginNotes(projectId) : skipToken,
    // Without it a card has its words, and a question before deleting says nothing of notes.
    meta: { suppressGlobalError: true },
  });
  return { notes: data, isError, isLoading };
}

/** How many marks in the margins would have nothing left without this item. Null until it is known. */
export function useNotesGoingWith(item: { id: string; projectId: string | null }): number | null {
  const { notes = [], isLoading } = useMarginNotesData(item.projectId);
  if (isLoading) return null;
  return new Set(
    notes.flatMap(({ itemId, cropId, goesWithItem }) =>
      itemId === item.id && goesWithItem ? [cropId] : [],
    ),
  ).size;
}
