// @vitest-environment jsdom
import { dayOf, type Project, type Resource, serverMessage } from '@fairuz/contracts';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { activateLocale } from '../../i18n/i18n.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import { saveBeforeClose } from '../../state/save-before-close.ts';
import { followWork } from '../../state/work-under-way.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { emptyProjectTabs, useWorkbenchTabs } from '../../state/workbench-tabs.ts';
import { Contained } from '../../components/contained.tsx';
import { RichMarkdown } from '../../components/rich-markdown.tsx';
import { WorkbenchDialogsProvider } from '../../components/workbench-dialogs-context.tsx';
import { PlanSchema } from '../../../../../plugins/study-plan/plan.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { DECK, flashcards } from '../testing/deck.tsx';
import { Plans, showPlans, STUDY_PLAN } from '../testing/plans.tsx';
import { deckItem, holdSaving, setUpWindow, settle, show } from '../testing/window.tsx';
import { changeItem } from '../items/change-item.ts';
import { ItemStage } from '../items/item-stage.tsx';
import { changeOwnDataOfLearner } from '../items/own-data.ts';
import { allPlugins, replacePlugins } from '../plugins.ts';
import { fairuzFor } from './fairuz.ts';
import { fairuzNextFor } from './next.ts';
import { followLostWork } from './saving.ts';
import { theApp } from './the-app.ts';

