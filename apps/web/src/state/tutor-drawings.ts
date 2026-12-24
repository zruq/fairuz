import type { DrawingState, Drew, Resource, TutorDrawing } from '@fairuz/contracts';
import {
  type QueryClient,
  queryOptions,
  skipToken,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { create } from 'zustand';
import { queryKeys } from './query-keys.ts';
import type { ShownDrawing, ShownPassage } from './reader-focus.ts';
import { getReadyRpcClient, useRpcReady } from './use-workbench-data.ts';

const NONE: readonly TutorDrawing[] = [];
const NOT_SHOWN: readonly ShownDrawing[] = [];

export const tutorDrawingsQueryOptions = (resourceId: string | undefined, ready: boolean) =>
  queryOptions({
    queryKey: queryKeys.tutorDrawings(resourceId ?? ''),
    queryFn:
      ready && resourceId ? () => getReadyRpcClient().listTutorDrawings(resourceId) : skipToken,
    // Every change is told.
    staleTime: Infinity,
  });

/** What the learner makes of drawings: `replaced` is for the tutor. */
type Change = Exclude<DrawingState, 'replaced'>;

/** Keeps drawings of the tutor, takes them off or brings them back. It shows at once. */
async function changeTutorDrawings(
  queryClient: QueryClient,
  resourceId: string,
  ids: readonly string[],
  to: Change,
): Promise<void> {
  if (ids.length === 0) return;
  const queryKey = queryKeys.tutorDrawings(resourceId);
  // An answer from before this would undo it.
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData<TutorDrawing[]>(queryKey, (all) =>
    all?.map((drawing) => (ids.includes(drawing.id) ? { ...drawing, state: to } : drawing)),
  );
  try {
    await getReadyRpcClient().changeTutorDrawings(ids, to);
  } catch (err) {
    void queryClient.invalidateQueries({ queryKey });
    throw err;
  }
}

/** All that the tutor drew on a file, also what is not to be seen now. */
export function useTutorDrawings(resourceId: string | undefined) {
  const queryClient = useQueryClient();
  const ready = useRpcReady();
  const { data } = useQuery(tutorDrawingsQueryOptions(resourceId, ready));
  // What fails is said, like any other change that could not be saved.
  const { mutateAsync } = useMutation({
    mutationFn: ({ ids, to }: { ids: readonly string[]; to: Change }) =>
      changeTutorDrawings(queryClient, resourceId ?? '', ids, to),
  });
  const change = useCallback(
    (ids: readonly string[], to: Change) => mutateAsync({ ids, to }),
    [mutateAsync],
  );
  return { drawings: data ?? NONE, isReady: data !== undefined, change };
}

/** What a reader shows of them. */
export interface ReaderDrawings {
  /** Those to be seen on a page, the first one first: the same list until something changes. */
  onPage: (pageNum: number) => readonly TutorDrawing[];
  /** All of them. */
  seen: readonly TutorDrawing[];
  /** Those that stay, in the order of the file. */
  kept: readonly TutorDrawing[];
  /** Those that are being shown, by what asked for it: each is drawn anew for a new request. */
  playing: ReadonlyMap<string, number>;
  /** The last of them, to bring into view. */
  newest: TutorDrawing | null;
  change: (ids: readonly string[], to: Change) => Promise<void>;
}

export function useReaderDrawings(
  resource: Resource | null,
  passage: ShownPassage | null,
): ReaderDrawings {
  const { drawings, change } = useTutorDrawings(resource?.id);
  const shown = passage && 'drawings' in passage.text ? passage.text.drawings : NOT_SHOWN;
  return useMemo(() => {
    const playing = new Map(shown.map(({ id, request }) => [id, request]));
    const seen = drawings.filter(
      ({ id, state }) => state === 'kept' || (state === 'pointed' && playing.has(id)),
    );
    const pages = Map.groupBy(seen, ({ pageNum }) => pageNum);
    return {
      onPage: (pageNum) => pages.get(pageNum) ?? NONE,
      seen,
      kept: seen
        .filter(({ state }) => state === 'kept')
        .sort((a, b) => a.pageNum - b.pageNum || a.createdAt.localeCompare(b.createdAt)),
      playing,
      newest: seen.find(({ id }) => id === shown.at(-1)?.id) ?? null,
      change,
    };
  }, [drawings, shown, change]);
}

/** Which of some drawings can be shown: not those that were taken off, or never came to be. */
export function useShowable(drawings: readonly Drew[]): ReadonlySet<string> {
  const ready = useRpcReady();
  const files = [...new Set(drawings.map(({ resourceId }) => resourceId))];
  return useQueries({
    queries: files.map((resourceId) => tutorDrawingsQueryOptions(resourceId, ready)),
    combine: showableIn,
  });
}
const showableIn = (files: Array<{ data: TutorDrawing[] | undefined }>): ReadonlySet<string> =>
  new Set(
    files.flatMap(({ data = [] }) =>
      data.flatMap(({ id, state }) => (state === 'kept' || state === 'pointed' ? id : [])),
    ),
  );

/** The number of a drawing that is pointed at in a reply, and lights up on the page. */
interface LitNumber {
  drawingId: string | null;
  number: number;
}
export const useLitNumber = create<LitNumber>()(() => ({ drawingId: null, number: 0 }));
let litFor: ReturnType<typeof setTimeout> | undefined;
export function lightNumber(drawingId: string | null, number = 0): void {
  clearTimeout(litFor);
  useLitNumber.setState({ drawingId, number });
}
const MOMENT_MS = 1800;
/** After a tap: a finger does not stay over it. */
export function lightForAMoment(drawingId: string, number: number): void {
  lightNumber(drawingId, number);
  litFor = setTimeout(() => lightNumber(null), MOMENT_MS);
}
