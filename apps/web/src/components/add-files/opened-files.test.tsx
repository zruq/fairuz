// @vitest-environment jsdom
import { type OpenedFile, type Project, type Resource, ResourceSchema } from '@fairuz/contracts';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { IntakeItem } from '../../lib/file-intake.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { parseWorkbenchSearch, type WorkbenchSearchInput } from '../../lib/workbench-search.ts';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { useFollowingFiles } from '../../state/following-files.ts';
import { useNewProject } from '../../state/new-project.ts';
import { followOpenedFiles, useWaitingFiles } from '../../state/opened-files.ts';
import { getProjectTabs, useWorkbenchTabs } from '../../state/workbench-tabs.ts';
import { DialogContent, DialogRoot } from '../ui/dialog.tsx';
import { OpenedFiles } from './opened-files.tsx';

/** Where the window is. */
const at = vi.hoisted(() => ({ path: '/', search: {} as Record<string, unknown> }));
vi.mock('@tanstack/react-router', () => ({
  useNavigate:
    () =>
    async ({ to, search }: { to: string; search: unknown }) => {
      at.path = to;
      at.search = typeof search === 'function' ? search(at.search) : (search as object);
    },
  useSearch: ({ select }: { select: (search: object) => unknown }) =>
    select(parseWorkbenchSearch(at.search)),
  useMatches: ({ select }: { select: (matches: object[]) => unknown }) =>
    select([{ pathname: at.path }]),
  useLocation: ({ select }: { select: (location: object) => unknown }) =>
    select({ pathname: at.path }),
}));

/** The names of files that were opened for their covers. */
const opened = vi.hoisted(() => [] as string[]);
vi.mock('../../lib/covers.ts', () => ({
  openItem: async (item: IntakeItem) => {
    const { name } = item.kind === 'images' ? { name: item.title } : (item as { file: File }).file;
    opened.push(name);
    if (opened.length > 100) throw new Error('This goes round in circles');
    const isLocked = name.startsWith('locked');
    return {
      item: isLocked ? null : item,
      covers: [],
      unreadable: isLocked ? [name] : [],
      isProtected: [],
    };
  },
}));

setUpWindow();
beforeEach(() => {
  Object.assign(at, { path: '/', search: {} });
  opened.length = 0;
  useNewProject.getState().reset();
  useWorkbenchTabs.setState({ byProject: {} });
  useFollowingFiles.setState({ following: {}, notAdded: {} });
  useWaitingFiles.setState({ waiting: [], isStarting: false });
});

const project = (id: string, name: string) =>
  ({
    id,
    name,
    purpose: '',
    activity: { lastPdf: null, lastOpenedAt: null },
  }) as unknown as Project;
/** The last opened first, as the server gives them. */
const LAW = project('law', 'Law');
const MATHS = project('maths', 'Maths');

const resource = (projectId: string, title: string, lastPage: number | null = null): Resource =>
  ResourceSchema.parse({
    id: `${projectId}/${title}`,
    projectId,
    title,
    sha256: '0',
    filePath: title,
    captureProfile: 'text_first',
    pageCount: 30,
    lastPage,
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:00:00.000Z',
  });

/** “a (1).pdf” is a copy of “a.pdf”. */
const shaOf = (name: string) =>
  Buffer.from(name.replace(/ \(\d+\)/, ''))
    .toString('hex')
    .padEnd(64, '0')
    .slice(0, 64);

