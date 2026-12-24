import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { queryKeys } from './query-keys.ts';
import { useProvidersData, useRefreshProviders } from './use-workbench-data.ts';

/** Not at every switch between windows: looking starts each vendor's own command. */
const LOOK_AGAIN_MS = 10_000;

/**
 * An AI can be set up or signed in elsewhere, in a terminal for example. So while this is on screen
 * Fairuz looks again when the learner comes back to the window, and at first if it was a while ago.
 */
export function useLookAgain(): void {
  const { lookedAt, isReady } = useProvidersData();
  const refresh = useRefreshProviders();
  const queryClient = useQueryClient();
  /** Also of a look that failed. */
  const askedAt = useRef(0);
  useEffect(() => {
    if (!isReady) return;
    const look = () => {
      const now = Date.now();
      if (now - Math.max(lookedAt, askedAt.current) < LOOK_AGAIN_MS) return;
      // Looking can take longer than that, and would be started once more.
      if (queryClient.isFetching({ queryKey: queryKeys.providers }) > 0) return;
      askedAt.current = now;
      void refresh();
    };
    look();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [isReady, lookedAt, queryClient, refresh]);
}
