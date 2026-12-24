import type { InkStroke, RpcServerEvent } from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from './query-keys.ts';

/**
 * The ink of a file, by page, as this window shows it. A page without ink is not in it, and the
 * strokes of a page stay the same list until it changes.
 */
export type InkOfFile = ReadonlyMap<number, readonly InkStroke[]>;
export const NO_INK: InkOfFile = new Map();

/** What this window calls itself, so that it does not take its own changes for those of another. */
export const INK_WINDOW = crypto.randomUUID();

const inOrder = (a: InkStroke, b: InkStroke): number =>
  a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1;

export const inkOf = (strokes: readonly InkStroke[]): InkOfFile =>
  changeInk(NO_INK, { add: strokes, remove: [] });

/** An added stroke that is there already takes the place of itself, as when it was tidied. */
export function changeInk(
  ink: InkOfFile,
  { add, remove }: { add: readonly InkStroke[]; remove: readonly string[] },
): InkOfFile {
  if (add.length === 0 && remove.length === 0) return ink;
  const gone = new Set([...remove, ...add.map(({ id }) => id)]);
  const added = Map.groupBy(add, ({ pageNum }) => pageNum);
  const pages = new Map<number, readonly InkStroke[]>();
  for (const [pageNum, before] of ink) {
    const kept = before.some(({ id }) => gone.has(id))
      ? before.filter(({ id }) => !gone.has(id))
      : before;
    if (kept.length > 0) pages.set(pageNum, kept);
  }
  for (const [pageNum, strokes] of added) {
    pages.set(pageNum, [...(pages.get(pageNum) ?? []), ...strokes].sort(inOrder));
  }
  return pages;
}

/**
 * Counts what the server was told and what it told, for each file. What it answered to a question
 * asked before that is out of date.
 */
const moments = new Map<string, number>();
export const inkMoment = (resourceId: string): number => moments.get(resourceId) ?? 0;
export function inkMoved(resourceId: string): void {
  moments.set(resourceId, inkMoment(resourceId) + 1);
}

/** Something was drawn or erased, in this window or in another. */
export function receiveInk(
  queryClient: QueryClient,
  event: Extract<RpcServerEvent, { kind: 'ink.changed' }>,
): void {
  if (event.from === INK_WINDOW) return;
  inkMoved(event.resourceId);
  updateInk(queryClient, event.resourceId, (ink) => changeInk(ink, event));
}

/** Changes what is shown. Nothing happens for a file whose ink was not asked for yet. */
export function updateInk(
  queryClient: QueryClient,
  resourceId: string,
  change: (ink: InkOfFile) => InkOfFile,
): void {
  queryClient.setQueryData<InkOfFile>(queryKeys.ink(resourceId), (ink) => ink && change(ink));
}