let ids = 0;
/** The window, with a shell that was handed these files. */
async function open({
  files = [],
  projects = [LAW, MATHS],
  places = {},
  page,
  more = {},
}: {
  files?: (string | Partial<OpenedFile>)[];
  projects?: Project[];
  /** Where files are already, by their name. */
  places?: Record<string, Resource[]>;
  page?: React.ReactNode;
  more?: Partial<FairuzRpcClient>;
}) {
  const made = (file: string | Partial<OpenedFile>): OpenedFile => {
    const { name = 'book.pdf', ...rest } = typeof file === 'string' ? { name: file } : file;
    const type = name.endsWith('.pdf') ? 'application/pdf' : '';
    return { id: `f${++ids}`, name, type, lastModified: ids, problem: null, ...rest };
  };
  let waiting = files.map(made);
  const names = new Map(waiting.map(({ id, name }) => [id, name]));
  let onMore = () => {};
  const added: { projectId: string; title?: string; fileId?: string }[] = [];
  const read: string[] = [];
  const looked: string[] = [];
  const shell = {
    list: async () => waiting,
    onMore: (listener: () => void) => {
      onMore = listener;
      return () => {};
    },
    read: async (id: string) => {
      read.push(names.get(id)!);
      return new Blob(['%PDF']);
    },
    give: async (id: string) => `file_${names.get(id)}`,
    settle: async (settled: string[]) => {
      waiting = waiting.filter(({ id }) => !settled.includes(id));
    },
  };
  vi.stubGlobal('fairuz', { openedFiles: shell });
  followOpenedFiles(shell);
  const t = await show(
    [],
    <>
      {page}
      <OpenedFiles />
    </>,
    {},
    {
      listProjects: async () => projects,
      resourcesSameAs: async (fileId) => {
        const name = fileId.replace('file_', '');
        looked.push(name);
        return { sha256: shaOf(name), resources: places[name] ?? [] };
      },
      listResources: async (projectId) => [resource(projectId, 'Before')],
      importResource: async (input) => {
        added.push(input);
        return resource(input.projectId, input.title!);
      },
      ...more,
    },
  );
  const calm = async () => {
    for (let i = 0; i < 12; i++) await settle();
  };
  await calm();
  return {
    ...t,
    added,
    read,
    looked,
    calm,
    waiting: () => waiting.map(({ name }) => name),
    dialog: () => [...document.querySelectorAll('[role=dialog]')].at(-1)?.textContent ?? null,
    rows: () => [...document.querySelectorAll('.projects-open')].map((row) => row.textContent),
    said: () =>
      [...document.querySelectorAll('[role=status]')].map((one) => one.textContent).join(),
    tabs: (projectId: string) =>
      getProjectTabs(projectId)?.groups.flatMap(({ tabs }) => tabs.map(({ id }) => id)) ?? [],
    press: async (name: string) => {
      const buttons = [...document.querySelectorAll('button')];
      const button = buttons.findLast((one) => one.textContent === name);
      await settle(() => button!.click());
      await calm();
    },
    more: async (...later: (string | Partial<OpenedFile>)[]) => {
      const fresh = later.map(made);
      for (const { id, name } of fresh) names.set(id, name);
      waiting = [...waiting, ...fresh];
      await settle(onMore);
      await calm();
    },
  };
}
const search = () => at.search as WorkbenchSearchInput;

it('asks about a file once, however long it waits', async () => {
  const t = await open({ files: ['book.pdf'] });
  expect(t.dialog()).toContain('Which project is “book” for?');
  await t.calm();
  // Going through it again and again took all the memory there was.
  expect(t.looked).toEqual(['book.pdf']);
});

it('asks by the name of a file, and only reads one that has a title of its own', async () => {
  const t = await open({ files: ['book.pdf', 'notes.md', 'novel.epub'] });
  expect(t.dialog()).toContain('these 3 files');
  expect([t.read, opened]).toEqual([['novel.epub'], ['novel.epub']]);
  await t.press('Law');
  // The server copies them from their place.
  expect(t.added.map(({ fileId }) => fileId)).toEqual([
    'file_novel.epub',
    'file_notes.md',
    'file_book.pdf',
  ]);
  expect(t.read).toEqual(['novel.epub']);
});

