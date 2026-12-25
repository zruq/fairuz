// @vitest-environment jsdom
import type { MessageStep, Topic } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { MergedTopics } from './merged-topics.tsx';

const quotient = { id: 'q', name: 'Quotient groups' };
const factor = { id: 'f', name: 'Factor groups' };
const APART: Topic[] = [
  { ...factor, otherNames: [] },
  { ...quotient, otherNames: [] },
];
const MERGED: Topic[] = [{ ...quotient, otherNames: [{ ...factor, sameAs: 'q' }] }];
const ELSEWHERE: Topic[] = [
  { id: 'c', name: 'Cosets', otherNames: [{ ...factor, sameAs: 'c' }] },
  { ...quotient, otherNames: [] },
];
const step: MessageStep = {
  toolName: 'merge_topics',
  isError: false,
  merged: { topicId: 'f', name: factor.name, intoId: 'q', into: quotient.name },
};
// Asked for twice in one reply, and said once.
const steps = [step, step];

let close = () => {};
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

const settle = (change: () => void) =>
  act(async () => {
    change();
    await new Promise((done) => setTimeout(done, 5));
  });

/** Under a reply of ten o'clock that saved quizzes, each handed in at `handedIn` or never. */
async function shown(topics: Topic[], ...handedIn: Array<string | null>) {
  const calls: Partial<FairuzRpcClient> = {
    separateTopic: () => Promise.resolve(APART),
    mergeTopics: () => Promise.resolve(MERGED),
  };
  workbenchStore.setState({
    rpcClient: calls as FairuzRpcClient,
    connection: { status: 'connected' } as never,
  });
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  cache.setQueryData(queryKeys.topics('p'), topics);
  handedIn.forEach((submittedAt, i) =>
    cache.setQueryData(queryKeys.quizRun('p', `quiz${i}`), {
      run: { submittedAt, itemIds: null },
      history: [{ submittedAt: '2026-12-24T12:00', isRetry: true }],
    }),
  );
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  await settle(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={cache}>
          <MergedTopics
            projectId="p"
            steps={steps}
            savedAt="2026-12-24T10:00"
            quizIds={handedIn.map((_, i) => `quiz${i}`)}
          />
        </QueryClientProvider>
      </I18nProvider>,
    ),
  );
  return host;
}

it('says which topics became one, and takes it back and forth', async () => {
  const host = await shown(MERGED);
  expect(host.textContent).toBe('“Factor groups” now counts as “Quotient groups”. Undo');
  await settle(() => host.querySelector('button')!.click());
  expect(host.textContent).toBe('“Factor groups” is a topic of its own again. Undo');
  await settle(() => host.querySelector('button')!.click());
  expect(host.textContent).toContain('now counts as');
});

it('says nothing once they were taken apart elsewhere', async () => {
  expect((await shown(APART)).textContent).toBe('');
  close();
  expect((await shown(ELSEWHERE)).textContent).toBe('');
});

it('waits for the quizzes of the reply: a topic can give their answers away', async () => {
  const isShown = async (...handedIn: Array<string | null>) => {
    const text = (await shown(MERGED, ...handedIn)).textContent;
    close();
    return text !== '';
  };
  expect(await isShown()).toBe(true);
  expect(await isShown(null)).toBe(false);
  // Taken before the reply put new questions in it.
  expect(await isShown('2026-12-24T09:00')).toBe(false);
  expect(await isShown('2026-12-24T11:00')).toBe(true);
  expect(await isShown('2026-12-24T11:00', null)).toBe(false);
});
