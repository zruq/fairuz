import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { registerEditor } from './autosave.ts';
import { createServerFollower } from './follow-server.ts';

const BOOTSTRAP = {
  httpUrl: 'http://127.0.0.1:2',
  wsUrl: 'ws://127.0.0.1:2/rpc',
  sessionToken: 'token',
  serverVersion: '0.1.0',
};
const failed = {
  phase: 'failed',
  error: { code: 'startup_stopped', params: {}, message: 'Stopped.' },
} as const;

describe('createServerFollower', () => {
  let log: string[];
  beforeEach(() => {
    log = [];
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', { activeElement: null });
    vi.stubGlobal('HTMLElement', class {});
  });
  afterEach(() => vi.unstubAllGlobals());

  function setup(connect = async () => void log.push('connect')) {
    const client = {
      connect,
      expectNewServer: () => void log.push('expect new server'),
      ping: async () => {
        log.push('ping');
        return {} as never;
      },
    };
    const reload = vi.fn(() => void log.push('reload'));
    const getClient = vi.fn((): typeof client | null => client);
    const follow = createServerFollower({ getClient, getBootstrap: async () => BOOTSTRAP, reload });
    return { follow, reload, getClient };
  }

  it('stays with the first server, whatever its number', async () => {
    const { follow } = setup();
    for (const state of [
      { phase: 'starting' },
      { phase: 'migrating' },
      { phase: 'ready', server: 2 },
      { phase: 'ready', server: 2 },
    ] as const) {
      expect(follow(state)).toEqual(state);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(log).toEqual([]);
  });

  it('saves to the server that replaced it, also after "Try again", then reloads', async () => {
    const { follow, reload } = setup();
    const unregister = registerEditor(async () => void log.push('save'));
    follow({ phase: 'ready', server: 1 });
    follow(failed);
    follow({ phase: 'starting' });
    // Not usable before the reload, so not `ready`.
    expect(follow({ phase: 'ready', server: 3 })).toEqual({ phase: 'starting' });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    unregister();
    expect(log).toEqual([
      'expect new server',
      'expect new server',
      'connect',
      'save',
      'ping',
      'save',
      'ping',
      'reload',
    ]);
  });

  it('takes nothing along to a server with other data', async () => {
    const { reload, getClient } = setup();
    const unregister = registerEditor(async () => void log.push('save'));
    let isLeaving = false;
    const follow = createServerFollower({
      getClient,
      getBootstrap: async () => BOOTSTRAP,
      isLeaving: () => isLeaving,
      reload,
    });
    follow({ phase: 'ready', server: 1 });
    isLeaving = true;
    follow({ phase: 'starting' });
    expect(follow({ phase: 'ready', server: 2 })).toEqual({ phase: 'starting' });
    unregister();
    expect(log).toEqual(['reload']);
  });

  it('reloads even when it could not save', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { follow, reload } = setup(() => Promise.reject(new Error('refused')));
    follow({ phase: 'ready', server: 1 });
    follow({ phase: 'ready', server: 2 });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    error.mockRestore();
  });

  it('reloads a page that had not connected yet', async () => {
    const { follow, reload, getClient } = setup();
    getClient.mockReturnValue(null);
    follow({ phase: 'ready', server: 1 });
    follow({ phase: 'ready', server: 2 });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(log).toEqual(['reload']);
  });
});