/** What a plugin gets with `import … from 'fairuz'`, where the tests of ours do not use it. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({
    navigate: () => Promise.resolve(),
    state: { location: { pathname: '/', search: { projectId: 'p' } } },
  }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

setUpWindow();
afterEach(() => {
  act(() => activateLocale('en'));
  workbenchStore.getState().setGlobalError(null);
  useWorkbenchTabs.getState().forget('p');
});

const api = fairuzFor('flashcards');
const next = fairuzNextFor('flashcards');

describe('words', () => {
  it('have a number and other things in them', () => {
    const { count } = api.getWords();
    const text = {
      en: { one: '{title} in {count} day', other: '{title} in {count} days' },
    };
    expect(count(text, 1, { title: 'Exam' })).toBe('Exam in 1 day');
    expect(count(text, 1_200, { title: 'Exam {count}' })).toBe('Exam {count} in 1,200 days');
  });

  it('take a day as that day, wherever they are', () => {
    const { date } = api.getWords();
    const zone = process.env.TZ;
    try {
      process.env.TZ = 'America/Los_Angeles';
      expect(date('2026-03-14', { dateStyle: 'long' })).toBe('March 14, 2026');
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});

describe('words in what a plugin draws', () => {
  it('change when the language does', async () => {
    const Word = () => api.useWords().say({ en: 'Open deck', ar: 'افتح المجموعة' });
    const t = await show([], <Word />);
    expect(t.host.textContent).toBe('Open deck');
    act(() => activateLocale('ar'));
    expect(t.host.textContent).toBe('افتح المجموعة');
  });
});

describe('opening a file', () => {
  const file = (id: string, projectId: string, lastPage: number | null = null) =>
    ({ id, projectId, title: id, lastPage }) as unknown as Resource;

  async function open(files: Record<string, Resource[]>) {
    const listResources = vi.fn(async (projectId: string) => files[projectId] ?? []);
    await show(
      [],
      null,
      {},
      {
        listProjects: async () => Object.keys(files).map((id) => ({ id })) as Project[],
        listResources,
      },
    );
    const navigate = vi.spyOn(theApp().router, 'navigate').mockResolvedValue(undefined);
    const wentTo = () => {
      const [to] = navigate.mock.lastCall ?? [];
      const search = to?.search as unknown as ((before: object) => object) | undefined;
      return search?.({ projectId: 'p', threadId: 'chat' });
    };
    return { listResources, wentTo };
  }

  it('goes to its page, in whatever project it is', async () => {
    const { listResources, wentTo } = await open({
      p: [file('res_1', 'p', 7)],
      other: [file('res_2', 'other')],
    });
    theApp().queryClient.setQueryData(queryKeys.resources('p'), [file('res_1', 'p', 7)]);
    await settle(() => api.openFile('res_1', 3));
    expect(wentTo()).toMatchObject({
      projectId: 'p',
      resourceId: 'res_1',
      page: 3,
      threadId: 'chat',
    });
    // Without a page it is where they read last.
    await settle(() => api.openFile('res_1'));
    expect(wentTo()).toMatchObject({ page: 7 });
    expect(listResources).not.toHaveBeenCalled();
    // With a passage, that is shown on the page.
    const shown = () => useReaderFocus.getState().passages.res_1;
    await settle(() => api.openFile('res_1', 3, 'The cell has a wall.'));
    expect(shown()).toMatchObject({ page: 3, text: { firstWords: 'The cell has a wall.' } });
    await settle(() => api.openFile('res_1', 3));
    expect(shown()).toBeUndefined();
    // The chat of this project has nothing to do with that one.
    await settle(() => api.openFile('res_2', 4));
    expect(wentTo()).toEqual({ projectId: 'other', resourceId: 'res_2', page: 4 });
  });

  it('says so when it is gone', async () => {
    const { wentTo } = await open({ p: [] });
    await settle(() => api.openFile('res_1', 3));
    expect(wentTo()).toBeUndefined();
    expect(workbenchStore.getState().globalError).toBe('This file is no longer in the project.');
  });
});

describe('opening a chat', () => {
  it('says so when it is gone', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const gone = new RpcError(serverMessage('chat_not_found', {}, 'Thread not found'));
    const t = await show([], null, {}, { getThread: () => Promise.reject(gone) });
    await settle(() => next.openChat('thr_1'));
    expect(t.went).toEqual([]);
    expect(workbenchStore.getState().globalError).toBe('This chat no longer exists.');
    said.mockRestore();
  });
});

describe('a link to a page', () => {
  const files = [
    { id: 'res_1', projectId: 'p', kind: 'pdf', title: 'Artin' },
    { id: 'res_2', projectId: 'other', kind: 'epub', title: 'Emma', pageCount: 430 },
  ] as Resource[];
  const link = (fileId: string, page: number) => (
    <api.PageLink fileId={fileId} page={page} passage="Emma Woodhouse, handsome" />
  );

  it('has the printed number, in whatever project it is, and nothing once the file is gone', async () => {
    const listResources = vi.fn(async (id: string) => files.filter((f) => f.projectId === id));
    const page = (
      <>
        {link('res_1', 3)} {link('res_1', 2)} {link('res_2', 42)} {link('res_gone', 1)}
      </>
    );
    const t = await show(
      [],
      page,
      {},
      {
        listProjects: async () => ['p', 'other'].map((id) => ({ id })) as Project[],
        listResources,
        getPageLabels: async (id) => (id === 'res_1' ? ['i', '', '1'] : []),
      },
    );
    const links = () => [...t.host.querySelectorAll('button')];
    await vi.waitFor(() =>
      expect(links().map((b) => b.textContent)).toEqual(['p. 1', 'p. 2', 'p. 42/430']),
    );
    expect(links().map((b) => b.title)).toEqual(['Artin', 'Artin', 'Emma']);
    await t.press('p. 42/430');
    expect(t.went).toMatchObject([{ to: '/' }]);
    expect(useReaderFocus.getState().passages.res_2).toMatchObject({
      page: 42,
      text: { firstWords: 'Emma Woodhouse, handsome' },
    });
    await settle(() => theApp().queryClient.setQueryData(queryKeys.resources('p'), []));
    expect(links().map((b) => b.textContent)).toEqual(['p. 42/430']);
  });
});

describe('the files of a project', () => {
  const files = [
    {
      id: 'res_1',
      projectId: 'p',
      kind: 'pdf',
      title: 'Artin',
      lastPage: 3,
      sha256: 'a',
      toc: [
        { title: 'Groups', pageNum: 4, level: 1 },
        { title: 'Preface', pageNum: 2, level: 1 },
      ],
    },
    {
      id: 'res_2',
      projectId: 'p',
      kind: 'epub',
      title: 'Emma',
      pageCount: 430,
      lastPage: null,
      toc: [],
    },
  ] as unknown as Resource[];
  const more = {
    listResources: async () => files,
    getPageLabels: async (id: string) => (id === 'res_1' ? ['i', 'ii', '1', '2'] : []),
  };

  it('say where the learner is in them, also with each page they turn', async () => {
    let now: ReturnType<typeof api.useFiles> = [];
    const Files = () => {
      now = api.useFiles('p');
      return null;
    };
    await show([], <Files />, {}, more);
    const places = () => now.map(({ title, page, pageName }) => [title, page, pageName]);
    await vi.waitFor(() =>
      expect(places()).toEqual([
        ['Artin', 3, '1'],
        ['Emma', null, null],
      ]),
    );
    const tabs = emptyProjectTabs();
    const open = (page: number) =>
      settle(() =>
        useWorkbenchTabs.setState({
          byProject: { p: { ...tabs, groups: [{ tabs: [{ kind: 'pdf', id: 'res_2', page }] }] } },
        } as never),
      );
    await open(42);
    expect(places()[1]).toEqual(['Emma', 42, '42/430']);
    await open(43);
    expect(places()[1]).toEqual(['Emma', 43, '43/430']);
    expect((await api.getFiles('p')).map(({ page }) => page)).toEqual([3, 43]);
  });

  it('have a table of contents, by the pages as they are printed', async () => {
    let now: ReturnType<typeof api.useContents> = [];
    let changes = 0;
    const Contents = ({ id }: { id: string }) => {
      const next = api.useContents('p', id);
      if (next !== now) changes++;
      now = next;
      return null;
    };
    const t = await show([], <Contents id="res_1" />, {}, more);
    await vi.waitFor(() =>
      expect(now).toEqual([
        { title: 'Preface', page: 2, pageName: 'ii', level: 1 },
        { title: 'Groups', page: 4, pageName: '2', level: 1 },
      ]),
    );
    // Not made anew with each page they turn.
    changes = 0;
    await settle(() =>
      useWorkbenchTabs.setState({
        byProject: {
          p: { ...emptyProjectTabs(), groups: [{ tabs: [{ kind: 'pdf', id: 'res_1', page: 4 }] }] },
        },
      } as never),
    );
    await t.render(<Contents id="res_1" />);
    expect(changes).toBe(0);
    await t.render(<Contents id="res_2" />);
    expect(now).toEqual([]);
  });

  it('know which pages were open, and nothing before they are loaded', async () => {
    const seen: (readonly number[] | undefined)[] = [];
    const Pages = ({ id }: { id: string | undefined }) => {
      const pages = next.useOpenedPages(id);
      seen.push(pages && [...pages]);
      return null;
    };
    const getOpenedPages = async () => [2, 5];
    const t = await show([], <Pages id={undefined} />, {}, { ...more, getOpenedPages });
    await settle();
    expect(seen.at(-1)).toBeUndefined();
    await t.render(<Pages id="res_1" />);
    await vi.waitFor(() => expect(seen.at(-1)).toEqual([2, 5]));
  });

  it('are looked through for passages, all of a file at once', async () => {
    const checkPassages = vi.fn(async () => [null, 'Not there.']);
    await show([], null, {}, { checkPassages });
    const area = { x: 0.1, y: 0.2, width: 0.3, height: 0.1 };
    const found = await api.checkPassages('res_1', [
      { page: 1, passage: 'A list is … of numbers' },
      { page: 2, passage: ' … ' },
      { page: 3, passage: area },
      { page: 3, passage: { ...area, height: 0 } },
    ]);
    const none = expect.stringContaining('names no place');
    expect(found).toEqual([null, none, 'Not there.', none]);
    expect(checkPassages).toHaveBeenCalledExactlyOnceWith('res_1', [
      { pageNum: 1, firstWords: 'A list is', lastWords: 'of numbers' },
      { pageNum: 3, bbox: area },
    ]);
  });
});

describe('names', () => {
  it('are found in the forms that a text has them in', () => {
    const has = (name: string, text: string) => api.nameKeys(name).includes(api.nameKeys(text)[0]!);
    expect(has('vector space', 'Vector  Spaces,')).toBe(true);
    expect(has('basis', 'bases')).toBe(true);
    expect(has('Théorème', 'theoreme')).toBe(true);
    expect(has('المُلك', 'ملك')).toBe(true);
    expect(has('space', 'vector space')).toBe(false);
    expect(api.nameKeys(' … ')).toEqual([]);
    expect(api.foldText('Théorème')).toBe(api.foldText('THEOREME'));
  });
});

describe('a picture in a text', () => {
  const PNG = `data:image/png;base64,${btoa('a cell')}`;
  const BLOB = 'blob:fairuz-app://renderer/6f1c1f0e-0000-4000-8000-000000000000';
  const markdown = async (text: string) =>
    (await show([], <api.Markdown>{text}</api.Markdown>)).host;

  it('is shown when the plugin has it itself, and is said to those who don’t see it', async () => {
    const host = await markdown(
      `A ![small **cell** with $x^2$ "in" it](${PNG}) here.\n\n![](${BLOB})`,
    );
    const [cell, other, ...rest] = host.querySelectorAll('img');
    expect(rest).toEqual([]);
    expect(cell!.getAttribute('src')).toBe(PNG);
    expect(cell!.alt).toBe('small cell with x^2 "in" it');
    expect(host.textContent!.trim()).toBe('A  here.');
    expect(other!.getAttribute('src')).toBe(BLOB);
    expect(other!.alt).toBe('image');
    act(() => activateLocale('ar'));
    expect(host.querySelectorAll('img')[1]!.alt).toBe('صورة');
  });

  it('is only its words when the window would have to ask somebody for it', async () => {
    const elsewhere = [
      'https://evil.example/cell.png',
      'HTTP://evil.example/cell.png',
      '//evil.example/cell.png',
      'cell.png',
      '/cell.png',
      'blob/cell.png',
      'file:///home/me/cell.png',
      'javascript:alert(1)',
      'fairuz-plugin://flashcards/cell.png',
      'data:text/html;base64,PGI+',
      // Nothing in it could load, but it could keep the window at work for good.
      `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`,
    ];
    for (const address of elsewhere) {
      const host = await markdown(`[it]: ${address}\n![A cell](${address}) ![A cell][it]`);
      expect(host.textContent!.trim()).toBe('[image: A cell] [image: A cell]');
      expect(host.querySelector('img, image, [src], [href], [style]')).toBeNull();
      expect(host.innerHTML).not.toContain(address);
    }
  });

  it('is only its words in a line, and in what is no plugin’s', async () => {
    const text = `![A cell](${PNG})`;
    const { host } = await show(
      [],
      <>
        <api.Markdown inline>{text}</api.Markdown>
        <RichMarkdown content={text} />
      </>,
    );
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent!.trim()).toBe('[image: A cell][image: A cell]');
  });

  it('is called one in the language of the app', async () => {
    const text = '![A cell](https://evil.example/cell.png) ![](https://evil.example/cell.png)';
    const { host } = await show(
      [],
      <>
        <api.Markdown>{text}</api.Markdown>
        <api.Markdown inline>{text}</api.Markdown>
      </>,
    );
    const texts = () => [...host.children].map((one) => one.textContent!.trim());
    for (const [locale, said] of [
      ['fr', '[image\u202f: A cell] [image]'],
      ['ar', '[صورة: A cell] [صورة]'],
      ['en', '[image: A cell] [image]'],
    ] as const) {
      act(() => activateLocale(locale));
      expect(texts()).toEqual([said, said]);
    }
  });
});

describe('the icons', () => {
  it('are there for copying, for saving a file and for a picture, each another', async () => {
    const { host } = await show(
      [],
      <>
        <api.Icon name="copy" />
        <api.Icon name="save" />
        <api.Icon name="picture" />
      </>,
    );
    const drawn = [...host.querySelectorAll('svg')].map((icon) => icon.innerHTML);
    expect(new Set(drawn).size).toBe(3);
  });
});

describe('text in a line', () => {
  it('has formulas and links to pages, and nothing that runs', async () => {
    const text = 'Not `a`, $x$ or <b>b</b>, see [p. 5](fairuz-resource:res_1#page=5).';
    const t = await show(
      [],
      <api.Markdown inline>{text}</api.Markdown>,
      {},
      {
        listProjects: async () => [{ id: 'p' }] as Project[],
        listResources: async () => [{ id: 'res_1', projectId: 'p', kind: 'pdf' }] as Resource[],
      },
    );
    expect(t.host.querySelector('p, b')).toBeNull();
    expect(t.host.querySelector('.katex')).not.toBeNull();
    await settle(() => t.host.querySelector<HTMLElement>('[role="link"]')!.click());
    await settle();
    expect(useReaderFocus.getState().passages).toEqual({});
    expect(t.went).toMatchObject([{ to: '/' }]);
  });

  it('leads somewhere with a click and with Enter, once for each', async () => {
    const go = vi.fn();
    const t = await show([], <api.TextLink onClick={go}>a vector</api.TextLink>);
    const link = t.host.querySelector<HTMLElement>('[role="link"]')!;
    await settle(() => link.click());
    const key = { key: 'Enter', bubbles: true, cancelable: true };
    await settle(() => void link.dispatchEvent(new KeyboardEvent('keydown', key)));
    expect(go).toHaveBeenCalledTimes(2);
  });
});

describe('one item by its id', () => {
  const { id } = deckItem();
  const SAVED = { [id]: '{"cards":["ser"]}' };

  it('has what the learner did last, saved or not', async () => {
    const t = await show([deckItem()], <ItemStage itemId={id} onClose={() => undefined} />, SAVED);
    holdSaving();
    await t.press('Add a card');
    expect(t.updates).toEqual([]);
    const item = await api.getItemWithData<{ cards: string[] }>(id);
    expect(item).toMatchObject({ id, projectId: 'p', kind: DECK.kind });
    expect(item!.data!.cards).toHaveLength(2);
  });

  it('is null when it is gone or of another plugin', async () => {
    const getPluginItem = vi.fn(async () => {
      throw new RpcError(serverMessage('plugin_item_not_found', {}, 'It is gone'));
    });
    await show([], null, {}, { getPluginItem });
    expect(await api.getItemWithData(id)).toBeNull();
    const other = { item: deckItem({ pluginId: 'other' }), data: '{}' };
    await show([], null, {}, { getPluginItem: async () => other });
    expect(await api.getItemWithData(id)).toBeNull();
    await show([], null, {}, { getPluginItem: () => Promise.reject(new Error('offline')) });
    await expect(api.getItemWithData(id)).rejects.toThrow('offline');
  });

  it('is in a list with its data only when that is asked for', async () => {
    const t = await show([deckItem()], null, SAVED);
    const item = { id, kind: DECK.kind, title: 'Verbs' };
    expect(await api.getItems({ kind: DECK.kind })).toEqual([expect.objectContaining(item)]);
    expect((await api.getItems())[0]).not.toHaveProperty('data');
    expect(await api.getItemsWithData()).toMatchObject([{ ...item, data: { cards: ['ser'] } }]);
    expect(await api.getItems({ projectId: 'other' })).toEqual([]);
    expect(t.updates).toEqual([]);
  });

  it('has what the learner did last also in a list, saved or not', async () => {
    const t = await show([deckItem()], <ItemStage itemId={id} onClose={() => undefined} />, SAVED);
    holdSaving();
    await t.press('Add a card');
    expect(t.updates).toEqual([]);
    const [item] = await api.getItemsWithData<{ cards: string[] }>();
    expect(item!.data!.cards).toEqual(['ser', 'Card 2']);
  });
});

describe('items in what a plugin draws', () => {
  const { kind } = DECK;

  it('have what is in them, and follow what is changed', async () => {
    const { id } = deckItem();
    const birds = deckItem({ id: 'pi_deck00000002', projectId: 'other', title: 'Birds' });
    // Saved by a version of the plugin that is newer than this one.
    const newer = deckItem({ id: 'pi_deck00000003', title: 'Trees', dataVersion: 2 });
    function Decks({ projectId }: { projectId?: string }) {
      const decks = api.useItemsWithData<{ cards: string[] }>({ kind, projectId });
      return decks.map(({ title, data }) => `${title}: ${data?.cards.join(', ')}`).join('; ');
    }
    const cards = (...all: string[]) => JSON.stringify({ cards: all });
    const t = await show([deckItem(), birds, newer], <Decks />, {
      [id]: cards('ser'),
      [birds.id]: cards('ave'),
      [newer.id]: cards('pino'),
    });
    expect(t.host.textContent).toBe('Verbs: ser; Birds: ave');
    await t.render(<Decks projectId="p" />);
    expect(t.host.textContent).toBe('Verbs: ser');
    const add = (deck: { cards: string[] } | null) => ({ cards: [...deck!.cards, 'ir'] });
    await settle(() => void api.changeItem({ kind, itemId: id }, add));
    await vi.waitFor(() => expect(t.host.textContent).toBe('Verbs: ser, ir'));
  });
});

describe('what the plugin keeps for itself, in what it draws', () => {
  it('is not there yet, then nothing, and then what was saved last', async () => {
    function Days() {
      const own = api.useOwnData<{ days: number[] }>();
      if (own === undefined) return 'Loading';
      return own === null ? 'None yet' : own.days.join(', ');
    }
    const t = await show([], null);
    const goOn = t.holdAnswer('getOwnData');
    await t.render(<Days />);
    expect(t.host.textContent).toBe('Loading');
    await goOn();
    await vi.waitFor(() => expect(t.host.textContent).toBe('None yet'));
    const add = (day: number) =>
      api.changeOwnData<{ days: number[] }>((own) => ({ days: [...(own?.days ?? []), day] }));
    await settle(() => void add(1));
    await settle(() => void add(2));
    await vi.waitFor(() => expect(t.host.textContent).toBe('1, 2'));
  });
});

describe('going somewhere else', () => {
  type Way = { to: string; search: (before: object) => object };
  const BEFORE = { projectId: 'p', threadId: 'chat', resourceId: 'res_1' };
  /** Where the last step led, and what is open there. */
  const wentTo = ({ went }: { went: unknown[] }) => {
    const { to, search } = went.at(-1) as Way;
    return { to, ...search(BEFORE) };
  };

  it('opens an item in its project, whichever that is', async () => {
    const { id } = deckItem();
    const birds = deckItem({ id: 'pi_deck00000002', projectId: 'other' });
    const own = deckItem({ id: 'pi_own000000001', projectId: null });
    const t = await show([deckItem(), birds, own], null);
    await settle(() => api.openItem(id));
    expect(wentTo(t)).toEqual({ to: '/item', ...BEFORE, itemId: id });
    // The chat and the files of this project have nothing to do with that one.
    await settle(() => api.openItem(birds.id));
    expect(wentTo(t)).toEqual({ to: '/item', projectId: 'other', itemId: birds.id });
    // What a plugin keeps for itself has no tab.
    await settle(() => api.openItem(own.id));
    expect(t.went).toHaveLength(2);
  });

  it('opens the page of the plugin, and leaves it for the tab that was open', async () => {
    const { id } = deckItem();
    const t = await show([deckItem()], null);
    await settle(() => api.openPage());
    expect(t.went).toMatchObject([{ to: '/plugin/$pluginId', params: { pluginId: 'flashcards' } }]);
    expect(wentTo(t)).toMatchObject(BEFORE);
    // With nothing open, the project is what there is.
    await settle(() => api.closePage());
    expect(wentTo(t)).toMatchObject({ to: '/', projectId: 'p', resourceId: undefined });
    const tabs = [{ kind: 'plugin_item' as const, id, preview: false }];
    const groups = [{ tabs, activeKey: `plugin_item:${id}` }];
    useWorkbenchTabs.getState().update('p', () => ({ ...emptyProjectTabs(), groups }));
    await settle(() => api.closePage());
    expect(wentTo(t)).toMatchObject({ to: '/item', projectId: 'p', itemId: id });
  });
});

