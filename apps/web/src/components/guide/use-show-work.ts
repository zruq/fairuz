import { useNavigate, useRouter } from '@tanstack/react-router';
import { sideChatSearch, tabLocation } from '../../lib/tab-location.ts';
import { isTabPath, type WorkbenchSearchInput } from '../../lib/workbench-search.ts';
import {
  focusedTab,
  getProjectTabs,
  type ProjectTabs,
  useWorkbenchTabs,
} from '../../state/workbench-tabs.ts';

/** Puts what is worked on with the tutor on screen, with its chat beside it. */
export function useShowWork() {
  const navigate = useNavigate();
  const router = useRouter();
  return async (
    projectId: string,
    threadId: string,
    /** `isHere` when the learner has the tabs of that project before them. */
    arrange: (tabs: ProjectTabs, isHere: boolean) => ProjectTabs,
  ) => {
    const { pathname, search } = router.state.location;
    const isHere = isTabPath(pathname) && search.projectId === projectId;
    useWorkbenchTabs.getState().update(projectId, (tabs) => arrange(tabs, isHere));
    const tabs = getProjectTabs(projectId);
    const front = tabs ? focusedTab(tabs) : null;
    if (!tabs || !front) return;
    const chat = { kind: 'chat', id: threadId } as const;
    const location = tabLocation(front);
    await navigate({
      to: location.to,
      search: (prev) => {
        const base: WorkbenchSearchInput = search.projectId === projectId ? prev : { projectId };
        return { ...location.search(base), ...sideChatSearch(chat) };
      },
    });
  };
}
