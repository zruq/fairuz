import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { constants, deflateRawSync } from 'node:zlib';
import type { ServerMessage } from '@fairuz/contracts';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { PluginJsonSchema } from '@fairuz/contracts';
import { AddedPlugins, type AddedPluginsOptions } from './plugins/added-plugins.ts';
import { readOurAids } from './plugins/plugin-aids.ts';
import { PluginRegistry } from './plugins/plugin-registry.ts';
import { FAIRUZ_STUDY_TOOLS } from './tools/tool-handlers.ts';

const ICON = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const JSON_OF_DECKS = {
  id: 'flashcards',
  version: '1.0.0',
  api: 1,
  name: { en: 'Flashcards', fr: 'Cartes mémoire' },
  author: 'Somebody',
  items: {
    deck: {
      name: { en: 'Deck' },
      plural: { en: 'Decks' },
      create: { en: 'New deck' },
      counted: { en: { one: '{count} deck', other: '{count} decks' } },
      icon: 'cards.svg',
    },
  },
  tools: [
    {
      name: 'flashcards_add',
      label: { en: 'Added cards' },
      description: 'Adds cards to a deck.',
      input: { type: 'object', properties: { front: { type: 'string' } } },
    },
  ],
};
const FILES: Record<string, string> = {
  'plugin.json': JSON.stringify(JSON_OF_DECKS),
  'cards.svg': ICON,
  'plugin.tsx': `import { definePlugin } from 'fairuz';
import { Deck } from './deck';
import './deck.css';

export default definePlugin({ items: { deck: { version: 1, View: Deck } } });
`,
  'deck.tsx': `import words from './words.json';

interface Props { title: string }

export const Deck = ({ title }: Props) => <p>{title} {words.length}</p>;
`,
  'deck.css': 'p { color: red }',
  'words.json': '["ser", "ir"]',
};

/** A study aid that makes a deck, and its recipe. */
const AID = {
  label: { en: 'Flashcards', fr: 'Cartes mémoire' },
  message: { en: 'Make me flashcards.' },
  description: 'Flashcards to know something by heart.',
  recipe: 'aids/make.md',
  makes: 'deck',
};
const RECIPE = { 'aids/make.md': 'One fact a card.\n' };

/** The API, the guide and the example. */
const KIT = resolve(import.meta.dirname, '../../../plugins');

/** Error codes for the next renames, in order. */
const renameErrors = vi.hoisted(() => [] as string[]);
vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>();
  return {
    ...original,
    renameSync: (from: string, to: string) => {
      const code = renameErrors.shift();
      if (code) throw Object.assign(new Error(`rename failed: ${code}`), { code });
      original.renameSync(from, to);
    },
  };
});

const undo: Array<() => void> = [];
afterEach(() => {
  for (const back of undo.splice(0).reverse()) back();
});

function setup(options: Partial<AddedPluginsOptions> = {}) {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'added-plugins-'));
  const db = new FairuzDatabase(join(root, 'fairuz.sqlite'));
  const dir = join(root, 'plugins');
  const registry = new PluginRegistry(FAIRUZ_STUDY_TOOLS);
  const trashed: string[] = [];
  const backUp = vi.fn(async () => {});
  const open = (more: Partial<AddedPluginsOptions> = {}) => {
    const plugins = new AddedPlugins({
      db,
      registry,
      dir,
      appVersion: '0.2.0',
      kitDir: KIT,
      trash: async (path) => {
        renameSync(path, join(root, `trash-${trashed.push(path)}`));
        return true;
      },
      backUp,
      ...options,
      ...more,
    });
    undo.push(() => plugins.close());
    return plugins;
  };
  undo.push(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const put = (files: Record<string, string> = {}, id = 'flashcards') => {
    for (const [name, content] of Object.entries({ ...FILES, ...files })) {
      mkdirSync(dirname(join(dir, id, name)), { recursive: true });
      writeFileSync(join(dir, id, name), content);
    }
  };
  const json = (more: object) => ({ 'plugin.json': JSON.stringify({ ...JSON_OF_DECKS, ...more }) });
  const errorsFile = (id = 'flashcards') => {
    const path = join(dir, id, 'errors.txt');
    return existsSync(path) ? readFileSync(path, 'utf8') : null;
  };
  /** What is wrong, by that file. */
  const errors = (id?: string) => {
    const text = errorsFile(id);
    return text?.startsWith('Nothing wrong.') ? null : text;
  };
  /** A file as the learner picks it. */
  const zip = (files: Record<string, string>, top = '') => {
    const path = join(root, `file-${Math.random()}.zip`);
    const entries = Object.entries(files).map(([name, text]) => [top + name, strToU8(text)]);
    writeFileSync(path, zipSync(Object.fromEntries(entries)));
    return path;
  };
  /** One that they write: it is on, and its files may change. */
  const putOwn = async (plugins: AddedPlugins, id = 'verbs') => {
    put(json({ id, tools: undefined }), id);
    await plugins.turnOn(yesTo(plugins, id));
    plugins.allowChanges({ id, isAllowed: true });
    return id;
  };
  const project = db.createProject({ name: 'Spanish' });
  const deckOf = (pluginId = 'flashcards') =>
    db.items.create({ pluginId, kind: 'deck', projectId: project.id, title: 'Verbs' });
  return {
    root,
    db,
    dir,
    registry,
    trashed,
    backUp,
    open,
    put,
    putOwn,
    json,
    errors,
    errorsFile,
    zip,
    deckOf,
  };
}

/**
 * Stops the clock. With `looks`, Fairuz looks at the folders as often as it does in a few seconds.
 * By the real clock, one look that a busy computer holds up puts off the next by a hundred times as
 * long.
 */
function stopClock() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  undo.push(() => vi.useRealTimers());
  return { looks: () => vi.advanceTimersByTime(3_000) };
}

/** What is wrong, for whoever writes the plugin. */
const saying = (problem: ServerMessage | null | undefined) =>
  problem && (problem.detail ?? problem.message);

const ONE_DECK = [{ kind: 'deck', count: 1 }];
/** What the learner says yes to: the plugin as Settings shows it. */
const yesTo = (plugins: AddedPlugins, id = 'flashcards') => {
  const { files } = plugins.list().plugins.find((plugin) => plugin.id === id)!;
  return { id, files: files! };
};
/** Turns it on and starts the window again. */
async function run(plugins: AddedPlugins, id?: string) {
  await plugins.turnOn(yesTo(plugins, id));
  return plugins.start({});
}

describe('a folder somebody put there', () => {
  it('does nothing until it is turned on, and runs from the next start of the window', async () => {
    const { db, registry, backUp, open, put } = setup();
    put();
    const plugins = open();
    const [found] = plugins.start({}).plugins;
    expect(found).toMatchObject({
      id: 'flashcards',
      json: { name: { fr: 'Cartes mémoire' } },
      icons: { 'cards.svg': ICON },
      isThere: true,
      isOn: false,
      isAgreed: false,
      problem: null,
    });
    expect(db.isPluginOn('flashcards')).toBe(false);
    expect(plugins.file('fairuz-plugin://flashcards/plugin.tsx?module')).toBeNull();

    await plugins.turnOn(yesTo(plugins));
    expect(backUp).toHaveBeenCalledOnce();
    expect(db.isPluginOn('flashcards')).toBe(false);
    expect(plugins.start({}).running).toEqual(['flashcards']);
    expect(db.isPluginOn('flashcards')).toBe(true);
    expect(registry.pluginOf('flashcards_add')?.name).toBe('Flashcards');

    // Off counts at once: nothing more is given out, and the tutor may not use it.
    plugins.turnOff('flashcards');
    expect(db.isPluginOn('flashcards')).toBe(false);
    expect(plugins.file('fairuz-plugin://flashcards/plugin.tsx?module')).toBeNull();
    // They said yes to it before.
    await run(plugins);
    expect(backUp).toHaveBeenCalledOnce();
  });

  it('is not turned on when the data can’t be copied first', async () => {
    const backUp = async () => {
      throw new Error('The disk is full');
    };
    const { open, put } = setup({ backUp });
    put();
    const plugins = open();
    await expect(run(plugins)).rejects.toMatchObject({ notice: { code: 'plugin_backup_failed' } });
    expect(plugins.start({}).running).toEqual([]);
  });

  it('is not turned on by the settings, which only have our own', () => {
    const { db, open, put } = setup();
    put();
    open();
    db.updateAppSettings({ plugins: { flashcards: true, whiteboards: false } });
    expect(db.getAppSettings().plugins).toEqual({ flashcards: false, whiteboards: false });
  });
});

it('shows itself in Settings with a line and a picture, also before anybody said yes to it', () => {
  const { open, put, json } = setup();
  const about = { en: 'Cards from what you read.' };
  put({
    ...json({ about, picture: 'pictures/deck.svg' }),
    'pictures/deck.svg': '<svg id="deck"/>',
  });
  expect(open().list().plugins).toMatchObject([
    {
      isAgreed: false,
      problem: null,
      json: { about, picture: 'pictures/deck.svg' },
      icons: { 'pictures/deck.svg': '<svg id="deck"/>' },
    },
  ]);
});

it('is new until they said yes to it, and not again because its files changed', async () => {
  const { open, put } = setup();
  put();
  const plugins = open();
  const isNew = () => plugins.list().plugins[0]!.isNew;
  expect(isNew()).toBe(true);
  await run(plugins);
  expect(isNew()).toBe(false);
  // They turned it off themselves, so nobody says why it is off, but they know it.
  plugins.turnOff('flashcards');
  put({ 'words.json': '["andar"]' });
  expect(plugins.list().plugins).toMatchObject([{ isAgreed: false, offByChange: null }]);
  expect(isNew()).toBe(false);
});

it('is not new as well where they are told that its files changed', async () => {
  const { dir, open, putOwn, put } = setup();
  const plugins = open();
  await putOwn(plugins);
  plugins.start({});
  renameSync(join(dir, 'verbs'), join(dir, '.away'));
  plugins.list();
  put(
    { 'plugin.json': JSON.stringify({ ...JSON_OF_DECKS, id: 'verbs', tools: undefined }) },
    'verbs',
  );
  put({ 'words.json': '["andar"]' }, 'verbs');
  put(
    { 'plugin.json': JSON.stringify({ ...JSON_OF_DECKS, id: 'verbs', tools: undefined }) },
    'verbs',
  );
  const [verbs] = plugins.list().plugins.filter(({ id }) => id === 'verbs');
  expect(verbs).toMatchObject({ isAgreed: false, offByChange: 'new', isNew: false });
});

