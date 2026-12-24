import { useLocation, useSearch } from '@tanstack/react-router';
import { isFullPage } from '../lib/workbench-search.ts';
import { useNewProject } from './new-project.ts';
import { useProjectsData } from './use-workbench-data.ts';
import { useWorkbenchStore } from './workbench-store.ts';

/**
 * Whether Projects Home is where a new project is being made, as it is without any. Null until
 * it is known, so that the header does not show what it is about to hide.
 */
export function useShowsOnboarding(): boolean | null {
  const { projects, isReady, query } = useProjectsData();
  const offline = useWorkbenchStore((s) => s.connection.status === 'error');
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const fullPage = useLocation({ select: (loc) => isFullPage(loc.pathname) });
  const isUnderWay = useNewProject((s) => s.open);
  if (projectId || fullPage) return false;
  if (isUnderWay) return true;
  if (!isReady) return query.isError || offline ? false : null;
  return projects.length === 0;
}