it('sends what is in a file when the server cannot be told where it is', async () => {
  const uploads: string[] = [];
  const t = await open({
    files: ['book.pdf'],
    more: {
      uploadFile: async (file) => {
        uploads.push(await (file as File).text());
        return 'up_1';
      },
    },
  });
  window.fairuz!.openedFiles!.give = async () => null;
  await t.press('Law');
  expect(uploads).toEqual(['%PDF']);
  expect(t.added).toMatchObject([{ uploadId: 'up_1', fileName: 'book.pdf' }]);
});

it('opens one that is in a project there, where reading stopped, without a word', async () => {
  at.search = { projectId: 'law', resourceId: 'law/Before', threadId: 'chat' };
  const t = await open({
    files: ['sets.pdf'],
    places: { 'sets.pdf': [resource('maths', 'Sets', 12)] },
  });
  expect(t.dialog()).toBeNull();
  expect(at.search).toEqual({ projectId: 'maths', resourceId: 'maths/Sets', page: 12 });
  expect(t.tabs('maths')).toEqual(['maths/Sets']);
  // It is only looked up: nothing of it is read into the window, and nothing added.
  expect([t.read, t.added, t.waiting()]).toEqual([[], [], []]);
});

describe('files that Fairuz was started with', () => {
  /** Whether the page showed nothing meanwhile, and whether it still does. */
  const start = async (options: Parameters<typeof open>[0]) => {
    const seen: boolean[] = [];
    const stop = useWaitingFiles.subscribe(({ isStarting }) => seen.push(isStarting));
    const t = await open(options);
    return { ...t, seen, stop, shows: () => !useWaitingFiles.getState().isStarting };
  };

  it('has the page wait until one has opened', async () => {
    const t = await start({ files: ['a.pdf'], places: { 'a.pdf': [resource('law', 'A')] } });
    expect([t.seen[0], t.shows()]).toEqual([true, true]);
    t.stop();
  });

  it('shows the page under the question, and does not take it away for a later one', async () => {
    const t = await start({ files: ['b.pdf'] });
    expect([t.seen[0], t.shows(), t.dialog() !== null]).toEqual([true, true, true]);
    t.seen.length = 0;
    await t.more('c.pdf');
    expect(t.seen.length > 0 && !t.seen.includes(true)).toBe(true);
    t.stop();
  });

  it('does not wait without any', async () => {
    const t = await start({});
    expect(t.seen.includes(true)).toBe(false);
    t.stop();
  });
});

it('leaves the field they are writing in first, which saves what is in it', async () => {
  const left = vi.fn(() => at.search);
  const page = <input aria-label="A name" onBlur={left} />;
  const t = await open({ page, places: { 'a.pdf': [resource('law', 'A')] } });
  await settle(() => document.querySelector('input')!.focus());
  await t.more('a.pdf');
  expect(left).toHaveReturnedWith({});
  expect(search().projectId).toBe('law');
});

it('keeps the chat beside it when it is in the project that is open', async () => {
  Object.assign(at, { path: '/settings', search: { projectId: 'law', threadId: 'chat' } });
  await open({ files: ['a.pdf'], places: { 'a.pdf': [resource('law', 'A')] } });
  expect(at.path).toBe('/');
  expect(search()).toEqual({ projectId: 'law', threadId: 'chat', resourceId: 'law/A', page: 1 });
});

it('takes the project that is open, or was last, when several have it', async () => {
  const both = [resource('maths', 'Sets'), resource('law', 'Sets')];
  await open({ files: ['sets.pdf'], places: { 'sets.pdf': both } });
  expect(search().projectId).toBe('law');
});

it('takes the project that is open before the one opened last', async () => {
  at.search = { projectId: 'maths' };
  const both = [resource('law', 'Sets'), resource('maths', 'Sets')];
  await open({ files: ['sets.pdf'], places: { 'sets.pdf': both } });
  expect(search().projectId).toBe('maths');
});