it('says which of ours have saved something, also when that is only in a note', () => {
  const { db, open } = setup();
  const plugins = open();
  expect(plugins.list().oursWithItems).toEqual([]);
  const project = db.createProject({ name: 'Rain' });
  const note = db.createNotePage({ projectId: project.id, title: 'Clouds', markdown: '' });
  db.items.createInNote({
    id: 'pi_board00000001',
    pluginId: 'whiteboards',
    kind: 'board',
    projectId: project.id,
    notePageId: note.id,
    title: 'Sketch',
  });
  expect(plugins.list().oursWithItems).toEqual(['whiteboards']);
});

describe('a plugin that can’t be used', () => {
  const text = (value: string) => ({ en: value });
  const { items } = JSON_OF_DECKS;
  it.each<[string, Record<string, string> | object, RegExp]>([
    ['has no plugin.json that can be read', { 'plugin.json': '{ "id": ' }, /plugin\.json: .*JSON/],
    ['misses a name', { name: undefined }, /name/],
    ['has a name without words', { name: text(' ') }, /name\.en/],
    ['has a name but not in English', { name: { fr: 'Cartes' } }, /name\.en/],
    ['has something nobody knows', { colour: 'red' }, /colour/],
    ['has another id than its folder', { id: 'cards' }, /its folder has to be called that/],
    ['has the id of one of ours', { id: 'whiteboards' }, /comes with Fairuz/],
    ['has an id kept for us', { id: 'fairuz-cards' }, /are kept for Fairuz/],
    [
      'has the name of a later one of ours',
      { id: 'dictionary' },
      /“dictionary” is kept for Fairuz/,
    ],
    ['is for another version of the API', { api: 2 }, /has version 1 of the API/],
    ['needs a newer Fairuz', { fairuz: '0.10.0' }, /needs Fairuz 0\.10\.0 or later/],
    ['names an icon that is not there', { icon: 'no.svg' }, /There is no no\.svg/],
    ['names an icon elsewhere', { icon: '../a.svg' }, /not a file of the folder/],
    ['names a picture that is not there', { picture: 'no.svg' }, /There is no no\.svg/],
    ['has a photo for a picture', { picture: 'cards.png' }, /A picture is an SVG/],
    ['says too much about itself', { about: text('x'.repeat(101)) }, /at about\.en/],
    [
      'has too many openers',
      {
        items: {
          deck: {
            ...items.deck,
            openers: Array.from({ length: 4 }, () => ({ message: text('Hi') })),
          },
        },
      },
      /openers/,
    ],
    [
      'has a tool no provider takes',
      { tools: [{ ...JSON_OF_DECKS.tools[0], name: 'cards_add' }] },
      /does not start with flashcards/,
    ],
    [
      'has a tool of core',
      { id: 'flashcards', tools: [{ ...JSON_OF_DECKS.tools[0], input: { type: 'array' } }] },
      /not an object/,
    ],
    // One of these fails every request, whatever the learner asks.
    ...(
      [
        [{ required: 'cards' }, /at required: /],
        [{ properties: 5 }, /at properties: /],
        [{ properties: { n: { type: 'number', minimum: 'x' } } }, /at properties\.n\.minimum: /],
        [{ properties: { s: { type: 'string', pattern: '(' } } }, /no regular expression/],
        // Without the flag for its letters it would refuse every word.
        [
          { properties: { s: { type: 'string', pattern: "^[\\p{L}\\'\\- ]+$" } } },
          /With a `\\p` in it/,
        ],
        [{ properties: { s: { type: 'text' } } }, /at properties\.s\.type: /],
        [{ properties: { a: { type: 'array', items: 'x' } } }, /at properties\.a\.items: /],
        [{ properties: {}, required: ['front'] }, /“front” is not one of its properties/],
      ] as const
    ).map(([input, says]): [string, object, RegExp] => [
      `has a tool that takes ${JSON.stringify(input)}`,
      { tools: [{ ...JSON_OF_DECKS.tools[0], input: { type: 'object', ...input } }] },
      says,
    ]),
  ])('%s', (_, wrong, says) => {
    const { db, open, put, json } = setup();
    put('plugin.json' in wrong ? (wrong as Record<string, string>) : json(wrong));
    const { plugins } = open().start({});
    expect(saying(plugins.find(({ id }) => id === 'flashcards')?.problem)).toMatch(says);
    // Ours stay as they are, and nothing else stops.
    expect(db.isPluginOn('whiteboards')).toBe(true);
  });

  it.each<[string, Record<string, string>, RegExp]>([
    [
      'can’t be read',
      { 'deck.tsx': 'export const Deck = () => <p>;\n' },
      /^deck\.tsx:\d+(:\d+)?: /,
    ],
    ['is not JavaScript', { 'deck.tsx': 'export const a = 1;\nlet a = 2;\n' }, /^deck\.tsx:2: /],
    ['has JSON that can’t be read', { 'words.json': '["ser",' }, /^words\.json: /],
    ['is too long to go through', { 'deck.tsx': `// ${'x'.repeat(1_000_001)}` }, /ends in \.cjs/],
  ])('has code that %s', async (_, wrong, says) => {
    const { db, open, put, errors } = setup();
    put(wrong);
    const plugins = open();
    db.plugins.set('flashcards', { isOwn: true });
    // Nobody looks into the code of one that is off.
    expect(plugins.start({}).plugins[0]?.problem).toBeNull();
    await expect(plugins.turnOn(yesTo(plugins))).rejects.toMatchObject({
      notice: { code: 'plugin_unusable', detail: expect.stringMatching(says) as string },
    });
    put();
    expect((await run(plugins)).running).toEqual(['flashcards']);
    put(wrong);
    const started = plugins.start({});
    expect(started).toMatchObject({ running: [] });
    expect(saying(started.plugins[0]?.problem)).toMatch(says);
    expect(errors()).toContain(saying(started.plugins[0]!.problem)!);
    // It is what they want, so it runs again once that is put right.
    put();
    expect(plugins.start({}).running).toEqual(['flashcards']);
    expect(errors()).toBeNull();
  });
});

