// @vitest-environment jsdom
import type { Artifact, Crop, Mistake, NotePage, Resource, Thread } from '@fairuz/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../i18n/i18n.ts';
import { TAB_PATHS, WorkbenchSearchSchema } from '../lib/workbench-search.ts';
import { createAppQueryClient } from '../state/query-client.ts';
import { queryKeys } from '../state/query-keys.ts';
import { useRecentlyOpened } from '../state/recently-opened.ts';
import { useTabsUrlSync } from '../state/use-workbench-tabs.ts';
import { getProjectTabs, tabKey, useWorkbenchTabs } from '../state/workbench-tabs.ts';
import { ProjectSidebar } from './project-sidebar.tsx';
import { WorkbenchDialogsProvider } from './workbench-dialogs-context.tsx';

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  useWorkbenchTabs.setState({ byProject: {} });
  useRecentlyOpened.setState({ byProject: {} });
});
afterEach(() => {
  close();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

/** Days before the last of December. */
const ago = (days: number) => `2026-12-${String(31 - days).padStart(2, '0')}T09:00:00.000Z`;
const file = (n: number) =>
  ({
    id: `f${n}`,
    title: `File ${n}`,
    kind: 'pdf',
    toc: [],
    pageCount: 100,
    lastPage: n,
    lastViewedAt: ago(n),
  }) as unknown as Resource;
const chat = (n: number, more: Partial<Thread> = {}) =>
  ({
    id: `c${n}`,
    title: `Chat ${n}`,
    scope: 'project',
    resourceId: null,
    pageNum: null,
    messageCount: 2,
    pinned: false,
    updatedAt: ago(n),
    ...more,
  }) as Thread;
const note = (n: number) =>
  ({ id: `n${n}`, title: `Note ${n}`, anchor: null, excerpt: '', updatedAt: ago(n) }) as NotePage;
const quiz = {
  id: 'quiz',
  primitive: 'assessment',
  title: 'The cardiac cycle',
  pinned: false,
  createdAt: ago(0),
  payload: { items: [{ id: 'q', citation: { resourceId: 'f1', pageNum: 71 } }] },
} as unknown as Artifact;
const mistakePage = (id: string, title: string) =>
  ({
    id,
    primitive: 'mistake',
    title,
    pinned: false,
    createdAt: ago(1),
    payload: { points: [], toDo: [{ kind: 'read', resourceId: 'f1', pageNum: 12 }] },
  }) as unknown as Artifact;
const highlight = {
  id: 'h',
  resourceId: 'f1',
  pageNum: 3,
  extractedText: 'Words',
  createdAt: ago(2),
} as unknown as Crop;

interface Contents {
  files?: Resource[];
  chats?: Thread[];
  notes?: NotePage[];
  artifacts?: Artifact[];
  mistakes?: Mistake[];
  crops?: Crop[];
}

async function show(contents: Contents) {
  const queryClient = createAppQueryClient();
  const has = (key: readonly unknown[], data: unknown) => queryClient.setQueryData(key, data);
  has(queryKeys.resources('p'), contents.files ?? []);
  has(queryKeys.threads('p'), contents.chats ?? []);
  has(queryKeys.notePages('p'), contents.notes ?? []);
  has(queryKeys.artifacts('p'), contents.artifacts ?? []);
  has(queryKeys.mistakes('p'), contents.mistakes ?? []);
  has(queryKeys.crops('p', undefined), contents.crops ?? []);
  has(queryKeys.pluginItems('p'), []);
  has(queryKeys.overview('p'), { chats: [], quizzes: [], reading: [] });
  const root = createRootRoute({
    validateSearch: WorkbenchSearchSchema,
    component: function Window() {
      useTabsUrlSync();
      return <ProjectSidebar />;
    },
  });
  const routeTree = root.addChildren(
    Object.values(TAB_PATHS).map((path) =>
      createRoute({ getParentRoute: () => root, path, component: () => null }),
    ),
  );
  const history = createMemoryHistory({ initialEntries: ['/overview?projectId=p'] });
  const router = createRouter({ routeTree, history });
  const page = createRoot(document.body.appendChild(document.createElement('div')));
  close = () => act(() => page.unmount());
  const settled = () => act(async () => new Promise<void>((done) => setTimeout(done, 20)));
  act(() =>
    page.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <WorkbenchDialogsProvider value={{ openAddFiles: () => {} }}>
            <RouterProvider router={router as never} />
          </WorkbenchDialogsProvider>
        </QueryClientProvider>
      </I18nProvider>,
    ),
  );
  await settled();
  const lists = () => [...document.querySelectorAll('.side-lists > *')];
  const rowsOf = (list: Element | undefined) =>
    [...(list?.querySelectorAll('.side-row > button:first-child') ?? [])].map(
      (row) => row.textContent,
    );
  const row = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('.side-row')].find((one) =>
      one.textContent!.startsWith(name),
    )!;
  const click = async (element: HTMLElement) => {
    act(() => element.click());
    await settled();
  };
  return {
    pages: () => rowsOf(lists()[0]),
    list: (name: string) =>
      rowsOf(lists().find((one) => one.getAttribute('aria-label') === name)).map((words) =>
        words!.replace(/p\. \d+$/, ''),
      ),
    chosen: () =>
      [...document.querySelectorAll('.side-row[data-on]')].map(
        (one) => one.querySelector('bdi')!.textContent,
      ),
    click: (name: string) => click(row(name).querySelector('button')!),
    all: (name: string) =>
      click(
        [...document.querySelectorAll<HTMLElement>('button.side-head')].find((one) =>
          one.textContent!.startsWith(name),
        )!,
      ),
    /** What the menu of a row has in it. */
    menu: async (name: string) => {
      await click(row(name).querySelector('.fairuz-btn')!);
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      return {
        rows: items.map((item) => item.textContent),
        haveIcons: items.every((item) => item.firstElementChild?.tagName === 'svg'),
        press: (words: string) => click(items.find((it) => it.textContent!.startsWith(words))!),
      };
    },
    search: () => router.state.location.search as Record<string, unknown>,
    tabs: () => getProjectTabs('p')!.groups.map((group) => group.tabs.map(tabKey)),
  };
}