describe('what is saved from outside a view', () => {
  const add = (day: number) =>
    api.changeOwnData<{ days: number[] }>((own) => ({ days: [...(own?.days ?? []), day] }));

  it('is waited for before the window goes, however much of it there is', async () => {
    const t = await show([], null);
    const goOn = t.holdAnswer('saveOwnData');
    const days = [1, 2, 3, 4, 5];
    for (const day of days) void add(day);
    const saved = vi.fn();
    void saveBeforeClose({ ping: async () => undefined }).then(saved);
    await settle();
    expect(saved).not.toHaveBeenCalled();
    await goOn();
    await vi.waitFor(() => expect(saved).toHaveBeenCalledWith(true));
    expect(await api.getOwnData()).toEqual({ days });
  });

  it('is said to be lost when it is, unless the plugin caught that', async () => {
    const offline = new Error('offline');
    await show([], null, {}, { saveOwnData: () => Promise.reject(offline) });
    const adding = add(1);
    const { isOver, keepsWindow } = followWork();
    await expect(adding).rejects.toBe(offline);
    await isOver(performance.now() + 1_000);
    expect(keepsWindow()).toBe(true);
    expect(workbenchStore.getState().globalError).toBeNull();
    followLostWork();
    // As the browser says it for a promise that nobody caught.
    const uncaught = (reason: unknown) =>
      window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
    uncaught(new Error('Something else'));
    expect(workbenchStore.getState().globalError).toBeNull();
    uncaught(offline);
    expect(workbenchStore.getState().globalError).toBe('“Decks” could not save something.');
  });
});

