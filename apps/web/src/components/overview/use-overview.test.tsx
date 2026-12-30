// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { askForProject } from '../../state/load-project.ts';
import { createAppQueryClient } from '../../state/query-client.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { useOverviewData } from './use-overview.ts';

/** How often each thing was asked of the server. */
let asked: Record<string, number>;
const start = workbenchStore.getState();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'] });
  asked = {};
  const rpcClient = new Proxy(
    {},
    {
      get: (_, name: string) => async () => {
        asked[name] = (asked[name] ?? 0) + 1;
        return name === 'getProjectOverview' ? { chats: [], quizzes: [], reading: [] } : [];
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
  vi.unstubAllGlobals();
});

it('asks once for what the sidebar and the page show, and again each time the page is', async () => {
  const queryClient = createAppQueryClient();
  const Part = () => <p>{String(useOverviewData('p').isSettled)}</p>;
  let showPage: (isShown: boolean) => void;
  function Window() {
    const [isShown, setShown] = useState(false);
    showPage = setShown;
    return (
      <>
        <Part />
        {isShown ? <Part /> : null}
      </>
    );
  }
  const settle = (work: () => unknown = () => {}) =>
    act(async () => {
      work();
      await new Promise((done) => setTimeout(done, 20));
    });
  const root = createRoot(document.createElement('div'));
  const both = (times: number) => ({ getProjectOverview: times, listCrops: times });

  await askForProject(queryClient, 'p');
  await settle(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <Window />
        </QueryClientProvider>
      </I18nProvider>,
    ),
  );
  await settle(() => showPage(true));
  expect(asked).toMatchObject(both(1));

  // Somebody was elsewhere, and comes back.
  await settle(() => showPage(false));
  vi.setSystemTime(Date.now() + 1500);
  await settle(() => showPage(true));
  expect(asked).toMatchObject(both(2));

  // A chat gets a reply while the page is shown.
  vi.setSystemTime(Date.now() + 10);
  await settle(() => queryClient.setQueryData(queryKeys.threads('p'), []));
  expect(asked).toMatchObject({ getProjectOverview: 3, listCrops: 2 });
  act(() => root.unmount());
});
