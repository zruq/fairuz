import {
  isPartUnderWay,
  isSamePart,
  isSameSource,
  stepOfPart,
  type WorkPart,
  type WorkPlace,
  type WorkPlaceInWindow,
  type WorkRef,
  type WorkSource,
} from '@fairuz/contracts';
import { type QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { queryKeys } from './query-keys.ts';
import { getReadyRpcClient, useRpcReady } from './use-workbench-data.ts';

/** Where the learner is with what they work on with the tutor, in all projects. */

const NONE: readonly WorkPlaceInWindow[] = [];

export const workPlacesQueryOptions = queryOptions({
  queryKey: queryKeys.workPlaces,
  queryFn: () => getReadyRpcClient().listWorkPlaces(),
  // What opens once they came or could not be read asks for them too. That must not begin it again.
  retryOnMount: false,
});
export function useWorkPlaces() {
  const query = useQuery({ ...workPlacesQueryOptions, enabled: useRpcReady() });
  return { places: query.data ?? NONE, isSettled: !query.isPending };
}

/** Of one item. */
export function usePlacesOf({ kind, id }: WorkSource): readonly WorkPlaceInWindow[] {
  const { places } = useWorkPlaces();
  return useMemo(
    () => places.filter(({ source }) => isSameSource(source, { kind, id })),
    [places, kind, id],
  );
}

/**
 * The server says so with every change, so the list is only asked for again when what somebody works on
 * may be out of sight now, or be there again (`askForWorkPlaces`).
 */
export function cacheWorkPlace(queryClient: QueryClient, place: WorkPlaceInWindow): void {
  queryClient.setQueryData<WorkPlaceInWindow[]>(
    queryKeys.workPlaces,
    (prev) => prev && [...prev.filter((each) => !isSamePart(each, place)), place],
  );
}

/** A plugin was turned on or off, or something was deleted that a step may be done in. */
export const askForWorkPlaces = (queryClient: QueryClient): void =>
  void queryClient.invalidateQueries({ queryKey: queryKeys.workPlaces });

/** Something that the learner began to work on with the tutor, as it is now. */
export interface BegunPart extends WorkRef {
  projectId: string;
  part: WorkPart;
  place: WorkPlace;
}

/** What a place is in. Null once that is gone, or out of sight. */
export function begunPart({ part, ...place }: WorkPlaceInWindow): BegunPart | null {
  const { source, partId, projectId } = place;
  return part && { source, partId, projectId, part, place };
}

/** All that was begun, in every project. Many things on screen ask, and get the same list. */
const begunIn = new WeakMap<readonly WorkPlaceInWindow[], readonly BegunPart[]>();
export function useBegunParts(): readonly BegunPart[] {
  const { places } = useWorkPlaces();
  const parts = begunIn.get(places) ?? places.flatMap((place) => begunPart(place) ?? []);
  begunIn.set(places, parts);
  return parts;
}

/** The chats of what they work on in a project at a step that is done in this item. */
export function chatsOfStepsIn(
  queryClient: QueryClient,
  projectId: string,
  itemId: string | null,
): string[] {
  const places = queryClient.getQueryData<WorkPlaceInWindow[]>(queryKeys.workPlaces) ?? [];
  return places.flatMap(({ part, ...place }) => {
    if (!part || place.projectId !== projectId || !isPartUnderWay(part, place)) return [];
    const { doneIn } = stepOfPart(part, place);
    const isHere = doneIn !== null && 'itemId' in doneIn && doneIn.itemId === itemId;
    return isHere && place.threadId ? [place.threadId] : [];
  });
}