describe('the study aids of a plugin', () => {
  it('are there with it, each made with what it says', async () => {
    const { open, put, json, registry, db } = setup();
    const aids = {
      make: { ...AID, recipe: './aids/make.md', onPassage: true },
      first: { ...AID, next: { onFirstPages: true } },
      quiz: { ...AID, makes: 'quiz' },
      talk: { ...AID, makes: 'chat' },
      own: { ...AID, makes: 'own-data' },
    };
    put({ ...json({ aids }), ...RECIPE });
    const plugins = open();
    plugins.start({});
    expect(registry.aids).toEqual([]);
    await run(plugins);
    const switches = { onPassage: false, onFirstPages: false, recipeOnly: false };
    const own = { id: 'flashcards', tools: ['flashcards_add'], ...switches };
    expect(registry.aids[0]).toMatchObject({
      frontmatter: {
        id: 'flashcards/make',
        name: 'Flashcards',
        description: AID.description,
        message: AID.message.en,
        fr: { chipLabel: 'Cartes mémoire' },
      },
      body: 'One fact a card.',
      plugin: { ...own, kind: 'deck', onPassage: true },
    });
    expect(registry.aids[1]!.plugin).toEqual({ ...own, kind: 'deck', onFirstPages: true });
    expect(
      registry.aids.map(({ frontmatter: { primitive, mode }, plugin }) => [
        primitive,
        mode,
        plugin!.kind,
      ]),
    ).toEqual([
      ['thread', undefined, 'deck'],
      ['thread', undefined, 'deck'],
      ['assessment', 'practice', null],
      ['thread', undefined, null],
      ['thread', undefined, 'own-data'],
    ]);
    plugins.turnOff('flashcards');
    plugins.start({});
    expect(registry.aids).toEqual([]);
    expect(db.isPluginOn('flashcards')).toBe(false);
  });

  it('make an item of the plugin also where Fairuz has something of that name', async () => {
    const { open, put, json, registry } = setup();
    const items = { quiz: JSON_OF_DECKS.items.deck };
    put({ ...json({ items, aids: { make: { ...AID, makes: 'quiz' } } }), ...RECIPE });
    await run(open());
    expect(registry.aids[0]!.plugin!.kind).toBe('quiz');
  });

  it('can take several replies, with words of their own for the way there', async () => {
    const { open, put, json, registry } = setup();
    const takesReplies = {
      tool: 'flashcards_add',
      meanwhile: 'aids/meanwhile.md',
      quizIsIn: 'aids/quiz-is-in.md',
    };
    const files = {
      ...RECIPE,
      'aids/meanwhile.md': 'Ask how many.\n',
      'aids/quiz-is-in.md': 'Leave out what they know.\n',
    };
    const make = (more: object) => ({
      make: { ...AID, next: { takesReplies: { ...takesReplies, ...more } } },
    });
    put({ ...json({ aids: make({}) }), ...files });
    const plugins = open();
    await run(plugins);
    expect(registry.aids[0]!.plugin!.takesReplies).toEqual({
      // By the name of what it makes.
      called: 'deck',
      tool: 'flashcards_add',
      meanwhile: 'Ask how many.',
      quizIsIn: 'Leave out what they know.',
    });

    const problem = (more: object, others: object = {}) => {
      put({ ...json({ aids: make(more) }), ...files, ...others });
      return saying(plugins.start({}).plugins[0]!.problem);
    };
    expect(problem({ quizIsIn: undefined })).toBeNull();
    expect(problem({ tool: 'flashcards_make' })).toMatch(/there is no tool “flashcards_make”/);
    expect(problem({ meanwhile: 'aids/then.md' })).toMatch(/there is no aids\/then\.md/);
    // They go out with every message.
    for (const file of ['aids/meanwhile.md', 'aids/quiz-is-in.md']) {
      expect(problem({}, { [file]: 'x'.repeat(2_001) })).toMatch(/than 2000 characters/);
    }
    // It has to be there for the first one.
    const [tool] = JSON_OF_DECKS.tools;
    const later = { ...tool, next: { onlyWithItems: true } };
    put({ ...json({ aids: make({}), tools: [later] }), ...files });
    expect(saying(plugins.start({}).plugins[0]!.problem)).toMatch(/could never make the first/);
  });

  it('are changed once their recipe is, and not by the guide beside it', async () => {
    const { db, open, put, json, registry, dir } = setup();
    put({ ...json({ aids: { make: AID } }), ...RECIPE, 'AGENTS.md': 'How to.' });
    const write = (path: string, text: string) =>
      writeFileSync(join(dir, 'flashcards', path), text);
    const plugins = open();
    db.plugins.set('flashcards', { isOwn: true });
    await run(plugins);
    const isChanged = () => plugins.list().plugins[0]!.isChanged;
    write('AGENTS.md', 'How to write one.');
    expect(isChanged()).toBe(false);
    write('aids/make.md', 'One fact a card, and no more.');
    expect(isChanged()).toBe(true);
    // What the tutor gets fits the code that runs.
    expect(registry.aids[0]!.body).toBe('One fact a card.');
    plugins.start({});
    expect(registry.aids[0]!.body).toBe('One fact a card, and no more.');
  });

  it('comes with how the tutor works on its items, and with tools only for that', async () => {
    const { open, put, json, registry } = setup();
    const { deck } = JSON_OF_DECKS.items;
    const items = { deck: { ...deck, next: { workRecipe: './work/deck.md' } } };
    const [add] = JSON_OF_DECKS.tools;
    const tools = [add!, { ...add!, name: 'flashcards_steps', next: { onlyAtWork: true } }];
    put({ ...json({ items, tools }), 'work/deck.md': ' Ask one card at a time.\n' });
    const plugins = open();
    await run(plugins);
    const [manifest] = registry.added;
    expect(manifest!.workRecipes).toEqual({ deck: 'Ask one card at a time.' });
    expect(manifest!.tools!.map(({ onlyAtWork = false }) => onlyAtWork)).toEqual([false, true]);

    put({ ...json({ items, tools }), 'work/deck.md': '' });
    expect(saying(plugins.start({}).plugins[0]!.problem)).toMatch(
      /items\.deck: work\/deck\.md is empty/,
    );
  });

  it.each<[string, object, Record<string, string>, RegExp]>([
    [
      'nothing said of what comes of it',
      { makes: undefined },
      RECIPE,
      /own-data, or an item\s+→ at aids\.make\.makes/,
    ],
    ['something nobody can make', { makes: 'cards' }, RECIPE, /“cards”.*quiz, own-data, deck/],
    ['a recipe that is not there', {}, {}, /aids\.make: there is no aids\/make\.md/],
    ['a recipe elsewhere', { recipe: '../make.md' }, RECIPE, /recipe/],
    ['a recipe of another format', { recipe: 'aids/cards.svg' }, RECIPE, /Markdown file in a/],
    ['a recipe that nobody would see change', { recipe: 'make.md' }, RECIPE, /in a folder/],
    ['an empty recipe', {}, { 'aids/make.md': ' \n' }, /aids\/make\.md is empty/],
    ['too long a recipe', {}, { 'aids/make.md': 'x'.repeat(20_001) }, /than 20000 characters/],
    ['too long a description', { description: 'x'.repeat(201) }, RECIPE, /description/],
    [
      'a recipe outside the folder',
      { recipe: 'aids/../../make.md' },
      RECIPE,
      /from its top, such as/,
    ],
  ])('can’t have %s', (_, wrong, files, says) => {
    const { open, put, json } = setup();
    put({ ...json({ aids: { make: { ...AID, ...wrong } } }), ...files });
    expect(saying(open().start({}).plugins[0]!.problem)).toMatch(says);
  });

  it('need a tool for what the plugin saves, and are eight at most', () => {
    const { open, put, json } = setup();
    const problem = (more: object) => {
      put({ ...json(more), ...RECIPE });
      return saying(open().start({}).plugins[0]!.problem);
    };
    expect(problem({ tools: [], aids: { make: AID } })).toMatch(/no tool of this plugin/);
    expect(problem({ tools: [], aids: { talk: { ...AID, makes: 'chat' } } })).toBeNull();
    const many = (count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, n) => [`make-${n}`, AID]));
    expect(problem({ aids: many(8) })).toBeNull();
    expect(problem({ aids: many(9) })).toMatch(/At most 8/);
  });

  it('are started only by a name that is there, of the plugin or of ours', () => {
    const { open, put, json } = setup();
    const message = { en: 'Quiz me' };
    const problem = (more: object) => {
      const items = { deck: { ...JSON_OF_DECKS.items.deck, ...more } };
      put({ ...json({ items, aids: { make: AID } }), ...RECIPE });
      return saying(open().start({}).plugins[0]!.problem);
    };
    expect(problem({ openers: [{ message, aid: 'make' }] })).toBeNull();
    expect(problem({ askForNew: { message, aid: 'practice-drill' } })).toBeNull();
    // Tied to a place in the app, and not in the guide.
    expect(problem({ openers: [{ message, aid: 'read-together' }] })).toMatch(/“read-together”/);
    const says = /items\.deck: there is no aid “mkae”\. There is make, practice-drill,/;
    expect(problem({ openers: [{ message }, { message, aid: 'mkae' }] })).toMatch(says);
    expect(problem({ askForNew: { message, aid: 'mkae' } })).toMatch(says);
    expect(problem({ openers: [{ message, skillId: 'make' }] })).toMatch(/skillId/);
  });

  it('of ours are read from the files that come with the app', () => {
    const { root } = setup();
    const ours = [PluginJsonSchema.parse({ ...JSON_OF_DECKS, aids: { make: AID } })];
    expect(() => readOurAids(root, ours)).toThrow(/there is no aids\/make\.md/);
    mkdirSync(join(root, 'flashcards/aids'), { recursive: true });
    writeFileSync(join(root, 'flashcards/aids/make.md'), RECIPE['aids/make.md']);
    expect(readOurAids(root, ours)).toMatchObject([{ frontmatter: { id: 'flashcards/make' } }]);
  });
});

