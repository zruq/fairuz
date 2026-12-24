import {
  type AiChoice,
  shownWebAddress,
  type Thread,
  type ThreadDetailResult,
} from '@fairuz/contracts';
import {
  type QueryClient,
  useMutation,
  type UseMutationResult,
  useQueryClient,
} from '@tanstack/react-query';
import type { IntakeItem } from '../lib/file-intake.ts';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { followingInto, useFollowingFiles } from './following-files.ts';
import { forgetDraftAi } from './chat-ai.ts';
import { queryKeys } from './query-keys.ts';
import { getReadyRpcClient } from './use-workbench-data.ts';

type Started = Awaited<ReturnType<FairuzRpcClient['startProjectSetup']>>;

const nameOf = (item: IntakeItem): string => {
  if (item.kind === 'web') return item.title || shownWebAddress(item.address);
  return item.kind === 'images' ? item.title : item.file.name;
};

/** Puts the chat of a setup in the lists before the server's events do. */
export function putSetupChat(queryClient: QueryClient, { thread, userMessage }: Started): void {
  queryClient.setQueryData<Thread[]>(queryKeys.threads(thread.projectId), (prev) => [
    thread,
    ...(prev ?? []).filter((other) => other.id !== thread.id),
  ]);
  queryClient.setQueryData<ThreadDetailResult>(
    queryKeys.threadDetail(thread.id),
    (prev) => prev ?? { thread, messages: [userMessage], captures: [], queuedCaptureIds: [] },
  );
}

/** Has the tutor look at the files of a project and speak first, told which are still coming. */
export const askForSetup = (projectId: string, ai: AiChoice): Promise<Started> =>
  getReadyRpcClient().startProjectSetup({
    projectId,
    ...ai,
    filesToCome: followingInto(projectId)(useFollowingFiles.getState()).map(nameOf).filter(Boolean),
  });

/** The same in the new chat of a project that is open already. Gives the chat it does that in. */
export function useSetupLaterMutation(): UseMutationResult<
  Thread,
  Error,
  { projectId: string; ai: AiChoice }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, ai }) => {
      const started = await askForSetup(projectId, ai);
      forgetDraftAi(projectId);
      putSetupChat(queryClient, started);
      return started.thread;
    },
  });
}
