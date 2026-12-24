// @vitest-environment jsdom
import {
  type Crop,
  serverMessage,
  type ThreadDetailResult,
  type ThreadMessage,
} from '@fairuz/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { RpcError } from '../lib/server-messages.ts';
import { createAppQueryClient } from './query-client.ts';
import { useRestartTurnMutation, useThreadDetailData } from './use-workbench-data.ts';
import { type RpcClientLike, workbenchStore } from './workbench-store.ts';

const message = (id: string, role: 'user' | 'assistant') => ({ id, role }) as ThreadMessage;
const chat = (...messages: ThreadMessage[]) =>
  ({
    thread: { id: 't' },
    messages,
    captures: [],
    queuedCaptureIds: [],
  }) as unknown as ThreadDetailResult;

let close = () => {};
afterEach(() => {
  close();
  workbenchStore.setState(workbenchStore.getInitialState(), true);
  vi.unstubAllGlobals();
});

/** A chat whose window shows only the question; `retry` is what the server says to Retry. */
async function retryWith(retry: () => Promise<never>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const question = message('q', 'user');
  const getThread = vi
    .fn<() => Promise<ThreadDetailResult>>()
    .mockResolvedValueOnce(chat(question))
    .mockResolvedValue(chat(question, message('a', 'assistant')));
  workbenchStore.setState({
    rpcClient: { getThread, retryTurn: retry } as unknown as RpcClientLike,
    connection: { status: 'connected' } as never,
  });
  let shown: string[] = [];
  let press = () => Promise.resolve();
  function Chat() {
    shown = useThreadDetailData('t').messages.map((m) => m.id);
    const { mutateAsync } = useRestartTurnMutation();
    press = () =>
      mutateAsync({
        kind: 'retry',
        threadId: 't',
        projectId: 'p',
        ai: { providerId: 'claude_code', model: null, effort: null },
      });
    return null;
  }
  const queryClient = createAppQueryClient();
  const root = createRoot(document.createElement('div'));
  close = () => act(() => root.unmount());
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <Chat />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(shown).toEqual(['q']));
  await act(() => press().catch(() => undefined));
  return { shown: () => shown, error: workbenchStore.getState().threadErrors['t'] };
}

it('shows the reply this window missed when there is nothing to retry', async () => {
  const { shown, error } = await retryWith(() =>
    Promise.reject(new RpcError(serverMessage('nothing_to_retry', {}, 'Nothing to retry.'))),
  );
  await vi.waitFor(() => expect(shown()).toEqual(['q', 'a']));
  expect(error).toBeUndefined();
});

it('lets a passage taken out of the box wait there again with a message taken back', async () => {
  const taken = { id: 'crop_1' } as Crop;
  workbenchStore.setState({
    takenOutCaptures: { t: [taken] },
    removedAttachments: { t: ['capture/crop_1', 'drawing/d'] },
  });
  await retryWith(() => Promise.reject(new Error('Busy.')));
  expect(workbenchStore.getState().removedAttachments.t).toEqual(['drawing/d']);
});

it('says why any other retry failed', async () => {
  const { shown, error } = await retryWith(() =>
    Promise.reject(new RpcError(serverMessage('chat_busy', {}, 'Busy.'))),
  );
  expect(shown()).toEqual(['q']);
  expect(error).toBeDefined();
});
