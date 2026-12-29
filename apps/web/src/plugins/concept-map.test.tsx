// @vitest-environment jsdom
import type { PluginItem, Project, Resource, TopicRecord } from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ConceptMap } from '../../../../plugins/concept-map/map.ts';
import code from '../../../../plugins/concept-map/plugin.tsx';
import { forget, restore } from '../../../../plugins/concept-map/sight.ts';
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

const json = OUR_PLUGINS.find(({ id }) => id === 'concept-map')!;
setUpWindow([joined({ json, icons: {} }, code)]);
/** Another map in each test: the window knows how one was left, with the card that was open. */
let ID = '';
let maps = 0;
beforeEach(() => {
  ID = `pi_map${String(++maps).padStart(8, '0')}`;
});
afterEach(() => {
  navigate.mockClear();
  vi.restoreAllMocks();
  workbenchStore.setState({ composerReports: {}, itemsOnScreen: {} });
  forget(ID);
});

const item = (more: Partial<PluginItem> = {}) =>
  deckItem({ id: ID, pluginId: 'concept-map', kind: 'map', title: 'Eigenvalues', ...more });
const BOOK = {
  id: 'book',
  projectId: 'p',
  title: 'Linear Algebra',
  kind: 'pdf',
  pageCount: 200,
  lastPage: 135,
  sha256: 'book',
  toc: [
    { title: '5A Invariant subspaces', pageNum: 132, level: 1 },
    { title: '5B The minimal polynomial', pageNum: 141, level: 1 },
  ],
} as unknown as Resource;

const at = (page: number, passage?: string) => ({
  fileId: 'book',
  page,
  ...(passage && { passage }),
});
const MAP: ConceptMap = {
  ideas: [
    { id: 'i1', name: 'Eigenvalue', gist: 'How much it stretches.', places: [at(134, 'A number')] },
    { id: 'i2', name: 'Eigenvector', gist: 'What it stretches.', places: [at(135)] },
    { id: 'i3', name: 'Minimal polynomial', gist: 'The least that kills $T$.', places: [at(146)] },
  ],
  links: [
    { from: 'i1', to: 'i2', says: 'belongs to a nonzero', place: at(135) },
    { from: 'i3', to: 'i1', says: 'has as its zeros the', ask: 'Why does it tell me those?' },
  ],
};
const RECORD: TopicRecord = {
  name: 'Eigenvalue',
  answers: [
    { isRight: true, answeredAt: '2026-12-24T10:00:00.000Z' },
    { isRight: false, answeredAt: '2026-12-25T10:00:00.000Z' },
  ],
  mistakes: [{ artifactId: 'art_1', title: 'Eigenvalue', said: '0 can’t be one' }],
  chats: [
    {
      id: 'thr_1',
      title: 'Zero as an eigenvalue',
      scope: 'project',
      resourceId: null,
      pageNum: null,
    },
  ],
};

/** A window with a map in it, open in its tab or not. */
async function open(
  map: ConceptMap | null,
  { isOpen = true, width = 900, more = {} as Partial<FairuzRpcClient> } = {},
) {
  layNothingOut();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  // jsdom knows no sizes: a letter is 8 pixels wide.
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
    return new DOMRect(0, 0, this.toString().length * 8, 20);
  });
  const saved: Record<string, string> = map ? { [ID]: JSON.stringify(map) } : {};
  const t = await show(map ? [item()] : [], null, saved, {
    listProjects: async () => [{ id: 'p' }] as Project[],
    listResources: async () => [BOOK],
    getPageLabels: async () => [],
    getOpenedPages: async () => [134],
    getTopicRecords: async (_project: string, names: readonly string[]) =>
      names.map((name) => (name === 'Eigenvalue' ? RECORD : null)),
    checkPassages: async (_file: string, marks: readonly unknown[]) => marks.map(() => null),
    ...more,
  });
  if (isOpen) {
    await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
    for (let i = 0; i < 200 && !t.host.querySelector('.concept-map-idea'); i++) await settle();
    await settle();
  }
  return {
    ...t,
    call: async (tool: 'make' | 'update' | 'show', input: unknown) => {
      const answer = await t.toolAnswer(`concept_map_${tool}`, input);
      return answer?.ok
        ? (JSON.parse(answer.text) as Record<string, unknown>)
        : { error: answer?.error ?? 'no answer' };
    },
    now: (id = ID) => JSON.parse(t.data.get(id)!) as ConceptMap,
    idea: (name: string) =>
      [...t.host.querySelectorAll<HTMLElement>('.concept-map-paper .concept-map-idea')].find(
        ({ textContent }) => textContent === name,
      )!,
    link: (sentence: string) =>
      t.host.querySelector<HTMLElement>(`.concept-map-paper [aria-label="${sentence}"]`)!,
    card: () => t.host.querySelector<HTMLElement>('[role="dialog"]'),
  };
}
const within = (root: ParentNode, name: string) =>
  [...root.querySelectorAll<HTMLElement>('button')].find(({ textContent }) =>
    textContent!.includes(name),
  )!;
const press = (one: HTMLElement) => settle(() => one.click());

