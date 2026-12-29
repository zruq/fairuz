// @vitest-environment jsdom
import type {
  Crop,
  MarginNoteOnPage,
  PluginItem,
  Resource,
  ThreadDetailResult,
} from '@fairuz/contracts';
import type { NoteViewProps } from 'fairuz/next';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { TutorNoteCard } from '../components/guided/tutor-note-card.tsx';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { DEFAULT_APP_SETTINGS } from '../state/provider-selection.ts';
import { queryKeys } from '../state/query-keys.ts';
import { useReaderFocus } from '../state/reader-focus.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { emptyProjectTabs, openTab, useWorkbenchTabs } from '../state/workbench-tabs.ts';
import { mismatchOf } from './added/join.tsx';
import { fairuzFor } from './api/fairuz.ts';
import { fairuzNextFor } from './api/next.ts';
import { contentOf } from './items/item-content.ts';
import { ItemStage } from './items/item-stage.tsx';
import { passageAt } from './items/place-on-page.ts';
import type { ItemKind, Plugin } from './plugin.ts';
import { flashcards } from './testing/deck.tsx';
import { replacePlugins } from './plugins.ts';
import { deckItem, setUpWindow, settle, show } from './testing/window.tsx';

/** The notes that items of plugins have in the margins of files, in the window. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({
    navigate: () => Promise.resolve(),
    state: { location: { pathname: '/', search: { projectId: 'p' } } },
  }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

/** Subjects that a chapter needs, and which of them they know. */
interface Needs {
  missing: string[];
  hint?: string;
}

function Reminder({ item, data, note, tutor, close }: NoteViewProps<Needs>) {
  if (note.id === 'hint') return <p>{note.text}</p>;
  const learn = (subject: string) =>
    fairuzFor('flashcards').changeItem<Needs>({ kind: 'deck', itemId: item.id }, (now) => ({
      ...now!,
      missing: now!.missing.filter((one) => one !== subject),
    }));
  return (
    <div>
      {data.missing.map((subject) => (
        <button key={subject} type="button" onClick={() => void learn(subject)}>
          {`I know ${subject}`}
        </button>
      ))}
      <button type="button" onClick={() => tutor.start('Go over it with me')}>
        Go over it
      </button>
      <button type="button" onClick={close}>
        Close it
      </button>
    </div>
  );
}

const deck = flashcards.items!.deck!;
const kindWith = (next: ItemKind['next']): ItemKind => ({ ...deck, next });
const marginNotes = ({ missing, hint }: Needs) => [
  ...(missing.length > 0
    ? [{ id: 'chapter', fileId: 'book', page: 3, place: 'Fortune', text: missing.join(', ') }]
    : []),
  ...(hint ? [{ id: 'hint', fileId: 'book', page: 3, place: 'Fortune', text: hint }] : []),
];
const pluginWith = (kind: ItemKind): Plugin => ({ ...flashcards, items: { deck: kind } });
// As the code of a plugin comes in, whose data only it knows.
const drawing = pluginWith(kindWith({ marginNotes, NoteView: Reminder } as never));
setUpWindow([drawing]);

const FIRST = 'pi_00000000000a';
const SECOND = 'pi_00000000000b';
const list = (id = FIRST, more: Partial<PluginItem> = {}) =>
  deckItem({ id, title: 'Politics', ...more });

const onPage = (itemId = FIRST, noteId = 'chapter', more: Partial<MarginNoteOnPage> = {}) => ({
  itemId,
  noteId,
  cropId: 'of-flashcards_1',
  goesWithItem: true,
  ...more,
});