describe('a plugin whose files may change', () => {
  const read = (path: string) => readFileSync(path, 'utf8');

  it('is one that they said yes to, and gets the API at once', async () => {
    const { dir, open, put, json } = setup();
    const plugins = open();
    put();
    plugins.start({});
    const allow = (isAllowed: boolean) => plugins.allowChanges({ id: 'flashcards', isAllowed });
    // Nobody was asked about it yet, and nobody would be any more.
    expect(() => allow(true)).toThrow(/other files/);
    expect(plugins.list().plugins).toMatchObject([{ isOwn: false, isAgreed: false }]);

    await run(plugins);
    allow(true);
    expect(read(join(dir, 'flashcards/fairuz.d.ts'))).toBe(read(join(KIT, 'fairuz.d.ts')));
    const theirs = { isOwn: true, isOn: true, isAgreed: true };
    expect(plugins.list().plugins).toMatchObject([{ ...theirs, isChanged: false }]);
    put(json({ version: '1.1.0' }));
    expect(plugins.list().plugins).toMatchObject([{ ...theirs, isChanged: true }]);
    expect(plugins.start({}).running).toEqual(['flashcards']);

    // It goes on as it is now, and the next change is asked about.
    allow(false);
    expect(plugins.start({}).running).toEqual(['flashcards']);
    put(json({ version: '1.2.0' }));
    expect(plugins.start({})).toMatchObject({
      running: [],
      plugins: [{ isOwn: false, isOn: false, isAgreed: false, offByChange: 'new' }],
    });
    expect(() => allow(true)).toThrow(/other files/);
  });

  it('can start from the example and the guide, also for somebody who has TypeScript', async () => {
    const { dir, open } = setup();
    const plugins = open();
    const folder = join(dir, 'new-plugin');
    cpSync(join(KIT, 'new-plugin'), folder, { recursive: true });
    expect((await run(plugins, 'new-plugin')).running).toEqual(['new-plugin']);
    plugins.allowChanges({ id: 'new-plugin', isAllowed: true });

    const [, tsconfig] = /`tsconfig\.json`[^`]*```json\n(.*?)```/s.exec(
      read(join(KIT, 'AGENTS.md')),
    )!;
    writeFileSync(join(folder, 'tsconfig.json'), tsconfig!);
    // In place of the packages that the guide says to install.
    symlinkSync(join(KIT, 'node_modules'), join(folder, 'node_modules'));
    const check = () =>
      execFileSync(join(folder, 'node_modules/.bin/tsc'), { cwd: folder, encoding: 'utf8' });
    expect(check()).toBe('');
    writeFileSync(join(folder, 'wrong.ts'), "import { openPage } from 'fairuz';\nopenPage(1);\n");
    expect(check).toThrow();
  }, 60_000);

  it('has the data copied before new code runs, also when that is not allowed any more', async () => {
    const { db, backUp, open, put, putOwn } = setup();
    const plugins = open();
    const id = await putOwn(plugins, 'flashcards');
    plugins.start({});
    db.plugins.set(id, { backedUpAt: '2026-12-20T00:00:00.000Z' });
    backUp.mockClear();
    put({ 'deck.css': '' });
    plugins.allowChanges({ id, isAllowed: false });
    await plugins.backUpBeforeChanged({});
    expect(plugins.start({}).running).toEqual([id]);
    expect(backUp).toHaveBeenCalledOnce();
  });

  it('has the data copied also when it changed while Fairuz was closed, or ran without it', async () => {
    const { db, backUp, open, put, putOwn } = setup();
    const id = await putOwn(open(), 'flashcards');
    const old = () => {
      db.plugins.set(id, { backedUpAt: '2026-12-20T00:00:00.000Z' });
      backUp.mockClear();
    };
    const first = open();
    first.start({});
    first.closed();
    old();
    put({ 'deck.css': '' });
    const second = open();
    await second.backUpBeforeChanged({});
    expect(backUp).toHaveBeenCalledOnce();
    expect(second.start({}).running).toEqual([id]);

    old();
    second.start({ withAdded: false });
    put({ 'deck.css': 'p { color: blue }' });
    await second.backUpBeforeChanged({});
    expect(backUp).not.toHaveBeenCalled();
    await second.backUpBeforeChanged({ withAdded: true });
    expect(backUp).toHaveBeenCalledOnce();
    expect(second.start({ withAdded: true }).running).toEqual([id]);
  });

  it('is looked at while it is written, before anybody said yes to it', () => {
    const { looks } = stopClock();
    const onChanged = vi.fn();
    const { open, put } = setup({ onChanged });
    put({ 'plugin.json': '{' });
    const plugins = open();
    expect(plugins.start({}).plugins).toMatchObject([{ problem: { code: 'plugin_unusable' } }]);
    put();
    looks();
    expect(onChanged).toHaveBeenCalled();
    expect(plugins.list().plugins).toMatchObject([{ problem: null, isOn: false }]);
  });

  it('says when its files are others than the window has, and runs them without a question', async () => {
    const { db, dir, backUp, open, putOwn } = setup();
    const plugins = open();
    await putOwn(plugins);
    plugins.start({});
    const isChanged = () => plugins.list().plugins[0]!.isChanged;
    // What an agent writes beside it is no part of it.
    writeFileSync(join(dir, 'verbs/PLAN.md'), 'x');
    writeFileSync(join(dir, 'verbs/errors.txt'), 'x');
    mkdirSync(join(dir, 'verbs/node_modules'));
    writeFileSync(join(dir, 'verbs/node_modules/react.js'), 'x');
    writeFileSync(join(dir, 'verbs/tsconfig.json'), '{}');
    expect(isChanged()).toBe(false);
    const path = join(dir, 'verbs/plugin.json');
    writeFileSync(path, read(path).replace('1.0.0', '1.1.0'));
    expect(isChanged()).toBe(true);

    // The data is copied before that runs, once a day.
    backUp.mockClear();
    await plugins.backUpBeforeChanged({});
    expect(plugins.start({}).running).toEqual(['verbs']);
    expect(isChanged()).toBe(false);
    expect(backUp).not.toHaveBeenCalled();
    db.plugins.set('verbs', { backedUpAt: '2026-12-20T00:00:00.000Z' });
    await plugins.backUpBeforeChanged({});
    expect(backUp).not.toHaveBeenCalled();
    writeFileSync(join(dir, 'verbs/list.ts'), 'export {};');
    await plugins.backUpBeforeChanged({});
    await plugins.backUpBeforeChanged({});
    expect(backUp).toHaveBeenCalledOnce();
  });

  it('gets the API of a newer Fairuz, and keeps its own guide', async () => {
    const { dir, open, putOwn } = setup();
    const plugins = open();
    await putOwn(plugins);
    writeFileSync(join(dir, 'verbs/fairuz.d.ts'), '// old');
    writeFileSync(join(dir, 'verbs/AGENTS.md'), 'Mine');
    plugins.start({});
    expect(read(join(dir, 'verbs/fairuz.d.ts'))).toBe(read(join(KIT, 'fairuz.d.ts')));
    expect(read(join(dir, 'verbs/AGENTS.md'))).toBe('Mine');
  });

  it('is somebody else’s once a file took its place', async () => {
    const { open, json, zip, putOwn } = setup();
    const plugins = open();
    await putOwn(plugins, 'flashcards');
    plugins.start({});
    const { token } = plugins.open(zip({ ...FILES, ...json({ version: '3.0.0' }) }));
    await plugins.add(token);
    expect(plugins.start({})).toMatchObject({
      running: [],
      plugins: [{ isOwn: false, isOn: false, isAgreed: false }],
    });
  });
});

describe('a plugin of somebody else that is on', () => {
  type Change = (at: string, put: (files?: Record<string, string>) => void) => void;
  const write = (path: string, text = 'x') => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  /** On, with something saved, and both looked at while it runs and after Fairuz was closed. */
  const looking = async () => {
    const all = setup();
    // Whatever is changed is changed later than it was put there, by the clock of the disk as well.
    const files = { ...FILES, 'page.html': '<p>' };
    all.put(files);
    const folder = join(all.dir, 'flashcards');
    for (const file of Object.keys(files)) utimesSync(join(folder, file), 1, 1);
    const plugins = all.open({ isServerAgain: true });
    await run(plugins);
    all.deckOf();
    const startAgain = () => all.open({ isServerAgain: true }).start({});
    return { ...all, plugins, folder, startAgain };
  };

  it.each<[string, Change]>([
    ['has code of the same length', (at) => write(join(at, 'deck.css'), 'p { color: tan }')],
    ['has a file more', (at) => write(join(at, 'sub/more.ts'))],
    ['has a file less', (at) => rmSync(join(at, 'page.html'))],
    ['has another name for a file', (at) => renameSync(join(at, 'page.html'), join(at, 'a.html'))],
    ['has code among its types', (at) => write(join(at, 'deck.d.ts'))],
    ['tells the tutor something else', (at) => write(join(at, 'aids/make.md'))],
    ['has code in a folder named like a text', (at) => write(join(at, 'guide.md/word.ts'))],
    ['has code in a folder named like a setting', (at) => write(join(at, 'package.json/word.ts'))],
    [
      'has another version',
      (_, put) => put({ 'plugin.json': JSON.stringify({ ...JSON_OF_DECKS, version: '1.1.0' }) }),
    ],
    [
      'is another one, with the same id and version',
      (at, put) => {
        renameSync(at, `${at}-away`);
        put({ 'deck.tsx': 'export const Deck = () => <b>Mine now</b>;' });
      },
    ],
    [
      'is reached by a link to another one',
      (at, put) => {
        renameSync(at, `${at}-away`);
        put({ 'deck.tsx': 'export const Deck = () => <b>Mine now</b>;' });
        renameSync(at, `${at}-other`);
        symlinkSync(`${at}-other`, at);
      },
    ],
  ])('is off and asks again once it %s', async (_, change) => {
    const off = { id: 'flashcards', isOn: false, isAgreed: false, isChanged: false };
    // While Fairuz is closed.
    const one = await looking();
    const seen = yesTo(one.plugins);
    change(one.folder, one.put);
    const started = one.startAgain();
    expect(started.running).toEqual([]);
    expect(started.plugins.find(({ id }) => id === 'flashcards')).toMatchObject(off);
    expect(one.startAgain().running).toEqual([]);

    // While it runs, which counts once somebody looks.
    const { plugins, folder, put, db, backUp } = await looking();
    change(folder, put);
    const { plugins: all } = plugins.list();
    expect(all.find(({ id }) => id === 'flashcards')).toMatchObject(off);
    expect(db.isPluginOn('flashcards')).toBe(false);
    expect(plugins.file('fairuz-plugin://flashcards/plugin.tsx?module')).toBeNull();
    expect(plugins.start({}).running).toEqual([]);
    // Yes to what was there before is no yes to this.
    await expect(plugins.turnOn(seen)).rejects.toMatchObject({
      notice: { code: 'plugin_changed' },
    });
    expect((await run(plugins)).running).toEqual(['flashcards']);
    expect(backUp).toHaveBeenCalledTimes(2);
  });

  it('is off also when its folder was away in between, whatever was saved', async () => {
    const { folder, put, startAgain } = await looking();
    rmSync(folder, { recursive: true });
    expect(startAgain()).toMatchObject({ running: [], plugins: [{ isThere: false }] });
    put();
    const other = { isOn: false, isAgreed: false, saved: ONE_DECK };
    expect(startAgain()).toMatchObject({ running: [], plugins: [other] });
  });

  it.each<[string, Change]>([
    ['was away and is back', (at) => renameSync(`${at}-away`, at)],
    [
      'has things beside it that never run',
      (at) => {
        renameSync(`${at}-away`, at);
        const beside = ['README.md', 'errors.txt', 'package.json', 'fairuz.d.ts'];
        const ofTheSystem = ['.DS_Store', 'Thumbs.db', 'desktop.ini', 'sub/Desktop.ini'];
        for (const file of [...beside, ...ofTheSystem, 'node_modules/a/index.js']) {
          write(join(at, file));
        }
      },
    ],
  ])('goes on without a question when it %s', async (_, change) => {
    const { plugins, folder, put, startAgain, backUp } = await looking();
    renameSync(folder, `${folder}-away`);
    startAgain();
    change(folder, put);
    expect(startAgain().running).toEqual(['flashcards']);
    expect(plugins.list().plugins).toMatchObject([{ isOn: true, isAgreed: true }]);
    expect(backUp).toHaveBeenCalledOnce();
  });

  it('says why it is off until it is on again, and once for each change that it is news', async () => {
    const { plugins, folder, put, startAgain, db } = await looking();
    const why = () => startAgain().plugins[0]!.offByChange;
    expect(why()).toBeNull();
    const other = () => put({ 'deck.tsx': 'export const Deck = () => <b>Mine now</b>;' });
    other();
    expect(why()).toBe('new');
    // Nobody has seen it yet.
    expect(why()).toBe('new');
    const { id, files } = plugins.list().plugins[0]!;
    plugins.told({ plugins: [{ id, files: files! }] });
    expect(why()).toBe('told');
    expect(why()).toBe('told');
    rmSync(join(folder, 'page.html'));
    expect(why()).toBe('new');

    await run(plugins);
    expect(why()).toBeNull();
    // What they do themselves needs no explanation.
    other();
    write(join(folder, 'more.ts'));
    plugins.turnOff(id);
    expect(why()).toBeNull();
    expect(db.plugins.get(id)!.toldFiles).toBeNull();
  });

  it('says why also when it had saved nothing and its folder was away for a moment', async () => {
    const { db, dir, open, put } = setup();
    put();
    const startAgain = () => open({ isServerAgain: true }).start({});
    const plugins = open({ isServerAgain: true });
    await run(plugins);
    const folder = join(dir, 'flashcards');
    renameSync(folder, join(dir, '.away'));
    // Fairuz looks meanwhile, and says nothing of it.
    expect(plugins.list().plugins).toEqual([]);
    expect(startAgain()).toMatchObject({ plugins: [], running: [] });
    put({ 'plugin.json': JSON.stringify({ ...JSON_OF_DECKS, version: '1.1.0' }) });
    const off = { isOn: false, isAgreed: false, offByChange: 'new' };
    expect(startAgain()).toMatchObject({ plugins: [off], running: [] });
    // The one they said yes to goes on by itself, as where something was saved.
    rmSync(folder, { recursive: true });
    startAgain();
    renameSync(join(dir, '.away'), folder);
    expect(startAgain().running).toEqual(['flashcards']);

    // One that they turned off is forgotten with its folder, and so is one they removed.
    plugins.turnOff('flashcards');
    renameSync(folder, join(dir, '.away'));
    startAgain();
    expect(db.plugins.get('flashcards')).toBeNull();
    renameSync(join(dir, '.away'), folder);
    await run(plugins);
    await plugins.remove('flashcards', false);
    expect(db.plugins.get('flashcards')).toBeNull();
  });

  it('is news again when the same files come back after others', async () => {
    const { plugins, folder, startAgain } = await looking();
    const why = () => startAgain().plugins[0]!.offByChange;
    const file = join(folder, 'page.html');
    renameSync(file, join(folder, 'other.html'));
    const { id, files } = plugins.list().plugins[0]!;
    plugins.told({ plugins: [{ id, files: files! }] });
    expect(why()).toBe('told');
    renameSync(join(folder, 'other.html'), file);
    expect(why()).toBeNull();
    renameSync(file, join(folder, 'other.html'));
    expect(why()).toBe('new');
  });

  it('gives the window nothing that could become another one unseen', async () => {
    const { plugins, folder } = await looking();
    for (const file of ['node_modules/a/index.js', '.lib/a.js', '.a.js', 'fairuz.d.ts']) {
      write(join(folder, file), '1');
      expect(plugins.file(`fairuz-plugin://flashcards/${file}`)).toBeNull();
      expect(plugins.file(`fairuz-plugin://flashcards/${file}?module`)).toBeNull();
    }
    symlinkSync(join(folder, '.a.js'), join(folder, 'a.js'));
    symlinkSync(join(folder, '.lib'), join(folder, 'lib'));
    expect(plugins.file('fairuz-plugin://flashcards/a.js')).toBeNull();
    expect(plugins.file('fairuz-plugin://flashcards/lib/a.js')).toBeNull();
  });
});

