import type { QueryClient } from '@tanstack/react-query';
import { forgetDraftAi } from './chat-ai.ts';
import { bringFiles } from './following-files.ts';
import { useNewProject } from './new-project.ts';

/** The steps of a new project end halfway. It is one like any other, with all that is in it. */
export function endSetup(queryClient: QueryClient): void {
  const { projectId, threadId, leave } = useNewProject.getState();
  if (!projectId) return;
  // What was picked there went to its chat, which is there to go on.
  if (threadId) forgetDraftAi(projectId);
  leave();
  bringFiles(queryClient, projectId);
}