function Card({ said = '', text = 'Law, War' }: { said?: string; text?: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const bbox = { x: 0.1, y: 0.1, width: 0.2, height: 0.02 };
  const crop = {
    id: 'of-flashcards_1',
    projectId: 'p',
    marginNote: { text, said, pluginId: 'flashcards' },
  } as Crop;
  return (
    <div ref={viewport}>
      <TutorNoteCard
        crop={crop}
        bbox={bbox}
        lastLine={bbox}
        viewport={viewport}
        busy={false}
        onToChat={() => undefined}
        onRemove={() => undefined}
        onClose={closed}
      />
    </div>
  );
}
const closed = vi.fn();

const open = (
  saved: Record<string, Needs>,
  {
    notes = [onPage()],
    items = Object.keys(saved).map((id) => list(id)),
    page = <Card />,
    ...more
  }: {
    notes?: MarginNoteOnPage[];
    items?: PluginItem[];
    page?: React.ReactNode;
  } & Partial<FairuzRpcClient> = {},
) =>
  show(
    items,
    page,
    Object.fromEntries(Object.entries(saved).map(([id, data]) => [id, JSON.stringify(data)])),
    { listMarginNotes: async () => notes, listArtifacts: async () => [], ...more },
  );
const card = (host: HTMLElement) => host.querySelector('[role="group"]');

describe('what is saved of the notes of an item', () => {
  const saved = (given: unknown) =>
    contentOf(kindWith({ marginNotes: () => given as never }), { missing: [] }).notes;

  it('is where they are and what they say, with a place as it is looked for', () => {
    const area = { x: 0, y: 0.5, width: 0.5, height: 0.1 };
    const note = { fileId: 'book', page: 2 };
    expect(
      saved([
        { ...note, id: 'a', place: 'counted from … it is given', text: ' **One** ' },
        { ...note, id: 'b', place: area, text: 'Two' },
        { ...note, id: 'c', place: { picture: 3 } },
        { ...note, id: 'd', place: '', text: '' },
      ]),
    ).toEqual(
      [
        ['a', { firstWords: 'counted from', lastWords: 'it is given' }, '**One**'],
        ['b', { bbox: area }, 'Two'],
        ['c', { picture: 3 }, null],
        ['d', null, null],
      ].map(([id, at, text]) => ({ id, resourceId: 'book', pageNum: 2, at, text })),
    );
    expect(saved([])).toBeUndefined();
    // Made of a passage, with a space at its end.
    const id = `${'x'.repeat(998)} `;
    expect(saved([{ ...note, id }])).toMatchObject([{ id }]);
  });

  it('is exactly where they selected it, as long as the passage itself is asked about', () => {
    const { placeOf } = fairuzNextFor('flashcards');
    const spot = {
      in: 'page' as const,
      bbox: { x: 0, y: 0.5, width: 0.1, height: 0.02 },
      boxes: [],
    };
    const file = { id: 'book', title: 'Prince' };
    const passage = passageAt(
      { text: 'state', sentences: 'A state.', projectId: 'p', file, page: 2, pageName: '2' },
      spot,
    );
    // As it is saved, which is what comes back.
    const place = JSON.parse(JSON.stringify(placeOf(passage))) as ReturnType<typeof placeOf>;
    expect(saved([{ id: 'a', fileId: 'book', page: 2, place, text: 'One' }])).toMatchObject([
      { at: { spot, words: 'state' } },
    ]);
    expect(placeOf({ ...passage })).toBe('state');
  });

  it('leaves out what is none, says so, and takes nothing else along', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const note = { id: 'a', fileId: 'book', page: 2, text: 'One' };
    const wrong: [unknown, RegExp][] = [
      [{ ...note, id: undefined }, /no `id`/],
      [{ ...note, id: 'x'.repeat(1001) }, /up to 1000 characters/],
      [{ ...note, id: 'b', page: 0 }, /no `page`/],
      [{ ...note, id: 'b', fileId: undefined }, /no `fileId`/],
      [{ ...note, id: 'b', place: '… …' }, /no `place`/],
      [note, /the same `id`/],
      [null, /an object, and not null/],
      [undefined, /an object, and not undefined/],
    ];
    for (const [one, problem] of wrong) {
      said.mockClear();
      expect(saved([note, one])).toMatchObject([{ id: 'a' }]);
      expect(String(said.mock.calls[0]?.[1])).toMatch(problem);
    }
    const many = Array.from({ length: 502 }, (_, i) => ({ ...note, id: `${i}` }));
    expect(saved(many)).toHaveLength(500);
    const throws = kindWith({
      marginNotes: () => {
        throw new Error('No.');
      },
    });
    expect(contentOf(throws, { missing: [] })).toMatchObject({ data: '{"missing":[]}' });
    said.mockRestore();
  });
});

