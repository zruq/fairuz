import type { UpdateState } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { followUpdates, restartCosts, useUpdateState } from './update-state.ts';
import { type RpcClientLike, workbenchStore } from './workbench-store.ts';

const idle = { turn: false, install: false, signIn: false, backup: false };

function serverSays(activity: () => Promise<typeof idle>): void {
  workbenchStore.setState({ rpcClient: { activity } as RpcClientLike });
}

afterEach(() => {
  vi.useRealTimers();
  workbenchStore.setState({ rpcClient: null });
  useUpdateState.setState({ state: { phase: 'off' } });
});

describe('followUpdates', () => {
  it('shows what the shell says, never something older or something it cannot read', async () => {
    let tell: (state: UpdateState) => void = () => undefined;
    let answer: (state: UpdateState) => void = () => undefined;
    followUpdates({
      getState: () => new Promise((resolve) => (answer = resolve)),
      onState: (listener) => {
        tell = listener;
        return () => undefined;
      },
    });
    expect(useUpdateState.getState().state).toEqual({ phase: 'off' });
    tell({ phase: 'up_to_date' });
    answer({ phase: 'idle' });
    await Promise.resolve();
    tell({ phase: 'ready', version: '<b>' });
    expect(useUpdateState.getState().state).toEqual({ phase: 'up_to_date' });
  });
});

describe('restartCosts', () => {
  it('names what a restart would stop', async () => {
    serverSays(async () => idle);
    expect(await restartCosts()).toEqual([]);
    serverSays(async () => ({ ...idle, turn: true, signIn: true }));
    expect(await restartCosts()).toEqual(['turn', 'signIn']);
  });

  it('does not wait long for a server that is gone', async () => {
    expect(await restartCosts()).toEqual([]);
    serverSays(() => Promise.reject(new Error('closed')));
    expect(await restartCosts()).toEqual([]);
    vi.useFakeTimers();
    serverSays(() => new Promise(() => undefined));
    const costs = restartCosts();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await costs).toEqual([]);
  });
});
