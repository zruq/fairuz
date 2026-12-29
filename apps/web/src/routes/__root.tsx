import type { QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { loadPartsAhead } from '../lib/lazy-part.tsx';
import {
  createRootRouteWithContext,
  Navigate,
  Outlet,
  stripSearchParams,
  useLocation,
  useRouter,
} from '@tanstack/react-router';
import { OpenedFiles } from '../components/add-files/opened-files.tsx';
import { RestoreDialog } from '../components/backup/restore-dialog.tsx';
import { Tips } from '../components/ui/tips.tsx';
import { WorkbenchLayout } from '../components/workbench-layout.tsx';
import {
  parseWorkbenchSearch,
  WORKBENCH_SEARCH_DEFAULTS,
  WorkbenchSearchSchema,
} from '../lib/workbench-search.ts';
import { loadHome, loadProject } from '../state/load-project.ts';
import { useConnectAi } from '../state/connect-ai.ts';
import { useKeepProviderChoice } from '../state/use-keep-provider-choice.ts';
import { useLocaleSettingsSync } from '../state/use-locale-preference.ts';
import { useModelsAtStart } from '../state/use-models-at-start.ts';
import { useSpellingSync } from '../state/use-spelling.ts';
import { useThemeSettingsSync } from '../state/use-theme-preference.ts';

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  validateSearch: WorkbenchSearchSchema,
  search: {
    middlewares: [stripSearchParams(WORKBENCH_SEARCH_DEFAULTS)],
  },
  loaderDeps: ({ search }) => ({ projectId: search.projectId }),
  loader: ({ context, deps: { projectId }, location }) => {
    if (!projectId) return loadHome(context.queryClient);
    const { threadId } = parseWorkbenchSearch(location.search);
    return loadProject(context.queryClient, projectId, threadId);
  },
  // Only when a project is opened or left: from then on the page asks for what changes.
  shouldReload: false,
  component: RootComponent,
  // `App` shows what takes the place of the whole window.
  errorComponent: false,
  notFoundComponent: () => <Navigate to="/" replace />,
});

/** Design mocks under /mocks render on their own, without the workbench around them. */
function RootComponent() {
  useLocaleSettingsSync();
  useThemeSettingsSync();
  useSpellingSync();
  useKeepProviderChoice();
  useConnectAi();
  useModelsAtStart();
  const router = useRouter();
  useEffect(() => void loadPartsAhead(router), [router]);
  const isMock = useLocation({ select: (loc) => loc.pathname.startsWith('/mocks') });
  return (
    <>
      {isMock ? <Outlet /> : <WorkbenchLayout />}
      {isMock ? null : <RestoreDialog />}
      {isMock ? null : <OpenedFiles />}
      <Tips />
    </>
  );
}
