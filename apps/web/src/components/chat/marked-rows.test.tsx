// @vitest-environment jsdom
import type { Crop, MessageStep } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { MarkedRows } from './marked-rows.tsx';

const crop = (id: string, byTutor: boolean) =>
  ({
    id,
    projectId: 'p',
    resourceId: 'book',
    pageNum: 3,
    spot: { in: 'page' as const, bbox: { x: 0, y: 0, width: 1, height: 0.1 }, boxes: [] },
    byTutor,
  }) as unknown as Crop;

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

const settle = (change: () => void) =>
  act(async () => {
    change();
    await new Promise((done) => setTimeout(done, 5));
  });

/** The row under a reply that made two marks, of which another window has made `b` a highlight. */
async function shown(toolName = 'mark_passages') {
  const file = new Map([
    ['a', crop('a', true)],
    ['b', crop('b', false)],
  ]);
  const removed = new Set<string>();
  const calls: Partial<FairuzRpcClient> = {
    changeMarks: (ids, to) => {
      for (const id of ids) {
        if (!file.get(id)?.byTutor) continue;
        if (to === 'removed') removed.add(id);
        else removed.delete(id);
      }
      return Promise.resolve(ids.flatMap((id) => (removed.has(id) ? [] : file.get(id)!)));
    },
  };
  const client = new Proxy(calls as FairuzRpcClient, {
    get: (own, name) => (Reflect.get(own, name) as unknown) ?? (() => new Promise(() => {})),
  });
  workbenchStore.setState({ rpcClient: client });
  const cache = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const key = queryKeys.crops('p', 'book');
  // This window has not heard of that yet.
  cache.setQueryData<Crop[]>(key, [crop('a', true), crop('b', true)]);
  const steps: MessageStep[] = [
    {
      toolName,
      isError: false,
      marked: { resourceId: 'book', cropIds: ['a', 'b'] },
    },
  ];
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await settle(() =>
    root.render(
      <QueryClientProvider client={cache}>
        <I18nProvider i18n={i18n}>
          <MarkedRows projectId="p" steps={steps} titleOf={() => undefined} onShow={() => {}} />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  return {
    host,
    press: (name: string) =>
      settle(() =>
        Array.from(host.querySelectorAll('button'))
          .find((button) => button.textContent === name)
          ?.click(),
      ),
    inFile: () => cache.getQueryData<Crop[]>(key)!.map(({ id, byTutor }) => `${id}:${byTutor}`),
  };
}

it('takes off and puts back only what is still a mark, and keeps the rest on the page', async () => {
  const { host, press, inFile } = await shown();
  expect(host.textContent).toContain('2 passages marked');
  await press('Remove');
  expect(host.textContent).toContain('1 mark removed');
  expect(inFile()).toEqual(['b:false']);
  await press('Undo');
  expect(host.textContent).toContain('1 passage marked');
  expect(inFile().toSorted()).toEqual(['a:true', 'b:false']);
});

it('says that they are comments', async () => {
  const { host, press } = await shown('comment_on_passages');
  expect(host.textContent).toContain('2 comments');
  await press('Remove');
  expect(host.textContent).toContain('1 comment removed');
});
