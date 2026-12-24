import type { StartupState } from '@fairuz/contracts';
import { useEffect, useState } from 'react';
import { createServerFollower } from './follow-server.ts';
import { isWindowClosing } from './save-before-close.ts';
import { workbenchStore } from './workbench-store.ts';

/**
 * Whether the desktop shell has the local server running yet; null until the shell first answers.
 * Without the shell (a plain browser) nothing is starting, and the workbench says what is missing.
 */
export function useStartupState(): StartupState | null {
  const [state, setState] = useState<StartupState | null>(
    window.fairuz ? null : { phase: 'ready', server: 1 },
  );

  useEffect(() => {
    const bridge = window.fairuz;
    if (!bridge) return;
    const follow = createServerFollower({
      getClient: () => workbenchStore.getState().rpcClient,
      getBootstrap: bridge.getBootstrap,
      isLeaving: () => workbenchStore.getState().isLeaving,
      reload: () => {
        if (!isWindowClosing()) window.location.reload();
      },
    });
    let heard = false;
    const unsubscribe = bridge.onStartupState((next) => {
      heard = true;
      setState(follow(next));
    });
    void bridge.getStartupState().then((asked) => {
      // A change that arrived while asking is newer than this answer.
      if (!heard) setState(follow(asked));
    });
    return () => {
      heard = true;
      unsubscribe();
    };
  }, []);

  return state;
}
