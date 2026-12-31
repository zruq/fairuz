// @vitest-environment jsdom
import type { Resource, Thread } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../i18n/i18n.ts';
import { TAB_PATHS, WorkbenchSearchSchema } from '../lib/workbench-search.ts';
import { chatToOpen } from './load-project.ts';
import { createAppQueryClient } from './query-client.ts';
import { queryKeys } from './query-keys.ts';
import { useTabActions, useTabsUrlSync } from './use-workbench-tabs.ts';
import { newChatKey, workbenchStore } from './workbench-store.ts';
import {
  chatInUse,
  chatOfPanel,
  emptyProjectTabs,
  getProjectTabs,
  hasPanel,
  tabKey,
  type TabRef,
  useWorkbenchTabs,
} from './workbench-tabs.ts';

/** The pages of a project are tabs like all others, and one is there when nothing else is. */

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  useWorkbenchTabs.setState({ byProject: {} });
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

const file = (id: string, lastViewedAt: string | null = null) => ({ id, lastViewedAt }) as Resource;
const chat = (id: string) => ({ id, scope: 'project', resourceId: null }) as Thread;

/** A window on project `p`, with only what decides where things open. */
async function open(address: string, resources: Resource[], threads: Thread[] = []) {
  const queryClient = createAppQueryClient();
  queryClient.setQueryData(queryKeys.resources('p'), resources);
  queryClient.setQueryData(queryKeys.threads('p'), threads);
  queryClient.setQueryData(queryKeys.artifacts('p'), []);
  queryClient.setQueryData(queryKeys.pluginItems('p'), []);
  queryClient.setQueryData(queryKeys.notePages('p'), []);
  let actions!: ReturnType<typeof useTabActions>;
  const root = createRootRoute({
    validateSearch: WorkbenchSearchSchema,
    component: function Window() {
      useTabsUrlSync();
      actions = useTabActions();
      return null;
    },
  });
  const routeTree = root.addChildren(
    [...Object.values(TAB_PATHS), '/settings'].map((path) =>
      createRoute({ getParentRoute: () => root, path, component: () => null }),
    ),
  );
  const history = createMemoryHistory({ initialEntries: [address] });
  const router = createRouter({ routeTree, history });
  const container = document.createElement('div');
  const page = createRoot(container);
  close = () => act(() => page.unmount());
  const settled = () => act(async () => new Promise<void>((done) => setTimeout(done, 20)));
  act(() =>
    page.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nProvider>,
    ),
  );
  await settled();
  return {
    path: () => router.state.location.pathname,
    hash: () => router.state.location.hash,
    state: () => router.state.location.state,
    setChats: async (now: Thread[]) => {
      queryClient.setQueryData(queryKeys.threads('p'), now);
      await settled();
    },
    search: () => router.state.location.search as Record<string, unknown>,
    tabs: () => getProjectTabs('p')?.groups.map((group) => group.tabs.map(tabKey)) ?? [],
    front: () => getProjectTabs('p')?.groups.map((group) => group.activeKey) ?? [],
    /** The chat of the panel, null while it is away, and the one in use. */
    chats: () => {
      const tabs = getProjectTabs('p') ?? emptyProjectTabs();
      return [hasPanel(tabs) ? chatOfPanel(tabs).id : null, chatInUse(tabs).id];
    },
    run: async (change: (actions: ReturnType<typeof useTabActions>) => void) => {
      change(actions);
      await settled();
    },
    go: async (to: string, more: object = {}) => {
      await router.navigate({ to, search: (prev: object) => prev, ...more } as never);
      await settled();
    },
    back: async () => {
      history.back();
      await settled();
    },
  };
}

const READ = file('book', '2026-12-24T10:00:00.000Z');
const BOOK: TabRef = { kind: 'pdf', id: 'book' };