describe('what is in the folder of plugins', () => {
  it('can be anything, and Fairuz starts all the same', async () => {
    const { root, dir, open, put } = setup();
    put();
    symlinkSync(join(dir, 'itself'), join(dir, 'itself'));
    symlinkSync(join(root, 'nowhere'), join(dir, 'nowhere'));
    writeFileSync(join(dir, 'a-file'), '');
    // One that was left half unpacked and can't be deleted.
    mkdirSync(join(dir, '.new-1'));
    writeFileSync(join(dir, '.new-1/x'), '');
    chmodSync(join(dir, '.new-1'), 0o500);
    undo.push(() => chmodSync(join(dir, '.new-1'), 0o700));
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const plugins = open();
    expect(plugins.list().plugins.map(({ id }) => id)).toEqual(['flashcards']);
    expect((await run(plugins)).running).toEqual(['flashcards']);
    said.mockRestore();
  });

  it('is still theirs when its folder was away, and nothing is said of it meanwhile', async () => {
    const { root, dir, open, putOwn } = setup();
    const plugins = open();
    const id = await putOwn(plugins);
    expect(plugins.start({}).running).toEqual([id]);
    renameSync(join(dir, id), join(root, 'away'));
    expect(plugins.list().plugins).toEqual([]);
    renameSync(join(root, 'away'), join(dir, id));
    expect(plugins.list().plugins).toMatchObject([{ id, isOwn: true, isOn: true }]);
    // Once they removed it, it is forgotten.
    await plugins.remove(id, false);
    expect(plugins.list().plugins).toEqual([]);
    expect(open().list().plugins).toEqual([]);
  });

  it('is asked about when another one stands where theirs was', async () => {
    const { root, dir, open, put, putOwn } = setup();
    const id = await putOwn(open(), 'flashcards');
    // Without the question about a window that was not closed.
    const startAgain = () => open({ isServerAgain: true }).start({});
    expect(startAgain().running).toEqual([id]);
    // Changing it is what it is for, also while Fairuz is closed.
    writeFileSync(join(dir, id, 'deck.css'), '');
    expect(startAgain().running).toEqual([id]);

    renameSync(join(dir, id), join(root, 'away'));
    expect(startAgain()).toMatchObject({ plugins: [], running: [] });
    renameSync(join(root, 'away'), join(dir, id));
    expect(startAgain().running).toEqual([id]);

    renameSync(join(dir, id), join(root, 'away'));
    startAgain();
    put();
    const theirs = { id, isOwn: false, isOn: false, isAgreed: false };
    expect(startAgain()).toMatchObject({ plugins: [theirs], running: [] });
    expect(startAgain()).toMatchObject({ plugins: [theirs], running: [] });
    expect((await run(open({ isServerAgain: true }))).running).toEqual([id]);
  });

  it.each([true, false])('is changed by them as they like (on: %s)', async (isOn) => {
    const { root, dir, open, putOwn } = setup();
    const plugins = open();
    const id = await putOwn(plugins);
    if (!isOn) plugins.turnOff(id);
    plugins.start({});
    const theirs = { id, isOwn: true, isAgreed: true, isOn };
    const change = () => writeFileSync(join(dir, id, 'list.ts'), `// ${Math.random()}`);
    change();
    expect(plugins.list().plugins).toMatchObject([theirs]);
    // Moved away and back, with the last change in it.
    renameSync(join(dir, id), join(root, 'away'));
    expect(plugins.list().plugins).toEqual([]);
    renameSync(join(root, 'away'), join(dir, id));
    expect(plugins.list().plugins).toMatchObject([theirs]);
    expect((await run(plugins, id)).running).toEqual([id]);
  });

  it.each([true, false])('is not theirs once it was away and changed (on: %s)', async (isOn) => {
    const { root, dir, backUp, open, put, putOwn } = setup();
    const plugins = open();
    const id = await putOwn(plugins, 'flashcards');
    if (!isOn) plugins.turnOff(id);
    plugins.start({});
    renameSync(join(dir, id), join(root, 'away'));
    plugins.list();
    put();
    const offByChange = isOn ? 'new' : null;
    const other = { id, isOwn: false, isAgreed: false, isOn: false, offByChange };
    expect(plugins.list().plugins).toMatchObject([other]);
    backUp.mockClear();
    expect((await run(plugins)).running).toEqual([id]);
    expect(plugins.list().plugins).toMatchObject([
      { ...other, isAgreed: true, isOn: true, offByChange: null },
    ]);
    expect(backUp).toHaveBeenCalledOnce();
  });

  it('is asked about also where that happens while it runs', async () => {
    const { root, dir, open, put, putOwn } = setup();
    const plugins = open();
    const id = await putOwn(plugins, 'flashcards');
    plugins.start({});
    renameSync(join(dir, id), join(root, 'away'));
    plugins.list();
    put();
    expect(plugins.list().plugins).toMatchObject([{ isOn: false, isOwn: false }]);
    expect(plugins.file(`fairuz-plugin://${id}/plugin.tsx?module`)).toBeNull();
  });

  it('is looked at also beside one that can’t be read, and through a link', async () => {
    const { looks } = stopClock();
    const onChanged = vi.fn();
    const { root, dir, open, put, errors, db } = setup({ onChanged });
    put();
    // Where somebody keeps it, with a link to it among the plugins.
    renameSync(join(dir, 'flashcards'), join(root, 'mine'));
    symlinkSync(join(root, 'mine'), join(dir, 'flashcards'));
    symlinkSync(join(root, 'mine'), join(root, 'mine/round'));
    mkdirSync(join(dir, 'closed/inside'), { recursive: true });
    chmodSync(join(dir, 'closed'), 0o000);
    undo.push(() => chmodSync(join(dir, 'closed'), 0o700));
    const plugins = open();
    db.plugins.set('flashcards', { isOwn: true });
    await run(plugins);
    writeFileSync(join(root, 'mine/deck.tsx'), 'export const Deck = () => <p>;');
    looks();
    expect(errors()).toMatch(/deck\.tsx/);
    expect(onChanged).toHaveBeenCalled();
  });

  it('can be no folder at all', () => {
    const { root, open } = setup();
    writeFileSync(join(root, 'a-file'), '');
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(open({ dir: join(root, 'a-file') }).start({})).toMatchObject({ plugins: [] });
    said.mockRestore();
  });

  it('can have the name of one of ours, which keeps all that it saved', async () => {
    const { db, trashed, open, put, json, deckOf } = setup();
    const board = deckOf('whiteboards');
    put(json({ id: 'whiteboards' }), 'whiteboards');
    const plugins = open();
    expect(plugins.list().plugins).toMatchObject([
      { id: 'whiteboards', problem: { code: 'plugin_unusable' }, saved: [] },
    ]);
    await plugins.remove('whiteboards', true);
    expect(trashed).toHaveLength(1);
    expect(db.items.get(board.id)).not.toBeNull();
    expect(plugins.list().plugins).toEqual([]);
  });

  it('can be from before a plugin of ours had that name', async () => {
    const { db, open, put, deckOf } = setup();
    put();
    await run(open());
    const deck = deckOf();
    const ours = new PluginRegistry([], [{ id: 'flashcards', name: 'Flashcards' }]);
    const plugins = open({ registry: ours });
    expect(plugins.start({})).toMatchObject({ running: [], plugins: [{ saved: [] }] });
    expect(db.isPluginOn('flashcards')).toBe(true);
    await plugins.remove('flashcards', true);
    expect(db.items.get(deck.id)).not.toBeNull();
    expect(db.isPluginOn('flashcards')).toBe(true);
  });

  it('says in words for the learner what they can do something about', () => {
    const { dir, open, put, json } = setup();
    put(json({ id: 'newer', fairuz: '0.10.0', somethingNew: true }), 'newer');
    put(json({ id: 'later', api: 2, somethingNew: true }), 'later');
    put(json({ id: 'older', api: 0 }), 'older');
    mkdirSync(join(dir, 'empty'));
    const codes = open()
      .list()
      .plugins.map(({ id, problem }) => [id, problem?.code]);
    expect(Object.fromEntries(codes)).toEqual({
      newer: 'plugin_needs_newer_fairuz',
      later: 'plugin_needs_newer_fairuz',
      older: 'plugin_too_old',
      empty: 'plugin_not_one',
    });
  });
});