describe('the card of a note that a plugin draws', () => {
  it('works while the item is closed, and goes once the item has the note no more', async () => {
    const t = await open({ [FIRST]: { missing: ['Law', 'War'] } });
    expect(t.host.textContent).not.toContain('Law, War');
    t.button('I know Law')!.focus();
    await t.press('I know Law');
    expect(t.data.get(FIRST)).toBe('{"missing":["War"]}');
    const [saved] = t.updates.filter(({ data }) => data);
    expect(saved?.notes).toMatchObject([{ id: 'chapter', text: 'War' }]);
    // The button that was pressed is gone, and the keyboard goes on from the card.
    expect(document.activeElement).toBe(card(t.host));
    await t.press('I know War');
    expect(card(t.host)).toBeNull();
  });

  it('has the learner’s words under it, and keeps them once there is nothing else', async () => {
    const t = await open({ [FIRST]: { missing: ['Law'] } }, { page: <Card said="Alexander!" /> });
    expect(t.host.textContent).toMatch(/Go over it.*You said.*Alexander!/s);
    await t.press('I know Law');
    expect(t.host.textContent).toMatch(/Law, War.*You said.*Alexander!/s);
  });

  it('says what two items say once, and what differs one under the other', async () => {
    const two = [onPage(FIRST), onPage(SECOND), onPage(SECOND, 'hint')];
    const t = await open(
      { [FIRST]: { missing: ['Law'] }, [SECOND]: { missing: ['Law'], hint: 'Read on.' } },
      { notes: two },
    );
    const count = () =>
      [...t.host.querySelectorAll('button')].filter((b) => /I know/.test(b.textContent)).length;
    expect(count()).toBe(1);
    expect(t.host.textContent).toContain('Read on.');
    // Then the other one is there, as before.
    await t.press('I know Law');
    expect(count()).toBe(1);
    await t.press('I know Law');
    expect(count()).toBe(0);
    expect(t.host.textContent).toContain('Read on.');
  });

  it('closes itself, and what it starts goes with what the note says', async () => {
    const sent: Parameters<FairuzRpcClient['sendMessage']>[0][] = [];
    const t = await open(
      { [FIRST]: { missing: ['Law'] } },
      {
        getThread: async () =>
          ({
            thread: { id: 'chat', projectId: 'p' },
            messages: [],
            captures: [],
            queuedCaptureIds: [],
          }) as unknown as ThreadDetailResult,
        sendMessage: async (input) => {
          sent.push(input);
          return new Promise(() => undefined);
        },
      },
    );
    workbenchStore.setState({ lastActiveThreadId: 'chat' });
    await t.press('Close it');
    expect(closed).toHaveBeenCalledTimes(1);
    await t.press('Go over it');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      content: 'Go over it with me',
      reports: [{ pluginId: 'flashcards', itemId: FIRST, about: 'screen', text: 'Law' }],
    });
  });

  it('has its words alone where the plugin can’t draw it', async () => {
    const newer = [list(FIRST, { dataVersion: 9 })];
    const t = await open({ [FIRST]: { missing: ['Law'] } }, { items: newer });
    expect(card(t.host)?.textContent).toContain('Law, War');
    await settle(() =>
      t.cache.setQueryData(queryKeys.settings, {
        ...DEFAULT_APP_SETTINGS,
        plugins: { flashcards: false },
      }),
    );
    expect(card(t.host)?.textContent).toContain('Law, War');
  });
});

describe('the card of a note that its plugin gives no more, or in no order', () => {
  // As with an update of the plugin: what is saved of the notes is older than its code.
  const codes: [string, (data: Needs) => unknown, RegExp][] = [
    ['null for what has no note', (d) => [null, ...marginNotes(d), undefined, 7], /I know Law/],
    ['a set', (d) => new Set(marginNotes(d)), /I know Law/],
    [
      'another id',
      (d) => marginNotes(d).map((one) => ({ ...one, id: 'new' })),
      /Law, War.*Remove/s,
    ],
    ['nothing', () => undefined, /Law, War.*Remove/s],
    [
      'an error',
      () => {
        throw new Error('No.');
      },
      /Law, War.*Remove/s,
    ],
  ];
  it.each(codes)('is there with %s', async (_what, notesOf, says) => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const code = kindWith({ marginNotes: notesOf, NoteView: Reminder } as never);
    const putBack = replacePlugins([pluginWith(code)]);
    try {
      const t = await open({ [FIRST]: { missing: ['Law'] } });
      expect(card(t.host)?.textContent).toMatch(says);
    } finally {
      putBack();
      said.mockRestore();
    }
  });
});

