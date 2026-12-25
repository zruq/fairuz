// @vitest-environment jsdom
import { type RememberedIn, type ThreadMessage, ThreadMessageSchema } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { RememberOffer } from './remember-offer.tsx';

let close = () => {};
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

function show(input: object) {
  const answers: Array<RememberedIn | null> = [];
  const calls: Partial<FairuzRpcClient> = {
    remember: (_threadId, _messageId, answer) => {
      answers.push(answer);
      return Promise.resolve({} as ThreadMessage);
    },
  };
  workbenchStore.setState({
    rpcClient: calls as FairuzRpcClient,
    connection: { status: 'connected' } as never,
  });
  const reply = ThreadMessageSchema.parse({
    id: 'm',
    threadId: 't',
    role: 'assistant',
    content: 'Yes.',
    createdAt: '2026-12-26T10:00:00.000Z',
    steps: [{ toolName: 'suggest_to_remember', input }],
  });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <RememberOffer reply={reply} isLast />
        </QueryClientProvider>
      </I18nProvider>,
    ),
  );
  const buttons = () => [...host.querySelectorAll('button')].map((b) => b.textContent);
  return { host, answers, buttons };
}

it('offers a new line for this project or for all', () => {
  const { host, buttons } = show({ line: 'An example first.', where: 'project' });
  expect(buttons()).toEqual(['', 'Remember in this project', 'In every project']);
  expect(host.querySelector('del')).toBeNull();
});

it('shows what a line takes the place of, and changes only the note that says it', async () => {
  const input = {
    line: 'Examples for new ideas.',
    where: 'everywhere',
    replaces: 'Give examples.',
  };
  const { host, answers, buttons } = show(input);
  expect(host.querySelector('del')?.textContent).toBe('Give examples.');
  expect(buttons()).toEqual(['', 'Change it for every project']);
  await act(async () => {
    host.querySelectorAll('button')[1]!.click();
    await new Promise((done) => setTimeout(done, 5));
  });
  expect(answers).toEqual(['everywhere']);
});
