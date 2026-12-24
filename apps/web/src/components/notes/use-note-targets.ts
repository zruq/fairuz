import { isStandaloneNotePage, type NotePage } from '@fairuz/contracts';
import { useMemo } from 'react';
import { useNotePagesData } from '../../state/use-workbench-data.ts';
import { tabKey, useProjectTabs, visibleTabKeys } from '../../state/workbench-tabs.ts';

/** A note page something can be copied to. */
export interface NoteTarget {
  page: NotePage;
  onScreen: boolean;
}

/** The project's note pages: those on screen first, then the ones written in last. */
export function useNoteTargets(projectId: string | undefined): NoteTarget[] {
  const { notePages } = useNotePagesData(projectId);
  const tabs = useProjectTabs(projectId);
  return useMemo(() => {
    const onScreen = new Set(visibleTabKeys(tabs));
    return notePages
      .filter(isStandaloneNotePage)
      .map((page) => ({ page, onScreen: onScreen.has(tabKey({ kind: 'note', id: page.id })) }))
      .sort(
        (a, b) =>
          Number(b.onScreen) - Number(a.onScreen) ||
          b.page.updatedAt.localeCompare(a.page.updatedAt),
      );
  }, [notePages, tabs]);
}
