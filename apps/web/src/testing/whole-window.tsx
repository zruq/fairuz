// Before the server: it hides the AI apps of whoever runs the tests from it.
import '../../../server/src/testing/no-real-clis.ts';
import { I18nProvider } from '@lingui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, vi } from 'vite-plus/test';
import type { RunningFairuzServer } from '../../../server/src/server.ts';
import { WindowSocket } from '../../../server/src/test-support.ts';
import { ChatQueues } from '../components/chat/chat-queues.tsx';
import { WorkGuide } from '../components/guide/work-guide.tsx';
import { i18n } from '../i18n/i18n.ts';
import { FairuzRpcClient } from '../lib/rpc-client.ts';
import { TAB_PATHS } from '../lib/workbench-search.ts';
import { WorkbenchSearchSchema } from '../lib/workbench-search.ts';
import { setTheApp } from '../plugins/api/the-app.ts';
import { createAppQueryClient } from '../state/query-client.ts';
import { useTabsUrlSync } from '../state/use-workbench-tabs.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import {
  emptyProjectTabs,
  focusedTab,
  getProjectTabs,
  revealTab,
  type TabRef,
  tabKey,
  useWorkbenchTabs,
  visibleTabKeys,
} from '../state/workbench-tabs.ts';

/**
 * For tests of what the learner sees while the tutor leads them: the window with its own store,
 * addresses and tabs, on the server itself. Of what is drawn there is only the bar over the page and
 * what a test adds.
 */

let close = () => {};
afterEach(() => {
  close();
  close = () => {};
  vi.unstubAllGlobals();
});

/** React draws when it gets to it, as in the app. */
const settle = async (change: () => void = () => undefined) => {
  change();
  await new Promise((done) => setTimeout(done, 10));
};

export async function openWindow(
  server: RunningFairuzServer,
  { projectId, tabs, page }: { projectId: string; tabs: readonly TabRef[]; page: ReactNode },
) {
  vi.stubGlobal('scrollTo', () => undefined);
  vi.stubGlobal('WebSocket', WindowSocket);

  const queryClient = createAppQueryClient();
  const { httpUrl, wsUrl, sessionToken } = server;
  const bootstrap = { httpUrl, wsUrl, sessionToken, serverVersion: 'test' };
  const client = new FairuzRpcClient({
    onEvent: (event) => workbenchStore.getState().handleServerEvent(event, queryClient),
  });
  await client.connect(bootstrap);
  const before = workbenchStore.getState();
  workbenchStore.setState({
    rpcClient: client,
    connection: { status: 'connected', health: await client.ping(), bootstrap },
    queuedMessages: {},
    streamingTurns: {},
    sendingChats: {},
    threadErrors: {},
  });
  // The server said that it is ready before the store had this connection.
  await client.servePluginTools();
  useWorkbenchTabs.setState({ byProject: {} } as never);
  useWorkbenchTabs
    .getState()
    .update(projectId, () =>
      tabs.reduce((all, tab) => revealTab(all, tab, { preview: false }), emptyProjectTabs()),
    );

  function Window() {
    useTabsUrlSync();
    return (
      <>
        <WorkGuide />
        <ChatQueues />
        {page}
      </>
    );
  }
  const root = createRootRoute({ component: Window, validateSearch: WorkbenchSearchSchema });
  const front = tabs.at(-1);
  const router = createRouter({
    routeTree: root.addChildren(
      Object.values(TAB_PATHS).map((path) =>
        createRoute({ getParentRoute: () => root, path, component: () => null }),
      ),
    ),
    history: createMemoryHistory({
      initialEntries: [
        front?.kind === 'artifact'
          ? `${TAB_PATHS.artifact}?projectId=${projectId}&artifactId=${front.id}`
          : `/?projectId=${projectId}`,
      ],
    }),
  });
  setTheApp({ queryClient, router: router as never } as never);

  const host = document.body.appendChild(document.createElement('div'));
  const app = createRoot(host);
  close = () => {
    app.unmount();
    host.remove();
    client.close();
    workbenchStore.setState(before, true);
  };
  await settle(() =>
    app.render(
      <QueryClientProvider client={queryClient}>
        <I18nProvider i18n={i18n}>
          <RouterProvider router={router as never} />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );

  const bar = () => host.querySelector('section');
  const button = (name: string) => {
    const named = [...host.querySelectorAll('button')].filter(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
    );
    if (named.length !== 1) throw new Error(`${named.length} buttons called “${name}”`);
    return named[0]!;
  };
  /** Until nothing is on its way any more, and the tutor has said what it had to. */
  const quiet = async () => {
    for (let calm = 0; calm < 4;) {
      await settle();
      // By the answer to this, the window has heard all that the server had to say before it.
      await client.ping();
      const { streamingTurns, sendingChats } = workbenchStore.getState();
      const isBusy =
        // Also what no query asks for, such as what becomes of a quiz that was taken.
        client['pending'].size > 0 ||
        queryClient.isFetching() + queryClient.isMutating() > 0 ||
        server.providers.isBusy() ||
        Object.values(streamingTurns).some(Boolean) ||
        Object.values(sendingChats).some(Boolean);
      calm = isBusy ? 0 : calm + 1;
    }
  };
  await quiet();
  return {
    /** As when they close Fairuz. What is on the server stays. */
    close: () => {
      close();
      close = () => {};
    },
    host,
    client,
    queryClient,
    router,
    settle,
    quiet,
    press: async (name: string) => {
      await settle(() => button(name).click());
      await quiet();
    },
    /** The bar as one reads it: what to do, and the buttons after it. */
    bar: () => {
      const section = bar();
      if (!section) return null;
      return {
        text: section.querySelector('[role=status]')?.textContent ?? '',
        buttons: [...section.querySelectorAll('button')].map(
          (b) =>
            (b.getAttribute('aria-label') ?? b.textContent ?? '') + (b.disabled ? ' (off)' : ''),
        ),
      };
    },
    /** What is before them: the tabs in front, the one in use, and the chat beside them. */
    screen: () => {
      const now = getProjectTabs(projectId) ?? emptyProjectTabs();
      const focused = focusedTab(now);
      return {
        tabs: visibleTabKeys(now),
        inUse: focused && tabKey(focused),
        page: focused?.kind === 'pdf' ? focused.page : undefined,
        chat: (router.state.location.search as { threadId?: string }).threadId ?? null,
      };
    },
  };
}
