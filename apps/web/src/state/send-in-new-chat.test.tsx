// @vitest-environment jsdom
import type { Thread } from '@fairuz/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { createAppQueryClient } from './query-client.ts';
import { useSendMessageMutation } from './use-workbench-data.ts';
import { type RpcClientLike, workbenchStore } from './workbench-store.ts';

let close = () => {};
afterEach(() => {
  close();
  workbenchStore.setState(workbenchStore.getInitialState(), true);
  vi.unstubAllGlobals();
});

it('is busy under its own id from the moment it has one, until the message is sent or failed', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let fail: (error: Error) => void = () => {};
  const sending = new Promise<never>((_, reject) => (fail = reject));
  workbenchStore.setState({
    rpcClient: {
      createThread: () => Promise.resolve({ id: 't' } as Thread),
      sendMessage: () => sending,
    } as unknown as RpcClientLike,
  });
  const isBusy = () => Boolean(workbenchStore.getState().sendingChats['t']);
  let send: (onThreadCreated: (id: string) => void) => Promise<void> = () => Promise.resolve();
  function Chat() {
    const { mutateAsync } = useSendMessageMutation();
    send = (onThreadCreated) =>
      mutateAsync({
        content: 'Why?',
        projectId: 'p',
        activeThreadId: undefined,
        ai: { providerId: 'claude_code', model: null, effort: null },
        onThreadCreated,
      });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  close = () => act(() => root.unmount());
  await act(async () =>
    root.render(
      <QueryClientProvider client={createAppQueryClient()}>
        <Chat />
      </QueryClientProvider>,
    ),
  );

  const whenShown = vi.fn(isBusy);
  let sent = Promise.resolve();
  await act(async () => {
    sent = send(whenShown).catch(() => undefined);
    await vi.waitFor(() => expect(whenShown).toHaveBeenCalledOnce());
  });
  expect(whenShown).toHaveReturnedWith(true);
  expect(isBusy()).toBe(true);

  await act(async () => {
    fail(new Error('No answer.'));
    await sent;
  });
  expect(workbenchStore.getState().sendingChats).toEqual({});
});
