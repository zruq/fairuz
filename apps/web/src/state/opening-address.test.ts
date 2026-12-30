// @vitest-environment jsdom
import type { Resource, Thread } from '@fairuz/contracts';
import { beforeEach, expect, it } from 'vite-plus/test';
import { openingAddress } from './opening-address.ts';
import { createAppQueryClient } from './query-client.ts';
import { queryKeys } from './query-keys.ts';
import {
  emptyProjectTabs,
  focusedTab,
  getProjectTabs,
  useWorkbenchTabs,
} from './workbench-tabs.ts';

/** The router goes there at once, so that the window is drawn for one address and not for three. */

beforeEach(() => useWorkbenchTabs.setState({ byProject: {} }));

const READ = { id: 'book', lastViewedAt: '2026-12-24T10:00:00.000Z' } as Resource;
const CHATS = [{ id: 'c1' }, { id: 'c2' }] as Thread[];

/** Where project `p` opens from an address. */
function from(
  pathname: string,
  search: Record<string, unknown> = {},
  { files = [READ], threads = CHATS }: { files?: Resource[]; threads?: Thread[] | null } = {},
) {
  const queryClient = createAppQueryClient();
  queryClient.setQueryData(queryKeys.resources('p'), files);
  if (threads) queryClient.setQueryData(queryKeys.threads('p'), threads);
  const go = (at: { pathname: string; search: Record<string, unknown> }) => {
    const address = openingAddress(queryClient, at);
    return address && { pathname: address.to as string, search: { ...address.search() } };
  };
  const at = go({ pathname, search: { projectId: 'p', ...search } });
  return { at, next: () => at && go(at) };
}

it('names the tab and the chat, and has the tab in front already', () => {
  const { at, next } = from('/');
  expect(at).toMatchObject({ pathname: '/overview', search: { projectId: 'p', threadId: 'c1' } });
  expect(focusedTab(getProjectTabs('p')!)).toMatchObject({ kind: 'page', id: 'overview' });
  expect(getProjectTabs('p')?.panelChat).toBe('c1');
  // Or the router would go round and round.
  expect(next()).toBeNull();
});

it('goes to what was open, on its page and with its chat', () => {
  const book = { kind: 'pdf', id: 'book', preview: false, page: 7 } as const;
  useWorkbenchTabs.setState({
    byProject: {
      p: {
        ...emptyProjectTabs(),
        groups: [{ tabs: [book], activeKey: 'pdf:book' }],
        panelChat: 'c2',
      },
    },
  });
  const { at, next } = from('/');
  expect(at).toMatchObject({
    pathname: '/',
    search: { resourceId: 'book', page: 7, threadId: 'c2' },
  });
  expect(next()).toBeNull();
});

it('keeps the tab that an address names, and only adds the chat', () => {
  expect(from('/overview', { section: 'about' }).at).toMatchObject({
    pathname: '/overview',
    search: { section: 'about', threadId: 'c1' },
  });
  expect(from('/', { resourceId: 'book', page: 7 }).at?.search).toMatchObject({
    resourceId: 'book',
    page: 7,
    threadId: 'c1',
  });
});

it('opens with a new chat when that was asked for', () => {
  const { at, next } = from('/', { draftThread: true });
  expect(at).toMatchObject({ pathname: '/overview', search: { draftThread: true } });
  expect(at?.search['threadId']).toBeUndefined();
  expect(next()).toBeNull();
});

it('leaves an address alone that has all there is, and the tabs with it', () => {
  expect(from('/overview', { threadId: 'c1' }).at).toBeNull();
  expect(from('/overview', {}, { threads: [] }).at).toBeNull();
  expect(from('/settings').at).toBeNull();
  expect(getProjectTabs('p')).toBeUndefined();
});

it('waits for the lists of the project', () => {
  expect(from('/', {}, { threads: null }).at).toBeNull();
  expect(getProjectTabs('p')).toBeUndefined();
});
