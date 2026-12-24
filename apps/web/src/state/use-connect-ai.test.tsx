// @vitest-environment jsdom
import type { ProviderDescriptor, ProviderSetupState } from '@fairuz/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { connectAi, useConnectAi, useConnectAiStore } from './connect-ai.ts';
import { queryKeys } from './query-keys.ts';
import { recheckProviders } from './use-workbench-data.ts';
import { workbenchStore } from './workbench-store.ts';

let close = () => {};
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  close();
  useConnectAiStore.setState({ connecting: null, connected: null, failed: null });
  vi.unstubAllGlobals();
});

const wait = () => act(() => new Promise((done) => setTimeout(done, 5)));

async function app() {
  const cache = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const asked: string[] = [];
  let state: Partial<ProviderSetupState> = {};
  const tell = (next: Partial<ProviderSetupState>) => {
    const now = new Date().toISOString();
    state = { providerId: 'codex_cli', startedAt: now, ...next, updatedAt: now };
    cache.setQueryData(queryKeys.providerSetup, [state]);
    return state as ProviderSetupState;
  };
  const look = (authStatus: ProviderDescriptor['health']['authStatus']) =>
    cache.setQueryData(queryKeys.providers, {
      providers: [
        {
          id: 'codex_cli',
          health: { authStatus, available: authStatus !== 'missing_binary', warnings: [] },
          setup: { canInstall: true, canSignIn: true },
        },
      ],
    });
  const calls: Partial<FairuzRpcClient> = {
    installProvider: () => {
      asked.push('install');
      return Promise.resolve(tell({ operation: 'install', phase: 'running' }));
    },
    signInProvider: () => {
      asked.push('sign in');
      return Promise.resolve(tell({ operation: 'sign_in', phase: 'running' }));
    },
    listProviders: () => Promise.reject(new Error('Too slow')),
    updateSettings: (patch) => {
      asked.push(`use ${patch.preferredProviderId}`);
      return new Promise(() => {});
    },
  };
  const rpcClient = new Proxy(calls as FairuzRpcClient, {
    get: (own, name) => (Reflect.get(own, name) as unknown) ?? (() => new Promise(() => {})),
  });
  workbenchStore.setState({ rpcClient, connection: { status: 'connected' } as never });
  look('missing_binary');
  tell({ operation: null, phase: 'idle' });
  const Root = () => {
    useConnectAi();
    return null;
  };
  const root = createRoot(document.createElement('div'));
  act(() =>
    root.render(
      <QueryClientProvider client={cache}>
        <Root />
      </QueryClientProvider>,
    ),
  );
  close = () => act(() => root.unmount());
  await wait();
  return {
    asked,
    /** What the server says next, and what a look at the provider finds once it comes back. */
    says: async (
      next: Partial<ProviderSetupState>,
      found?: ProviderDescriptor['health']['authStatus'],
    ) => {
      act(() => void tell({ ...state, ...next }));
      await wait();
      if (found) act(() => void look(found));
      await wait();
    },
    /** The same, but the look does not come back with anything. */
    looksInVain: async () => {
      act(() => void tell({ ...state, phase: 'succeeded' }));
      await act(() => recheckProviders(cache));
      await wait();
    },
  };
}

it('installs, signs in and takes it as the one to use, from one click', async () => {
  const t = await app();
  act(() => connectAi('codex_cli', 'install'));
  await wait();
  expect(t.asked).toEqual(['install']);
  // Until the provider was looked at again, nothing is known.
  await t.says({ phase: 'succeeded' });
  expect(t.asked).toEqual(['install']);
  await t.says({}, 'unauthenticated');
  expect(t.asked).toEqual(['install', 'sign in']);
  await t.says({ phase: 'succeeded' }, 'ready');
  expect(t.asked).toEqual(['install', 'sign in', 'use codex_cli']);
  expect(useConnectAiStore.getState()).toMatchObject({
    connecting: null,
    connected: { providerId: 'codex_cli' },
  });
});

it('lets go when the look after a step fails, so that the row can offer something again', async () => {
  const t = await app();
  act(() => connectAi('codex_cli', 'install'));
  await wait();
  await t.looksInVain();
  expect(t.asked).toEqual(['install']);
  expect(useConnectAiStore.getState()).toMatchObject({ connecting: null, connected: null });
});

it('can be tried again after it was stopped', async () => {
  const t = await app();
  act(() => connectAi('codex_cli', 'install'));
  await wait();
  await t.says({ phase: 'cancelled' });
  expect(useConnectAiStore.getState().connecting).toBeNull();
  act(() => connectAi('codex_cli', 'install'));
  await wait();
  expect(t.asked).toEqual(['install', 'install']);
  expect(useConnectAiStore.getState().connecting).not.toBeNull();
});