describe('a field', () => {
  it('has one line or several', async () => {
    const onChange = vi.fn();
    const field = { label: 'Thought', value: 'a\nb', onChange };
    const t = await show([], <api.TextField {...field} lines={3} className="mine" />);
    const area = t.host.querySelector('textarea')!;
    expect([area.value, area.getAttribute('aria-label')]).toEqual(['a\nb', 'Thought']);
    expect(area.classList.contains('mine')).toBe(true);
    await t.render(<api.TextField {...field} type="date" value="2026-03-14" />);
    expect(t.host.querySelector('input')).toMatchObject({ type: 'date', value: '2026-03-14' });
  });
});

describe('work left on days that have passed', () => {
  it('is there today, though nobody saved anything', async () => {
    replacePlugins([STUDY_PLAN]);
    const plans = new Plans();
    const item = { kind: 'read', title: 'Verbs', minutes: 30, date: '2026-01-05' };
    const spanish = plans.add('Spanish', [item]);
    plans.data[spanish.id] = JSON.stringify(PlanSchema.parse({ items: [{ id: 'i1', ...item }] }));
    const Days = () => <p>{next.useDays()?.map(({ entries }) => entries[0]?.day)}</p>;
    const t = await showPlans(plans, <Days />);
    await vi.waitFor(() => expect(t.host.textContent).toBe(dayOf(new Date())));
    expect(t.updates).toEqual([]);
  });
});

