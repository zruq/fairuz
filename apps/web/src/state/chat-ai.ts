import type { AiChoice, Thread, ThreadDetailResult } from '@fairuz/contracts';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { resolveAi } from './provider-selection.ts';
import { queryKeys } from './query-keys.ts';
import { ShownEarly } from './shown-early.ts';
import {
  getReadyRpcClient,
  useEffectiveProvider,
  useThreadDetailData,
  useThreadsData,
  useUpdateSettingsMutation,
} from './use-workbench-data.ts';
import {
  newChatKey,
  pickedInNewChat,
  useWorkbenchStore,
  workbenchStore,
} from './workbench-store.ts';

/** Changes which AI answers in a chat. `onSaved` runs once that is in effect. */
export type ChooseAi = (ai: AiChoice, onSaved?: () => void) => void;

export const isSameAi = (one: AiChoice, other: AiChoice | null): boolean =>
  one.providerId === other?.providerId && one.model === other.model && one.effort === other.effort;

/** That chat has begun, and has it now. The next one starts as Settings say. */
export function forgetDraftAi(projectId: string): void {
  workbenchStore.getState().setComposerAi(newChatKey(projectId), null);
}

/** The AI that new chats start with, which is the one in Settings. */
export function useDefaultAi(): { ai: AiChoice | null; choose: (ai: AiChoice) => void } {
  const { providers, settings } = useEffectiveProvider();
  const { mutate } = useUpdateSettingsMutation();
  const ai = resolveAi({ chosen: null, providers, settings });
  const answering = ai?.providerId;
  const choose = useCallback(
    ({ providerId, model, effort }: AiChoice) =>
      mutate({
        // Another model of one that only stands in does not make it theirs.
        ...(providerId === answering ? {} : { preferredProviderId: providerId }),
        preferredModels: { [providerId]: model },
        preferredEfforts: { [providerId]: effort },
      }),
    [answering, mutate],
  );
  return { ai, choose };
}

/** By chat. */
const shownEarly = new ShownEarly<AiChoice | null>();

/** Shows it wherever the chat is. Nothing else about the chat, which may have changed meanwhile. */
function showAi(queryClient: QueryClient, { id, projectId }: Thread, ai: AiChoice | null): void {
  queryClient.setQueryData<Thread[]>(queryKeys.threads(projectId), (prev) =>
    prev?.map((one) => (one.id === id ? { ...one, ai } : one)),
  );
  queryClient.setQueryData<ThreadDetailResult>(
    queryKeys.threadDetail(id),
    (prev) => prev && { ...prev, thread: { ...prev.thread, ai } },
  );
}

/**
 * The AI that answers in one chat, and what changes it there alone. A new chat, which has no thread
 * yet, begins with the default. Null while no AI is ready.
 */
export function useChatAi({
  threadId,
  projectId,
}: {
  threadId: string | null | undefined;
  projectId: string | null | undefined;
}): { ai: AiChoice | null; choose: ChooseAi } {
  const queryClient = useQueryClient();
  const { providers, settings } = useEffectiveProvider();
  const { threads } = useThreadsData(projectId ?? undefined);
  const { threadDetail } = useThreadDetailData(threadId ?? undefined);
  // The list is there before the chat itself is.
  const thread = threadDetail?.thread ?? threads.find(({ id }) => id === threadId) ?? null;
  const draftKey = threadId ? null : newChatKey(projectId);
  const draft = useWorkbenchStore((s) => (draftKey ? s.composerAis[draftKey] : undefined));

  const { mutate } = useMutation({
    mutationFn: async ({ thread: { id }, ai }: { thread: Thread; ai: AiChoice }) =>
      getReadyRpcClient().updateThread(id, { ai }),
    // At once: a message can go out right after, with what the button says.
    onMutate: ({ thread, ai }) => {
      shownEarly.start(thread.id, thread.ai);
      showAi(queryClient, thread, ai);
    },
    onSuccess: ({ id, ai }) => shownEarly.keep(id, ai),
    onSettled: (_saved, error, { thread }) => {
      const end = shownEarly.end(thread.id, error === null);
      // With another choice on its way, this answer would briefly undo it on screen.
      if (!end) return;
      showAi(queryClient, thread, end.saved);
      if (!end.hasFailed) return;
      // Something else may have changed it in the meantime.
      void queryClient.invalidateQueries({ queryKey: queryKeys.threads(thread.projectId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(thread.id) });
    },
  });
  const choose = useCallback<ChooseAi>(
    (ai, onSaved) => {
      if (thread) {
        mutate({ thread, ai }, { onSuccess: onSaved });
      } else if (draftKey) {
        workbenchStore.getState().setComposerAi(draftKey, ai);
        onSaved?.();
      }
    },
    [draftKey, mutate, thread],
  );
  const chosen = thread?.ai ?? draft ?? null;
  return { ai: resolveAi({ chosen, providers, settings }), choose };
}

/**
 * The same for a chat that is only known when something is sent. That chat has to be loaded by then.
 * Without one it is about a new chat, of `projectId`.
 */
export function useAiFor(): (threadId?: string | null, projectId?: string) => AiChoice | null {
  const queryClient = useQueryClient();
  const { providers, settings } = useEffectiveProvider();
  const ofThread = (threadId: string) =>
    (
      queryClient.getQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadId))?.thread ??
      queryClient
        .getQueriesData<Thread[]>({ queryKey: queryKeys.threadsAll })
        .flatMap(([, threads]) => threads ?? [])
        .find(({ id }) => id === threadId)
    )?.ai;
  return (threadId, projectId) => {
    const chosen = threadId ? ofThread(threadId) : projectId && pickedInNewChat(projectId);
    return resolveAi({ chosen: chosen || null, providers, settings });
  };
}

/**
 * The tutor reads what the learner explains in their own words: with the AI that new chats start
 * with, and once a chat goes on from there, with that one's.
 */
export function useCheckMistakeWordsMutation(projectId: string) {
  const aiFor = useAiFor();
  return useMutation({
    mutationFn: (input: { mistakeId: string; words: string }) =>
      getReadyRpcClient().checkMistakeWords({
        ...input,
        ai: aiFor(null, projectId) ?? undefined,
      }),
  });
}