const upTo = <T,>(n: number, make: (n: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(i + 1));

describe('the pages of the project', () => {
  it('have a row for what there is, with how many', async () => {
    const side = await show({
      files: [file(1)],
      notes: [note(1), note(2)],
      artifacts: [quiz],
      crops: [highlight],
    });
    expect(side.pages()).toEqual([
      'Overview',
      'By day',
      'Highlights1',
      'Notes and boards2',
      'Study aids1',
    ]);
    expect(side.chosen()).toEqual(['Overview']);
    await side.click('Highlights');
    expect(side.search()).toMatchObject({ section: 'highlights' });
    expect(side.chosen()).toEqual(['Highlights']);
  });

  it('do not count mistakes that are over, which still have their page', async () => {
    const side = await show({
      artifacts: [mistakePage('m', 'Preload')],
      mistakes: [{ artifactId: 'm', resolved: true } as Mistake],
    });
    expect(side.pages()).toEqual(['Overview', 'By day', 'Mistakes']);
    expect(side.list('Recently opened')).toEqual([]);
  });
});

describe('the lists', () => {
  it('have the last ones, and lead to all', async () => {
    const side = await show({ files: upTo(9, file), chats: upTo(8, (n) => chat(n)) });
    expect(side.list('Files')).toEqual(['File 1', 'File 2', 'File 3', 'File 4', 'File 5']);
    expect(side.list('Chats')).toHaveLength(6);
    await side.all('Files');
    expect(side.search()).toMatchObject({ section: 'files' });
    await side.all('Chats');
    expect(side.search()).toMatchObject({ section: 'chats' });
  });

  it('have one more where only that would be left out', async () => {
    const side = await show({ files: upTo(6, file) });
    expect(side.list('Files')).toHaveLength(6);
  });

  it('have pinned chats first', async () => {
    const side = await show({ chats: [...upTo(8, (n) => chat(n)), chat(9, { pinned: true })] });
    expect(side.list('Chats').slice(0, 2)).toEqual(['Chat 9', 'Chat 1']);
  });

  it('put everything else that is used together, whatever its kind', async () => {
    const side = await show({
      notes: [note(3)],
      artifacts: [quiz, mistakePage('m', 'Preload')],
      mistakes: [{ artifactId: 'm', resolved: false } as Mistake],
    });
    expect(side.list('Recently opened')).toEqual(['The cardiac cycle', 'Preload', 'Note 3']);
  });

  it('never move a row that is clicked', async () => {
    const side = await show({ files: upTo(4, file), notes: upTo(4, note) });
    await side.click('File 3');
    await side.click('Note 4');
    expect(side.list('Files')).toEqual(['File 1', 'File 2', 'File 3', 'File 4']);
    expect(side.list('Recently opened')).toEqual(['Note 1', 'Note 2', 'Note 3', 'Note 4']);
  });

  it('begin with what was opened last the next time', async () => {
    const notes = upTo(9, note);
    const first = await show({ notes });
    expect(first.list('Recently opened')).toHaveLength(7);
    await act(async () =>
      useRecentlyOpened.getState().opened('p', 'note:n9', '2026-12-31T12:00:00.000Z'),
    );
    expect(first.list('Recently opened')[0]).toBe('Note 9');
    close();
    document.body.replaceChildren();
    const next = await show({ notes });
    expect(next.list('Recently opened').slice(0, 2)).toEqual(['Note 9', 'Note 1']);
  });
});

describe('the menus of rows', () => {
  it('lead from a file to all that is about it', async () => {
    const side = await show({
      files: [file(1), file(2)],
      chats: [chat(1, { resourceId: 'f1', scope: 'anchor', pageNum: 4 })],
      artifacts: [quiz],
      crops: [highlight],
    });
    const menu = await side.menu('File 1');
    expect(menu.haveIcons).toBe(true);
    expect(menu.rows).toEqual([
      'Open to the side',
      'Ask about it',
      'See highlights1',
      'See study aids1',
      'See chats1',
      'Rename',
      'About this file…',
      'Remove from project…',
    ]);
    await menu.press('See highlights');
    expect(side.search()).toMatchObject({ section: 'highlights', onlyFile: 'f1' });
    // The row of the page is about all files again.
    await side.click('Highlights');
    expect(side.search()['onlyFile']).toBeUndefined();
  });

  it('go to the page of a chat and a mistake, and never to that of a quiz', async () => {
    const side = await show({
      files: [file(1)],
      chats: [chat(1, { resourceId: 'f1', scope: 'anchor', pageNum: 4 })],
      artifacts: [quiz, mistakePage('m', 'Preload')],
      mistakes: [{ artifactId: 'm', resolved: false } as Mistake],
    });
    const { rows } = await side.menu('The cardiac cycle');
    expect(rows).toContain('Ask about it');
    expect(rows.join()).not.toMatch(/p\. |71/);
    expect((await side.menu('Preload')).rows.join()).toContain('Go to p. 12');
    const menu = await side.menu('Chat 1');
    await menu.press('Go to p. 4');
    expect(side.search()).toMatchObject({ resourceId: 'f1', page: 4 });
  });

  it('open beside what is on screen', async () => {
    const side = await show({ files: [file(1)] });
    await (await side.menu('File 1')).press('Open to the side');
    expect(side.tabs()).toEqual([['page:overview'], ['pdf:f1']]);
  });
});