describe('the days they keep free', () => {
  it('are there with today, change by themselves, and stay when they have passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 9) });
    try {
      replacePlugins([STUDY_PLAN]);
      const server = new Plans();
      const plan = server.add('Algebra', [{ kind: 'read', title: 'One', minutes: 60 }]);
      const Now = () => <p>{JSON.stringify(next.useNow())}</p>;
      const t = await showPlans(server, <Now />);
      await settle(() => void next.keepDayFree('2026-12-21', true));
      await settle(() => void next.keepDayFree('2026-12-24', true));
      await vi.waitFor(() =>
        expect(JSON.parse(t.host.textContent)).toEqual({
          today: '2026-12-21',
          freeDays: ['2026-12-21', '2026-12-24'],
        }),
      );
      expect(t.days(plan)).toEqual({ One: '2026-12-22' });

      vi.setSystemTime(new Date(2026, 11, 22, 0, 1));
      await settle(() => document.dispatchEvent(new Event('visibilitychange')));
      expect(JSON.parse(t.host.textContent)).toEqual({
        today: '2026-12-22',
        freeDays: ['2026-12-21', '2026-12-24'],
      });
      await expect(next.keepDayFree('2026-12-21', true)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a menu', () => {
  it('has the hint of a better choice stand out', async () => {
    const items = [
      { label: 'Friday', hint: 'Fits', recommended: true, onSelect: () => undefined },
      { label: 'Saturday', hint: '15 min over', onSelect: () => undefined },
    ];
    const t = await show(
      [],
      <api.Menu trigger={<button type="button">Move</button>} items={items} />,
    );
    await t.press('Move');
    const hint = (words: string) =>
      [...document.querySelectorAll('[role="menuitem"] span')].find(
        (s) => s.textContent === words,
      )!;
    expect(hint('Fits').className).not.toContain('text-stone-500');
    expect(hint('15 min over').className).toContain('text-stone-500');
  });
});

describe('a change that leaves everything as it was', () => {
  const plugin = () => allPlugins().find(({ id }) => id === DECK.pluginId)!;

  it.each([
    ['closed', null],
    ['open', <ItemStage key="deck" itemId={deckItem().id} onClose={() => undefined} />],
  ])('is not saved in an item that is %s', async (_, page) => {
    const { id } = deckItem();
    await show([deckItem()], page, { [id]: '{"cards":["ser"]}' });
    const save = vi.fn();
    const changed = await changeItem(
      theApp().queryClient,
      plugin(),
      { kind: DECK.kind, itemId: id },
      (deck) => deck!,
      { who: 'tutor', projectId: 'p', save },
    );
    expect(changed).toMatchObject({ item: { id }, after: { cards: ['ser'] } });
    expect(save).not.toHaveBeenCalled();
  });

  it('is not saved in the plugin’s own data either', async () => {
    const saveOwnData = vi.fn();
    const own = { item: { ...deckItem(), projectId: null }, data: '{"days":[1]}' };
    await show([], null, {}, { getOwnData: async () => own, saveOwnData });
    await changeOwnDataOfLearner(theApp().queryClient, plugin(), (data) => data!);
    expect(saveOwnData).not.toHaveBeenCalled();
  });
});

describe('what the learner did on ideas', () => {
  const record = (name: string, title: string) => ({
    name,
    answers: [{ isRight: false, answeredAt: new Date(2026, 11, 24, 23).toISOString() }],
    mistakes: [{ artifactId: 'art_1', title: 'Cosets', said: null }],
    chats: [{ id: 'thr_1', title, scope: 'project' as const, resourceId: null, pageNum: null }],
  });

  it('is in the order of the names, whatever is among them, and is asked for again', async () => {
    let title = 'New chat';
    const asked: (readonly string[])[] = [];
    const getTopicRecords = async (_project: string, names: readonly string[]) => {
      asked.push(names);
      return names.map((name) => (name === 'Cosets' ? record('Cosets', title) : null));
    };
    let now: ReturnType<typeof next.useTopics> = [];
    const names = ['Kernels', '', 'x'.repeat(500), 'Cosets'];
    const Topics = () => {
      now = next.useTopics('p', names);
      return null;
    };
    await show([], <Topics />, {}, { getTopicRecords });
    await vi.waitFor(() => expect(now).toHaveLength(4));
    expect(asked[0]).toEqual(['Kernels', 'Cosets']);
    expect(now.slice(0, 3)).toEqual([null, null, null]);
    expect(now[3]).toEqual({
      name: 'Cosets',
      answers: [{ isRight: false, day: '2026-12-24' }],
      mistakes: [{ id: 'art_1', title: 'Cosets', said: null }],
      chats: [{ id: 'thr_1', title: 'New chat' }],
    });
    // Whatever changes the topics of the project asks for these again.
    title = 'Why cosets';
    await settle(
      () => void theApp().queryClient.invalidateQueries({ queryKey: queryKeys.topics('p') }),
    );
    await vi.waitFor(() => expect(now[3]!.chats[0]!.title).toBe('Why cosets'));
  });
});

describe('what takes a click of theirs', () => {
  const made = { thread: { id: 'thr_1', projectId: 'p' }, turnId: 'turn_1' };

  it('starts a chat with the aid that is named, and says when there is none of that name', async () => {
    const sendMessage = vi.fn(async (_message: { content: string; skillId?: string }) => made);
    const createThread = vi.fn(async () => made.thread);
    const aids = { make: { id: 'Deck' } };
    const putBack = replacePlugins([{ ...flashcards, aids }]);
    const message = `Go over ${next.mentionOf({ id: 'pi_1', title: 'Verbs [1]' })} with me`;
    const { StartChat } = next;
    const t = await show(
      [],
      <>
        <StartChat projectId="p" message={message} aid="make" icon="chat">
          Go over it
        </StartChat>
        <StartChat projectId="p" message="Quiz me on this" aid="practice-drill">
          Practice
        </StartChat>
      </>,
      {},
      { createThread, sendMessage } as unknown as Partial<FairuzRpcClient>,
    );
    expect(sendMessage).not.toHaveBeenCalled();
    await t.press('Go over it');
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(1));
    expect(sendMessage.mock.lastCall![0]).toMatchObject({
      content: 'Go over [Verbs [1]](fairuz-ref:plugin_item/pi_1) with me',
      skillId: 'flashcards/make',
    });
    // A double click is one wish. The clock stands still, or a slow computer would make two of it.
    const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now());
    await settle(() => {
      t.button('Practice')!.click();
      t.button('Practice')!.click();
    });
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2));
    await t.press('Practice');
    clock.mockRestore();
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage.mock.lastCall![0]).toMatchObject({ skillId: 'practice-drill' });

    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await t.render(
      <Contained instead={() => 'It stopped.'}>
        <StartChat projectId="p" message="Hello" aid="mke">
          Hello
        </StartChat>
      </Contained>,
    );
    expect(t.host.textContent).toBe('It stopped.');
    expect(said.mock.calls.flat().map(String).join()).toContain(
      'There is no aid “mke”. There are: make, practice-drill',
    );
    said.mockRestore();
    putBack();
  });

  it.each([
    ['the page of a plugin', { pathname: '/plugin/flashcards', search: { projectId: 'p' } }, 'p'],
    ['Projects Home', { pathname: '/', search: {} }, 'p'],
    ['another project', { pathname: '/', search: { projectId: 'other' } }, 'p'],
  ])('takes them to the chat from %s', async (_, location, projectId) => {
    const { StartChat } = next;
    const t = await show(
      [],
      <StartChat projectId={projectId} message="Go over it">
        Start
      </StartChat>,
      {},
      {
        createThread: async () => made.thread,
        sendMessage: async () => made,
      } as unknown as Partial<FairuzRpcClient>,
    );
    Object.assign(theApp().router.state, { location });
    await t.press('Start');
    await vi.waitFor(() => expect(t.went).toHaveLength(1));
    const { to, search } = t.went[0] as { to: string; search: (before: object) => object };
    expect(to).toBe('/chat');
    expect(search(location.search)).toMatchObject({ projectId, threadId: 'thr_1' });
    // A list of chats that was never loaded is still asked for: with this one alone in it, the tabs
    // of all others there would close.
    expect(t.cache.getQueryData(queryKeys.threads(projectId))).toBeUndefined();
  });

  it.each([
    [
      'https://ar.wikipedia.org/wiki/زمرة',
      'https://ar.wikipedia.org/wiki/%D8%B2%D9%85%D8%B1%D8%A9',
    ],
    ['HTTP://Example.org', 'https://example.org/'],
  ])('asks for %s as it goes out, and over https', async (address, asked) => {
    const { AddFile } = next;
    const importWebPage = vi.fn(async (_page: object) => ({ id: 'res_9' }));
    const t = await show([], <AddFile address={address} onAdded={() => undefined} />, {}, {
      importWebPage,
    } as unknown as Partial<FairuzRpcClient>);
    expect(t.button('Add to project')!.title).toBe(asked);
    await t.press('Add to project');
    expect(importWebPage.mock.lastCall![0]).toMatchObject({ address: asked });
  });

  it('leaves the file added when the plugin fails to take it', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { AddFile } = next;
    const fails = () => {
      throw new Error('No room for it.');
    };
    const t = await show([], <AddFile address="example.org" onAdded={fails} />, {}, {
      importWebPage: async () => ({ id: 'res_9' }),
    } as unknown as Partial<FairuzRpcClient>);
    await t.press('Add to project');
    await vi.waitFor(() => expect(said).toHaveBeenCalled());
    expect(t.host.querySelector('[role="alert"]')).toBeNull();
    said.mockRestore();
  });

  it('adds it once also when its view comes back meanwhile, whatever the plugin does then', async () => {
    const { AddFile } = next;
    const { promise, resolve } = Promise.withResolvers<unknown>();
    const importWebPage = vi.fn(() => promise);
    const onAdded = vi.fn();
    const button = (
      <>
        <AddFile address="https://example.org/slow.pdf" onAdded={onAdded} />
        <AddFile address="https://example.org/slow.pdf" onAdded={() => undefined} />
      </>
    );
    const t = await show([], button, {}, {
      importWebPage,
    } as unknown as Partial<FairuzRpcClient>);
    await t.press('Add to project');
    await t.render(null);
    await t.render(button);
    // Also the one beside it for the same book.
    expect(t.button('Add to project')).toBeUndefined();
    await t.press('Adding…');
    expect(importWebPage).toHaveBeenCalledTimes(1);
    await settle(() => resolve({ id: 'res_9' }));
    expect(onAdded).toHaveBeenCalledExactlyOnceWith('res_9');
    expect(t.button('Add to project')).toBeDefined();
    expect(t.host.querySelector('[role="alert"]')).toBeNull();
  });

  it('adds what is on the web once, and says why when that fails', async () => {
    const { AddFile } = next;
    const address = 'https://example.org/groups.pdf';
    let answer: () => Promise<unknown> = () =>
      Promise.reject(new RpcError(serverMessage('resource_not_found', {}, 'Gone')));
    const importWebPage = vi.fn((_page: object) => answer());
    const onAdded = vi.fn();
    const t = await show(
      [],
      <WorkbenchDialogsProvider value={{ openAddFiles: vi.fn() }}>
        <AddFile address={address} title="Groups" onAdded={onAdded} />
      </WorkbenchDialogsProvider>,
      {},
      { importWebPage } as unknown as Partial<FairuzRpcClient>,
    );
    expect(t.button('Add to project')!.title).toBe(address);
    await t.press('Add to project');
    expect(t.host.querySelector('[role="alert"]')!.textContent).not.toBe('');
    expect(onAdded).not.toHaveBeenCalled();

    const { promise, resolve } = Promise.withResolvers<unknown>();
    answer = () => promise;
    await t.press('Add to project');
    await t.press('Adding…');
    expect(importWebPage).toHaveBeenCalledTimes(2);
    expect(importWebPage.mock.lastCall![0]).toMatchObject({
      projectId: 'p',
      address,
      title: 'Groups',
    });
    await settle(() => resolve({ id: 'res_9' }));
    expect(onAdded).toHaveBeenCalledExactlyOnceWith('res_9');
  });

  it('opens the window that adds files for one of theirs', async () => {
    const { AddFile } = next;
    const openAddFiles = vi.fn((_files: unknown, added?: (file: Resource) => void) =>
      added?.({ id: 'res_9' } as Resource),
    );
    const onAdded = vi.fn();
    const t = await show(
      [],
      <WorkbenchDialogsProvider value={{ openAddFiles }}>
        <AddFile address="no address" onAdded={onAdded} />
      </WorkbenchDialogsProvider>,
    );
    expect(openAddFiles).not.toHaveBeenCalled();
    await t.press('Add your copy');
    expect(onAdded).toHaveBeenCalledExactlyOnceWith('res_9');
  });
});

