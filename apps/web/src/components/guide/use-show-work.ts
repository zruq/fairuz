import { useRouter } from '@tanstack/react-router';
import { isTabPath } from '../../lib/workbench-search.ts';
import { showTabs } from '../../state/show-tabs.ts';
import { bringChat, type ProjectTabs } from '../../state/workbench-tabs.ts';

/** Puts what is worked on with the tutor on screen, with its chat beside it. */
export function useShowWork() {
  const router = useRouter();
  return async (
    projectId: string,
    threadId: string,
    /** `isHere` when the learner has the tabs of that project before them. */
    arrange: (tabs: ProjectTabs, isHere: boolean) => ProjectTabs,
  ) => {
    const { pathname, search } = router.state.location;
    const isHere = isTabPath(pathname) && search.projectId === projectId;
    await showTabs(router, projectId, (tabs) =>
      bringChat(arrange(tabs, isHere), { kind: 'chat', id: threadId }),
    );
  };
}
