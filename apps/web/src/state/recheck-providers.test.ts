import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vite-plus/test';
import { queryKeys } from './query-keys.ts';
import { recheckProviders } from './use-workbench-data.ts';
import { type RpcClientLike, workbenchStore } from './workbench-store.ts';

it('looks for the CLIs again even while a routine refresh is under way', async () => {
  const listProviders = vi.fn(() => Promise.resolve([]));
  workbenchStore.setState({ rpcClient: { listProviders } as unknown as RpcClientLike });
  const queryClient = new QueryClient();
  void queryClient
    .fetchQuery({ queryKey: queryKeys.providers, queryFn: () => new Promise(() => {}) })
    .catch(() => undefined);

  await Promise.race([recheckProviders(queryClient), new Promise((r) => setTimeout(r, 1000))]);

  expect(listProviders).toHaveBeenCalledExactlyOnceWith(true);
  expect(queryClient.getQueryData(queryKeys.providers)).toEqual([]);
});
