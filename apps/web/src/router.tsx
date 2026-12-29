import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createHashHistory, createRouter, type RouterHistory } from '@tanstack/react-router';
import { BrokenPage } from './components/broken-screen.tsx';
import { routeTree } from './route-tree.gen.ts';
import { createAppQueryClient } from './state/query-client.ts';

export type { RouterContext } from './routes/__root.tsx';

export interface CreateAppRouterOptions {
  queryClient?: QueryClient;
  history?: RouterHistory;
}

export function createAppRouter(options: CreateAppRouterOptions = {}) {
  const queryClient = options.queryClient ?? createAppQueryClient();
  const history = options.history ?? createHashHistory();

  return createRouter({
    routeTree,
    history,
    // TanStack Query decides what is fresh, also when something is preloaded.
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: BrokenPage,
    // What no page catches is for `App`: the router has a page of its own for that, in English.
    disableGlobalCatchBoundary: true,
    context: { queryClient },
    Wrap: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
