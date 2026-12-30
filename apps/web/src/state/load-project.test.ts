// @vitest-environment jsdom
import type { Thread } from '@fairuz/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { loadBeforeOpening } from './load-project.ts';
import { createAppQueryClient } from './query-client.ts';
import { queryKeys } from './query-keys.ts';
import { workbenchStore } from './workbench-store.ts';

const start = workbenchStore.getState();
let answer: (threads: Thread[]) => void;
let asked: string[];

beforeEach(() => {
  asked = [];
  const rpcClient = new Proxy(
    {},
    {
      get: (_, name: string) => (about: unknown) => {
        asked.push(`${name} ${typeof about === 'string' ? about : ''}`.trim());
        if (name !== 'listThreads') return Promise.resolve([]);
        return new Promise<Thread[]>((done) => (answer = done));
      },
    },
  );
  workbenchStore.setState({
    rpcClient: rpcClient as never,
    connection: { status: 'connected' } as never,
  });
});
afterEach(() => {
  workbenchStore.setState(start, true);
  vi.useRealTimers();
});

const isOver = async (loading: Promise<void>) => {
  let over = false;
  void loading.then(() => (over = true));
  await new Promise((done) => setTimeout(done, 150));
  return over;
};

it('waits for all of a project, also when it is asked for twice, and not for one that is open', async () => {
  const queryClient = createAppQueryClient();
  const first = loadBeforeOpening(queryClient, 'p');
  expect(await isOver(first)).toBe(false);
  // Somebody clicks again.
  const second = loadBeforeOpening(queryClient, 'p');
  expect(await isOver(second)).toBe(false);
  answer([]);
  expect(await isOver(first)).toBe(true);
  expect(await isOver(second)).toBe(true);
  expect(asked.filter((one) => one.startsWith('listThreads'))).toHaveLength(1);
  const before = asked.length;
  await loadBeforeOpening(queryClient, 'p');
  expect(asked).toHaveLength(before);
});

it('reads the projects again each time somebody goes back to them', async () => {
  const queryClient = createAppQueryClient();
  await loadBeforeOpening(queryClient, undefined);
  void loadBeforeOpening(queryClient, 'q');
  await loadBeforeOpening(queryClient, undefined);
  expect(asked.filter((one) => one === 'listProjects')).toHaveLength(2);
  // What was loaded of the project can be gone by the time it is opened again.
  answer([]);
  queryClient.removeQueries({ queryKey: queryKeys.threads('q') });
  expect(await isOver(loadBeforeOpening(queryClient, 'q'))).toBe(false);
  answer([]);
});
