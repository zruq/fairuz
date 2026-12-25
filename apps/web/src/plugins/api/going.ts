import { msg } from '@lingui/core/macro';
import type { PluginItemDetail, Resource } from '@fairuz/contracts';
import type { PlaceOnPage } from 'fairuz';
import type { ExactPlace } from 'fairuz/next';
import { i18n } from '../../i18n/i18n.ts';
import { chatRefFromSearch, sideChatSearch, tabLocation } from '../../lib/tab-location.ts';
import { isFullPage, parseWorkbenchSearch, pluginPage } from '../../lib/workbench-search.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { resourcesQueryOptions } from '../../state/query-options.ts';
import { type ShownSource, useReaderFocus } from '../../state/reader-focus.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import {
  chatInFront,
  DRAFT_CHAT_ID,
  focusedTab,
  followChat,
  getProjectTabs,
  openBeside as besideTab,
  tabKey,
  type TabRef,
  useWorkbenchTabs,
} from '../../state/workbench-tabs.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { shownAt } from '../items/place-on-page.ts';
import { theApp } from './the-app.ts';

/** Where a plugin sends the learner. */

export function openTab(projectId: string, tab: TabRef & { page?: number }): Promise<void> {
  const { to, search } = tabLocation(tab);
  return theApp().router.navigate({
    to,
    // The tabs of another project have nothing to do with what is open now.
    search: (prev) => search(prev.projectId === projectId ? prev : { projectId }),
  });
}

/** The same on the other side of a tab, which stays in view. */
export async function openBeside(
  projectId: string,
  tab: TabRef & { page?: number },
  other: TabRef,
): Promise<void> {
  const { router } = theApp();
  const { search } = router.state.location;
  const before = getProjectTabs(projectId);
  if (!before || search.projectId !== projectId) return openTab(projectId, tab);
  const { tabs, atHand } = followChat(
    before,
    besideTab(before, tab, tabKey(other), { preview: true, page: tab.page }),
    chatRefFromSearch(parseWorkbenchSearch(search)) ?? { kind: 'chat', id: DRAFT_CHAT_ID },
  );
  useWorkbenchTabs.getState().update(projectId, () => tabs);
  const location = tabLocation(tab);
  await router.navigate({
    to: location.to,
    search: (prev) => ({ ...location.search(prev), ...sideChatSearch(atHand) }),
  });
}

/** Without one, to all of them. */
export function openProject(projectId?: string): void {
  void theApp().router.navigate({ to: '/', search: projectId ? { projectId } : {} });
}

const isFile =
  (fileId: string) =>
  ({ id }: Resource): boolean =>
    id === fileId;

/** One of a project whose files are known already, as those of the one that is open are. */
export function knownFile(fileId: string): Resource | undefined {
  const known = theApp().queryClient.getQueriesData<Resource[]>({
    queryKey: queryKeys.allResources,
  });
  return known.flatMap(([, files]) => files ?? []).find(isFile(fileId));
}

/**
 * By its id alone. Most often its project is the one that is open. Else each project is asked for its
 * files, once for however many look at the same time.
 */
export async function findFile(fileId: string): Promise<Resource | null> {
  const { queryClient } = theApp();
  const open = knownFile(fileId);
  if (open) return open;
  for (const { id } of await getReadyRpcClient().listProjects()) {
    const files = await queryClient.fetchQuery({
      ...resourcesQueryOptions(id, true),
      staleTime: 0,
    });
    const file = files.find(isFile(fileId));
    if (file) return file;
  }
  return null;
}

/** What a plugin saved of a file stays when that is deleted, so then Fairuz says that it is gone. */
export async function fileOrSayGone(fileId: string): Promise<Resource | null> {
  const file = await findFile(fileId);
  if (!file) {
    const gone = i18n._(msg`This file is no longer in the project.`);
    workbenchStore.getState().setGlobalError(gone);
  }
  return file;
}

/** Without a page, where they read last. With `passage`, that is looked for on the page and shown. */
export const openFile = (fileId: string, page?: number, passage?: PlaceOnPage | ExactPlace): void =>
  openFileAt(fileId, page, passage ? shownAt(passage) : null);