describe('opening a project', () => {
  it('shows its overview when nothing is open', async () => {
    const window = await open('/?projectId=p', [READ], [chat('c1')]);
    expect(window.path()).toBe(TAB_PATHS.page);
    expect(window.tabs()).toEqual([['page:overview']]);
  });

  it('opens the first file of one that nobody has read in yet', async () => {
    const window = await open('/?projectId=p', [file('a'), file('b')]);
    expect(window.path()).toBe(TAB_PATHS.pdf);
    expect(window.tabs()).toEqual([['pdf:a']]);
  });

  it('opens the chat that a project without files starts with', async () => {
    const window = await open('/?projectId=p&draftThread=true', []);
    expect(window.path()).toBe(TAB_PATHS.chat);
    expect(window.tabs()).toEqual([['chat:draft']]);
  });

  it('goes to what they told the tutor about it, when that was picked', async () => {
    const window = await open('/overview?projectId=p&section=about', [READ]);
    expect(window.front()).toEqual(['page:about']);
  });

  it('goes to what was open', async () => {
    useWorkbenchTabs.setState({
      byProject: {
        p: {
          ...emptyProjectTabs(),
          groups: [{ tabs: [{ ...BOOK, preview: false, page: 7 }], activeKey: 'pdf:book' }],
          lastDocKey: 'pdf:book',
        },
      },
    });
    const window = await open('/?projectId=p', [READ]);
    expect(window.path()).toBe(TAB_PATHS.pdf);
    expect(window.search()).toMatchObject({ resourceId: 'book', page: 7 });
  });

  it('does not open again what was in front and is deleted', async () => {
    const gone: TabRef = { kind: 'note', id: 'gone' };
    useWorkbenchTabs.setState({
      byProject: {
        p: {
          ...emptyProjectTabs(),
          groups: [{ tabs: [{ ...gone, preview: false }], activeKey: tabKey(gone) }],
        },
      },
    });
    const window = await open('/note?projectId=p&notePageId=gone', [READ]);
    expect(window.tabs()).toEqual([['page:overview']]);
    expect(window.path()).toBe(TAB_PATHS.page);
  });
});

describe('the overview', () => {
  it('comes when the last tab is closed, and is never closed itself then', async () => {
    const window = await open('/overview?projectId=p&section=chats', [READ], [chat('c1')]);
    expect(window.tabs()).toEqual([['page:chats']]);
    await window.run((tabs) => tabs.close('page:chats'));
    expect(window.path()).toBe(TAB_PATHS.page);
    expect(window.search()).not.toHaveProperty('section', 'chats');
    expect(window.tabs()).toEqual([['page:overview']]);
    await window.run((tabs) => tabs.close('page:overview'));
    expect(window.tabs()).toEqual([['page:overview']]);
  });

  it('comes also when that was a chat', async () => {
    const window = await open('/chat?projectId=p&chatTab=c1&threadId=c1', [READ], [chat('c1')]);
    expect(window.tabs()).toEqual([['chat:c1']]);
    await window.run((tabs) => tabs.close('chat:c1'));
    expect(window.tabs()).toEqual([['page:overview']]);
    // It goes on beside that.
    expect(window.search()).toMatchObject({ threadId: 'c1' });
  });

  it('is open in passing: what is opened next takes its place, unless it was kept', async () => {
    const window = await open('/overview?projectId=p', [READ]);
    await window.run((tabs) => tabs.open(BOOK));
    expect(window.tabs()).toEqual([['pdf:book']]);
    await window.run((tabs) => tabs.openPage('overview'));
    await window.run((tabs) => tabs.keep('page:overview'));
    await window.run((tabs) => tabs.open(BOOK));
    expect(window.tabs()).toEqual([['page:overview', 'pdf:book']]);
    await window.run((tabs) => tabs.close('page:overview'));
    expect(window.tabs()).toEqual([['pdf:book']]);
  });

  it('stays in sight when a chat is opened, which comes up beside it', async () => {
    const window = await open('/overview?projectId=p', [READ], [chat('c1')]);
    await window.run((tabs) => tabs.openChat(chat('c1')));
    expect(window.path()).toBe(TAB_PATHS.page);
    expect(window.search()).toMatchObject({ threadId: 'c1' });
    expect(window.tabs()).toEqual([['page:overview']]);
  });

  it('stays also for a chat about a page of a file', async () => {
    const about = { ...chat('c1'), scope: 'anchor', resourceId: 'book', pageNum: 7 } as Thread;
    const window = await open('/overview?projectId=p', [READ], [about]);
    await window.run((tabs) => tabs.openChat(about));
    expect(window.tabs()).toEqual([['page:overview']]);
  });
});

