import type { QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { loadPartsAhead } from '../lib/lazy-part.tsx';
import {
  createRootRouteWithContext,
  Navigate,
  Outlet,
  redirect,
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
import { loadBeforeOpening } from '../state/load-project.ts';
import { openingAddress } from '../state/opening-address.ts';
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
  // Not in a `loader`: one that was open before is not loaded again there, though what was loaded can
  // be gone by then.
  beforeLoad: async ({ context: { queryClient }, location }) => {
    const { projectId, threadId } = parseWorkbenchSearch(location.search);
    await loadBeforeOpening(queryClient, projectId, threadId);
    // To where a project really opens.
    const address = openingAddress(queryClient, location);
    if (address) throw redirect({ ...address, replace: true });
  },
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