describe('a map', () => {
  it('is drawn by the parts of the book, with what is open and what was never', async () => {
    const t = await open(MAP);
    expect(t.host.querySelectorAll('.concept-map-paper .concept-map-idea')).toHaveLength(3);
    expect(t.host.querySelectorAll('.concept-map-line')).toHaveLength(2);
    const parts = [...t.host.querySelectorAll('.concept-map-parts .concept-map-part')];
    expect(parts.map(({ textContent }) => textContent)).toEqual([
      '5A Invariant subspacesYou’re on p. 135',
      '5B The minimal polynomialNot opened yet',
    ]);
    expect(t.idea('Eigenvector').dataset.here).toBeDefined();
    expect(t.idea('Minimal polynomial').dataset.unopened).toBeDefined();
    expect(t.idea('Eigenvalue').dataset.unopened).toBeUndefined();
    // Only the one with an open mistake has a flag.
    expect(t.host.querySelectorAll('.concept-map-flag')).toHaveLength(1);
  });

  it('makes no difference between ideas for somebody who reads on paper', async () => {
    const elsewhere = { ...BOOK, lastPage: null } as Resource;
    const more = { getOpenedPages: async () => [], listResources: async () => [elsewhere] };
    const t = await open(MAP, { more });
    expect(t.host.querySelectorAll('[data-unopened]')).toHaveLength(0);
    expect(t.host.textContent).not.toContain('Not opened yet');
  });

  it('says of an idea what it is, what they did, and what they can do', async () => {
    const t = await open(MAP);
    await press(t.idea('Eigenvalue'));
    const card = t.card()!;
    expect(card.textContent).toContain('How much it stretches.');
    expect(card.textContent).toContain('p. 134');
    expect(card.textContent).toContain('“0 can’t be one”');
    expect(card.textContent).toContain('Zero as an eigenvalue');
    expect(card.textContent).toContain('Answered 2 times in quizzes, the last time wrong.');
    expect(document.activeElement).toBe(card);

    // The tutor hears of what is open, and of what is around it.
    const { itemsOnScreen } = workbenchStore.getState();
    expect(JSON.stringify(itemsOnScreen)).toContain('Chosen on the map: Eigenvalue');
    expect(JSON.stringify(itemsOnScreen)).toContain('belongs to a nonzero');

    await settle(() =>
      card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    );
    expect(t.card()).toBeNull();
    expect(document.activeElement).toBe(t.idea('Eigenvalue'));
  });

  it('has nothing to say of an idea they did nothing on', async () => {
    const t = await open(MAP);
    await press(t.idea('Eigenvector'));
    expect(t.card()!.querySelector('.concept-map-card-did')).toBeNull();
    expect(within(t.card()!, 'Quiz me')).toBeDefined();
  });

  it('says a link as a sentence, with the question it raises', async () => {
    const t = await open(MAP);
    await press(t.link('Minimal polynomial has as its zeros the Eigenvalue'));
    expect(within(t.card()!, 'Why does it tell me those?')).toBeDefined();
    // One without gets a plain one.
    await press(t.link('Eigenvalue belongs to a nonzero Eigenvector'));
    const plain = 'How are “Eigenvalue” and “Eigenvector” connected?';
    expect(within(t.card()!, plain)).toBeDefined();
    expect(t.card()!.textContent).toContain('p. 135');
  });

  it('brings forward what goes with the one that is pointed at', async () => {
    const t = await open(MAP);
    await settle(() => t.idea('Eigenvector').focus());
    const near = [...t.host.querySelectorAll('[data-near]')].map(({ textContent }) => textContent);
    expect(near.toSorted()).toEqual(['Eigenvalue', 'Eigenvector']);
    expect(t.host.querySelectorAll('.concept-map-line[data-lit]')).toHaveLength(1);
  });

  it('has the names of the parts above their rows beside a book, and few words on its lines', async () => {
    const t = await open(MAP, { width: 460 });
    expect(t.host.querySelector('.concept-map')!.hasAttribute('data-narrow')).toBe(true);
    // The link of what is on the open page says what it is.
    const quiet = [...t.host.querySelectorAll('.concept-map-says[data-quiet]')];
    expect(quiet.map(({ textContent }) => textContent)).toEqual(['has as its zeros the']);
  });

  it('is gone through as it stands on the map, and read aloud without LaTeX', async () => {
    const ideas = [...MAP.ideas].reverse();
    ideas[0] = { ...ideas[0]!, name: 'Polynomial $p \\in \\mathcal{P}$' };
    const t = await open({ ...MAP, ideas });
    const names = [...t.host.querySelectorAll('.concept-map-paper .concept-map-idea-name')];
    expect(names.at(-1)!.textContent).toContain('Polynomial');
    expect(t.link('Polynomial p in P has as its zeros the Eigenvalue')).not.toBeNull();
    expect(t.idea('Eigenvector').getAttribute('aria-current')).toBe('page');
  });

  it('is empty until something is on it', async () => {
    const t = await open(null, { isOpen: false });
    expect(t.host.querySelector('.concept-map')).toBeNull();
  });
});