describe('a plugin that asks for its notes', () => {
  const api = fairuzNextFor('flashcards');
  const BOOK = { id: 'book', projectId: 'p', title: 'Prince', kind: 'pdf' } as Resource;
  const files = {
    listProjects: async () => [{ id: 'p' }] as never,
    listResources: async () => [BOOK],
  };

  it('hears which are on their pages', async () => {
    const seen: unknown[] = [];
    const Seen = () => {
      seen.push(api.useNotesOnPages({ id: FIRST, projectId: 'p' }));
      return null;
    };
    await open({}, { page: <Seen />, notes: [onPage(), onPage(SECOND, 'hint')] });
    expect(seen[0]).toBeUndefined();
    expect(seen.at(-1)).toEqual(new Set(['chapter']));
  });

  it.each([
    [[onPage()], 'of-flashcards_1'],
    [[], null],
  ])('opens one beside the item, with its card while it is on the page', async (notes, cropId) => {
    const t = await open({ [FIRST]: { missing: ['Law'] } }, { page: null, notes, ...files });
    const tab = { kind: 'plugin_item', id: FIRST } as const;
    useReaderFocus.getState().clear();
    useWorkbenchTabs
      .getState()
      .update('p', () => openTab(emptyProjectTabs(), tab, { preview: false }));
    await settle(() => api.openNote(FIRST, 'chapter'));
    await settle();
    const { groups } = useWorkbenchTabs.getState().byProject.p!;
    expect(groups.map(({ activeKey }) => activeKey)).toEqual([`plugin_item:${FIRST}`, 'pdf:book']);
    expect(t.went).toHaveLength(1);
    const { cropId: openCrop, passages } = useReaderFocus.getState();
    expect(openCrop).toBe(cropId);
    expect(passages.book).toMatchObject({
      page: 3,
      text: { firstWords: 'Fortune', takesFirst: true },
    });
    useWorkbenchTabs.getState().forget('p');
  });

  it('is told that the file is gone', async () => {
    await open(
      { [FIRST]: { missing: ['Law'] } },
      { page: null, ...files, listResources: async () => [] },
    );
    await settle(() => api.openNote(FIRST, 'chapter'));
    await settle();
    expect(workbenchStore.getState().globalError).toBe('This file is no longer in the project.');
    workbenchStore.getState().setGlobalError(null);
  });
});

it.each([
  [[onPage(), onPage(FIRST, 'hint')], 'Its comment in the margin of a page goes too.'],
  [
    [onPage(), onPage(FIRST, 'hint', { cropId: 'other' }), onPage(SECOND)],
    'Its 2 comments in the margins go too.',
  ],
  [[onPage(FIRST, 'hint', { goesWithItem: false })], ''],
])('says before an item is deleted how many notes go with it', async (notes, says) => {
  const page = <ItemStage itemId={FIRST} onClose={() => undefined} />;
  const t = await open(
    { [FIRST]: { missing: [] } },
    { page, notes, listNotePages: async () => [], listResources: async () => [] },
  );
  const options = [...t.host.querySelectorAll('button')].find((b) => /Options/.test(b.title))!;
  await settle(() => options.click());
  const remove = [...document.querySelectorAll('[role="menuitem"]')].find((one) =>
    /Delete/.test(one.textContent),
  ) as HTMLElement;
  await settle(() => remove.click());
  await settle();
  const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]')!;
  expect(dialog.textContent).toContain(`${says ? `${says} ` : ''}This can’t be undone.`);
  if (!says) expect(dialog.textContent).not.toContain('margin');
});

it('is told what in `next` is not right', () => {
  const json = { items: { deck: {} }, tools: [], selection: {}, aids: {} } as never;
  const problem = (next: unknown) =>
    mismatchOf(json, { items: { deck: { version: 1, View: () => null, next } } });
  expect(problem({ marginNotes: () => [], NoteView: () => null })).toBeNull();
  expect(problem([])).toBeNull();
  expect(problem('x')).toContain('has to be an object');
  expect(problem({ notes: () => [] })).toContain('has “notes”');
  expect(problem({ marginNotes: [] })).toContain('`marginNotes` of The item “deck”');
  expect(problem({ marginNotes: () => [], NoteView: 'x' })).toContain('has to be a component');
  expect(problem({ NoteView: () => null })).toContain('no `marginNotes`');
});
