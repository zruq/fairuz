import type { RuntimeBootstrap, StartupState } from '@fairuz/contracts';
import { saveBeforeClose } from './save-before-close.ts';
import type { RpcClientLike } from './workbench-store.ts';

export interface FollowServerOptions {
  getClient: () => Pick<RpcClientLike, 'connect' | 'expectNewServer' | 'ping'> | null;
  getBootstrap: () => Promise<RuntimeBootstrap>;
  /** The new server has other data: what the page still holds is not for it. */
  isLeaving?: () => boolean;
  reload: () => void;
}

/**
 * Takes the page from a server that stopped by itself to the one that replaced it. Everything the
 * page shows came from the old one, so it saves what it still holds to the new one and reloads.
 * Call the result with every startup state; it returns the state to show.
 */
export function createServerFollower({
  getClient,
  getBootstrap,
  isLeaving = () => false,
  reload,
}: FollowServerOptions) {
  let current: number | null = null;

  async function moveToNewServer(): Promise<void> {
    try {
      const client = getClient();
      if (client) {
        await client.connect(await getBootstrap());
        await saveBeforeClose(client);
      }
    } catch (err) {
      console.error('[fairuz] saving to the new server failed:', err);
    } finally {
      reload();
    }
  }

  return (state: StartupState): StartupState => {
    if (state.phase !== 'ready') {
      if (current !== null && !isLeaving()) getClient()?.expectNewServer();
      return state;
    }
    if (current === null || current === state.server) {
      current = state.server;
      return state;
    }
    current = state.server;
    if (isLeaving()) reload();
    else void moveToNewServer();
    // Until the page has reloaded.
    return { phase: 'starting' };
  };
}