describe('the tutor’s tools', () => {
  const IDEAS = [
    {
      name: 'Kernel',
      gist: 'What goes to 0.',
      sources: [{ page: '12', passage: 'The kernel is' }],
    },
    { name: 'Image', gist: 'What is reached.', sources: { pageNum: 13 } },
    { name: 'Coset', gist: 'A shifted copy.' },
  ];
  const LINK = { from: 'Kernel', to: 'Image', says: 'gets smaller as it grows, the' };

  it('make one, and say what is left to do', async () => {
    const checkPassages = async () => ['These words are not on it.'];
    const t = await open(null, { isOpen: false, more: { checkPassages } });
    const answer = await t.call('make', {
      title: 'Homomorphisms',
      ideas: JSON.stringify(IDEAS),
      links: [LINK],
    });
    expect(answer).toMatchObject({
      ideas: 3,
      links: 1,
      notConnected: ['Coset'],
      sourceNotFound: [{ of: 'Kernel', why: 'Page 12: These words are not on it.' }],
    });
    const { itemId } = answer as { itemId: string };
    expect(t.now(itemId).ideas.map(({ places }) => places[0]?.page)).toEqual([12, 13, undefined]);
    // Another of that name would be the same one.
    const again = await t.call('make', { title: 'homomorphisms', ideas: IDEAS, links: [LINK] });
    expect(again.error).toContain('concept_map_update');
  });

  it('change one that is open, where what is new shows and the card stays', async () => {
    const t = await open(MAP);
    await press(t.idea('Eigenvector'));
    const answer = await t.call('update', {
      itemId: ID,
      ideas: [{ name: 'Eigenspace', gist: 'All for one value.', sources: [{ page: 164 }] }],
      links: [{ from: 'Eigenvalue', to: 'Eigenspace', says: 'has its' }],
    });
    expect(answer).toMatchObject({ added: ['Eigenspace'], changed: [], linksAdded: 1 });
    for (let i = 0; i < 100 && !t.idea('Eigenspace'); i++) await settle();
    expect(t.idea('Eigenspace').dataset.new).toBeDefined();
    expect(t.idea('Eigenvalue').dataset.new).toBeUndefined();
    expect(t.card()).not.toBeNull();
    expect(t.now().ideas).toHaveLength(4);
  });

  it('close what they take off the map, which does not open by itself when it is back', async () => {
    const t = await open(MAP);
    await press(t.idea('Eigenvector'));
    await settle(() => t.idea('Eigenvector').focus());
    await t.call('update', { itemId: ID, removeIdeas: ['Eigenvector'] });
    for (let i = 0; i < 100 && t.idea('Eigenvector'); i++) await settle();
    expect(t.card()).toBeNull();
    expect(t.host.querySelector('[data-looking]')).toBeNull();
    // Somebody who uses the keyboard goes on from the map, and not from the top of the window.
    expect(document.activeElement).toBe(t.host.querySelector('.concept-map'));
    const back = { itemId: ID, ideas: [{ name: 'Eigenvector', gist: 'What it stretches.' }] };
    await t.call('update', back);
    for (let i = 0; i < 100 && !t.idea('Eigenvector'); i++) await settle();
    expect(t.card()).toBeNull();
  });

  it('say what a story needs, and which sources name no page', async () => {
    const t = await open(null, { isOpen: false });
    const story = { title: 'Story', ideas: IDEAS, links: [LINK] };
    expect((await t.call('make', { ...story, upTo: 'chapter three' })).error).toContain('upTo');
    expect((await t.call('make', { ...story, upTo: 40 })).error).toContain('"Coset"');
    const lost = { name: 'Orbit', gist: 'Where it goes.', sources: [{ passage: 'The orbit is' }] };
    const answer = await t.call('make', { ...story, ideas: [...IDEAS, lost] });
    expect(answer.sourceNotFound).toEqual([
      { of: 'Orbit', why: 'A source of it names no page: pass `page`, one number.' },
    ]);
  });

  it('keep formulas that JSON sent as text would break', async () => {
    const t = await open(null, { isOpen: false });
    const ideas = String.raw`[{"name":"$\nu$","gist":"A $\theta$."},{"name":"B","gist":"It."}]`;
    const links = [{ from: 'B', to: String.raw`$\nu$`, says: 'has' }];
    const { itemId } = (await t.call('make', { title: 'A', ideas, links })) as { itemId: string };
    expect(t.now(itemId).ideas[0]).toMatchObject({
      name: String.raw`$\nu$`,
      gist: String.raw`A $\theta$.`,
    });
  });

  it('say what is wrong with a change, and change nothing then', async () => {
    const t = await open(MAP, { isOpen: false });
    const lost = { itemId: ID, links: [{ from: 'Eigenvalue', to: 'Basis', says: 'needs a' }] };
    expect((await t.call('update', lost)).error).toContain('There is no idea "Basis"');
    expect((await t.call('update', { itemId: ID })).error).toContain('nothing to change');
    expect(t.now()).toEqual(MAP);
  });
});

