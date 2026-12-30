import type { QueryClient } from '@tanstack/react-query';
import type { Thread } from '@fairuz/contracts';
import {
  artifactsQueryOptions,
  guidedReadingsQueryOptions,
  mistakesQueryOptions,
  notePagesQueryOptions,
  overviewQueryOptions,
  pageLabelsQueryOptions,
  pluginItemsQueryOptions,
  projectCropsQueryOptions,
  projectsQueryOptions,
  resourcesQueryOptions,
  threadDetailQueryOptions,
  threadsQueryOptions,
} from './query-options.ts';
import { painted } from '../lib/painted.ts';
import { workbenchStore } from './workbench-store.ts';
import { chatInFront, DRAFT_CHAT_ID, getProjectTabs } from './workbench-tabs.ts';

/** The last page stays until the next one is loaded, but not longer than this. */
const MOST_MS = 5000;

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

/** Asks for what the window shows of a project. What fails is said where it is shown. */
export async function askForProject(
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
  const files = queryClient.query({
    ...resourcesQueryOptions(projectId, true),
    staleTime: 'static',
  });
  await Promise.allSettled([
    threads.then((list) => {
      const chat = chatToOpen(projectId, list, threadId);
      return chat
        ? queryClient.query({ ...threadDetailQueryOptions(chat, true), staleTime: 'static' })
        : undefined;
    }),
    files.then((list) =>
      // The sidebar names pages by them.
      Promise.allSettled(
        list.map((file) =>
          queryClient.query({ ...pageLabelsQueryOptions(file, true), staleTime: 'static' }),
        ),
      ),
    ),
    queryClient.query({ ...notePagesQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...artifactsQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...mistakesQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...pluginItemsQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...projectCropsQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...overviewQueryOptions(projectId, true), staleTime: 'static' }),
    queryClient.query({ ...guidedReadingsQueryOptions(projectId, true), staleTime: 'static' }),
  ]);
}

/** The project that is open or being opened, or the list of them (`undefined`). */
let opening: { projectId: string | undefined; loaded: Promise<void> } | null = null;

/**
 * Loads a project, or the list of them, before the window goes there, so that it comes up in one
 * piece. The last page stays until then, with `LoadingLine` over it. Asked again for the same one, as
 * when somebody clicks twice, it is the same wait, and none for what is open.
 */
export function loadBeforeOpening(
  queryClient: QueryClient,
  projectId: string | undefined,
  threadId?: string,
): Promise<void> {
  if (!opening || opening.projectId !== projectId) {
    const loading = projectId
      ? askForProject(queryClient, projectId, threadId)
      : askForAll(queryClient);
    // The line has to be there before the new page is drawn: nothing else is, as long as that takes.
    opening = { projectId, loaded: Promise.all([atMost(loading), painted()]).then(() => {}) };
  }
  return opening.loaded;
}

/** The projects as they are now: the one that was just open comes first, and its page has changed. */
async function askForAll(queryClient: QueryClient): Promise<void> {
  if (workbenchStore.getState().connection.status !== 'connected') return;
  await Promise.allSettled([queryClient.query({ ...projectsQueryOptions(true), staleTime: 0 })]);
}

export const atMost = (loading: Promise<unknown>) =>
  Promise.race([loading, new Promise((done) => setTimeout(done, MOST_MS))]);