describe('a page of the project', () => {
  it('is about one file until it is opened anew', async () => {
    const window = await open('/overview?projectId=p', [READ]);
    await window.run((tabs) => tabs.openPage('highlights', 'book'));
    expect(window.search()).toMatchObject({ section: 'highlights', onlyFile: 'book' });
    await window.run((tabs) => tabs.openPage('mistakes'));
    expect(window.search()['onlyFile']).toBeUndefined();
    await window.back();
    expect(window.search()).toMatchObject({ section: 'highlights', onlyFile: 'book' });
  });
});

describe('from the menu of a file', () => {
  it('opens it beside what is on screen, on the page they were on', async () => {
    const window = await open('/overview?projectId=p', [READ]);
    await window.run((tabs) => tabs.openToSide(BOOK, 7));
    expect(window.tabs()).toEqual([['page:overview'], ['pdf:book']]);
    expect(window.search()).toMatchObject({ resourceId: 'book', page: 7 });
  });

  it('takes the one on screen to the side, away from the others', async () => {
    const window = await open('/overview?projectId=p', [READ]);
    await window.run((tabs) => tabs.keep('page:overview'));
    await window.run((tabs) => tabs.open(BOOK));
    await window.run((tabs) => tabs.openToSide(BOOK));
    expect(window.tabs()).toEqual([['page:overview'], ['pdf:book']]);
  });
});

describe('opening a project with a new chat', () => {
  it('has it beside what was open, or where its last chat was', async () => {
    const tab = (ref: TabRef) => ({ ...ref, preview: false });
    const wasOpen = (ref: TabRef) =>
      useWorkbenchTabs.setState({
        byProject: {
          p: { ...emptyProjectTabs(), groups: [{ tabs: [tab(ref)], activeKey: tabKey(ref) }] },
        },
      });
    wasOpen(BOOK);
    const reading = await open('/?projectId=p&draftThread=true', [READ]);
    expect(reading.tabs()).toEqual([['pdf:book']]);
    expect(reading.search()).toMatchObject({ draftThread: true });
    close();

    wasOpen({ kind: 'chat', id: 'c1' });
    const chatting = await open('/?projectId=p&draftThread=true', [READ], [chat('c1')]);
    expect(chatting.front()).toEqual(['chat:draft']);
  });
});