describe('the files of a plugin', () => {
  it('go to the window as scripts that get what they need, with their lines where they were', async () => {
    const { root, open, put } = setup();
    put({
      'sounds/ding.mp3': 'ding',
      'page.html': '<script src="page.js"></script>',
      'page.js': '1',
    });
    writeFileSync(join(root, 'secret.txt'), 'secret');
    const plugins = open();
    await run(plugins);
    const get = (file: string) => plugins.file(`fairuz-plugin://flashcards/${file}`);
    const main = get('plugin.tsx?module');
    if (!main || !('script' in main)) throw new Error('It is no script.');
    const made: unknown[] = [];
    runInNewContext(main.script, {
      __fairuzPlugin: (...args: unknown[]) => made.push(args),
    });
    expect(made).toEqual([
      [
        'flashcards',
        'plugin.tsx',
        { './deck': 'deck.tsx', './deck.css': 'deck.css' },
        expect.any(Function),
      ],
    ]);
    expect(main.script.split('\n')[4]).toContain('definePlugin');
    expect(get('words.json?module')).toEqual({
      script: expect.stringContaining('module.exports = ["ser","ir"];') as string,
    });

    // Without being asked for as a part of the plugin, each is what it is: for its pages.
    const path = (file: string) => ({
      path: expect.stringMatching(`flashcards/${file}$`) as string,
    });
    expect(get('page.js')).toEqual(path('page.js'));
    expect(get('sounds/ding.mp3')).toEqual(path('sounds/ding.mp3'));
    expect(get('deck.css')).toEqual(path('deck.css'));

    // Nothing from outside its folder, however it is asked for.
    symlinkSync(join(root, 'secret.txt'), join(root, 'plugins/flashcards/link.txt'));
    for (const file of ['link.txt', '..%2F..%2Fsecret.txt', 'no.tsx?module', '', '%00']) {
      expect(get(file)).toBeNull();
    }
    expect(plugins.file('fairuz-plugin://whiteboards/plugin.tsx')).toBeNull();
  });

  it('find what they import also when that came later than they did', async () => {
    const { dir, open, put } = setup();
    put();
    const plugins = open();
    await run(plugins);
    rmSync(join(dir, 'flashcards/words.json'));
    const script = () => {
      const found = plugins.file('fairuz-plugin://flashcards/deck.tsx?module');
      return found && 'script' in found ? found.script : '';
    };
    // It is asked for as the window runs it, which then says that it is not there.
    expect(script()).toContain('"deck.tsx",{},');
    writeFileSync(join(dir, 'flashcards/words.json'), '[]');
    expect(script()).toContain('"deck.tsx",{"./words.json":"words.json"},');
  });

  it('are made again when they changed, and a finished library goes as it is', async () => {
    const { open, put } = setup();
    // As a bundler makes one: not to be read as anything else.
    const library = 'var a = <never read>;'.replace('<never read>', '1') + ' module.exports = a;';
    put({
      'lib.cjs': library,
      'deck.tsx': "import one from './lib.cjs';\nexport const Deck = one;",
    });
    const plugins = open();
    await run(plugins);
    const script = (file: string) => {
      const found = plugins.file(`fairuz-plugin://flashcards/${file}?module`);
      return found && 'script' in found ? found.script : '';
    };
    expect(script('lib.cjs')).toContain(`{${library}\n});`);
    expect(script('deck.tsx')).toContain('"./lib.cjs":"lib.cjs"');
    put({ 'deck.tsx': 'export const Deck = () => <b>new</b>;' });
    expect(script('deck.tsx')).toContain('new');
  });
});

