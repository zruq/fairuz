import type { PdfPageHits } from '@fairuz/contracts';
import { QueriesObserver, type QueryObserverResult } from '@tanstack/react-query';
import { expect, it } from 'vite-plus/test';
import { createAppQueryClient } from './query-client.ts';
import { allPageHits, pdfSearchQueryOptions } from './query-options.ts';
import type { RpcClientLike } from './workbench-store.ts';

it('offers to ask again for the pages of a PDF that did not come', async () => {
  let works = false;
  const asked: string[] = [];
  const client = {
    searchPdfPages: async (_: string, resourceId: string) => {
      asked.push(resourceId);
      if (resourceId === 'b' && !works) throw new Error('no answer');
      return { resourceId, total: 1, hits: [{ pageNum: 3, excerpt: 'A group.' }] };
    },
  } as unknown as RpcClientLike;
  const ids = ['a', 'b'];
  const queryClient = createAppQueryClient();
  const observer = new QueriesObserver(
    queryClient,
    ids.map((id) => pdfSearchQueryOptions('project', id, 'group', true, client)),
  );
  const pages = () =>
    allPageHits(ids, observer.getCurrentResult() as Array<QueryObserverResult<PdfPageHits>>);
  const stop = observer.subscribe(() => {});
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  expect(pages().isPending).toBe(true);
  await settle();
  expect([...pages().hits.keys()]).toEqual(['a']);
  expect([...pages().retries.keys()]).toEqual(['b']);
  expect(pages().isPending).toBe(false);

  works = true;
  pages().retries.get('b')?.();
  await settle();
  expect([...pages().hits.keys()]).toEqual(['a', 'b']);
  expect(pages().retries.size).toBe(0);
  // Only the one that failed.
  expect(asked).toEqual(['a', 'b', 'b']);
  stop();
  queryClient.clear();
});