describe('two chats', () => {
  const CHATS = [chat('c1'), chat('c2'), chat('c3')];
  const c1: TabRef = { kind: 'chat', id: 'c1' };
  const c2: TabRef = { kind: 'chat', id: 'c2' };
  const reading = () => open('/?projectId=p&resourceId=book&threadId=c1', [READ], CHATS);

  it('are both there when one is opened in a tab, and in the address', async () => {
    const window = await reading();
    await window.run((tabs) => tabs.open(c2, { keep: true }));
    expect(window.front()).toEqual(['chat:c2']);
    expect(window.chats()).toEqual(['c1', 'c2']);
    expect(window.path()).toBe(TAB_PATHS.chat);
    expect(window.search()).toMatchObject({ chatTab: 'c2', threadId: 'c1' });

    await window.run((tabs) => tabs.select({ ...BOOK, preview: false }));
    expect(window.chats()).toEqual(['c1', 'c1']);
    expect(window.search()).toMatchObject({ resourceId: 'book', threadId: 'c1' });
    await window.back();
    expect(window.front()).toEqual(['chat:c2']);
    expect(window.chats()).toEqual(['c1', 'c2']);
  });

  it('are not there when it is the one of the panel, or that is an empty new one', async () => {
    const window = await reading();
    await window.run((tabs) => tabs.open(c1, { keep: true }));
    expect(window.chats()).toEqual([null, 'c1']);
    await window.run((tabs) => tabs.dockChat(c1));
    expect(window.front()).toEqual(['pdf:book']);
    expect(window.chats()).toEqual(['c1', 'c1']);

    await window.run((tabs) => tabs.newChat());
    expect(window.chats()).toEqual(['draft', 'draft']);
    await window.run((tabs) => tabs.open(c2, { keep: true }));
    expect(window.chats()).toEqual([null, 'c2']);
    expect(window.search()).toMatchObject({ chatTab: 'c2', threadId: 'c2' });
  });

  it('keeps the new chat in the panel when something waits in it', async () => {
    const window = await reading();
    await window.run((tabs) => tabs.newChat());
    workbenchStore.setState({ composerTexts: { [newChatKey('p')]: 'Why giants?' } });
    await window.run((tabs) => tabs.open(c2, { keep: true }));
    expect(window.chats()).toEqual(['draft', 'c2']);
    workbenchStore.setState({ composerTexts: {} });
  });

  it('gives a chat from a list the place of the one in use', async () => {
    const window = await reading();
    await window.run((tabs) => tabs.open(c2, { keep: true }));
    await window.run((tabs) => tabs.workInChat(c1));
    expect(window.chats()).toEqual(['c1', 'c1']);
    await window.run((tabs) => tabs.openChat(chat('c3')));
    expect(window.front()).toEqual(['chat:c2']);
    expect(window.chats()).toEqual(['c3', 'c3']);
    expect(window.search()).toMatchObject({ chatTab: 'c2', threadId: 'c3' });
  });

  it('turns to the page of a chat about one, in one step back', async () => {
    const about = { ...chat('c2'), scope: 'anchor', resourceId: 'book', pageNum: 7 } as Thread;
    const window = await reading();
    await window.run((tabs) => tabs.openChat(about));
    expect(window.search()).toMatchObject({ resourceId: 'book', page: 7, threadId: 'c2' });
    await window.back();
    expect(window.search()).toMatchObject({ resourceId: 'book', threadId: 'c1' });
    expect(window.chats()).toEqual(['c1', 'c1']);
  });

  it('are there again when the project is opened again', async () => {
    const window = await reading();
    await window.run((tabs) => tabs.open(c2, { keep: true }));
    close();
    expect(chatToOpen('p', CHATS, undefined)).toBe('c1');
    const again = await open('/?projectId=p&threadId=c1', [READ], CHATS);
    expect(again.front()).toEqual(['chat:c2']);
    expect(again.chats()).toEqual(['c1', 'c2']);
  });

  it('has a new one in the panel once the last one is deleted', async () => {
    const window = await open('/?projectId=p&resourceId=book&threadId=c1', [READ], [chat('c1')]);
    expect(window.chats()).toEqual(['c1', 'c1']);
    // As the window does then: it is out of the list, and out of the address.
    await window.setChats([]);
    await window.go('.', { search: (prev: object) => ({ ...prev, threadId: undefined }) });
    expect(window.chats()).toEqual(['draft', 'draft']);
  });

  it('leaves them in Settings when a chat begins by itself', async () => {
    const window = await reading();
    await window.go('/settings', { hash: 'plugins', state: { from: 'here' } });
    await window.run((tabs) => void tabs.bringChat(c2));
    expect(window.path()).toBe('/settings');
    // Its page, and the way back.
    expect(window.hash()).toBe('plugins');
    expect(window.state()).toMatchObject({ from: 'here' });
    expect(window.search()).toMatchObject({ threadId: 'c2' });
    expect(window.chats()).toEqual(['c2', 'c2']);
  });
});
