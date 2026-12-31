// @vitest-environment jsdom
import type { PluginItem, Project, Resource } from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import code from '../../../../plugins/glossary/plugin.tsx';
import type { Term } from '../../../../plugins/glossary/term.ts';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { saveAllEditors } from '../state/autosave.ts';
import { useReaderFocus } from '../state/reader-focus.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { joined } from './added/join.tsx';
import { theApp } from './api/the-app.ts';
import { ItemStage } from './items/item-stage.tsx';
import { deckItem, layNothingOut, setUpWindow, settle, show } from './testing/window.tsx';

const navigate = vi.hoisted(() => vi.fn(async (_to: unknown) => undefined));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useRouter: () => ({ navigate: () => Promise.resolve(), state: { location: { search: {} } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

const json = OUR_PLUGINS.find(({ id }) => id === 'glossary')!;
setUpWindow([joined({ json, icons: {} }, code)]);
afterEach(() => {
  navigate.mockClear();
  workbenchStore.setState({ composerReports: {}, itemsOnScreen: {} });
});

const ID = 'pi_terms0000001';
const item = (more: Partial<PluginItem> = {}) =>
  deckItem({ id: ID, pluginId: 'glossary', kind: 'glossary', title: 'Vector Spaces', ...more });
const file = (id: string) =>
  ({
    id,
    projectId: 'p',
    title: 'Linear Algebra',
    kind: 'pdf',
    pageCount: 40,
    lastPage: 6,
    sha256: id,
    toc: [],
  }) as unknown as Resource;

const term = (name: string, more: Partial<Term> = {}): Term => ({
  id: name.toLowerCase(),
  term: name,
  also: [],
  meaning: 'What it is.',
  example: [],
  notThis: [],
  ...more,
});
const LIST = term('List', {
  also: ['$n$-tuple'],
  meaning: 'Elements in a fixed order.',
  example: ['$(3, 1)$', '$(1, 3)$ is another one.'],
  notThis: ['Not a set: order counts.'],
  source: { fileId: 'book', page: 5, passage: 'A list is … of elements' },
});
const VECTOR = term('Vector', {
  meaning: 'An element of a space, such as a [[list|row]] of <b>numbers</b>.',
  source: { fileId: 'book', page: 9 },
});

/** A window with a glossary in it, open in its tab or not. */
async function open(
  terms: Term[] | null,
  {
    isOpen = true,
    files = [file('book')],
    checkPassages = async (_file: string, marks: readonly unknown[]) =>
      marks.map((): string | null => null),
    more = {} as Partial<FairuzRpcClient>,
  } = {},
) {
  layNothingOut();
  const checked = vi.fn(checkPassages);
  const saved: Record<string, string> = terms ? { [ID]: JSON.stringify({ terms }) } : {};
  const t = await show(terms ? [item()] : [], null, saved, {
    listProjects: async () => [{ id: 'p' }] as Project[],
    listResources: async () => files,
    getPageLabels: async () => [],
    checkPassages: checked,
    ...more,
  });
  if (isOpen) {
    await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
    for (let i = 0; i < 200 && !t.host.querySelector('[data-term]'); i++) await settle();
    await settle();
  }
  const now = (id = ID) => (JSON.parse(t.data.get(id)!) as { terms: Term[] }).terms;
  return {
    ...t,
    checked,
    now,
    call: async (tool: 'save' | 'read', input: unknown) => {
      const answer = await t.toolAnswer(`glossary_${tool}`, input);
      return answer?.ok
        ? (JSON.parse(answer.text) as Record<string, unknown>)
        : { error: answer?.error ?? 'no answer' };
    },
    names: () =>
      [...t.host.querySelectorAll('.glossary-term')].map(({ textContent }) => textContent),
    entry: (id: string) => t.host.querySelector<HTMLElement>(`[data-term="${id}"]`)!,
    /** Until this is saved, without the pause that comes before that. */
    saved: async (isIt: (terms: Term[]) => boolean) => {
      for (let i = 0; i < 400 && !isIt(now()); i++) await settle(() => void saveAllEditors());
      expect(isIt(now())).toBe(true);
    },
  };
}

const within = (root: ParentNode, name: string) =>
  [...root.querySelectorAll<HTMLElement>('button, [role="link"], [role="menuitemradio"]')].find(
    (one) => one.textContent === name || one.getAttribute('aria-label') === name,
  )!;
const press = (one: HTMLElement) => settle(() => one.click());
const write = (field: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  settle(() => {
    // As typing does it: React hears of nothing when its own setter is used.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('writing one', () => {
  it('keeps its terms, however a model sends them', async () => {
    const t = await open(null, { isOpen: false });
    const answer = await t.call('save', {
      title: 'Vector Spaces',
      terms: JSON.stringify([
        {
          term: ' List ',
          plain: '',
          also: 'tuple',
          meaning: 'In a fixed order.',
          example: '["A", null, "B"]',
          notThis: '  ',
          source: { page: '5', passage: 'A list is' },
          section: null,
        },
        { term: 'Field', meaning: 'Numbers.', example: '[1, 2]' },
      ]),
    });
    expect(answer).toMatchObject({ termCount: 2, next: expect.stringContaining('open_item') });
    expect(answer).not.toHaveProperty('sourceNotFound');
    const [save] = t.toolSaves;
    expect(save!.target).toMatchObject({
      to: 'new_item',
      kind: 'glossary',
      title: 'Vector Spaces',
    });
    expect(t.now(answer.itemId as string)).toEqual([
      {
        id: 'list',
        term: 'List',
        also: ['tuple'],
        meaning: 'In a fixed order.',
        example: ['A', 'B'],
        notThis: [],
        // The only file there is.
        source: { fileId: 'book', page: 5, passage: 'A list is' },
      },
      {
        id: 'field',
        term: 'Field',
        also: [],
        meaning: 'Numbers.',
        example: ['[1, 2]'],
        notThis: [],
      },
    ]);
    // For the tutor, for search and for a note.
    expect(save!.content.markdown).toContain(
      '**List** (tuple): In a fixed order. A. B. [p. 5](fairuz-resource:book#page=5)',
    );
  });

  it('tells the tutor which passages are not there, and saves it all the same', async () => {
    const t = await open(null, {
      isOpen: false,
      files: [file('book'), file('notes')],
      checkPassages: async (_file, marks) => marks.map((_, i) => (i === 1 ? 'Not there.' : null)),
    });
    const area = { x: 0.1, y: 0.1, width: 0.5, height: 0.1 };
    const from = (name: string, source?: object) => ({ term: name, meaning: 'It.', source });
    const answer = await t.call('save', {
      title: 'Algebra',
      terms: [
        from('List', { resourceId: 'book', page: 1, passage: 'A list is … of elements' }),
        from('Elsewhere', { resourceId: 'book', page: 2, passage: 'A list is' }),
        from('Drawing', { resourceId: 'book', page: 3, area }),
        from('Figure', { resourceId: 'notes', page: 1, picture: 2 }),
        from('Only a page', { resourceId: 'book', page: 1 }),
        from('Lost', { resourceId: 'other', page: 1, passage: 'A list is' }),
        from('Unsaid', { page: 1, passage: 'A list is' }),
        from('Said in the chat'),
      ],
    });
    expect(answer.termCount).toBe(8);
    expect(t.checked.mock.calls).toEqual([
      [
        'book',
        [
          { pageNum: 1, firstWords: 'A list is', lastWords: 'of elements' },
          { pageNum: 2, firstWords: 'A list is' },
          { pageNum: 3, bbox: area },
        ],
      ],
      ['notes', [{ pageNum: 1, picture: 2 }]],
    ]);
    expect(answer.sourceNotFound).toEqual([
      { term: 'Elsewhere', why: 'Not there.' },
      { term: 'Only a page', why: expect.stringContaining('only a page') },
      { term: 'Lost', why: expect.stringContaining('not a file') },
      { term: 'Unsaid', why: expect.stringContaining('not a file') },
    ]);
  });

  it('reads where a term is from as models write it, and says when that is no page', async () => {
    const t = await open(null, { isOpen: false });
    const from = (name: string, source: unknown) => ({ term: name, meaning: 'It.', source });
    const bbox = { x: 0.1, y: 0.1, width: 0.5, height: 0.1 };
    const answer = await t.call('save', {
      title: 'A'.repeat(200),
      terms: [
        from('Named as elsewhere', { pageNum: 3, firstWords: 'A list', lastWords: 'of elements' }),
        from('Two pages', { page: '12-13', bbox }),
        from('In words', { page: 'p. 4', passage: 'A list' }),
        from('No page', { passage: 'A list' }),
        from('Page 0', { page: 0 }),
        from('Flat', { page: 5, area: { ...bbox, height: 0 } }),
        from('Nothing', {}),
      ],
    });
    const { itemId, sourceNotFound } = answer as {
      itemId: string;
      sourceNotFound: { term: string }[];
    };
    expect(t.now(itemId).map(({ source }) => source)).toEqual([
      { fileId: 'book', page: 3, passage: 'A list … of elements' },
      { fileId: 'book', page: 12, passage: bbox },
      { fileId: 'book', page: 4, passage: 'A list' },
      undefined,
      undefined,
      { fileId: 'book', page: 5 },
      undefined,
    ]);
    expect(sourceNotFound.map((one) => one.term)).toEqual(['No page', 'Page 0', 'Flat']);
  });

  it('refuses what would leave nothing or go into another one', async () => {
    const t = await open([LIST], { isOpen: false });
    const error = async (input: object) => (await t.call('save', input)).error;
    expect(await error({ title: 'Lists', terms: [] })).toContain('nothing to change');
    expect(await error({ title: 'Lists', terms: [{ term: 'Ring' }] })).toContain('needs a meaning');
    expect(await error({ terms: [{ term: 'Ring', meaning: 'It.' }] })).toContain('title');
    const again = { title: 'vector spaces ', terms: [{ term: 'Ring', meaning: 'It.' }] };
    expect(await error(again)).toContain(ID);
    expect(await error({ itemId: ID, remove: ['Ring'] })).toContain('Ring');
    expect(await error({ itemId: ID, remove: ['List'] })).toContain('no terms');
    expect(t.toolSaves).toEqual([]);
  });
});

describe('changing one', () => {
  it('adds, changes and takes out terms, and leaves the others', async () => {
    const t = await open([LIST, VECTOR, term('Field')], { isOpen: false });
    const answer = await t.call('save', {
      itemId: ID,
      terms: [
        { term: 'vectors', meaning: 'What a space is made of.' },
        { id: 'list', term: 'Ordered list', meaning: 'Elements in a fixed order.' },
        { term: 'Scalar', meaning: 'A number.' },
      ],
      remove: ['Field'],
    });
    expect(answer).toEqual({
      itemId: ID,
      termCount: 3,
      added: ['Scalar'],
      changed: ['vectors', 'Ordered list'],
      removed: ['Field'],
    });
    expect(t.now().map((one) => [one.id, one.term, one.example.length])).toEqual([
      ['list', 'Ordered list', 0],
      ['vector', 'vectors', 0],
      ['scalar', 'Scalar', 0],
    ]);
  });

  it('takes no term for another because a model counts them', async () => {
    const t = await open(null, { isOpen: false });
    const part = (...names: string[]) =>
      names.map((name, i) => ({ id: `${i + 1}`, term: name, meaning: 'It.' }));
    const { itemId } = await t.call('save', { title: 'Greek', terms: part('Alpha', 'Beta') });
    const answer = await t.call('save', { itemId, terms: part('Gamma', 'Delta') });
    expect(answer).toMatchObject({ added: ['Gamma', 'Delta'], changed: [], termCount: 4 });
  });

  it('puts one thing right without the term being sent again', async () => {
    const t = await open([LIST, VECTOR], { isOpen: false });
    const source = { resourceId: 'book', page: 7, passage: 'A list is an ordered' };
    await t.call('save', { itemId: ID, terms: [{ term: 'list', source }] });
    // Only what was sent is looked at, not the rest of the glossary.
    expect(t.checked.mock.calls[0]?.[1]).toHaveLength(1);
    expect(t.now()[0]).toEqual({
      ...LIST,
      term: 'list',
      source: { fileId: 'book', page: 7, passage: 'A list is an ordered' },
    });
    // An empty list takes out what is there, and nothing to read in it is only a mistake.
    const lists = { term: 'List', example: [{ text: 'Not a text.' }], notThis: [], also: null };
    await t.call('save', { itemId: ID, terms: [lists] });
    expect(t.now()[0]).toMatchObject({ example: LIST.example, notThis: [], also: LIST.also });
  });

  it('gives a term of its own what was only another name of one', async () => {
    const t = await open([LIST], { isOpen: false });
    const terms = [{ term: '$n$-tuple', meaning: 'A list of length $n$.' }];
    await t.call('save', { itemId: ID, terms });
    expect(t.now().map((one) => one.term)).toEqual(['List', '$n$-tuple']);
  });

  it('is read as it is sent, all of it or some', async () => {
    const t = await open([LIST, VECTOR], { isOpen: false });
    const all = await t.call('read', { itemId: ID });
    expect(all).toMatchObject({ title: 'Vector Spaces', termCount: 2 });
    const [list] = all.terms as object[];
    expect(list).toEqual({
      ...LIST,
      source: { resourceId: 'book', page: 5, passage: 'A list is … of elements' },
    });
    await t.call('save', { itemId: ID, terms: [list] });
    expect(t.now()).toEqual([LIST, VECTOR]);
    const some = await t.call('read', { itemId: ID, terms: ['vectors', 'Ring'] });
    expect(some).toMatchObject({ notThere: ['Ring'], terms: [{ id: 'vector' }] });
    expect(await t.call('read', { itemId: 'pi_other' })).toHaveProperty('error');
  });
});

describe('looking things up', () => {
  it('has the terms as the book does or by letter, and says where the learner is', async () => {
    const field = term('Field', { source: { fileId: 'book', page: 12 }, section: '1C' });
    const t = await open([VECTOR, LIST, field]);
    expect(t.names()).toEqual(['List', 'Vector', 'Field']);
    expect(t.host.textContent).toContain('Linear Algebra');
    expect(t.host.textContent).toContain('3 terms');
    expect(t.host.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
    // Page 6, as they left it: the list is behind them.
    const here = t.host.querySelector('.glossary-here')!;
    expect(here.textContent).toBe('You’re on page 6');
    expect(here.previousElementSibling).toBe(t.entry('list'));
    await press(within(t.host, 'Order: As in the book'));
    await press(within(document, 'A to Z'));
    expect(t.names()).toEqual(['Field', 'List', 'Vector']);
    expect(t.host.querySelector('.glossary-here')).toBeNull();
  });

  it('finds a term, and asks for one that is not there with a click', async () => {
    const t = await open([LIST, VECTOR]);
    const search = t.host.querySelector('input')!;
    await write(search, 'tuple');
    expect(t.names()).toEqual(['List']);
    // Ctrl+F leads there from anywhere in it.
    const keys = { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true };
    await settle(() => void t.entry('list').dispatchEvent(new KeyboardEvent('keydown', keys)));
    expect(document.activeElement).toBe(search);
    // Also from the tools, which are on the cover.
    const hide = within(t.host, 'Hide meanings');
    hide.focus();
    await settle(() => void hide.dispatchEvent(new KeyboardEvent('keydown', keys)));
    expect(document.activeElement).toBe(search);
    await write(search, 'ring');
    expect(t.host.textContent).toContain('No term like that.');
    expect(within(t.host, 'Ask Fairuz to add it')).toBeDefined();
  });

  it('goes to the passage a term comes from, and to a term that a text uses', async () => {
    const t = await open([LIST, VECTOR]);
    vi.spyOn(theApp().router, 'navigate').mockResolvedValue(undefined);
    for (let i = 0; i < 100 && !within(t.entry('list'), 'p. 5'); i++) await settle();
    await press(within(t.entry('list'), 'p. 5'));
    await settle();
    expect(useReaderFocus.getState().passages.book).toMatchObject({
      page: 5,
      text: { firstWords: 'A list is', lastWords: 'of elements' },
    });
    // What a file could have put in it is never run.
    expect(t.entry('vector').textContent).toContain('a row of <b>numbers</b>.');
    await press(within(t.entry('vector'), 'row'));
    expect(t.entry('list').dataset.lit).toBe('true');
  });

  it('covers what terms mean, in their place, until one is looked at', async () => {
    const t = await open([LIST, VECTOR]);
    const isCovered = (id: string) =>
      t.entry(id).querySelector('.glossary-meaning')!.hasAttribute('inert');
    await press(within(t.host, 'Hide meanings'));
    expect([isCovered('list'), isCovered('vector')]).toEqual([true, true]);
    expect(t.entry('list').textContent).toContain('Elements in a fixed order.');
    await press(within(t.entry('list'), 'List'));
    expect([isCovered('list'), isCovered('vector')]).toEqual([false, true]);
  });

  it('takes a term to the chat', async () => {
    const t = await open([LIST]);
    await press(within(t.entry('list'), 'Add to chat'));
    const [report] = Object.values(workbenchStore.getState().composerReports).flat();
    expect(report).toMatchObject({ itemId: ID, about: 'excerpt' });
    expect(report!.text).toMatch(/^List\n\n\*\*List\*\* .*Elements in a fixed order\./s);
  });
});

describe('a term that the learner changes', () => {
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const fields = (name: string) => [
    ...dialog().querySelectorAll<HTMLTextAreaElement>(
      `[role="group"][aria-label="${name}"] textarea`,
    ),
  ];

  it('has any number of examples, and drops what is left empty', async () => {
    const t = await open([LIST, VECTOR]);
    await press(within(t.entry('list'), 'Edit term'));
    await press(within(dialog(), 'Add an example'));
    expect(fields('Examples')).toHaveLength(3);
    expect(document.activeElement).toBe(fields('Examples')[2]);
    await write(fields('Examples')[2]!, ' A\nqueue. ');
    await write(fields('Examples')[0]!, '  ');
    await press(within(dialog(), 'Save'));
    expect(dialog()).toBeNull();
    await t.saved(([list]) => list!.example.includes('A queue.'));
    expect(t.now()[0]!.example).toEqual(['$(1, 3)$ is another one.', 'A queue.']);
    expect(t.now()[1]).toEqual(VECTOR);
  });

  it('reads as on the page, and is written as it is saved', async () => {
    const t = await open([LIST, VECTOR]);
    await press(within(t.entry('vector'), 'Edit term'));
    const meaning = dialog().querySelector('textarea')!;
    expect(meaning.value).toBe(VECTOR.meaning);
    expect(meaning.parentElement!.querySelector('[aria-hidden]')!.textContent).toBe(
      'An element of a space, such as a row of <b>numbers</b>.',
    );
    // A text that is only words needs no second one.
    await write(meaning, 'An element of a space.');
    expect(meaning.parentElement!.querySelector('[aria-hidden]')).toBeNull();
  });

  it('is saved with Enter in its name too, which is on the cover', async () => {
    const t = await open([LIST]);
    await press(within(t.entry('list'), 'Edit term'));
    const name = dialog().querySelector('input')!;
    expect(name.closest('form')).toBeNull();
    await write(name, 'Sequence');
    await settle(() => name.form!.requestSubmit());
    await t.saved(([list]) => list!.term === 'Sequence');
  });

  it('is still linked to under another name, and goes at the second press', async () => {
    const t = await open([LIST, VECTOR]);
    await press(within(t.entry('list'), 'Edit term'));
    await write(dialog().querySelector('input')!, 'Sequence');
    await press(within(dialog(), 'Save'));
    await t.saved(([list]) => list!.term === 'Sequence');
    expect(t.now()[1]!.meaning).toContain('[[Sequence|row]]');
    await press(within(t.entry('list'), 'Edit term'));
    await press(within(dialog(), 'Delete term…'));
    await press(within(dialog(), 'Delete term'));
    await t.saved((terms) => terms.length === 1);
  });

  it('stays open while the tutor changes the glossary, and keeps both', async () => {
    const t = await open([LIST, VECTOR]);
    await press(within(t.entry('list'), 'Edit term'));
    const meaning = () => fields('Watch out')[0]!;
    await write(meaning(), 'Mine.');
    const terms = [
      { term: 'Vector', example: ['Fairuz’s.'] },
      { term: 'Ring', meaning: 'It.' },
    ];
    await t.call('save', { itemId: ID, terms });
    expect(t.names()).toContain('Ring');
    expect(meaning().value).toBe('Mine.');
    await press(within(dialog(), 'Save'));
    await t.saved(([list]) => list!.notThis[0] === 'Mine.');
    expect(t.now().map((one) => [one.term, one.example])).toEqual([
      ['List', LIST.example],
      ['Vector', ['Fairuz’s.']],
      ['Ring', []],
    ]);
  });
});

it('changes only what the learner wrote in a term that the tutor changed as well', async () => {
  const t = await open([LIST]);
  await press(within(t.entry('list'), 'Edit term'));
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  await write(dialog.querySelectorAll('input')[1]!, 'row');
  await t.call('save', { itemId: ID, terms: [{ term: 'List', example: ['Better.'] }] });
  await press(within(dialog, 'Save'));
  await t.saved(([list]) => list!.also[0] === 'row');
  expect(t.now()[0]).toEqual({ ...LIST, also: ['row'], example: ['Better.'] });
});

it('links to a term by the name it got while the learner wrote', async () => {
  const set = term('Set', { meaning: 'Not a [[List]].' });
  const t = await open([LIST, set]);
  await press(within(t.entry('set'), 'Edit term'));
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  await write(dialog.querySelector('textarea')!, 'Never a [[List]].');
  await t.call('save', { itemId: ID, terms: [{ id: 'list', term: 'Sequence' }] });
  await press(within(dialog, 'Save'));
  await t.saved((terms) => terms[1]!.meaning === 'Never a [[Sequence|List]].');
});

it('keeps what the learner writes in a term that the tutor takes out meanwhile', async () => {
  const t = await open([LIST, VECTOR]);
  await press(within(t.entry('list'), 'Edit term'));
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  await write(dialog().querySelector('textarea')!, 'Mine.');
  await t.call('save', { itemId: ID, remove: ['List'] });
  expect(t.names()).not.toContain('List');
  await press(within(dialog(), 'Save'));
  await t.saved((terms) => terms.some(({ meaning }) => meaning === 'Mine.'));
  expect(t.now()).toHaveLength(2);
  expect(dialog()).toBeNull();
});

it('is copied as a text, with the pages in words', async () => {
  const copied = vi.fn(async (_text: string) => undefined);
  vi.stubGlobal('navigator', Object.assign(navigator, { clipboard: { writeText: copied } }));
  const t = await open([LIST]);
  await press(within(t.host, 'Options for Vector Spaces'));
  const copy = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    ({ textContent }) => textContent === 'Copy',
  )!;
  await press(copy);
  for (let i = 0; i < 100 && copied.mock.calls.length === 0; i++) await settle();
  expect(copied.mock.calls[0]?.[0]).toBe(
    '**List** ($n$-tuple): Elements in a fixed order. $(3, 1)$. $(1, 3)$ is another one. Not a set: order counts. (p. 5)',
  );
});

it('is copied into a note, which opens, with links to the pages', async () => {
  const createNotePage = vi.fn(async (note: { markdown?: string; title: string }) => ({
    ...note,
    id: 'note_1',
    projectId: 'p',
  }));
  const t = await open([LIST], { more: { createNotePage: createNotePage as never } });
  await press(within(t.host, 'Options for Vector Spaces'));
  const copy = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    ({ textContent }) => textContent === 'Copy to a note',
  )!;
  await press(copy);
  for (let i = 0; i < 100 && navigate.mock.calls.length === 0; i++) await settle();
  expect(createNotePage.mock.calls[0]?.[0]).toMatchObject({
    title: 'Vector Spaces',
    markdown: expect.stringContaining('[p. 5](fairuz-resource:book#page=5)'),
  });
  expect(navigate).toHaveBeenCalled();
});

it('has nothing in it once the learner took back that it was made', async () => {
  const t = await open([]);
  expect(t.host.textContent).toContain('There are no terms here yet.');
  expect(t.host.querySelector('input')).toBeNull();
});
