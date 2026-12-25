import type { QueryClient } from '@tanstack/react-query';
import type { createAppRouter } from '../../router.tsx';

/** What a plugin's code gets the app with where it is no component, such as in a tool. */
interface TheApp {
  queryClient: QueryClient;
  router: Pick<ReturnType<typeof createAppRouter>, 'navigate' | 'state'>;
}

let app: TheApp | null = null;

/** Once, before any plugin runs. */
export function setTheApp(started: TheApp): void {
  app = started;
}

export function theApp(): TheApp {
  if (!app)
    throw new Error('Fairuz has not started yet. Call this from a function that runs later.');
  return app;
}
