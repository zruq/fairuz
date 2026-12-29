// @vitest-environment jsdom
import type {
  Artifact,
  Crop,
  MarkedText,
  Mistake,
  NotePage,
  PluginItem,
  PluginItemDetail,
  ProjectOverview,
  Resource,
  Thread,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useSearch,
} from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { TAB_PATHS, WorkbenchSearchSchema } from '../../lib/workbench-search.ts';
import type { Plugin } from '../../plugins/plugin.ts';
import { replacePlugins } from '../../plugins/plugins.ts';
import { createAppQueryClient } from '../../state/query-client.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { useWorkbenchTabs } from '../../state/workbench-tabs.ts';
import { WorkbenchDialogsProvider } from '../workbench-dialogs-context.tsx';
import { OnlyFile } from './only-file.tsx';
import { OnlyType } from './only-type.tsx';
import { ProjectPage } from './project-page.tsx';
import { projectPage } from './project-pages.ts';

/** The pages of a project itself, each in a tab of its own. */

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  useWorkbenchTabs.setState({ byProject: {} });
  workbenchStore.setState({ newChatRequest: null });
});
afterEach(() => {
  close();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const file = (id: string, title: string, more: Partial<Resource> = {}) =>
  ({
    id,
    title,
    kind: 'pdf',
    toc: [],
    pageCount: 100,
    lastPage: null,
    lastViewedAt: null,
    ...more,
  }) as Resource;
const HEART = file('heart', 'The Living Heart', {
  lastPage: 63,
  lastViewedAt: '2026-12-26T09:00:00.000Z',
  toc: [
    { title: 'Loops', pageNum: 58, level: 1 },
    { title: 'Valves', pageNum: 80, level: 1 },
  ],
});
const SLIDES = file('slides', 'Lecture 4');
const highlight = (id: string, resourceId: string, pageNum: number, words: string) =>
  ({
    id,
    resourceId,
    pageNum,
    extractedText: words,
    captureKind: 'text_highlight',
    written: null,
    spot: { in: 'page', bbox: { x: 0, y: 0.1, width: 1, height: 0.1 }, boxes: [] },
    createdAt: '2026-12-26T09:00:00.000Z',
  }) as unknown as Crop;
const CHAT = {
  id: 'c1',
  title: 'Why it turns',
  scope: 'anchor',
  resourceId: 'heart',
  pageNum: 63,
  messageCount: 2,
  updatedAt: '2026-12-26T09:10:00.000Z',
} as Thread;
const QUIZ = {
  id: 'quiz',
  primitive: 'assessment',
  title: 'The cardiac cycle',
  createdAt: '2026-12-25T09:00:00.000Z',
  payload: { items: [{ id: 'q', citation: { resourceId: 'heart', pageNum: 71 } }] },
} as unknown as Artifact;

const mistakePage = (id: string, title: string) =>
  ({
    id,
    primitive: 'mistake',
    title,
    createdAt: '2026-12-25T09:00:00.000Z',
    payload: { points: [], toDo: [] },
  }) as unknown as Artifact;

interface Contents {
  files: Resource[];
  chats?: Thread[];
  crops?: Crop[];
  sentences?: MarkedText[];
  notePages?: NotePage[];
  artifacts?: Artifact[];
  items?: PluginItem[];
  /** What is in them, by the plugin they are from. */
  inItems?: Record<string, PluginItemDetail[]>;
  mistakes?: Mistake[];
  overview?: Partial<ProjectOverview>;
}

/** The page that the address names, with the menus that the tabs have at their end. */
function PageInTab() {
  const { section } = useSearch({ from: '__root__' });
  const page = projectPage({ id: section ?? 'overview' });
  return (
    <>
      <OnlyType projectId="p" page={page} />
      <OnlyFile projectId="p" page={page} />
      <ProjectPage page={page} />
    </>
  );
}

async function show(
  {
    files,
    chats = [],
    crops = [],
    sentences = [],
    notePages = [],
    artifacts = [],
    items = [],
    inItems = {},
    mistakes = [],
    overview = {},
  }: Contents,
  address = '/overview?projectId=p',
) {
  const queryClient = createAppQueryClient();
  const has = (key: readonly unknown[], data: unknown) => queryClient.setQueryData(key, data);
  has(queryKeys.resources('p'), files);
  has(queryKeys.threads('p'), chats);
  has(queryKeys.artifacts('p'), artifacts);
  has(queryKeys.pluginItems('p'), items);
  for (const [id, details] of Object.entries(inItems))
    has(queryKeys.itemsOfPlugin(id, true), details);
  has(queryKeys.notePages('p'), notePages);
  has(queryKeys.mistakes('p'), mistakes);
  has(queryKeys.crops('p', undefined), crops);
  has(queryKeys.highlightSentences('p'), sentences);
  has(queryKeys.overview('p'), { chats: [], quizzes: [], reading: [], ...overview });
  const root = createRootRoute({ validateSearch: WorkbenchSearchSchema });
  const routeTree = root.addChildren(
    Object.values(TAB_PATHS).map((path) =>
      createRoute({
        getParentRoute: () => root,
        path,
        component: () => (path === TAB_PATHS.page ? <PageInTab /> : null),
      }),
    ),
  );
  const history = createMemoryHistory({ initialEntries: [address] });
  const router = createRouter({ routeTree, history });
  const container = document.body.appendChild(document.createElement('div'));
  const page = createRoot(container);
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
  /** Without the marks around names that keep their direction apart. */
  const text = (element: Element) =>
    (element.textContent ?? '').replace(/[\u2066-\u2069]/g, '').trim();
  const buttons = () => [...document.querySelectorAll('button')];
  return {
    cards: () => [...document.querySelectorAll('.ov-card h2')].map(text),
    words: () => text(document.querySelector('.ov')!),
    location: () => router.state.location,
    click: async (words: string) => {
      const button = buttons().find((one) => text(one).startsWith(words));
      if (!button) throw new Error(`No button “${words}”`);
      act(() => button.click());
      await settled();
    },
    /** One of the choices in the menu behind a button. */
    choose: async (button: string, choice: string) => {
      const trigger = buttons().find((one) => text(one).startsWith(button))!;
      act(() => trigger.click());
      await settled();
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
      act(() => items.find((one) => text(one) === choice)!.click());
      await settled();
    },
    back: async () => {
      history.back();
      await settled();
    },
  };
}

const FULL: Contents = {
  files: [SLIDES, HEART],
  chats: [CHAT],
  crops: [
    highlight('h1', 'heart', 63, 'Stroke volume is a difference'),
    highlight('h2', 'slides', 2, 'Sympathetic drive'),
  ],
  artifacts: [QUIZ],
  overview: { chats: [{ threadId: 'c1', lastWords: 'Because it fills first', question: null }] },
};

const MAP = {
  id: 'm',
  pluginId: 'maps',
  kind: 'map',
  projectId: 'p',
  title: 'How it hangs together',
  signs: [],
  createdAt: '2026-12-24T09:00:00.000Z',
} as unknown as PluginItem;

/** With a plugin that has maps. Gives the way back. */
function withMaps(next?: object) {
  const map = {
    version: 1,
    icon: () => null,
    name: { id: 'Map' },
    plural: { id: 'Maps' },
    askForNew: { message: { id: 'Draw a map' } },
    displayTitle: (one: PluginItem) => one.title,
    next,
  };
  return replacePlugins([
    { id: 'maps', name: { id: 'Maps' }, items: { map } } as unknown as Plugin,
  ]);
}

const at = (section: string) => `/overview?projectId=p&section=${section}`;

describe('the overview of a project', () => {
  it('has a card for what there is, and none for what there is not', async () => {
    const page = await show(FULL);
    // What there is of the files is among the others, on the narrow side.
    expect(page.cards()).toEqual([
      'Loops',
      'Contents',
      'Highlights',
      'Chats',
      'Files',
      'Study aids',
    ]);
  });

  it('goes on in the file they were in last, on its page', async () => {
    const page = await show(FULL);
    expect(page.words()).toContain('Page 63 of 100');
    expect(page.words()).toContain('16 pages left in this part. Then comes “Valves”.');
    await page.click('Go on reading');
    expect(page.location()).toMatchObject({
      pathname: TAB_PATHS.pdf,
      search: { resourceId: 'heart', page: 63 },
    });
  });

  it('says what waits, and that before the contents', async () => {
    const question = 'Which corner moves first?';
    const page = await show({
      ...FULL,
      overview: { chats: [{ threadId: 'c1', lastWords: '', question }] },
    });
    expect(page.cards()).toContain('Not finished yet');
    expect(page.cards()).not.toContain('Contents');
    await page.click('Answer Fairuz');
    expect(page.location()).toMatchObject({ pathname: TAB_PATHS.chat, search: { chatTab: 'c1' } });
  });

  it('has a few files with how far they are in each, and more on a shelf of their own', async () => {
    const card = () =>
      [...document.querySelectorAll('.ov-card')].find(
        (one) => one.querySelector('h2')?.textContent === 'Files',
      )!;
    const all = () =>
      [...card().querySelectorAll('button')].some((one) => one.textContent === 'Show all');
    const page = await show(FULL);
    expect([...card().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'The Living HeartPage 63 of 100',
      'Lecture 4Not opened yet',
    ]);
    expect(card().querySelectorAll('.ov-bar')).toHaveLength(1);
    // They are all there.
    expect(all()).toBe(false);
    await page.click('Lecture 4');
    expect(page.location().search).toMatchObject({ resourceId: 'slides' });
    close();
    const more = ['Lecture 5', 'Lecture 6'].map((title) => file(title, title));
    await show({ ...FULL, files: [...FULL.files, ...more] });
    expect(card().className).toContain('is-full');
    expect(all()).toBe(true);
  });

  it('asks for something to read when there is nothing', async () => {
    const page = await show({ files: [] });
    expect(page.cards()).toEqual(['Nothing to read yet']);
  });
});

describe('a page with all of one kind', () => {
  it('opens from a card, about the same file', async () => {
    const more = [...Array(12)].map((_, i) => highlight(`more${i}`, 'slides', i + 3, `Word ${i}`));
    const page = await show({ ...FULL, crops: [...FULL.crops!, ...more] });
    await page.choose('From all files', 'Lecture 4');
    expect(page.words()).toContain('Not opened yet');
    await page.click('Show all');
    expect(page.location().search).toMatchObject({ section: 'highlights', onlyFile: 'slides' });
    expect(page.words()).toContain('Sympathetic drive');
    expect(page.words()).not.toContain('Stroke volume');
    await page.choose('Lecture 4', 'From all files');
    expect(page.words()).toContain('Stroke volume');
  });

  it('says of each day what was done, with the time of day where there are several', async () => {
    const on = (hour: number) => new Date(2026, 11, 26, hour).toISOString();
    const page = await show(
      {
        files: [HEART, SLIDES],
        chats: [{ ...CHAT, updatedAt: on(19) }],
        crops: [{ ...highlight('h', 'heart', 63, 'Stroke volume'), createdAt: on(9) }],
        artifacts: [{ ...QUIZ, createdAt: new Date(2026, 11, 25, 9).toISOString() }],
        overview: { reading: [{ resourceId: 'heart', day: '2026-12-26', from: 60, to: 63 }] },
      },
      at('days'),
    );
    const days = [...document.querySelectorAll('.ov-day')].map((day) =>
      [...day.querySelectorAll('h3, .ov-entry')].map((one) => one.textContent),
    );
    expect(days).toEqual([
      [
        'ReadingLoopsThe Living Heartpp. 60–63',
        'Evening',
        'ChatWhy it turnsp. 63',
        'Morning',
        'HighlightStroke volumep. 63',
      ],
      ['QuizThe cardiac cycle1 question'],
    ]);
    await page.click('ReadingLoops');
    expect(page.location()).toMatchObject({
      pathname: TAB_PATHS.pdf,
      search: { resourceId: 'heart', page: 63 },
    });
  });

  it('has highlights in the sentence they stand in, each leading to its own place', async () => {
    const crops = [
      highlight('a', 'heart', 63, 'Stroke volume'),
      highlight('b', 'heart', 63, 'a difference'),
      highlight('c', 'heart', 90, 'Alone'),
    ];
    const note = {
      id: 'n',
      title: '',
      excerpt: 'Of two volumes',
      anchor: { cropId: 'b' },
      updatedAt: '2026-12-26T09:00:00.000Z',
    } as unknown as NotePage;
    const text = 'Stroke volume is a difference.';
    const highlights = [
      { id: 'a', from: 0, to: 13 },
      { id: 'b', from: 17, to: 29 },
    ];
    const page = await show(
      { files: [HEART], crops, notePages: [note], sentences: [{ text, highlights }] },
      at('highlights'),
    );
    const rows = [...document.querySelectorAll('.ov-book .ov-row')].map((row) => row.textContent);
    expect(rows).toEqual([`${text}63Of two volumes`, 'Alone90']);
    const marked = [...document.querySelectorAll<HTMLElement>('.ov-marked')];
    expect(marked.map((one) => one.textContent)).toEqual(['Stroke volume', 'a difference']);
    act(() => marked[1]!.click());
    await vi.waitFor(() => expect(page.location().pathname).toBe(TAB_PATHS.pdf));
    expect(useReaderFocus.getState().cropId).toBe('b');
    await page.back();
    act(() => document.querySelector<HTMLElement>('.is-sentence')!.click());
    expect(useReaderFocus.getState().cropId).toBe('a');
    await vi.waitFor(() => expect(page.location().pathname).toBe(TAB_PATHS.pdf));
    await page.back();
    act(() => document.querySelector<HTMLElement>('.ov-margin')!.click());
    expect(useReaderFocus.getState().cropId).toBe('b');
  });

  it('turns what stands around highlights and mistakes the way they are read', async () => {
    const dirs = (selector: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].map(({ dir }) => dir);
    const files = [
      file('kalila', 'Kalila', { scriptDirection: 'rtl' }),
      file('scan', 'Scan', { scriptDirection: 'unknown' }),
      file('heart', 'The Living Heart', { scriptDirection: 'ltr' }),
    ];
    const words = 'إن العاقل لا يعدل بالإخوان شيئا';
    const crops = files.map(({ id }) => highlight(`in ${id}`, id, 3, words));
    await show({ files, crops }, at('highlights'));
    expect(dirs('.ov-book')).toEqual(['rtl', 'rtl', 'ltr']);
    close();
    // On the overview each row goes by its own words, also in an English file.
    await show({ files, crops: [crops[2]!, highlight('in English', 'heart', 4, 'Stroke volume')] });
    expect(dirs('.ov-rows .ov-row:has(.ov-passage)').toSorted()).toEqual(['ltr', 'rtl']);
    close();
    // A row and its passage go by the same letters, whatever the first of them is.
    await show({ files, crops: [highlight('mixed', 'heart', 3, 'DNA هو الحمض النووي')] });
    expect(dirs('.ov-rows .ov-row:has(.ov-passage), .ov-rows .ov-passage')).toEqual(['rtl', 'rtl']);
    close();
    const artifacts = [mistakePage('a', 'من أنقذ الحمامة؟'), mistakePage('b', 'Preload')];
    const mistakes = artifacts.map(({ id }) => ({ id, artifactId: id }) as unknown as Mistake);
    await show({ files, artifacts, mistakes }, at('mistakes'));
    expect(dirs('.ov-mistakes .ov-row').toSorted()).toEqual(['ltr', 'rtl']);
  });

  it('is about that file still on the way back to it', async () => {
    const page = await show(FULL, `${at('highlights')}&onlyFile=slides`);
    await page.click('Sympathetic drive');
    expect(page.location().pathname).toBe(TAB_PATHS.pdf);
    await page.back();
    expect(page.location().search).toMatchObject({ section: 'highlights', onlyFile: 'slides' });
    expect(page.words()).toContain('Sympathetic drive');
  });

  it('keeps the page of a quiz question to itself', async () => {
    const aids = await show(FULL, at('aids'));
    expect(aids.words()).toContain('The cardiac cycle');
    expect(aids.words()).not.toContain('71');
    close();
    const days = await show(FULL, at('days'));
    expect(days.words()).toContain('The cardiac cycle');
    expect(days.words()).not.toContain('71');
  });

  it('says what type each study aid is, and shows only one type when asked', async () => {
    const putBack = withMaps();
    try {
      const page = await show({ ...FULL, items: [MAP] }, at('aids'));
      const types = () => [...document.querySelectorAll('.ov-tile-type')].map((e) => e.textContent);
      expect(types()).toEqual(['Quiz', 'Map']);
      await page.choose('All types', 'Maps1');
      expect(types()).toEqual(['Map']);
      expect(page.location().search).toMatchObject({ onlyType: 'maps/map' });
      await page.click('How it hangs');
      await page.back();
      expect(types()).toEqual(['Map']);
      await page.choose('Maps', 'All types');
      expect(types()).toEqual(['Quiz', 'Map']);
      // Both hold: there is no map about this file.
      await page.choose('From all files', 'The Living Heart');
      expect(types()).toEqual(['Quiz']);
    } finally {
      putBack();
    }
  });

  it('has no choice of types where there is one', async () => {
    await show(FULL, `${at('aids')}&onlyType=maps%2Fmap`);
    expect(document.querySelector('[aria-label="All types"]')).toBeNull();
    expect(document.querySelectorAll('.ov-tile')).toHaveLength(1);
  });

  it('shows an item as its plugin draws it, and its name when that does not work', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const detail = { item: MAP, data: '{"ideas":["Preload"]}' } as unknown as PluginItemDetail;
    const lookOf = async (Look: (props: { data: { ideas: string[] } }) => ReactNode) => {
      const putBack = withMaps({ Look });
      try {
        await show({ files: [HEART], items: [MAP], inItems: { maps: [detail] } }, at('aids'));
        return document.querySelector('.ov-tile-ground')!.textContent;
      } finally {
        close();
        putBack();
      }
    };
    expect(await lookOf(({ data }) => data.ideas.join())).toBe('Preload');
    expect(logged).not.toHaveBeenCalled();
    const failing = await lookOf(() => {
      throw new Error('no such idea');
    });
    expect(failing).toBe('How it hangs together');
    logged.mockRestore();
  });

  it('shows what an exam asks only once it was begun', async () => {
    const quiz = (mode: string) =>
      ({
        ...QUIZ,
        payload: {
          mode,
          items: [
            { id: 'q', prompt: 'What closes first?', choices: [{ id: 'a', text: 'The mitral' }] },
          ],
        },
      }) as unknown as Artifact;
    const looks = async (mode: string, marks: 'answered'[] | null) => {
      const quizzes = marks ? [{ artifactId: 'quiz', marks, isSubmitted: false }] : [];
      await show({ files: [HEART], artifacts: [quiz(mode)], overview: { quizzes } }, at('aids'));
      const text = document.querySelector('.ov-tile-ground')!.textContent;
      close();
      return text;
    };
    expect(await looks('timed', null)).toBe('1');
    expect(await looks('timed', ['answered'])).toContain('What closes first?');
    expect(await looks('practice', null)).toBe('What closes first?The mitral');
  });

  it('says how things come there while it has none', async () => {
    for (const section of ['chats', 'highlights', 'notes', 'aids', 'mistakes', 'days']) {
      const page = await show({ files: [HEART] }, at(section));
      expect(page.cards()).toEqual(['Nothing here yet']);
      close();
      document.body.replaceChildren();
    }
  });

  it('has the mistakes that are over apart, below the others', async () => {
    const page = await show(
      {
        files: [HEART],
        artifacts: [mistakePage('m1', 'Preload'), mistakePage('m2', 'Order of the valves')],
        mistakes: [
          { artifactId: 'm1', resolved: false } as Mistake,
          { artifactId: 'm2', resolved: true } as Mistake,
        ],
      },
      at('mistakes'),
    );
    expect(page.cards()).toEqual(['Put away']);
    expect(page.words()).toMatch(/Preload.*Put away1Order of the valves/);
  });
});