describe('a file with a plugin in it', () => {
  it('is added off, wherever in the file the folder is, without what others left there', async () => {
    const { db, dir, open, zip, errorsFile } = setup();
    const plugins = open();
    const others = { '.git/config': 'x', 'errors.txt': 'old', 'sub/page.html': '<p>' };
    const { token, ...opened } = plugins.open(zip({ ...FILES, ...others }, 'flashcards-main/'));
    expect(opened).toEqual({
      id: 'flashcards',
      plugin: { name: JSON_OF_DECKS.name, version: '1.0.0', author: 'Somebody' },
      files: expect.any(String) as string,
      replaces: null,
    });
    // Nothing is there before they said so.
    expect(plugins.start({}).plugins).toEqual([]);
    await plugins.add(token);
    expect(plugins.list().plugins).toMatchObject([
      { id: 'flashcards', isOn: false, problem: null },
    ]);
    expect(existsSync(join(dir, 'flashcards/sub/page.html'))).toBe(true);
    expect(existsSync(join(dir, 'flashcards/.git'))).toBe(false);
    expect(errorsFile()).not.toContain('old');
    expect(db.isPluginOn('flashcards')).toBe(false);
    // They are asked about what was in the file, and that is what is there now.
    expect(yesTo(plugins).files).toBe(opened.files);
    // Once.
    await expect(plugins.add(token)).rejects.toThrow();
  });

  it('is added also when a virus scanner still looks at what came out of it', async () => {
    const { open, zip } = setup();
    const plugins = open();
    const { token } = plugins.open(zip(FILES));
    renameErrors.push('EPERM', 'EBUSY');
    await plugins.add(token);
    expect(renameErrors).toEqual([]);
    expect(plugins.list().plugins).toMatchObject([{ id: 'flashcards', problem: null }]);
  });

  it('takes the place of the one with its id, which goes to the trash, and asks again', async () => {
    const { db, trashed, backUp, open, put, json, zip, deckOf } = setup();
    put();
    const plugins = open();
    await run(plugins);
    deckOf();
    const next = { ...FILES, ...json({ author: 'Somebody else' }) };
    const { token, replaces } = plugins.open(zip(next));
    expect(replaces).toMatchObject({ version: '1.0.0', author: 'Somebody' });
    await plugins.add(token);
    expect(trashed).toHaveLength(1);
    // The same number does not make it the same plugin.
    expect(plugins.start({})).toMatchObject({
      running: [],
      plugins: [
        { isOn: false, isAgreed: false, json: { author: 'Somebody else' }, saved: ONE_DECK },
      ],
    });
    expect(db.isPluginOn('flashcards')).toBe(false);
    await run(plugins);
    expect(backUp).toHaveBeenCalledTimes(2);
  });

  it('takes the place of a broken one only after a question, and of one nobody could read', async () => {
    const { trashed, open, put, zip } = setup();
    put({ 'plugin.json': '{' });
    const plugins = open();
    const { token, replaces } = plugins.open(zip(FILES));
    expect(replaces).toEqual({ name: { en: 'flashcards' }, version: null });
    await plugins.add(token);
    expect(trashed).toHaveLength(1);
    // It is named as it was when it could be read last.
    put({ 'plugin.json': '{' });
    expect(plugins.open(zip(FILES)).replaces).toMatchObject({ version: '1.0.0' });
  });

  it('changes nothing when the old folder can’t be moved to the trash', async () => {
    const { open, put, json, zip } = setup({ trash: async () => false });
    put();
    const plugins = open();
    await run(plugins);
    const { token } = plugins.open(zip({ ...FILES, ...json({ version: '2.0.0' }) }));
    await expect(plugins.add(token)).rejects.toMatchObject({
      notice: { code: 'plugin_not_trashed' },
    });
    expect(plugins.start({})).toMatchObject({
      running: ['flashcards'],
      plugins: [{ json: { version: '1.0.0' } }],
    });
  });

  it('shows both also where the old one was removed and left something behind', async () => {
    const { open, put, json, zip, deckOf } = setup();
    put();
    const plugins = open();
    await run(plugins);
    deckOf();
    await plugins.remove('flashcards', false);
    const { replaces } = plugins.open(zip({ ...FILES, ...json({ author: 'Somebody else' }) }));
    expect(replaces).toMatchObject({ version: '1.0.0', author: 'Somebody' });
  });

  it.each<[string, Record<string, string>, RegExp]>([
    ['has a file and a folder with one name', { ...FILES, a: 'x', 'a/b': 'x' }, /both a file and/],
    ['leads out of its folder', { ...FILES, '../../out.txt': 'x' }, /can't be used: /],
    [
      'has a plugin that can’t be used',
      { ...FILES, 'cards.svg': '', 'plugin.json': '{}' },
      /plugin\.json/,
    ],
    ['has code that can’t be read', { ...FILES, 'deck.tsx': 'let' }, /^deck\.tsx/],
  ])('is refused when it %s, and leaves nothing behind', (_, files, says) => {
    const { root, dir, open, zip } = setup();
    const plugins = open();
    expect(() => plugins.open(zip(files))).toThrow(
      expect.objectContaining({
        notice: expect.objectContaining({
          code: 'plugin_unusable',
          detail: expect.stringMatching(says) as string,
        }) as object,
      }),
    );
    expect(readdirSync(dir)).toEqual([]);
    expect(existsSync(join(root, 'out.txt'))).toBe(false);
  });

  it('is refused when there is no plugin in it', () => {
    const { root, open, zip } = setup();
    const path = join(root, 'plugin.zip');
    writeFileSync(path, 'not a zip');
    const plugins = open();
    for (const file of [path, zip({ 'readme.txt': 'hi' })]) {
      expect(() => plugins.open(file)).toThrow(
        expect.objectContaining({ notice: expect.objectContaining({ code: 'plugin_not_one' }) }),
      );
    }
  });

  it('is refused when more comes out of it than it says', () => {
    const { root, dir, open } = setup();
    // A megabyte of nothing, 201 times. Packing all of it at once takes seconds.
    const piece = deflateRawSync(Buffer.alloc(1_000_000), { finishFlush: constants.Z_FULL_FLUSH });
    const packed = Buffer.concat([...Array.from({ length: 201 }, () => piece), deflateRawSync('')]);
    const big = zipSync({ 'plugin.json': strToU8('{}'), 'a.txt': packed }, { level: 0 });
    const says = new DataView(big.buffer, big.byteOffset);
    // Where each file begins, and in the list at the end, is how it is packed and how large it is.
    for (let at = 0; at + 28 < big.length; at++) {
      const sign = says.getUint32(at, true);
      const size = sign === 0x04034b50 ? 22 : sign === 0x02014b50 ? 24 : null;
      if (!size || says.getUint32(at + size, true) < 1_000) continue;
      says.setUint16(at + size - 14, 8, true);
      says.setUint32(at + size, 10, true);
    }
    const path = join(root, 'plugin.zip');
    writeFileSync(path, big);
    expect(() => open().open(path)).toThrow(
      expect.objectContaining({ notice: expect.objectContaining({ code: 'plugin_too_large' }) }),
    );
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('a plugin saved as a file', () => {
  it('can be added by somebody else, without what is only there for writing it', async () => {
    const { root, open, put } = setup();
    put({
      'aids/make.md': 'One fact a card.',
      'README.md': 'Hello',
      'node_modules/react/index.js': 'no',
      '.git/config': 'no',
      'fairuz.d.ts': 'no',
    });
    const plugins = open();
    await run(plugins);
    plugins.failed({ id: 'flashcards', text: 'On purpose' });
    const path = plugins.saveAsFile('flashcards', join(root, 'exports'));
    expect(path).toBe(join(root, 'exports', 'flashcards-1.0.0.zip'));
    const names = Object.keys(unzipSync(readFileSync(path)));
    expect(names.sort()).toEqual(
      [...Object.keys(FILES), 'README.md', 'aids/make.md']
        .map((name) => `flashcards/${name}`)
        .sort(),
    );

    const other = setup().open();
    await other.add(other.open(path).token);
    expect(other.list().plugins).toMatchObject([{ id: 'flashcards', problem: null }]);
  });

  it('takes the place of the file from before, and is not made of one that nobody can read', () => {
    const { root, open, put } = setup();
    put();
    put({ 'plugin.json': '{' }, 'broken');
    const plugins = open();
    const folder = join(root, 'exports');
    plugins.saveAsFile('flashcards', folder);
    plugins.saveAsFile('flashcards', folder);
    expect(readdirSync(folder)).toEqual(['flashcards-1.0.0.zip']);
    expect(() => plugins.saveAsFile('broken', folder)).toThrow();
    expect(() => plugins.saveAsFile('gone', folder)).toThrow();
  });
});

describe('removing a plugin', () => {
  it('keeps what it saved, with its words, and brings all back with the plugin, off', async () => {
    const { db, trashed, open, put, deckOf } = setup();
    put();
    const plugins = open();
    await run(plugins);
    const deck = deckOf();
    await plugins.remove('flashcards', false);
    expect(trashed).toHaveLength(1);
    expect(plugins.start({})).toMatchObject({
      running: [],
      plugins: [
        {
          id: 'flashcards',
          isThere: false,
          isOn: false,
          json: { name: { en: 'Flashcards' } },
          saved: ONE_DECK,
        },
      ],
    });
    // It is off, and not one of ours that nobody turned off.
    expect(db.isPluginOn('flashcards')).toBe(false);
    expect(db.items.get(deck.id)).not.toBeNull();

    put();
    expect(plugins.start({})).toMatchObject({
      running: [],
      plugins: [{ isThere: true, isOn: false }],
    });

    await plugins.remove('flashcards', true);
    expect(db.items.get(deck.id)).toBeNull();
    expect(plugins.list().plugins).toEqual([]);
    // Nothing is known of it any more, but its code is in the window until that starts again.
    expect(db.isPluginOn('flashcards')).toBe(false);
  });
});

describe('when something broke', () => {
  it('asks before any of them loads, once Fairuz was not closed properly', async () => {
    const { open, put } = setup();
    put();
    const first = open();
    await run(first);
    // The window starts again as often as it likes.
    expect(first.start({}).mustAsk).toBe(false);
    first.close();

    const second = open();
    expect(second.start({})).toMatchObject({ mustAsk: true, running: [] });
    // Closed at the question: it is still to be answered.
    second.closed();
    const third = open();
    expect(third.start({})).toMatchObject({ mustAsk: true, running: [] });
    expect(third.file('fairuz-plugin://flashcards/plugin.tsx')).toBeNull();
    expect(third.start({ withAdded: false })).toMatchObject({ mustAsk: false, running: [] });
    expect(third.list()).toMatchObject({ isPaused: true, plugins: [{ isOn: true }] });
    // It stays so when the window starts again, until they say otherwise.
    expect(third.start({}).running).toEqual([]);
    expect(third.start({ withAdded: true }).running).toEqual(['flashcards']);
    third.closed();

    expect(open().start({})).toMatchObject({ mustAsk: false, running: ['flashcards'] });
  });

  it('does not ask when only the server stopped and is back', async () => {
    const { open, put } = setup();
    put();
    await run(open());
    expect(open({ isServerAgain: true }).start({})).toMatchObject({
      mustAsk: false,
      running: ['flashcards'],
    });
    // The next start of Fairuz still knows that nobody closed it.
    expect(open().start({}).mustAsk).toBe(true);
  });

  it('says when the added ones are left out and when not any more, for the next server', async () => {
    const onPaused = vi.fn();
    const { open, put } = setup({ onPaused });
    put();
    const plugins = open();
    await run(plugins);
    expect(onPaused).not.toHaveBeenCalled();
    plugins.start({ withAdded: false });
    plugins.start({});
    expect(onPaused.mock.calls).toEqual([[true]]);
    plugins.start({ withAdded: true });
    plugins.onWindow('without');
    expect(onPaused.mock.calls).toEqual([[true], [false], [true]]);
  });

  it('asks also where Fairuz goes on after a window that hung', async () => {
    const { open, put } = setup();
    put();
    const plugins = open();
    await run(plugins);
    plugins.closed();
    plugins.onWindow('closed');
    expect(plugins.start({})).toMatchObject({ mustAsk: false, running: ['flashcards'] });
    // This one could not say that it closes.
    plugins.onWindow('closed');
    expect(plugins.start({})).toMatchObject({ mustAsk: true, running: [] });
  });

  it('starts without them when the shell says so, whatever the page is like', async () => {
    const { open, put } = setup();
    put();
    const plugins = open();
    await run(plugins);
    plugins.onWindow('without');
    // Nothing changes for the window that is still there.
    expect(plugins.file('fairuz-plugin://flashcards/plugin.tsx')).not.toBeNull();
    plugins.onWindow('closed');
    expect(plugins.start({})).toMatchObject({ mustAsk: false, running: [] });
    expect(plugins.list()).toMatchObject({ isPaused: true, plugins: [{ isOn: true }] });
  });

  it('starts without them, and without a question, when it is told to', async () => {
    const { open, put } = setup();
    put();
    await run(open());
    const plugins = open({ isPaused: true });
    expect(plugins.start({})).toMatchObject({ mustAsk: false, running: [] });
    expect(plugins.list().isPaused).toBe(true);
  });

  it('writes down what the window says, until the window starts again', async () => {
    const { db, open, put, errors } = setup();
    put();
    const plugins = open();
    await run(plugins);
    const text =
      'TypeError: cards is undefined\n    at Deck (fairuz-plugin://flashcards/deck.tsx:5:12)';
    plugins.failed({ id: 'flashcards', text });
    plugins.failed({ id: 'flashcards', text });
    expect(errors()?.split(text)).toHaveLength(2);
    expect(db.isPluginOn('flashcards')).toBe(true);
    plugins.start({});
    expect(errors()).toBeNull();

    // Its code did not load, so there is nothing that could run its tools.
    plugins.failed({ id: 'flashcards', text, isLoading: true });
    expect(db.isPluginOn('flashcards')).toBe(false);
    expect(errors()).toContain(text);
    // They wanted it on, and Settings says why it is not there.
    expect(plugins.list().plugins).toMatchObject([
      { isOn: true, problem: { code: 'plugin_unusable', detail: text } },
    ]);
    // That says nothing about the next time.
    expect(plugins.start({}).running).toEqual(['flashcards']);
  });

  it('can be put right after it did not load, and is offered to be loaded again', async () => {
    const { db, open, put, errors, errorsFile } = setup();
    put();
    const plugins = open();
    db.plugins.set('flashcards', { isOwn: true });
    await run(plugins);
    // The window says it: its code does not have the tool that `plugin.json` names.
    const text = 'plugin.json has the tool “flashcards_add”, and plugin.tsx does not.';
    plugins.failed({ id: 'flashcards', text, isLoading: true });
    const now = () => plugins.list().plugins[0]!;
    expect(now()).toMatchObject({ isChanged: false, problem: { detail: text } });
    expect(errors()).toContain(text);
    put({ 'deck.tsx': 'export const Deck = () => null;' });
    expect(now()).toMatchObject({ isChanged: true, problem: null });
    expect(errors()).toBeNull();
    expect(errorsFile()).toContain('It does not run until somebody presses the reload button.');
    expect(plugins.start({}).running).toEqual(['flashcards']);
    expect(now().isChanged).toBe(false);
  });

  it.each([
    ['its code', { 'deck.tsx': 'export const Deck = () => <p>;' }],
    ['plugin.json', { 'plugin.json': '{ "id": ' }],
  ])('is offered as well when %s was wrong as the window started', async (_, wrong) => {
    const { db, open, put } = setup();
    put();
    const plugins = open();
    db.plugins.set('flashcards', { isOwn: true });
    await run(plugins);
    put(wrong);
    expect(plugins.start({}).running).toEqual([]);
    const now = () => plugins.list().plugins[0]!;
    expect(now().isChanged).toBe(false);
    // Still wrong, and in another way.
    put({ 'deck.tsx': 'export const Deck = (' });
    expect(now()).toMatchObject({ isChanged: true, problem: { code: 'plugin_unusable' } });
    put({ 'deck.tsx': 'export const Deck = () => null; ' });
    expect(now()).toMatchObject({ isChanged: true, problem: null });
    // Not while they started without plugins, or have it off.
    plugins.turnOff('flashcards');
    expect(now().isChanged).toBe(false);
  });

  it('says that nothing is wrong, what was looked at and when, and what runs', async () => {
    const { db, dir, open, put, errorsFile } = setup();
    put();
    const plugins = open();
    db.plugins.set('flashcards', { isOwn: true });
    // Not a word of it before it is known to Fairuz.
    await run(plugins);
    const time = '\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d';
    const looked = (runs: string) =>
      new RegExp(
        `^Nothing wrong\\.\n\nFairuz 0\\.2\\.0 looked at ${time} at plugin\\.json, plugin\\.tsx, .*deck\\.tsx.*\\. ${runs}`,
      );
    expect(errorsFile()).toMatch(looked('It runs with these files'));
    // Looking again at the same files is no news.
    const file = join(dir, 'flashcards/errors.txt');
    utimesSync(file, 1, 1);
    plugins.list();
    expect(statSync(file).mtimeMs).toBe(1_000);
    put({ 'deck.tsx': 'export const Deck = () => null;' });
    plugins.list();
    expect(errorsFile()).toMatch(looked('What runs is from before the last change'));
    plugins.turnOff('flashcards');
    plugins.start({});
    expect(errorsFile()).toMatch(
      /^Nothing wrong\.\n\nFairuz 0\.2\.0 looked at .* It does not run\.\n$/,
    );
  });

  it('says what is wrong as soon as a file is saved', async () => {
    const { looks } = stopClock();
    const onChanged = vi.fn();
    const { open, put, errors, db } = setup({ onChanged });
    put();
    const plugins = open();
    // Only of their own: nobody writes the others while they run.
    db.plugins.set('flashcards', { isOwn: true });
    await run(plugins);
    put({ 'deck.tsx': 'export const Deck = () => <p>;' });
    looks();
    expect(errors()).toMatch(/deck\.tsx/);
    expect(onChanged).toHaveBeenCalled();
    // What runs stays as it is until the window starts again.
    expect(plugins.file('fairuz-plugin://flashcards/plugin.tsx')).not.toBeNull();
    put();
    looks();
    expect(errors()).toBeNull();
  });
});

describe('what the code imports', () => {
  const said = async (files: Record<string, string>) => {
    const { db, open, put, errors } = setup();
    put();
    const plugins = open();
    db.plugins.set('flashcards', { isOwn: true });
    await run(plugins);
    put(files);
    plugins.list();
    return errors();
  };
  const NOT_THERE = (name: string) => `deck.tsx:2: There is no “${name}”.`;

  it.each(['./nope', 'node:fs', 'https://esm.sh/dayjs', 'dayjs'])(
    'has to be there when a file is saved: %s',
    async (name) => {
      const code = `// Two lines.\nimport thing from '${name}';\nexport const Deck = () => thing;`;
      expect(await said({ 'deck.tsx': code })).toContain(NOT_THERE(name));
      const later = `// Two lines.\nexport const Deck = () => void import('${name}');`;
      expect(await said({ 'deck.tsx': later })).toContain(NOT_THERE(name));
    },
  );

  it('can’t be what is only beside the plugin, and says so', async () => {
    for (const file of ['node_modules/dayjs/index.js', '.lib/dayjs.js']) {
      const code = `import day from './${file}';\nexport const Deck = () => day;`;
      expect(await said({ [file]: 'module.exports = 1;', 'deck.tsx': code })).toContain(
        `deck.tsx:1: There is no “./${file}”. Nothing in “node_modules”, or in what begins`,
      );
    }
  });

  it('has to be something that fairuz has', async () => {
    const code = `import { Button, Checkbox, type Item, ItemViewProps } from 'fairuz';
import * as all from 'fairuz';
export const Deck = (props: ItemViewProps) => (
  <Button>{all.getWords().language}<Checkbox /></Button>
);`;
    expect(await said({ 'deck.tsx': code })).toContain('deck.tsx:4: “fairuz” has no “Checkbox”.');
    const app =
      "import { server, shop } from 'fairuz/app';\nexport const Deck = () => shop(server);";
    expect(await said({ 'deck.tsx': app })).toContain('deck.tsx:2: “fairuz/app” has no “shop”.');
    // What is new begins in one of them and moves to another.
    const next = `import { openNote, useWords } from 'fairuz/next';
export const Deck = () => useWords(openNote);`;
    expect(await said({ 'deck.tsx': next })).toContain(
      'deck.tsx:2: “fairuz/next” has no “useWords”. It is in “fairuz”.',
    );
  });

  it('can be a type that is passed on, also without saying that it is one', async () => {
    const code = `import { type Item, ItemViewProps, Page } from 'fairuz';
export { type Item, ItemViewProps };
export default Page;
export const Deck = () => null;`;
    expect(await said({ 'deck.tsx': code })).toBeNull();
    // But nothing can be drawn with one.
    const drawn = "import { Page } from 'fairuz';\nexport const Deck = () => <Page />;";
    expect(await said({ 'deck.tsx': drawn })).toContain(
      'deck.tsx:2: “Page” of “fairuz” is only a type.',
    );
  });

  it('is not looked for where a finished library asks only if it can', async () => {
    const library =
      "module.exports = () => { try { return require('fs'); } catch { return null; } };";
    const deck = `import lib from './lib.cjs';
// Not require('nope') either.
export const Deck = () => { try { return require('os'); } catch { return lib; } };`;
    expect(await said({ 'lib.cjs': library, 'deck.tsx': deck })).toBeNull();
  });
});

describe('what the tutor sends to a tool', () => {
  it('is checked against plugin.json before the plugin gets it', async () => {
    const { registry, open, put, json } = setup();
    const input = {
      type: 'object',
      properties: { cards: { type: 'array', items: { type: 'string' } } },
      required: ['cards'],
    };
    put(json({ tools: [{ ...JSON_OF_DECKS.tools[0], input }] }));
    await run(open());
    const given = (sent: unknown) => registry.inputFor('flashcards_add', sent);
    expect(given({ cards: ['ser'], more: 1 })).toEqual({ input: { cards: ['ser'], more: 1 } });
    const problem = (text: RegExp) => ({ problem: expect.stringMatching(text) as string });
    expect(given({})).toEqual(problem(/cards/));
    expect(given({ cards: [3] })).toEqual(problem(/cards\[0\]/));
    // Ours forgive more than their description says, and check it themselves.
    const drawn = { mermaid: 3 };
    expect(registry.inputFor('whiteboards_draw', drawn)).toEqual({ input: drawn });
  });

  it.each([
    [{ type: 'string', nullable: true }, ['a', null], [3]],
    [{ type: ['string', 'null'] }, ['a', null], [3]],
    // Letters of any script.
    [{ type: 'string', pattern: '^\\p{L}+$' }, ['été', 'كتاب'], ['a1', '']],
    // As many write it. It is only allowed without the flag that knows those letters.
    [{ type: 'string', pattern: '^\\w+\\-\\w+$' }, ['a-b'], ['a b']],
    [{ type: ['object', 'null'], properties: { a: { type: 'number' } } }, [{ a: 1 }, null], [3]],
    [{ type: 'string', enum: ['a', 'b'] }, ['a'], ['c']],
    [{ type: 'string', minLength: 2, maxLength: 3 }, ['ab'], ['a', 'abcd']],
    [{ type: 'integer', minimum: 1, maximum: 3 }, [1, 3], [0, 4, 1.5, '1']],
    [{ type: 'number' }, [1.5], ['1']],
    [{ type: 'boolean' }, [false], [0]],
    [
      { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: 2 },
      [[1]],
      [[], [1, 2, 3], ['a']],
    ],
    [
      { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
      [{ a: 'x', b: 1 }],
      [{}, 'a', undefined],
    ],
    [
      { type: 'object', properties: { a: { type: 'string' } }, additionalProperties: false },
      [{}, { a: 'x' }],
      [{ b: 1 }],
    ],
    [
      {
        type: 'object',
        properties: { a: { type: 'string' } },
        additionalProperties: { type: 'number' },
      },
      [{ a: 'x', b: 1 }],
      [{ b: 'x' }, '{'],
    ],
  ])('is checked by what %j says', async (thing, right, wrong) => {
    const { registry, open, put, json } = setup();
    const input = { type: 'object', properties: { thing }, required: ['thing'] };
    put(json({ tools: [{ ...JSON_OF_DECKS.tools[0], input }] }));
    expect((await run(open())).plugins[0]!.problem).toBeNull();
    const given = (one: unknown) => registry.inputFor('flashcards_add', { thing: one });
    for (const one of right) expect(given(one)).toEqual({ input: { thing: one } });
    const problem = { problem: expect.stringMatching(/thing/) as string };
    for (const one of wrong) expect(given(one), JSON.stringify(one)).toEqual(problem);
  });

  it('can be nothing, which is written as OpenAI takes it', async () => {
    const { registry, open, put, json } = setup();
    put(json({ tools: [{ ...JSON_OF_DECKS.tools[0], input: { type: 'object' } }] }));
    expect((await run(open())).plugins[0]!.problem).toBeNull();
    expect(registry.tool('flashcards_add')!.jsonSchema).toEqual({ type: 'object', properties: {} });
  });

  it.each([
    [{ thing: { type: 'object' } }, 'input.thing'],
    [{ thing: { type: ['object', 'null'], properties: {} } }, 'input.thing'],
    [{ thing: { type: 'object', additionalProperties: { type: 'number' } } }, 'input.thing'],
    [{ list: { type: 'array', items: { type: 'object' } } }, 'input.list[]'],
  ])('has every object in it written out, unlike %j', async (properties, where) => {
    const { open, put, json } = setup();
    const input = { type: 'object', properties };
    put(json({ tools: [{ ...JSON_OF_DECKS.tools[0], input }] }));
    await expect(run(open())).rejects.toThrow(`${where} is an object, so name its fields`);
  });
});

describe('two plugins', () => {
  it('that are each fine and not together: the second one says so', async () => {
    const { db, registry, open, put, json } = setup();
    // `flash` can have a tool with the name of one of `flash-cards`.
    const tool = { ...JSON_OF_DECKS.tools[0], name: 'flash_cards_add' };
    put(json({ id: 'flash', tools: [tool] }), 'flash');
    put(json({ id: 'flash-cards', tools: [tool] }), 'flash-cards');
    const plugins = open();
    await plugins.turnOn(yesTo(plugins, 'flash'));
    await plugins.turnOn(yesTo(plugins, 'flash-cards'));
    const started = plugins.start({});
    expect(started.running).toEqual(['flash']);
    expect(started.plugins.map(({ problem }) => saying(problem))).toEqual([
      null,
      expect.stringMatching(/the name is taken/),
    ]);
    expect(registry.pluginOf('flash_cards_add')?.id).toBe('flash');
    expect(db.isPluginOn('flash-cards')).toBe(false);
  });
});