describe('going through a map with the tutor', () => {
  const FIVE: ConceptMap = {
    ideas: [
      ...MAP.ideas,
      { id: 'i4', name: 'Eigenspace', gist: 'All for one value.', places: [at(164)] },
      { id: 'i5', name: 'Basis', gist: 'Of eigenvectors.', places: [at(165)] },
    ],
    links: [...MAP.links, { from: 'i4', to: 'i5', says: 'can give a' }],
  };
  const told = () => workbenchStore.getState().itemsOnScreen[ID]?.text;
  const names = (t: Awaited<ReturnType<typeof open>>) =>
    [...t.host.querySelectorAll('.concept-map-paper .concept-map-idea')].map(
      ({ textContent }) => textContent,
    );

  it('begins with one idea and builds the map up, with everything in its place', async () => {
    const t = await open(MAP);
    const place = () => t.idea('Eigenvalue').getAttribute('style');
    const before = place();
    expect(told()).toBeUndefined();

    const first = await t.call('show', { itemId: ID, only: 'Eigenvalue' });
    expect(first).toEqual({
      onScreen: ['Eigenvalue'],
      hiddenBesideThose: ['Eigenvector', 'Minimal polynomial'],
      hiddenFurtherOff: [],
    });
    expect(names(t)).toEqual(['Eigenvalue']);
    expect(t.host.querySelectorAll('.concept-map-line')).toHaveLength(0);
    // The part of the book that nothing of is there yet.
    expect(t.host.querySelector('.concept-map-parts')!.textContent).not.toContain('5B');
    expect(place()).toBe(before);
    expect(t.idea('Eigenvalue').dataset.here).toBeDefined();
    expect(told()).toBe('Going through the map step by step, 1 of 3 shown: Eigenvalue');

    const second = await t.call('show', { itemId: ID, add: ['Eigenvector'] });
    expect(second).toMatchObject({
      onScreen: ['Eigenvalue', 'Eigenvector'],
      linksThatCameIn: ['Eigenvalue belongs to a nonzero Eigenvector'],
    });
    expect(t.idea('Eigenvector').dataset.new).toBeDefined();
    expect(t.idea('Eigenvector').dataset.here).toBeDefined();
    expect(t.idea('Eigenvalue').dataset.here).toBeUndefined();
    expect(place()).toBe(before);
    // Nothing of the map was changed.
    expect(t.now()).toEqual(MAP);

    // All of it is there again, and the tutor hears where they left.
    await press(within(t.host, 'Exit'));
    expect(names(t)).toHaveLength(3);
    expect(told()).toBe(
      'Going through the map step by step was left at 2 of 3: Eigenvalue, Eigenvector',
    );
  });

  it('keeps the place of who leaves in the middle, for a click or the next step', async () => {
    const t = await open(FIVE);
    const early = await t.call('show', { itemId: ID, add: ['Eigenvector'] });
    expect(early.note).toContain('Nothing is hidden');
    await t.call('show', { itemId: ID, only: ['Eigenvalue'] });
    await t.call('show', { itemId: ID, add: ['Eigenvector'] });
    await press(within(t.host, 'Exit'));
    expect(within(t.host, 'Next')).toBeUndefined();
    expect(within(t.host, 'Start over')).toBeDefined();
    expect(t.host.textContent).toContain('2 of 5');

    await press(within(t.host, 'Resume'));
    expect(names(t)).toEqual(['Eigenvalue', 'Eigenvector']);
    expect(within(t.host, 'Next')).toBeDefined();
    expect(within(t.host, 'Resume')).toBeUndefined();

    // Looking at a part or at one idea takes nothing away, and what is added there goes there.
    const part = { itemId: ID, only: ['Eigenspace', 'Basis'] };
    await t.call('show', part);
    await press(within(t.host, 'Show all'));
    expect(t.host.textContent).toContain('2 of 5');
    await t.call('show', { itemId: ID, only: ['Basis'] });
    await press(within(t.host, 'Exit'));
    expect(t.host.textContent).toContain('2 of 5');

    // The same when they say so in the chat, and when all that is to be there is sent.
    const on = await t.call('show', { itemId: ID, add: ['Basis'] });
    expect(on.onScreen).toEqual(['Eigenvalue', 'Eigenvector', 'Basis']);
    await press(within(t.host, 'Exit'));
    const four = ['Eigenvalue', 'Eigenvector', 'Basis', 'Eigenspace'];
    await t.call('show', { itemId: ID, only: four });
    expect(names(t)).toHaveLength(4);
    expect(within(t.host, 'Next')).toBeDefined();

    // At the end there is nothing to go on with, also when they had left.
    await press(within(t.host, 'Exit'));
    await t.call('show', { itemId: ID, all: true });
    expect(within(t.host, 'Resume')).toBeUndefined();
    expect(told()).toBeUndefined();
  });

  it('does not come back by a step that was on its way when they left', async () => {
    const t = await open(FIVE);
    await t.call('show', { itemId: ID, only: ['Eigenvalue'] });
    await t.call('show', { itemId: ID, add: ['Eigenvector'] });
    await press(within(t.host, 'Next'));
    await press(within(t.host, 'Exit'));
    const late = await t.call('show', { itemId: ID, add: ['Eigenspace'] });
    expect(late.note).toContain('left while this was on its way');
    expect(names(t)).toHaveLength(5);
    // It is there once they go on.
    await press(within(t.host, 'Resume'));
    expect(names(t)).toHaveLength(3);
    expect(t.idea('Eigenspace').dataset.here).toBeDefined();
  });

  it('is over when nothing was hidden any more, also once the map grows', async () => {
    const t = await open(FIVE);
    const first = FIVE.ideas.slice(0, 3).map(({ name }) => name);
    await t.call('show', { itemId: ID, only: first, add: ['Eigenspace'] });
    await t.call('update', { itemId: ID, removeIdeas: ['Basis'] });
    for (let i = 0; i < 100 && !within(t.host, 'Done'); i++) await settle();
    await press(within(t.host, 'Done'));
    await t.call('update', { itemId: ID, ideas: [{ name: 'Trace', gist: 'A sum.' }] });
    for (let i = 0; i < 100 && !t.idea('Trace'); i++) await settle();
    expect(within(t.host, 'Resume')).toBeUndefined();
    expect(within(t.host, 'Walk me through it')).toBeDefined();
  });

  it('is where it was after a restart, also when they had left', async () => {
    const t = await open(MAP);
    const again = async () => {
      await t.render(null);
      restore();
      await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
      for (let i = 0; i < 200 && !t.host.querySelector('.concept-map-idea'); i++) await settle();
    };
    await t.call('show', { itemId: ID, only: ['Eigenvalue'] });
    const cover = [{ from: 'Eigenvalue', to: 'Eigenvector' }];
    await t.call('show', { itemId: ID, add: ['Eigenvector'], cover });
    await again();
    expect(names(t)).toEqual(['Eigenvalue', 'Eigenvector']);
    expect(t.idea('Eigenvector').dataset.here).toBeDefined();
    expect(t.host.querySelectorAll('[data-covered]')).toHaveLength(1);
    expect(within(t.host, 'Next')).toBeDefined();

    await press(within(t.host, 'Exit'));
    await again();
    expect(names(t)).toHaveLength(3);
    await press(within(t.host, 'Resume'));
    expect(names(t)).toEqual(['Eigenvalue', 'Eigenvector']);
    // They have seen its words with the rest of the map.
    expect(t.host.querySelector('[data-covered]')).toBeNull();

    // What can't be read is as if there was nothing.
    localStorage.setItem('fairuz.concept-map', '[{"itemId":3},{"itemId":"x","ideas":"all"}]');
    await again();
    expect(names(t)).toHaveLength(3);
    localStorage.setItem('fairuz.concept-map', '{');
    await again();
    expect(names(t)).toHaveLength(3);
  });

  it('asks for the words of a link, which nothing on screen or in the chat gives away', async () => {
    const t = await open(MAP);
    const ends = { from: 'Eigenvalue', to: 'Eigenvector' };
    const how = 'How are “Eigenvalue” and “Eigenvector” connected?';
    await press(t.link('Eigenvalue belongs to a nonzero Eigenvector'));
    expect(t.card()).not.toBeNull();
    const asked = await t.call('show', { itemId: ID, cover: [ends] });
    expect(asked.withoutTheirWords).toEqual(['Eigenvalue belongs to a nonzero Eigenvector']);
    expect(t.card()).toBeNull();
    expect(t.link(how).dataset.covered).toBeDefined();
    expect(told()).toBe('A link without its words: Eigenvalue – Eigenvector');
    await press(t.idea('Eigenvalue'));
    expect(told()).not.toContain('belongs to');

    // Who can't think of it looks, and opens its card with the next click.
    await press(t.link(how));
    expect(t.link(how)).toBeNull();
    await press(t.link('Eigenvalue belongs to a nonzero Eigenvector'));
    expect(t.card()!.textContent).toContain('belongs to a nonzero');

    await t.call('show', { itemId: ID, cover: [ends] });
    const answered = await t.call('show', { itemId: ID });
    expect(answered.linksThatCameIn).toEqual(['Eigenvalue belongs to a nonzero Eigenvector']);
    expect(t.link(how)).toBeNull();
  });

  it('shows what the tutor puts on it meanwhile', async () => {
    const t = await open(MAP);
    await t.call('show', { itemId: ID, only: ['Eigenvalue'] });
    await t.call('update', {
      itemId: ID,
      ideas: [{ name: 'Eigenspace', gist: 'All for one value.', sources: [{ page: 164 }] }],
      links: [{ from: 'Eigenvalue', to: 'Eigenspace', says: 'has its' }],
    });
    for (let i = 0; i < 100 && !t.idea('Eigenspace'); i++) await settle();
    expect(names(t)).toEqual(['Eigenvalue', 'Eigenspace']);
  });

  it('is there before the map is opened, and the tutor is told to open it', async () => {
    const t = await open(MAP, { isOpen: false });
    expect((await t.call('show', { itemId: ID, only: ['Eigenvalue'] })).next).toContain(
      'open_item',
    );
    await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
    for (let i = 0; i < 200 && !t.host.querySelector('.concept-map-idea'); i++) await settle();
    expect(names(t)).toEqual(['Eigenvalue']);
  });

  it('gives no words away when the map is opened again', async () => {
    const t = await open(MAP);
    const sentence = 'Eigenvalue belongs to a nonzero Eigenvector';
    await press(t.link(sentence));
    await t.render(null);
    await t.call('show', { itemId: ID, cover: [{ from: 'Eigenvalue', to: 'Eigenvector' }] });
    await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
    for (let i = 0; i < 200 && !t.host.querySelector('.concept-map-idea'); i++) await settle();
    expect(t.card()).toBeNull();
    expect(t.host.textContent).toContain('Minimal polynomial');
  });

  it('keeps the words of a link that was asked for in sight beside a book', async () => {
    const t = await open(MAP, { width: 460 });
    const sentence = 'Minimal polynomial has as its zeros the Eigenvalue';
    expect(t.link(sentence).dataset.quiet).toBeDefined();
    const cover = [{ from: 'Minimal polynomial', to: 'Eigenvalue' }];
    await t.call('show', { itemId: ID, cover });
    await t.call('show', { itemId: ID });
    expect(t.link(sentence).dataset.quiet).toBeUndefined();
    // The tutor hears of it when they looked in place of an answer.
    await t.call('show', { itemId: ID, cover });
    await press(t.link('How are “Minimal polynomial” and “Eigenvalue” connected?'));
    expect(t.link(sentence).dataset.quiet).toBeUndefined();
    expect(told()).toBe(`Looked up on the map: ${sentence}`);
    await press(t.idea('Eigenvector'));
    expect(told()).not.toContain('Looked up');
  });

  it('is still a step when it is the last one, and is over with a click', async () => {
    const t = await open(MAP);
    await t.call('show', { itemId: ID, only: ['Eigenvalue'], add: '', cover: {} });
    await t.call('show', { itemId: ID, add: ['Eigenvector', 'Minimal polynomial', ''] });
    expect(names(t)).toHaveLength(3);
    expect(t.idea('Minimal polynomial').dataset.here).toBeDefined();
    expect(within(t.host, 'Next')).toBeDefined();
    expect(within(t.host, 'Show all')).toBeUndefined();
    await press(within(t.host, 'Done'));
    expect(within(t.host, 'Next')).toBeUndefined();
    expect(t.idea('Minimal polynomial').dataset.here).toBeUndefined();
  });

  it('keeps the focus on the map when what has it is hidden', async () => {
    const t = await open(MAP);
    await settle(() => t.idea('Eigenvector').focus());
    await t.call('show', { itemId: ID, only: ['Eigenvalue'] });
    expect(document.activeElement).toBe(t.host.querySelector('.concept-map'));
  });

  describe('on a long map', () => {
    const LONG: ConceptMap = {
      ideas: Array.from({ length: 12 }, (_, i) => ({
        id: `n${i}`,
        name: `Idea ${i}`,
        gist: 'It.',
        // The last one is on the page that is open.
        places: [at(135 - 10 * (11 - i))],
      })),
      links: Array.from({ length: 11 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}`, says: 'x' })),
    };
    afterEach(() => void Reflect.deleteProperty(Element.prototype, 'scrollTo'));
    /** Whether an idea is in sight, and where the map went by itself. */
    const scrolled = async (isOpen = true) => {
      const went = vi.fn();
      // jsdom has none.
      Element.prototype.scrollTo = function (this: Element, to?: ScrollToOptions | number) {
        this.scrollTop = (to as ScrollToOptions).top!;
        went(this.scrollTop);
      };
      const t = await open(LONG, { width: 460, isOpen });
      const map = () => t.host.querySelector('.concept-map')!;
      const isSeen = (name: string) => {
        const [top, height] = [t.idea(name).style.top, t.idea(name).style.height].map(parseFloat);
        return top! >= map().scrollTop && top! + height! <= map().scrollTop + 600;
      };
      went.mockClear();
      return { ...t, isSeen, went };
    };

    it('goes to each step, and to a link that is asked about', async () => {
      const t = await scrolled();
      await t.call('show', { itemId: ID, only: ['Idea 11'] });
      expect(t.isSeen('Idea 11')).toBe(true);
      await t.call('show', { itemId: ID, add: ['Idea 0', 'Idea 1'] });
      expect(t.isSeen('Idea 0')).toBe(true);
      await t.call('show', { itemId: ID, add: ['Idea 10'] });
      expect(t.isSeen('Idea 10')).toBe(true);
      // The newest is far from what they are asked about.
      await t.call('show', { itemId: ID, cover: [{ from: 'Idea 0', to: 'Idea 1' }] });
      expect(t.isSeen('Idea 0') && t.isSeen('Idea 1')).toBe(true);
      // The words come together with the next idea.
      await t.call('show', { itemId: ID, add: ['Idea 9'] });
      expect(t.isSeen('Idea 9')).toBe(true);
    });

    it('opens at the page they are on once all of it is back', async () => {
      const t = await scrolled(false);
      await t.call('show', { itemId: ID, only: ['Idea 0'] });
      await t.call('show', { itemId: ID, all: true });
      await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
      for (let i = 0; i < 200 && !t.host.querySelector('.concept-map-idea'); i++) await settle();
      await settle();
      expect(t.isSeen('Idea 11')).toBe(true);
    });

    it('goes nowhere by what the learner does, or by what is put on it', async () => {
      const t = await scrolled();
      const cover = [{ from: 'Idea 10', to: 'Idea 11' }];
      await t.call('show', {
        itemId: ID,
        only: LONG.ideas.slice(1).map(({ name }) => name),
        cover,
      });
      expect(t.isSeen('Idea 11')).toBe(true);
      t.went.mockClear();
      await press(t.link('How are “Idea 10” and “Idea 11” connected?'));
      const more = { name: 'Late', gist: 'It.', sources: [{ page: 145 }] };
      const answer = await t.call('update', {
        itemId: ID,
        ideas: [more, { ...more, name: 'Alone' }],
        links: [
          { from: 'Idea 11', to: 'Late', says: 'y' },
          { from: 'Idea 0', to: 'Alone', says: 'y' },
        ],
      });
      for (let i = 0; i < 100 && !t.idea('Late'); i++) await settle();
      expect(t.went).not.toHaveBeenCalled();
      // It is connected to nothing that they see yet.
      expect(t.idea('Alone')).toBeUndefined();
      expect(answer.stillHidden).toEqual(['Alone']);
    });
  });

  it('is of a map that is there', async () => {
    const getPluginItem = async () => null as never;
    const t = await open(MAP, { isOpen: false, more: { getPluginItem } });
    expect((await t.call('show', { itemId: ID, only: ['Eigenvalue'] })).error).toContain('no map');
  });

  it('is asked for on the map, and goes on from there', async () => {
    const idea = { ...MAP.ideas[2]!, id: 'i4', name: 'Eigenspace' };
    const t = await open({ ...MAP, ideas: [...MAP.ideas, idea] });
    expect(within(t.host, 'Walk me through it')).toBeDefined();
    expect(within(t.host, 'Next')).toBeUndefined();
    await t.call('show', { itemId: ID, only: ['Eigenvalue'] });
    expect(within(t.host, 'Walk me through it')).toBeUndefined();
    expect(within(t.host, 'Next')).toBeDefined();
    expect(t.host.textContent).toContain('1 of 4');
    // A part that is shown at once has no next step.
    await t.call('show', { itemId: ID, only: ['Eigenvector', 'Minimal polynomial'] });
    expect(within(t.host, 'Next')).toBeUndefined();
    expect(within(t.host, 'Show all')).toBeDefined();
  });
});

describe('what the learner moves', () => {
  type Map = Awaited<ReturnType<typeof open>>;
  const left = (t: Map, name: string) => parseFloat(t.idea(name).style.left);
  const top = (t: Map, name: string) => parseFloat(t.idea(name).style.top);
  /** Until this is saved, without the pause that comes before that. */
  const saved = async (t: Map, isIt: (map: ConceptMap) => boolean) => {
    for (let i = 0; i < 400 && !isIt(t.now()); i++) await settle(() => void saveAllEditors());
    expect(isIt(t.now())).toBe(true);
  };
  const point = (on: EventTarget, type: string, clientX: number, clientY: number) => {
    const buttons = type === 'pointerup' ? 0 : 1;
    const more = { bubbles: true, button: 0, buttons, pointerId: 1, pointerType: 'mouse' };
    on.dispatchEvent(new PointerEvent(type, { ...more, clientX, clientY }));
  };
  const pointer = (...what: Parameters<typeof point>) => settle(() => point(...what));
  /** The click comes right after that, before anything else runs, as in a browser. */
  const letGo = (t: Map, name: string, clientX: number, clientY: number) =>
    settle(() => {
      point(window, 'pointerup', clientX, clientY);
      t.idea(name).click();
    });
  const key = (on: Element, name: string, more: KeyboardEventInit = {}) =>
    settle(() => {
      on.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...more }));
    });
  const drag = async (t: Map, name: string, x: number, y: number) => {
    await pointer(t.idea(name), 'pointerdown', 300, 300);
    await pointer(window, 'pointermove', 300 + x, 300 + y);
    await letGo(t, name, 300 + x, 300 + y);
  };

  it('is where they let it go, which is saved and opens no card', async () => {
    const t = await open(MAP);
    const [was, other] = [left(t, 'Eigenvalue'), left(t, 'Minimal polynomial')];
    const far = was < 400 ? 160 : -160;
    await pointer(t.idea('Eigenvalue'), 'pointerdown', 300, 300);
    await pointer(window, 'pointermove', 300 + far, 304);
    // The outline says where the others leave it.
    const place = parseFloat(t.host.querySelector<HTMLElement>('.concept-map-place')!.style.left);
    expect(Math.abs(place - was - far)).toBeLessThan(60);
    await letGo(t, 'Eigenvalue', 300 + far, 304);
    expect(left(t, 'Eigenvalue')).toBeCloseTo(place, 0);
    expect(left(t, 'Minimal polynomial')).toBeCloseTo(other, 0);
    expect(t.card()).toBeNull();
    await saved(t, ({ arranged }) => Object.keys(arranged?.wide ?? {}).length === 3);
    // It is no more than how things stand.
    expect(t.now()).toMatchObject({ ideas: MAP.ideas, links: MAP.links });

    await t.render(null);
    await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
    for (let i = 0; i < 200 && !t.host.querySelector('.concept-map-idea'); i++) await settle();
    expect(left(t, 'Eigenvalue')).toBeCloseTo(place, 0);
  });

  it('shows where it goes while it is held, and Escape lets it go back', async () => {
    const t = await open(MAP);
    const was = left(t, 'Eigenvalue');
    await pointer(t.idea('Eigenvalue'), 'pointerdown', 300, 300);
    await pointer(window, 'pointermove', 302, 301);
    expect(t.host.querySelector('[data-held]')).toBeNull();
    await pointer(window, 'pointermove', 340, 380);
    expect(left(t, 'Eigenvalue')).toBeCloseTo(was + 40, 0);
    expect(t.host.querySelector('.concept-map-place')).not.toBeNull();
    // Its links are only lines meanwhile.
    expect(t.host.querySelectorAll('.concept-map-tie')).toHaveLength(2);
    await key(t.idea('Eigenvalue'), 'Escape');
    expect(t.host.querySelector('[data-held]')).toBeNull();
    expect(left(t, 'Eigenvalue')).toBe(was);
    // Whenever they let go of the button then, it is no click.
    await new Promise((done) => setTimeout(done, 60));
    await letGo(t, 'Eigenvalue', 340, 380);
    expect(t.card()).toBeNull();
    expect(left(t, 'Eigenvalue')).toBe(was);
    // A click is still one.
    await new Promise((done) => setTimeout(done, 60));
    await press(t.idea('Eigenvalue'));
    expect(t.card()).not.toBeNull();
  });

  it('goes with Shift and the arrows as well, and back with Ctrl+Z', async () => {
    const t = await open(MAP);
    const was = [left(t, 'Eigenvector'), top(t, 'Eigenvector')];
    await key(t.idea('Eigenvector'), 'ArrowDown', { shiftKey: true });
    await key(t.idea('Eigenvector'), 'ArrowDown', { shiftKey: true });
    expect(top(t, 'Eigenvector')).toBeGreaterThan(top(t, 'Eigenvalue') + 20);
    // Never out of its part of the book.
    expect(top(t, 'Eigenvector')).toBeLessThan(top(t, 'Minimal polynomial'));
    for (let i = 0; i < 3; i++) await key(t.idea('Eigenvector'), 'z', { ctrlKey: true });
    expect([left(t, 'Eigenvector'), top(t, 'Eigenvector')]).toEqual(was);
    expect(within(t.host, 'Tidy up')).toBeUndefined();
  });

  it('is let go when the tutor takes it off, or the button was let go elsewhere', async () => {
    const t = await open(MAP);
    await pointer(t.idea('Eigenvalue'), 'pointerdown', 300, 300);
    await pointer(window, 'pointermove', 340, 320);
    await t.call('update', { itemId: ID, removeIdeas: ['Eigenvalue'] });
    for (let i = 0; i < 100 && t.idea('Eigenvalue'); i++) await settle();
    expect(t.host.querySelector('[data-held], .concept-map-place')).toBeNull();
    expect(t.idea('Eigenvector')).toBeDefined();
    await pointer(window, 'pointerup', 340, 320);

    await pointer(t.idea('Eigenvector'), 'pointerdown', 300, 300);
    await pointer(window, 'pointermove', 340, 300);
    expect(t.host.querySelector('[data-held]')).not.toBeNull();
    await settle(() => {
      const more = { buttons: 0, pointerId: 1, clientX: 345, clientY: 300 };
      window.dispatchEvent(new PointerEvent('pointermove', more));
    });
    expect(t.host.querySelector('[data-held]')).toBeNull();
    expect(within(t.host, 'Tidy up')).toBeDefined();
  });

  it('is tidied up with a click, which can be taken back', async () => {
    const t = await open(MAP);
    const was = left(t, 'Eigenvalue');
    await drag(t, 'Eigenvalue', was < 400 ? 160 : -160, 0);
    const moved = left(t, 'Eigenvalue');
    await press(within(t.host, 'Tidy up'));
    expect(left(t, 'Eigenvalue')).toBe(was);
    await press(within(t.host, 'Undo'));
    expect(left(t, 'Eigenvalue')).toBe(moved);
    expect(within(t.host, 'Tidy up')).toBeDefined();
  });

  it('stays when the tutor changes the map, and when that is taken back', async () => {
    const t = await open(MAP);
    const was = left(t, 'Eigenvalue');
    await drag(t, 'Eigenvalue', was < 400 ? 160 : -160, 0);
    const moved = left(t, 'Eigenvalue');
    await t.call('update', {
      itemId: ID,
      ideas: [{ name: 'Eigenspace', gist: 'All for one value.', sources: [{ page: 136 }] }],
      links: [{ from: 'Eigenvector', to: 'Eigenspace', says: 'is in an' }],
    });
    for (let i = 0; i < 100 && !t.idea('Eigenspace'); i++) await settle();
    expect(left(t, 'Eigenvalue')).toBeCloseTo(moved, 0);
    await saved(t, ({ ideas, arranged }) => ideas.length === 4 && Boolean(arranged?.wide));
    const { carryOver } = code.items!.map!;
    const undone = carryOver!(t.now(), t.now(), MAP) as ConceptMap;
    expect(undone.ideas).toEqual(MAP.ideas);
    expect(undone.arranged).toEqual(t.now().arranged);
  });
});

it('says which ideas it is about, as quizzes call them', () => {
  const ideas = [{ ...MAP.ideas[0]!, topic: 'Eigenvalues' }, ...MAP.ideas.slice(1)];
  expect(code.items!.map!.topicsOf!({ ...MAP, ideas })).toEqual([
    'Eigenvalues',
    'Eigenvector',
    'Minimal polynomial',
  ]);
});

it('is put in words for the tutor, and for a note', () => {
  const text = code.items!.map!.toMarkdown!(MAP);
  expect(text).toContain('**Minimal polynomial**');
  expect(text).toContain('has as its zeros the');
});
