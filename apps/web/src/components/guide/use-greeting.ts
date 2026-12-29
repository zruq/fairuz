import type { ActiveViewContext, AiChoice, GreetResult } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { resolveActiveView } from '../../state/active-view.ts';
import { useAiFor } from '../../state/chat-ai.ts';
import { threadDetailQueryOptions } from '../../state/query-options.ts';
import { useEffectiveProvider, useGreetMutation } from '../../state/use-workbench-data.ts';
import { afterGreeting, NOT_WAITING, type WaitingGreeting } from './waiting-greeting.ts';

/** Between two tries to have a tutor speak that has only just stopped. */
export const RETRY_MS = 1000;

const useWaitingGreeting = create<WaitingGreeting>()(() => NOT_WAITING);

/** How often the tutor was too busy to speak first in this chat. Null when it does not want to. */
export const useGreetingWaiting = (waiting: string): number | null =>
  useWaitingGreeting((s) => (s.threadId === waiting ? s.tries : null));

export interface SpeakWith extends AiChoice {
  threadId: string;
  activeView?: ActiveViewContext;
}

/** Has the tutor speak by itself in a chat. The server knows when it has nothing to say. */
export function useGreeting() {
  const greeting = useGreetMutation();
  const { effectiveProviderId, isChecking } = useEffectiveProvider();
  const queryClient = useQueryClient();
  const aiFor = useAiFor();
  return {
    /** Known a while after the app has opened. */
    hasTutor: effectiveProviderId !== null,
    isLookingForTutor: isChecking,
    greet: async (
      projectId: string,
      threadId: string,
      ask: (how: SpeakWith) => Promise<GreetResult>,
      /** What it waits under, where a chat can have more than one. */
      waiting = threadId,
    ) => {
      // From Projects Home or a calendar, the chat was not on screen yet, and who answers there is not
      // known without it.
      await queryClient
        .query({ ...threadDetailQueryOptions(threadId, true), staleTime: 'static' })
        .catch(() => undefined);
      const ai = aiFor(threadId);
      if (!ai) {
        // Which one there is takes a while to find out after the app has opened.
        useWaitingGreeting.setState({ threadId: waiting, tries: 0 });
        return;
      }
      const asked = useWaitingGreeting.getState();
      const how = { threadId, ...ai, activeView: resolveActiveView(projectId) };
      const isHeard = await greeting
        .mutateAsync({ threadId, ask: () => ask(how) })
        // The chat says what went wrong, with a way to try again.
        .catch(() => true);
      useWaitingGreeting.setState((now) => afterGreeting(now, asked, waiting, isHeard));
    },
  };
}
