import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback } from 'react';
import { useNewProject } from './new-project.ts';

/** Starts a new project, or goes on with one that is under way. */
export function useStartNewProject(): () => void {
  const navigate = useNavigate();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  return useCallback(() => {
    useNewProject.getState().start(projectId ?? null);
    void navigate({ to: '/', search: {} });
  }, [navigate, projectId]);
}