export function openFileAt(fileId: string, page?: number, place: ShownSource | null = null): void {
  void (async () => {
    const file = await fileOrSayGone(fileId);
    if (!file) return;
    const at = page ?? file.lastPage ?? 1;
    // As a link of ours does. When it is not there, only the page opens.
    useReaderFocus.getState().showSource(fileId, at, page ? place : null);
    await openTab(file.projectId, { kind: 'pdf', id: fileId, page: at });
  })().catch((err: unknown) => console.error('[fairuz] a plugin could not open a file:', err));
}

export function openItem(itemId: string): void {
  void (async () => {
    const { queryClient } = theApp();
    const known = queryClient
      .getQueriesData<PluginItemDetail[]>({ queryKey: queryKeys.itemsOfPlugins })
      .flatMap(([, items]) => items ?? [])
      .find(({ item }) => item.id === itemId);
    const { projectId } = (known ?? (await getReadyRpcClient().getPluginItem(itemId))).item;
    if (projectId === null) return;
    await openTab(projectId, { kind: 'plugin_item', id: itemId });
  })().catch((err: unknown) => console.error('[fairuz] a plugin could not open an item:', err));
}

/** The project of a chat or of a page. That is mostly the one that is open. */
async function projectOf(lists: string, id: string, ask: () => Promise<string>): Promise<string> {
  const known = theApp()
    .queryClient.getQueriesData<{ id: string; projectId: string }[]>({ queryKey: [lists] })
    .flatMap(([, items]) => items ?? [])
    .find((item) => item.id === id);
  return known?.projectId ?? ask();
}

/** In the place of a chat that is in front, or else beside what they look at. */
export function openChat(chatId: string): void {
  void (async () => {
    const projectId = await projectOf(
      queryKeys.threadsAll[0],
      chatId,
      async () => (await getReadyRpcClient().getThread(chatId)).thread.projectId,
    );
    await showChat(projectId, chatId);
  })().catch((err: unknown) => {
    // What a plugin saved of a chat stays when that is deleted.
    if (err instanceof RpcError) workbenchStore.getState().setGlobalError(err.message);
    console.error('[fairuz] a plugin could not open a chat:', err);
  });
}

/** The same from wherever they are, such as the page of a plugin or another project. */
export async function showChat(projectId: string, chatId: string): Promise<void> {
  const { router } = theApp();
  const chat = { kind: 'chat', id: chatId } as const;
  const tabs = getProjectTabs(projectId);
  const tab = tabs && focusedTab(tabs);
  const isOpen = router.state.location.search.projectId === projectId;
  if (!isOpen || !tab || chatInFront(tabs)) return openTab(projectId, chat);
  const { to, search } = tabLocation(tab);
  await router.navigate({ to, search: (prev) => ({ ...search(prev), ...sideChatSearch(chat) }) });
}

/** Whether they have the tabs of a project before them, with a chat beside those. */
export function isBefore(projectId: string): boolean {
  const { pathname, search } = theApp().router.state.location;
  return search.projectId === projectId && !isFullPage(pathname);
}

/** A note of the learner's. */
export function openNotePage(notePageId: string): void {
  void (async () => {
    const projectId = await projectOf(
      queryKeys.notePagesAll[0],
      notePageId,
      async () => (await getReadyRpcClient().getNotePage(notePageId)).notePage.projectId,
    );
    await openTab(projectId, { kind: 'note', id: notePageId });
  })().catch((err: unknown) => console.error('[fairuz] a plugin could not open a note:', err));
}

/** By the id of its page. */
export function openMistake(artifactId: string): void {
  void (async () => {
    const projectId = await projectOf(queryKeys.artifactsAll[0], artifactId, async () => {
      const page = await getReadyRpcClient().getArtifact(artifactId);
      if (!page) throw new Error(`There is no page ${artifactId}`);
      return page.projectId;
    });
    await openTab(projectId, { kind: 'artifact', id: artifactId });
  })().catch((err: unknown) => console.error('[fairuz] a plugin could not open a mistake:', err));
}

export function openPage(pluginId: string): void {
  void theApp().router.navigate({ ...pluginPage(pluginId), search: (prev) => prev });
}

/** To the project that is open, or to all of them. */
export function closePage(): void {
  const { router } = theApp();
  const { projectId } = router.state.location.search;
  const tabs = projectId ? getProjectTabs(projectId) : undefined;
  const tab = tabs && focusedTab(tabs);
  if (tab) void router.navigate(tabLocation(tab));
  else {
    void router.navigate({
      to: '/',
      search: (prev) => ({ ...prev, resourceId: undefined, page: 1 }),
    });
  }
}
