import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../state/query-keys.ts';
import { getReadyRpcClient, useRpcReady } from '../../state/use-workbench-data.ts';

/** The plugins from outside, as their folders are now. `plugins.changed` asks again. */
export function useAddedPlugins(options: { enabled?: boolean } = {}) {
  const isReady = useRpcReady();
  return useQuery({
    queryKey: queryKeys.addedPlugins,
    queryFn: () => getReadyRpcClient().listPlugins(),
    enabled: isReady && (options.enabled ?? true),
    // The server reads the folders again: not every file system tells that something in them changed.
    refetchOnMount: 'always',
  }).data;
}