it('adds one to the project they pick, as a dropped file, and opens it', async () => {
  at.search = { projectId: 'maths' };
  const t = await open({ files: ['كتاب #1.pdf'] });
  expect(t.dialog()).toContain('Which project is “كتاب #1” for?');
  expect(t.rows()).toEqual(['Maths', 'Law']);
  expect(document.activeElement?.textContent).toBe('Maths');
  await t.press('Law');
  expect(t.added).toEqual([{ projectId: 'law', title: 'كتاب #1', fileId: 'file_كتاب #1.pdf' }]);
  expect(t.dialog()).toBeNull();
  expect(search()).toEqual({ projectId: 'law', resourceId: 'law/كتاب #1', page: 1 });
  expect(t.waiting()).toEqual([]);
  // The list has what the project had before as well.
  expect(t.cache.getQueryData(['resources', 'law'])).toHaveLength(2);
});

it('adds nothing when they cancel', async () => {
  const t = await open({ files: ['book.pdf'] });
  await t.press('Cancel');
  expect([t.dialog(), t.added, t.waiting(), at.search]).toEqual([null, [], [], {}]);
});

it('starts a new project with it when they ask for one', async () => {
  const t = await open({ files: ['book.pdf'] });
  await t.press('New project');
  const steps = useNewProject.getState();
  expect(steps.open).toBe(true);
  expect(steps.files.map(({ item }) => item.title)).toEqual(['book']);
  expect([t.dialog(), t.added, t.waiting()]).toEqual([null, [], []]);
});

it('goes to the steps of a new project without a question when there is no project', async () => {
  Object.assign(at, { path: '/settings' });
  const t = await open({ files: ['book.pdf', 'other.epub'], projects: [] });
  expect(t.dialog()).toBeNull();
  expect(at.path).toBe('/');
  expect(useNewProject.getState().files.map(({ item }) => item.title)).toEqual(['book', 'other']);
});

it('takes a book into the steps once that comes again as a copy, in a start of its own', async () => {
  const t = await open({ files: ['a.pdf'], projects: [] });
  const inSteps = () => useNewProject.getState().files.map(({ item }) => item.title);
  expect(inSteps()).toEqual(['a']);
  await t.more('a (1).pdf');
  expect([inSteps(), t.dialog(), t.waiting()]).toEqual([['a'], null, []]);
  await t.more('b.pdf');
  expect(inSteps()).toEqual(['a', 'b']);
});

it('goes to the steps when they ask for files at that moment', async () => {
  useNewProject.getState().start(null);
  const t = await open({ files: ['book.pdf'] });
  expect(t.dialog()).toBeNull();
  expect(useNewProject.getState().files).toHaveLength(1);
});

describe('while a new project is set up', () => {
  const NEW = project('new', 'New');
  const taken: string[] = [];
  beforeEach(() => {
    taken.length = 0;
    useNewProject.getState().start('law');
    useNewProject.getState().setMade('new', {
      add: (item) => void taken.push(item.title),
      leaveOut: () => {},
    });
    useNewProject.getState().goTo('setup');
  });
  const isUnderWay = () => useNewProject.getState().projectId === 'new';

  it('offers that one first, and its steps go on with the file', async () => {
    const t = await open({ files: ['book.pdf'], projects: [LAW, NEW] });
    expect(t.rows()).toEqual(['New', 'Law']);
    await t.press('New');
    expect([taken, t.added, isUnderWay()]).toEqual([['book'], [], true]);
    expect(search().projectId).toBeUndefined();
  });

  it('stays in the steps for a file that they have already', async () => {
    const places = { 'book.pdf': [resource('new', 'Book')] };
    const t = await open({ files: ['book.pdf'], projects: [LAW, NEW], places });
    expect([t.dialog(), isUnderWay(), search(), t.waiting()]).toEqual([null, true, {}, []]);
  });

  it('keeps the steps while a file opens in another project', async () => {
    const places = { 'book.pdf': [resource('law', 'Book')] };
    await open({ files: ['book.pdf'], projects: [LAW, NEW], places });
    expect([search().projectId, isUnderWay()]).toEqual(['law', true]);
  });

  it('leaves it an ordinary project when the file is for yet another one', async () => {
    const t = await open({ files: ['book.pdf'], projects: [LAW, NEW] });
    await t.press('New project');
    const steps = useNewProject.getState();
    expect([steps.projectId, steps.open, taken]).toEqual([null, true, []]);
    expect(steps.files.map(({ item }) => item.title)).toEqual(['book']);
  });

  it('waits while the project is being opened', async () => {
    useNewProject.getState().setOpening(true);
    const t = await open({ files: ['book.pdf'], projects: [LAW, NEW] });
    expect([t.dialog(), t.waiting()]).toEqual([null, ['book.pdf']]);
    await settle(() => useNewProject.getState().setOpening(false));
    await t.calm();
    expect(t.dialog()).toContain('Which project');
  });
});

