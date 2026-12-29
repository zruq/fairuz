import type { InterfaceSize } from '@fairuz/contracts';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { queryKeys } from './query-keys.ts';

export const interfaceSizeQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.interfaceSize,
    queryFn: () => window.fairuz!.interfaceSize!.get(),
    enabled: window.fairuz?.interfaceSize !== undefined,
    // Its keys work on every page, and nobody listens on the others.
    staleTime: 0,
  });

/** How large everything in the window is. The shell keeps it, and its keys change it as well. */
export function useInterfaceSize() {
  const shell = window.fairuz?.interfaceSize;
  const queryClient = useQueryClient();
  const { data: size = null } = useQuery(interfaceSizeQueryOptions());
  useEffect(
    () =>
      shell?.onChange((next) => {
        // An answer that is still on its way is older.
        void queryClient.cancelQueries({ queryKey: queryKeys.interfaceSize });
        queryClient.setQueryData(queryKeys.interfaceSize, next);
      }),
    [shell, queryClient],
  );
  return { size, choose: (next: InterfaceSize) => void shell?.set(next) };
}