describe('the names of pages', () => {
  it('are what is printed there, and none where there is no page', async () => {
    const files = [
      { id: 'book', projectId: 'p', title: 'Book', kind: 'pdf', pageCount: 3 },
      { id: 'web', projectId: 'p', title: 'Page', kind: 'web', pageCount: 2 },
      { id: 'lost', projectId: 'p', title: 'Lost', kind: 'pdf', pageCount: null },
    ] as unknown as Resource[];
    const seen: ReturnType<typeof next.usePageNames>[] = [];
    const Names = () => {
      seen.push(next.usePageNames('p'));
      return null;
    };
    await show(
      [],
      <Names />,
      {},
      {
        listResources: async () => files,
        getPageLabels: async (id: string) => {
          if (id === 'lost') throw new Error('It can’t be read.');
          return id === 'book' ? ['i', 'ii', '1'] : [];
        },
      },
    );
    const asked: [string, number][] = [
      ['book', 2],
      ['book', 3],
      ['book', 4],
      ['book', 0],
      ['web', 1],
      ['lost', 7],
      ['gone', 1],
    ];
    const names = ['ii', '1', null, null, '1/2', '7', null];
    await vi.waitFor(() => expect(asked.map((page) => seen.at(-1)!(...page))).toEqual(names));
    // That it is not known yet is not that there is no page.
    expect(seen[0]).toBeUndefined();
    const now = await next.getPageNames('p');
    expect(asked.map((page) => now(...page))).toEqual(names);
  });
});