describe('several at once', () => {
  it('opens them all where one project has all of them', async () => {
    const places = {
      'a.pdf': [resource('law', 'A'), resource('maths', 'A', 4)],
      'b.pdf': [resource('maths', 'B')],
    };
    const t = await open({ files: ['a.pdf', 'b.pdf'], places });
    expect(t.dialog()).toBeNull();
    expect(search()).toEqual({ projectId: 'maths', resourceId: 'maths/A', page: 4 });
    expect(t.tabs('maths')).toEqual(['maths/A', 'maths/B']);
  });

  it('asks once for all, and adds only what the project does not have yet', async () => {
    const places = { 'a.pdf': [resource('law', 'A', 7)] };
    const t = await open({ files: ['a.pdf', 'b.pdf', 'c.pdf'], places });
    expect(t.dialog()).toContain('Which project are these 3 files for?');
    await t.press('Law');
    // The last one first, so that they are listed in their order.
    expect(t.added.map(({ title }) => title)).toEqual(['c', 'b']);
    expect(search()).toMatchObject({ projectId: 'law', resourceId: 'law/A', page: 7 });
    expect(t.tabs('law')).toEqual(['law/A', 'law/b', 'law/c']);
  });

  it('takes in those that come while the question is there', async () => {
    const t = await open({ files: ['a.epub'] });
    for (let i = 0; i < 20; i++) await t.more(`${i}.epub`);
    expect(t.dialog()).toContain('these 21 files');
    expect([opened.length, t.looked.length, t.read.length]).toEqual([21, 21, 21]);
  });

  it('takes a book once that was opened with a copy of it', async () => {
    const t = await open({ files: ['a.pdf', 'a (1).pdf', 'b.pdf', 'a (2).pdf'] });
    expect(t.dialog()).toContain('these 2 files');
    await t.press('Law');
    expect(t.added.map(({ title }) => title)).toEqual(['b', 'a']);
    expect([t.tabs('law'), t.waiting()]).toEqual([['law/a', 'law/b'], []]);
  });

  it('opens a book once where it is already, however many copies are opened', async () => {
    const both = [resource('law', 'A', 3)];
    const t = await open({
      files: ['a.pdf', 'a (1).pdf'],
      places: { 'a.pdf': both, 'a (1).pdf': both },
    });
    expect([t.dialog(), t.tabs('law'), t.waiting()]).toEqual([null, ['law/A'], []]);
  });

  it('reads one after the other, since together they can be more than fits', async () => {
    let now = 0;
    let most = 0;
    await open({
      files: Array.from({ length: 12 }, (_, i) => `${i}.pdf`),
      more: {
        resourcesSameAs: async () => {
          most = Math.max(most, ++now);
          await new Promise((done) => setTimeout(done, 1));
          now -= 1;
          return { sha256: shaOf(String(++ids)), resources: [] };
        },
      },
    });
    expect(most).toBe(1);
  });
});

