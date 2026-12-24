// @vitest-environment jsdom
import type { Resource, TutorDrawing } from '@fairuz/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { queryKeys } from './query-keys.ts';
import type { ShownPassage } from './reader-focus.ts';
import { type ReaderDrawings, useReaderDrawings } from './tutor-drawings.ts';
import { workbenchStore } from './workbench-store.ts';

const drawing = (id: string, state: TutorDrawing['state'], pageNum = 1): TutorDrawing => ({
  id,
  resourceId: 'book',
  pageNum,
  threadId: null,
  state,
  items: [{ kind: 'ring', on: { in: 'page', box: { x: 0, y: 0, width: 0.1, height: 0.1 } } }],
  papers: [],
  createdAt: `2026-12-26T00:00:0${id.length}.000Z`,
});
const showing = (text: ShownPassage['text'], request = 1): ShownPassage => ({
  page: 1,
  text,
  isBrief: false,
  seen: true,
  request,
});

const drawn = (...ids: string[]) => ({
  drawings: ids.map((id, i) => ({ id, request: i + 1 })),
});

let root: Root;
let cache: QueryClient;
let drawings: ReaderDrawings;
const change = vi.fn(async () => {});
function Reader({ passage }: { passage: ShownPassage | null }) {
  drawings = useReaderDrawings({ id: 'book' } as Resource, passage);
  return null;
}
const show = (passage: ShownPassage | null) =>
  act(() =>
    root.render(
      <QueryClientProvider client={cache}>
        <Reader passage={passage} />
      </QueryClientProvider>,
    ),
  );
const onPage = (pageNum: number) => drawings.onPage(pageNum).map(({ id }) => id);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  change.mockReset();
  change.mockResolvedValue(undefined);
  workbenchStore.setState({
    rpcClient: new Proxy({ changeTutorDrawings: change } as unknown as FairuzRpcClient, {
      get: (own, name) => (Reflect.get(own, name) as unknown) ?? (() => new Promise(() => {})),
    }),
  });
  cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(queryKeys.tutorDrawings('book'), [
    drawing('kept', 'kept'),
    drawing('points', 'pointed'),
    drawing('gone', 'removed'),
    drawing('other', 'pointed'),
    drawing('before', 'replaced'),
    drawing('later', 'kept', 9),
  ]);
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it('shows those that stay, and one that points only while it is shown', () => {
  show(null);
  expect(onPage(1)).toEqual(['kept']);
  expect(drawings.kept.map(({ id }) => id)).toEqual(['kept', 'later']);
  show(showing(drawn('points')));
  expect(onPage(1)).toEqual(['kept', 'points']);
  expect(drawings.newest?.id).toBe('points');
  expect(drawings.playing.get('points')).toBe(1);
  // Two of one reply.
  show(showing(drawn('points', 'other')));
  expect(onPage(1)).toEqual(['kept', 'points', 'other']);
  show(showing({ query: 'a search' }));
  expect(onPage(1)).toEqual(['kept']);
  // What the learner took off stays off, whatever asks for it.
  show(showing(drawn('gone')));
  expect(onPage(1)).toEqual(['kept']);
});

it('keeps and takes off at once, and says what could not be saved', async () => {
  show(showing(drawn('points')));
  await act(() => drawings.change(['points'], 'kept'));
  show(null);
  expect(onPage(1)).toEqual(['kept', 'points']);
  change.mockRejectedValue(new Error('no server'));
  let failed: unknown;
  await act(() => drawings.change(['kept'], 'removed').catch((err: unknown) => (failed = err)));
  expect(failed).toBeInstanceOf(Error);
  // It is asked for anew, so that what is there comes back.
  expect(cache.getQueryState(queryKeys.tutorDrawings('book'))!.isInvalidated).toBe(true);
});
