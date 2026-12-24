import type { Drawing } from '@fairuz/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { eraseUnusedDrawings } from './unused-drawings.ts';
import {
  createWorkbenchStore,
  type RpcClientLike,
  type WorkbenchState,
} from './workbench-store.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const picture = (id: string) => ({ id }) as Drawing;

it('has unused pictures erased once there is a server and every day, but none that waits', () => {
  const store = createWorkbenchStore();
  const erase = vi.fn<RpcClientLike['eraseUnusedDrawings']>(() => Promise.resolve());
  store.getState().setComposerDrawings('chat_1', [picture('in_box')]);
  store.setState({
    queuedMessages: { chat_2: [{ drawings: [picture('in_queue')] }] },
  } as unknown as WorkbenchState);
  eraseUnusedDrawings(store);
  expect(erase).not.toHaveBeenCalled();

  store.setState({
    rpcClient: { eraseUnusedDrawings: erase } as unknown as RpcClientLike,
    connection: { status: 'connected' } as WorkbenchState['connection'],
  });
  expect(erase.mock.calls).toEqual([[['in_box', 'in_queue']]]);

  store.getState().setComposerDrawings('chat_1', []);
  expect(erase).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(24 * 60 * 60 * 1000);
  expect(erase.mock.calls.slice(1)).toEqual([[['in_queue']]]);
});
