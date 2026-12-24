import type { Project } from '@fairuz/contracts';
import { useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { TAB_PATHS } from '../lib/workbench-search.ts';

/**
 * Opens a project from Projects Home: where it was left, in the file read last, on a page of a file, with
 * a new chat, or on what they told the tutor about it.
 */
export function useOpenProject() {
  const navigate = useNavigate();
  return useCallback(
    (
      { id, activity }: Project,
      at?: 'reading' | 'chat' | 'about' | { fileId: string; page: number },
    ) => {
      if (at === 'about') {
        void navigate({ to: TAB_PATHS.page, search: { projectId: id, section: 'about' } });
        return;
      }
      const last = activity?.lastPdf;
      const place =
        typeof at === 'object'
          ? at
          : at === 'reading' && last
            ? { fileId: last.id, page: last.page ?? 1 }
            : null;
      void navigate({
        to: '/',
        search: {
          projectId: id,
          ...(place ? { resourceId: place.fileId, page: place.page } : {}),
          ...(at === 'chat' ? { draftThread: true } : {}),
        },
      });
    },
    [navigate],
  );
}