describe('what cannot be opened', () => {
  it('says why, and asks nothing', async () => {
    const t = await open({
      files: [
        { name: 'Books', problem: 'folder' },
        { name: 'gone.pdf', problem: 'unreadable' },
        'program.xyz',
        'locked.epub',
        { name: 'broken.pdf', type: '' },
      ],
    });
    expect(t.dialog()).toContain('These can’t be opened');
    expect(t.dialog()).toMatch(/not folders: .?Books/);
    expect(t.dialog()).toMatch(/can’t be opened yet: .?program\.xyz/);
    expect(t.dialog()).toMatch(/Couldn’t open .*gone\.pdf.*broken\.pdf.*locked\.epub/);
    // What it is not is seen without reading it.
    expect(t.read).toEqual(['locked.epub']);
    await t.press('Close');
    expect([t.dialog(), t.waiting()]).toEqual([null, []]);
  });

  it('says it beside the question about the others', async () => {
    const t = await open({ files: ['book.pdf', 'program.xyz'] });
    expect(t.dialog()).toContain('Which project is “book” for?');
    expect(t.dialog()).toContain('program.xyz');
    await t.press('Law');
    expect([t.dialog(), t.waiting()]).toEqual([null, []]);
  });

  it('says it after the others have opened', async () => {
    const places = { 'a.pdf': [resource('law', 'A')] };
    const t = await open({ files: ['a.pdf', { name: 'Books', problem: 'folder' }], places });
    expect(search().projectId).toBe('law');
    expect(t.dialog()).toContain('This can’t be opened');
  });

  it('takes a PDF for one whatever its name ends in', async () => {
    const t = await open({ files: [{ name: 'thesis', type: 'application/pdf' }] });
    expect(t.dialog()).toContain('Which project is “thesis” for?');
  });

  it('has the Add files window say why one did not make it into the project', async () => {
    const error = new RpcError({ code: 'file_locked', params: {}, message: 'Locked' } as never);
    const t = await open({
      files: ['a.pdf', 'b.pdf'],
      more: {
        importResource: async ({ projectId, title }) => {
          if (title === 'a') throw error;
          return resource(projectId, title!);
        },
      },
    });
    await t.press('Law');
    expect(search()).toMatchObject({ projectId: 'law', resourceId: 'law/b' });
    const [left] = useFollowingFiles.getState().notAdded['law']!.items;
    expect([left!.title, left!.error]).toEqual(['a', error.message]);
  });

  it('leaves Word files to that window while LibreOffice is not there', async () => {
    const t = await open({
      files: ['essay.docx'],
      more: { officeState: async () => ({ phase: 'missing', downloadMb: 1 }) as never },
    });
    await t.press('Law');
    expect([t.added, search()]).toEqual([[], { projectId: 'law' }]);
    const [left] = useFollowingFiles.getState().notAdded['law']!.items;
    expect([left!.title, left!.error]).toEqual(['essay', null]);
  });

  it('keeps the question, and says so, when nothing could be tried', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const t = await open({
      files: ['book.pdf'],
      more: { listResources: () => Promise.reject(new Error('No connection.')) },
    });
    await t.press('Law');
    expect(t.dialog()).toContain('No connection.');
    expect(t.waiting()).toEqual(['book.pdf']);
    error.mockRestore();
  });
});

it('waits for another window to be closed, and says that it does', async () => {
  function Other({ open }: { open: boolean }) {
    return (
      <DialogRoot open={open}>
        <DialogContent title="Something else">…</DialogContent>
      </DialogRoot>
    );
  }
  const places = { 'sets.pdf': [resource('maths', 'Sets')] };
  let close = () => {};
  function Page() {
    const [isOpen, setOpen] = useState(true);
    close = () => setOpen(false);
    return <Other open={isOpen} />;
  }
  const t = await open({ files: ['sets.pdf'], places, page: <Page /> });
  expect(t.said()).toContain('“sets.pdf” opens once this window is closed.');
  expect([t.waiting(), at.search]).toEqual([['sets.pdf'], {}]);
  await settle(close);
  await t.calm();
  expect(search().projectId).toBe('maths');
  expect(t.said()).not.toContain('sets.pdf');
});
