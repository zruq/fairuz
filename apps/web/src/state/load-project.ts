import type { QueryClient } from '@tanstack/react-query';
import type { Thread } from '@fairuz/contracts';
import {
  artifactsQueryOptions,
  guidedReadingsQueryOptions,
  mistakesQueryOptions,
  notePagesQueryOptions,
  overviewQueryOptions,
  pluginItemsQueryOptions,
  projectCropsQueryOptions,
  projectsQueryOptions,
  resourcesQueryOptions,
  threadDetailQueryOptions,
  threadsQueryOptions,
} from './query-options.ts';
import { workbenchStore } from './workbench-store.ts';
import { chatInFront, DRAFT_CHAT_ID, getProjectTabs } from './workbench-tabs.ts';

/** Longer than this, and it is better to show the page without it. */
const MOST_MS = 300;

/**
 * The chat a project opens with: the one asked for, else the one its panel had, else the one in front,
 * else the last one.
 */
export function chatToOpen(
  projectId: string,
  threads: readonly Thread[],
  asked: string | undefined,
): string | undefined {
  if (threads.some(({ id }) => id === asked)) return asked;
  const tabs = getProjectTabs(projectId);
  if (threads.some(({ id }) => id === tabs?.panelChat)) return tabs?.panelChat ?? undefined;
  const front = tabs ? chatInFront(tabs)?.tab.id : undefined;
  if (front === DRAFT_CHAT_ID) return undefined;
  return (threads.find(({ id }) => id === front) ?? threads[0])?.id;
}

/**
 * What the window shows of a project, before it is opened: so it comes up in one piece. What fails is
 * said where it is shown, so this never does.
 */
export async function loadProject(
  queryClient: QueryClient,
  projectId: string,
  threadId?: string,
): Promise<void> {
  const { connection } = workbenchStore.getState();
  if (connection.status !== 'connected') return;
  const threads = queryClient.query({
    ...threadsQueryOptions(projectId, true),
    staleTime: 'static',
  });
  const all = Promise.allSettled([
    threads.then((list) => {
      const chat = chatToOpen(projectId, list, threadId);
      return chat
        ? queryClient.query({ ...threadDetailQueryOptions(chat, true), staleTime: 'static' })
        : undefined;
    }),
    queryClient.query({ ...resourcesQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...notePagesQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...artifactsQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...mistakesQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...pluginItemsQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...projectCropsQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...overviewQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...guidedReadingsQueryOptions(projectId, true), staleTime: 'static' }),
  ]);
  await atMost(all);
}

/** The projects as they are now: the one that was just open comes first, and its page has changed. */
export async function loadHome(queryClient: QueryClient): Promise<void> {
  if (workbenchStore.getState().connection.status !== 'connected') return;
  const projects = queryClient.query({ ...projectsQueryOptions(true), staleTime: 0 });
  await atMost(Promise.allSettled([projects]));
}

export const atMost = (loading: Promise<unknown>) =>
  Promise.race([loading, new Promise((done) => setTimeout(done, MOST_MS))]);
