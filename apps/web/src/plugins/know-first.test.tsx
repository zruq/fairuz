// @vitest-environment jsdom
import type { MarginNoteOnPage, PluginItem, Project, Resource } from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { type List, ListSchema, withReading } from '../../../../plugins/know-first/list.ts';
import { marginNotesOf } from '../../../../plugins/know-first/margin-notes.ts';
import code from '../../../../plugins/know-first/plugin.tsx';
import { WorkbenchDialogsProvider } from '../components/workbench-dialogs-context.tsx';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { saveAllEditors } from '../state/autosave.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { joined } from './added/join.tsx';
import { ItemStage } from './items/item-stage.tsx';
import { deckItem, layNothingOut, setUpWindow, settle, show } from './testing/window.tsx';

const navigate = vi.hoisted(() => vi.fn(async (_to: unknown) => undefined));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useRouter: () => ({ navigate: () => Promise.resolve(), state: { location: { search: {} } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

const json = OUR_PLUGINS.find(({ id }) => id === 'know-first')!;
setUpWindow([joined({ json, icons: {} }, code)]);
afterEach(() => {
  vi.restoreAllMocks();
  navigate.mockClear();
  workbenchStore.setState({ composerReports: {}, itemsOnScreen: {} });
});

const ID = 'pi_first0000001';
const TITLE = 'What to know first: The Prince';
const item = (more: Partial<PluginItem> = {}) =>
  deckItem({ id: ID, pluginId: 'know-first', kind: 'list', title: TITLE, ...more });
const file = (id: string) =>
  ({
    id,
    projectId: 'p',
    title: 'The Prince',
    kind: 'pdf',
    pageCount: 60,
    lastPage: 1,
    sha256: id,
    toc: [],
  }) as unknown as Resource;

const BORGIA = {
  name: 'The pope’s son',
  pageNum: 26,
  firstWords: 'Cesare Borgia acquired',
  text: 'His father was the pope.',
};
const LAW = {
  name: 'Roman law',
  uses: 'What a citizen may do',
  readings: [
    { title: 'Institutes', author: 'Gaius', address: 'https://example.org/gaius.pdf' },
    { title: 'Digest', suits: 'new' },
  ],
};
const WAR = { name: 'Warfare', uses: 'How armies were paid' };
const ITALY = { name: 'Italy', told: 'Five powers, and each needed two of the others.' };
const SENT = {
  title: TITLE,
  book: { title: 'The Prince', author: 'Machiavelli' },
  parts: [
    { number: '1', title: 'Kinds of States', pageNum: 5, needs: [ITALY, LAW] },
    { number: '7', title: 'Fortune', pageNum: 26, notes: [BORGIA] },
    { number: '12', title: 'Soldiers', pageNum: 49, needs: [WAR] },
  ],
};
const LIST = ListSchema.parse({ ...SENT, resourceId: 'book' });

/** A window with a list in it, open in its tab or not. */
async function open(
  list: List | null,
  {
    isOpen = true,
    files = [file('book')],
    checkPassages = async (_file: string, marks: readonly unknown[]) =>
      marks.map((): string | null => null),
    more = {} as Partial<FairuzRpcClient>,
  } = {},
) {
  layNothingOut();
  const notes = (list ? marginNotesOf(list) : []).map(({ id }, i): MarginNoteOnPage => ({
    itemId: ID,
    noteId: id,
    cropId: `of-know-first_${i}`,
    goesWithItem: true,
  }));
  const openAddFiles = vi.fn((_files: unknown, added?: (file: Resource) => void) =>
    added?.(file('mine')),
  );
  const t = await show(list ? [item()] : [], null, list ? { [ID]: JSON.stringify(list) } : {}, {
    listProjects: async () => [{ id: 'p' }] as Project[],
    listResources: async () => files,
    getPageLabels: async () => ['', '', '', '', 'iii'],
    listMarginNotes: async () => notes,
    checkPassages: vi.fn(checkPassages),
    ...more,
  });
  if (isOpen) {
    await t.render(
      <WorkbenchDialogsProvider value={{ openAddFiles }}>
        <ItemStage itemId={ID} onClose={() => undefined} />
      </WorkbenchDialogsProvider>,
    );
    await vi.waitFor(async () => {
      await settle();
      expect(t.host.querySelector('ol')).not.toBeNull();
    });
  }
  const now = (id = ID) => ListSchema.parse(JSON.parse(t.data.get(id)!));
  return {
    ...t,
    openAddFiles,
    now,
    call: async (tool: 'save' | 'read', input: unknown) => {
      const answer = await t.toolAnswer(`know_first_${tool}`, input);
      return answer?.ok
        ? (JSON.parse(answer.text) as Record<string, unknown>)
        : { error: answer?.error ?? 'no answer' };
    },
    text: () => t.host.textContent ?? '',
    /** Until this is saved, without the pause that comes before that. */
    saved: (isIt: (list: List) => boolean) =>
      vi.waitFor(async () => {
        await settle(() => void saveAllEditors());
        expect(isIt(now())).toBe(true);
      }),
  };
}
const needsOf = ({ parts }: List) => parts.flatMap(({ needs }) => needs);

describe('writing one', () => {
  it('saves it with its file, and says what they still lack', async () => {
    const t = await open(null, { isOpen: false });
    const { itemId, note, notFound } = await t.call('save', SENT);
    expect(t.toolSaves[0]!.target).toMatchObject({ to: 'new_item', kind: 'list', title: TITLE });
    expect(note).toContain('Before they can begin they still lack Roman law.');
    expect(notFound).toBeUndefined();
    const list = t.now(itemId as string);
    // The only file there is, also once there are more.
    expect(list.resourceId).toBe('book');
    expect(list).toEqual(LIST);
    expect(t.toolSaves[0]!.content.notes).toHaveLength(3);
  });

  it('says how far they get, and what holds nobody up', async () => {
    const t = await open(null, { isOpen: false });
    const [states, fortune, soldiers] = SENT.parts;
    const far = await t.call('save', { ...SENT, parts: [{ ...fortune, begins: true }, soldiers] });
    expect(far.note).toContain('get as far as "Soldiers": before that they still lack Warfare.');
    const skipped = [states, { ...fortune, begins: true }];
    const none = await t.call('save', { ...SENT, title: 'Another', parts: skipped });
    expect(none.note).toContain('Nothing holds them up.');
  });

  it('sends back one that needs nothing, pages and files that are not there, and a name twice', async () => {
    const t = await open(LIST, { isOpen: false, files: [file('book'), file('other')] });
    const title = 'New';
    const save = (more: object) => t.call('save', { ...SENT, title, resourceId: 'book', ...more });
    const part = { title: 'Fortune', pageNum: 26 };
    expect((await save({ parts: [part] })).error).toContain('there is nothing to save');
    expect((await save({ parts: [{ ...part, pageNum: 61, needs: [WAR] }] })).error).toContain(
      'names page 61, and the file has no such page',
    );
    const late = { ...part, notes: [{ ...BORGIA, pageNum: 99 }] };
    expect((await save({ parts: [late] })).error).toContain('names page 99');
    expect((await save({ resourceId: undefined })).error).toContain('Say which file');
    expect((await save({ resourceId: 'gone' })).error).toContain('Say which file');
    expect((await save({ title: TITLE.toUpperCase() })).error).toContain(`(itemId ${ID})`);
    expect((await save({ title: '' })).error).toContain('Pass a `title`');
    expect(t.toolSaves).toEqual([]);
    // Nothing of a printed book can be on a page of a file.
    const printed = { title: 'Soldiers', needs: [WAR] };
    expect(await save({ resourceId: undefined, parts: [printed] })).toHaveProperty('itemId');
  });

  it('says which notes are not beside their passage, and why', async () => {
    const t = await open(null, {
      isOpen: false,
      checkPassages: async (_file, marks) => marks.map((_, i) => (i === 0 ? 'Not there.' : null)),
    });
    const notes = [BORGIA, { name: 'A map', pageNum: 26, text: 'Of the north.' }];
    const answer = await t.call('save', { ...SENT, parts: [{ title: 'Fortune', notes }] });
    expect(answer.notFound).toEqual([
      { what: 'the note "The pope’s son" on page 26', why: 'Not there.' },
      { what: 'the note "A map" on page 26', why: expect.stringContaining('names no place') },
    ]);
  });

  it('is saved by the time that something goes wrong with looking for its passages', async () => {
    const broken = await open(null, {
      isOpen: false,
      checkPassages: () => Promise.reject(new Error('It has changed on disk.')),
    });
    const { itemId, notFound } = await broken.call('save', SENT);
    expect(broken.now(itemId as string).parts).toHaveLength(3);
    expect(notFound).toEqual([expect.objectContaining({ why: 'It has changed on disk.' })]);
  });

  it('gives one as it can be written again, and what they did stays', async () => {
    const t = await open(LIST);
    await t.press('I know this: Roman law');
    await t.saved((list) => needsOf(list)[1]!.known);
    const { itemId, ...read } = await t.call('read', { itemId: ID });
    expect(read).toMatchObject({ title: TITLE, book: SENT.book });
    expect(read).not.toHaveProperty('remembered');
    const parts = (read as unknown as List).parts.slice(0, 2);
    const again = await t.call('save', { ...read, itemId, title: 'Another', parts });
    expect(again).toMatchObject({
      itemId: ID,
      note: expect.stringContaining('Nothing holds'),
      name: `It is still called "${TITLE}": only the learner changes that.`,
    });
    expect(t.now().parts).toHaveLength(2);
    expect(needsOf(t.now())[1]!.known).toBe(true);
    // What is open shows it, and they can take it back.
    expect(t.text()).not.toContain('Soldiers');
    await t.press('Undo Fairuz’s change');
    await vi.waitFor(() => expect(t.text()).toContain('Soldiers'));
  });

  it('keeps a book that they add while the tutor writes it again', async () => {
    const book = { title: 'Institutes' };
    const list = ListSchema.parse({
      ...SENT,
      resourceId: 'book',
      parts: [{ title: 'Kinds of States', needs: [{ ...LAW, readings: [book] }] }],
    });
    let saved: { set: (itemId: string, data: string) => unknown } | undefined;
    const t = await open(list, {
      isOpen: false,
      more: {
        listResources: async () => {
          // Added just after the tool heard which files there are.
          saved?.set(ID, JSON.stringify(withReading(list, book, 'added')));
          return [file('book')];
        },
      },
    });
    saved = t.data;
    await t.call('save', { ...list, itemId: ID });
    expect(needsOf(t.now())[0]!.readings[0]!.resourceId).toBe('added');
  });

  it('tells the tutor every limit there is', () => {
    type Schema = {
      type: string;
      enum?: string[];
      maxItems?: number;
      maxLength?: number;
      items?: Schema;
      properties?: Record<string, Schema>;
    };
    const { input } = json.tools.find(({ name }) => name === 'know_first_save')!;
    const { parts } = (input as unknown as Schema).properties!;
    const part = parts!.items!.properties!;
    const need = part.needs!.items!.properties!;
    const note = part.notes!.items!.properties!;
    const fits = (sent: object[]) =>
      ListSchema.safeParse({ book: { title: 'x' }, parts: sent }).success;
    const many = (count: number, one: object) => Array.from({ length: count }, () => one);
    const x = (count: number) => 'x'.repeat(count);
    const inNeed = (more: object) => [{ title: 'x', needs: [{ name: 'x', ...more }] }];
    const chart = need.chart!.properties!;
    const row = chart.rows!.items!.properties!;
    const line = chart.lines!.items!.properties!;
    const bars = (more: object) =>
      inNeed({
        chart: { kind: 'bars', parts: ['x'], rows: [{ label: 'x', values: [1] }], ...more },
      });
    const lines = (
      more: object,
      points: number[][] = [
        [1, 1],
        [2, 2],
      ],
    ) =>
      inNeed({ chart: { kind: 'lines', x: 'x', y: 'y', lines: [{ name: 'x', points }], ...more } });
    const at = { name: 'x', lat: 1, lon: 1 };
    const limits: [number | undefined, (count: number) => object[]][] = [
      [parts!.maxItems, (n) => many(n, { title: 'x' })],
      [part.needs!.maxItems, (n) => [{ title: 'x', needs: many(n, WAR) }]],
      [part.notes!.maxItems, (n) => [{ title: 'x', notes: many(n, BORGIA) }]],
      [need.name!.maxLength, (n) => [{ title: 'x', needs: [{ ...WAR, name: x(n) }] }]],
      [note.name!.maxLength, (n) => [{ title: 'x', notes: [{ ...BORGIA, name: x(n) }] }]],
      [note.text!.maxLength, (n) => [{ title: 'x', notes: [{ ...BORGIA, text: x(n) }] }]],
      [
        need.readings!.maxItems,
        (n) => [{ title: 'x', needs: [{ ...WAR, readings: many(n, { title: 'x' }) }] }],
      ],
      [need.places!.maxItems, (n) => inNeed({ places: many(n, at) })],
      [
        need.places!.items!.properties!.name!.maxLength,
        (n) => inNeed({ places: [{ ...at, name: x(n) }] }),
      ],
      [need.dates!.maxItems, (n) => inNeed({ dates: many(n, { when: 'x', what: 'x' }) })],
      [
        need.dates!.items!.properties!.when!.maxLength,
        (n) => inNeed({ dates: [{ when: x(n), what: 'x' }] }),
      ],
      [
        need.dates!.items!.properties!.what!.maxLength,
        (n) => inNeed({ dates: [{ when: 'x', what: x(n) }] }),
      ],
      [
        chart.parts!.maxItems,
        (n) =>
          bars({
            parts: Array.from({ length: n }, () => 'x'),
            rows: [{ label: 'x', values: Array.from({ length: n }, () => 1) }],
          }),
      ],
      [chart.parts!.items!.maxLength, (n) => bars({ parts: [x(n)] })],
      [chart.rows!.maxItems, (n) => bars({ rows: many(n, { label: 'x', values: [1] }) })],
      [row.label!.maxLength, (n) => bars({ rows: [{ label: x(n), values: [1] }] })],
      [chart.x!.maxLength, (n) => lines({ x: x(n) })],
      [chart.y!.maxLength, (n) => lines({ y: x(n) })],
      [
        chart.lines!.maxItems,
        (n) =>
          lines({
            lines: many(n, {
              name: 'x',
              points: [
                [1, 1],
                [2, 2],
              ],
            }),
          }),
      ],
      [
        line.name!.maxLength,
        (n) =>
          lines({
            lines: [
              {
                name: x(n),
                points: [
                  [1, 1],
                  [2, 2],
                ],
              },
            ],
          }),
      ],
      [
        line.points!.maxItems,
        (n) =>
          lines(
            {},
            Array.from({ length: n }, (_, i) => [i, 1]),
          ),
      ],
    ];
    for (const [i, [limit, sent]] of limits.entries()) {
      expect(limit, `${i}`).toBeGreaterThan(0);
      expect(fits(sent(limit!)), `${i}: ${limit}`).toBe(true);
      expect(fits(sent(limit! + 1)), `${i}: ${limit! + 1}`).toBe(false);
    }
  });
});

describe('the list in its tab', () => {
  it('closes the gap with what they know, and offers to remember it', async () => {
    const t = await open(LIST);
    expect(t.text()).toContain('Machiavelli');
    // Only the first lies open.
    expect(t.text()).toContain('Institutes');
    expect(t.button('Warfare')!.getAttribute('aria-expanded')).toBe('false');
    await t.press('I know this: Roman law');
    expect(t.text()).not.toContain('What a citizen may do');
    expect(t.text()).toContain('you know this: Roman law?');
    // Fairuz asks, so it runs as the app does, whatever the list is written in.
    expect(t.button('No, thanks')!.closest('[dir]')?.getAttribute('dir') ?? null).toBeNull();
    await t.saved((list) => needsOf(list)[1]!.known);
    await t.press('No, thanks');
    await t.saved((list) => list.remembered.includes('roman-law'));
    expect(t.text()).not.toContain('you know this');
    await t.press('I know this: Roman law');
    await t.saved((list) => !needsOf(list)[1]!.known);
  });

  it('leads into the book, by the numbers that are printed there', async () => {
    const t = await open(LIST);
    await vi.waitFor(() => expect(t.text()).toContain('iii'));
    await t.press('Start reading');
    await vi.waitFor(() => expect(t.went).toHaveLength(1));
    await t.press('The pope’s son');
    await vi.waitFor(() => expect(t.went).toHaveLength(2));
    expect(t.button('The pope’s son')!.getAttribute('aria-current')).toBe('true');
  });

  it('says a note that is not on its page', async () => {
    const t = await open(LIST, { more: { listMarginNotes: async () => [] } });
    await vi.waitFor(() => expect(t.text()).toContain('His father was the pope.'));
    expect(t.button('The pope’s son')).toBeUndefined();
  });

  it('opens a map over the window, to come closer to and to press its places', async () => {
    const places = [
      { name: 'Florence', lat: 43.77, lon: 11.25, about: 'Where he wrote it' },
      { name: 'Rome', lat: 41.9, lon: 12.48, about: 'Where the pope is' },
    ];
    const parts = [{ title: 'Kinds of States', needs: [{ name: 'Italy', places }] }];
    const t = await open(ListSchema.parse({ ...SENT, parts }));
    // jsdom has no layout, and a map is drawn for the room there is.
    for (const side of ['clientWidth', 'clientHeight'] as const) {
      vi.spyOn(HTMLElement.prototype, side, 'get').mockReturnValue(600);
    }
    await vi.waitFor(() => expect(t.button('Larger map')).toBeDefined());
    await t.press('Larger map');
    const dialog = () => document.querySelector('[role="dialog"]');
    expect(dialog()!.textContent).toContain('Italy');
    expect(dialog()!.textContent).toContain('Where he wrote it');

    const rome = () => t.button('Rome')!.style.transform;
    const whole = rome();
    expect(t.button('Whole map')).toBeUndefined();
    await t.press('Zoom in');
    expect(rome()).not.toBe(whole);
    await t.press('Whole map');
    expect(rome()).toBe(whole);

    await t.press('Rome');
    expect(dialog()!.textContent).toContain('Where the pope is');
    await t.press('Close');
    await vi.waitFor(() => expect(dialog()).toBeNull());
    // Beside the small one it is the same place.
    expect(t.text()).toContain('Where the pope is');
  });

  it('leads nowhere once the file is gone', async () => {
    const t = await open(LIST, { files: [] });
    await vi.waitFor(() => expect(t.button('Start reading')).toBeUndefined());
    expect(t.text()).toContain('His father was the pope.');
  });

  it('asks the tutor in a chat of its own, with the list named', async () => {
    const sendMessage = vi.fn(async (_message: { content: string; skillId?: string }) => ({}));
    const createThread = vi.fn(async () => ({ id: 'thr_1' }));
    const more = { createThread, sendMessage } as unknown as Partial<FairuzRpcClient>;
    const t = await open(LIST, { more });
    await t.press('Go over it with me');
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(1));
    const name = `[${TITLE}](fairuz-ref:plugin_item/${ID})`;
    expect(sendMessage.mock.lastCall![0].content.replace(/[\u2068\u2069]/g, '')).toBe(
      `Go over “Roman law” with me, as I need it for ${name}.`,
    );
    await t.press('Make a plan');
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2));
    // The plugins never lead to each other: the tutor finds the recipe for it by the words.
    const { content, skillId } = sendMessage.mock.lastCall![0];
    expect([content, skillId]).toEqual([`Make me a plan from ${name}.`, undefined]);
  });

  it('adds what is recommended, and opens it from then on', async () => {
    const files = [file('book')];
    const importWebPage = vi.fn(async (_page: object) => {
      files.push(file('gaius'));
      return file('gaius');
    });
    const more = { importWebPage } as unknown as Partial<FairuzRpcClient>;
    const t = await open(LIST, { files, more });
    await t.press('Add to project');
    expect(importWebPage.mock.lastCall![0]).toMatchObject({
      address: 'https://example.org/gaius.pdf',
      title: 'Institutes',
    });
    await t.saved((list) => needsOf(list)[1]!.readings[0]!.resourceId === 'gaius');
    await vi.waitFor(() => expect(t.button('Open')).toBeDefined());
    expect(t.button('Add to project')).toBeUndefined();
    // One that they deleted since was the wrong one: they can add it again.
    await t.press('Add your copy');
    await t.saved((list) => needsOf(list)[1]!.readings[1]!.resourceId === 'mine');
    t.openAddFiles.mockImplementationOnce((_files, added) => added?.(file('right')));
    await t.press('Add your copy');
    await t.saved((list) => needsOf(list)[1]!.readings[1]!.resourceId === 'right');
    await t.press('I know this: Warfare');
    await t.saved((list) => needsOf(list)[2]!.known);
    expect(needsOf(t.now())[1]!.readings[1]!.resourceId).toBe('right');
  });
});

describe('a note of it in the margin', () => {
  const View = code.items!.list!.next!.NoteView!;
  const tutor = { sendToChat: async () => {}, start: () => {}, ask: async () => '' };
  const drawn = (list: List, at: number) => (
    <View
      item={{ ...item(), projectId: 'p' }}
      data={list}
      note={marginNotesOf(list)[at]!}
      tutor={tutor}
      close={() => undefined}
    />
  );

  it('says what the chapter uses, and takes what they know off', async () => {
    const t = await open(LIST, { isOpen: false });
    await t.render(drawn(LIST, 0));
    expect(t.text()).toBe(
      'This chapter usesRoman lawWhat a citizen may doGo over it with meI know this',
    );
    await t.press('I know this');
    await t.saved((list) => needsOf(list)[1]!.known);
    expect(marginNotesOf(t.now())).toHaveLength(2);
  });

  it('is only its text where it is about a passage', async () => {
    const t = await open(LIST, { isOpen: false });
    await t.render(drawn(LIST, 1));
    expect(t.text().trim()).toBe('His father was the pope.');
    expect(t.host.querySelector('button')).toBeNull();
  });
});
