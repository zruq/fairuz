// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  type AddedPlugin,
  type PluginJson,
  PluginJsonSchema,
  type StartPluginsResult,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { act, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { PluginCode } from '../../../../server/src/plugins/plugin-code.ts';
import { activateLocale, i18n } from '../../i18n/i18n.ts';
import { createAppQueryClient } from '../../state/query-client.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import type { ItemKind } from '../plugin.ts';
import {
  addPlugins,
  allPlugins,
  hasAdded,
  isRunning,
  itemKind,
  ourPlugins,
  replacePlugins,
} from '../plugins.ts';
import { serveFiles } from '../testing/added-files.ts';
import { PluginGate } from './start.tsx';
import { useTurnedOff } from './turned-off.tsx';

/** A plugin as somebody writes one, made into scripts by the server's own code. */
const JSON_OF_DECKS = {
  id: 'flashcards',
  version: '1.0.0',
  api: 1,
  name: { en: 'Flashcards', fr: 'Cartes mémoire' },
  icon: 'cards.svg',
  items: {
    deck: {
      name: { en: 'Deck', ar: 'مجموعة' },
      plural: { en: 'Decks' },
      create: { en: 'New {deck}' },
      counted: {
        en: { one: '{count} deck', other: '{count} decks' },
        ar: { two: 'مجموعتان', few: '{count} مجموعات', other: '{count} مجموعة' },
      },
      openers: [{ message: { en: 'Quiz me', fr: 'Interroge-moi' }, aid: 'practice-drill' }],
      icon: 'cards.svg',
      inNote: {
        label: { en: 'Cards' },
        hint: { en: 'A few' },
        caption: { en: 'Cards', fr: 'Cartes' },
      },
    },
  },
  tools: [
    {
      name: 'flashcards_add',
      label: { en: 'Added cards', fr: 'Cartes ajoutées' },
      description: 'Adds cards.',
      input: { type: 'object' },
    },
  ],
};
const FILES: Record<string, string> = {
  'plugin.tsx': `import { definePlugin } from 'fairuz';
import { Deck } from './deck';
import './first.css';

export default definePlugin({
  items: { deck: { version: 1, View: Deck, toMarkdown: (data) => String(data.cards) } },
  tools: { flashcards_add: async () => 'Added.' },
});
`,
  'deck.tsx': `import { useState } from 'react';
import icon from './cards.svg';
import './second.css';

export function Deck() {
  const [n] = useState(3);
  return <img src={icon} alt={String(n)} />;
}
`,
  'cards.svg': '<svg/>',
  'first.css': '',
  'second.css': '',
};

let dir = '';
let codes: Record<string, PluginCode> = {};
let asked: string[] = [];
const undo: Array<() => void> = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const base = resolve(import.meta.dirname, '../../../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  dir = mkdtempSync(join(base, 'added-'));
  codes = {};
  asked = serveFiles((id) => codes[id]);
  undo.push(replacePlugins([]));
});
afterEach(() => {
  for (const back of undo.splice(0).reverse()) back();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  act(() => activateLocale('en'));
  rmSync(dir, { recursive: true, force: true });
});

/** Puts a plugin there, and says of it what the server says. */
function put(id: string, files: Record<string, string> = {}, json: object = {}): AddedPlugin {
  for (const [name, text] of Object.entries({ ...FILES, ...files })) {
    mkdirSync(dirname(join(dir, id, name)), { recursive: true });
    writeFileSync(join(dir, id, name), text);
  }
  codes[id] = new PluginCode(id, join(dir, id));
  return {
    id,
    json: PluginJsonSchema.parse({ ...JSON_OF_DECKS, id, ...json }) as PluginJson,
    icons: { 'cards.svg': FILES['cards.svg']! },
    files: 'as-it-is',
    isThere: true,
    isOn: true,
    isAgreed: true,
    isNew: false,
    isOwn: false,
    isChanged: false,
    offByChange: null,
    problem: null,
    saved: [],
  };
}

/** A window that starts with these, on a server that says so. */
async function open(answer: (withAdded?: boolean) => Partial<StartPluginsResult>) {
  const failed = vi.fn(async () => undefined);
  const started: Array<boolean | undefined> = [];
  workbenchStore.setState({
    connectOnce: async () => undefined,
    connection: { status: 'connected' } as never,
    rpcClient: {
      startPlugins: async ({ withAdded }: { withAdded?: boolean }) => {
        started.push(withAdded);
        return {
          plugins: [],
          running: [],
          mustAsk: false,
          isPaused: false,
          ...answer(withAdded),
        };
      },
      pluginFailed: failed,
    } as never,
  });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  undo.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <PluginGate queryClient={createAppQueryClient()}>The app</PluginGate>
      </I18nProvider>,
    );
  });
  const settled = () =>
    act(async () => {
      await new Promise((done) => setTimeout(done, 20));
    });
  await settled();
  const press = async (name: string) => {
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent === name)!;
    await act(async () => button.click());
    await settled();
  };
  return { host, failed, started, press };
}
const DECK = { pluginId: 'flashcards', kind: 'deck' };
const deck = () => itemKind(DECK) as ItemKind;

it('takes the picture of the last page off once the app is there', async () => {
  const uncover = vi.fn();
  vi.stubGlobal('fairuz', { look: { uncover } });
  await open(() => ({}));
  await vi.waitFor(() => expect(uncover).toHaveBeenCalled());
});

describe('a plugin from outside', () => {
  it('is there before the app is drawn, put together from its files', async () => {
    const plugin = put('flashcards');
    const { host, failed } = await open(() => ({ plugins: [plugin], running: ['flashcards'] }));
    expect(host.textContent).toBe('The app');
    expect(failed).not.toHaveBeenCalled();
    // Its styles come in the order the code names them, each file once.
    expect(asked).toEqual([
      'flashcards/plugin.tsx?module',
      'flashcards/deck.tsx?module',
      'flashcards/second.css',
      'flashcards/first.css',
    ]);

    // It uses the app's own React, and a picture is its address.
    const View = deck().View as ComponentType;
    const place = host.appendChild(document.createElement('div'));
    const root = createRoot(place);
    act(() => root.render(<View />));
    expect(place.innerHTML).toBe('<img alt="3" src="fairuz-plugin://flashcards/cards.svg">');
    act(() => root.unmount());
    expect(deck().toMarkdown?.({ cards: ['ser'] })).toBe('ser');
    expect(await allPlugins()[0]!.tools!.flashcards_add!.run({}, {} as never)).toBe('Added.');
    // It is no plugin of ours, which Settings lists by themselves.
    expect(ourPlugins()).toEqual([]);
  });

  it('has every part of its code where the app looks for it', async () => {
    const code = `import { definePlugin } from 'fairuz';
import { changeDays, StartEntry } from 'fairuz/next';
if (typeof changeDays !== 'function' || !StartEntry) throw new Error('Not there.');
const View = () => 'Here';
export default definePlugin({
  ownData: { version: 2, upgrade: () => ({ days: [1] }), carryOver: (now) => now },
  page: { View, buttons: ['projects'] },
  homeWidget: { View },
  header: { View },
  selection: { save: { run: () => {} }, make: { View } },
});
`;
    const button = (en: string) => ({ label: { en }, icon: 'cards.svg' });
    const selection = {
      save: { ...button('Save'), done: { en: 'Saved' }, alsoIn: ['menu', 'replies'] },
      make: button('New card'),
    };
    const parts = { items: {}, tools: [], selection };
    const plugin = put('flashcards', { 'plugin.tsx': code }, parts);
    const { failed } = await open(() => ({ plugins: [plugin], running: ['flashcards'] }));
    expect(failed).not.toHaveBeenCalled();
    const [flashcards] = allPlugins();
    const View = expect.any(Function) as unknown;
    expect(flashcards).toMatchObject({
      ownData: { version: 2, upgrade: View, carryOver: View },
      page: { View, buttons: ['projects'], icon: View },
      homeWidget: { View },
      header: { View },
      selection: {
        save: { alsoIn: ['menu', 'replies'], action: { run: View } },
        // Only in files, unless it asks for more.
        make: { alsoIn: [], action: { View } },
      },
    });
    const { save, make } = flashcards!.selection!;
    expect([save!.label, save!.done!, make!.label].map((words) => i18n._(words))).toEqual([
      'Save',
      'Saved',
      'New card',
    ]);
  });

  it('has its words in the language that is on, and English for the others', async () => {
    const plugin = put('flashcards');
    await open(() => ({ plugins: [plugin], running: ['flashcards'] }));
    const [flashcards] = allPlugins();
    const says = () => ({
      name: i18n._(flashcards!.name),
      create: i18n._(deck().create),
      opener: i18n._(deck().openers![0]!.message),
      tool: i18n._(flashcards!.tools!.flashcards_add!.label),
      counted: [1, 2, 3, 100].map((count) => deck().counted(count)),
      titles: [
        { title: 'Deck', inNote: false },
        { title: 'Deck 3', inNote: false },
        { title: 'Verbs', inNote: false },
        { title: 'Cards', inNote: true },
      ].map((item) => deck().displayTitle(item)),
    });
    expect(says()).toEqual({
      name: 'Flashcards',
      // Nothing in it is a placeholder.
      create: 'New {deck}',
      opener: 'Quiz me',
      tool: 'Added cards',
      counted: ['1 deck', '2 decks', '3 decks', '100 decks'],
      titles: ['Deck', 'Deck 3', 'Verbs', 'Cards'],
    });
    activateLocale('fr');
    expect(says()).toMatchObject({
      name: 'Cartes mémoire',
      opener: 'Interroge-moi',
      tool: 'Cartes ajoutées',
      counted: ['1 deck', '2 decks', '3 decks', '100 decks'],
      titles: ['Deck', 'Deck 3', 'Verbs', 'Cartes'],
    });
    activateLocale('ar');
    expect(says()).toMatchObject({
      name: 'Flashcards',
      counted: ['1 مجموعة', 'مجموعتان', '3 مجموعات', '100 مجموعة'],
      titles: ['مجموعة', 'مجموعة 3', 'Verbs', 'Cards'],
    });
    // It is saved in English whatever the language.
    expect(deck().defaultTitle).toBe('Deck');
    expect(deck().inNote?.defaultTitle).toBe('Cards');
  });

  it('starts its own study aids by their name, and one of ours by its id', async () => {
    const message = { en: 'Make me a deck' };
    const aid = {
      label: message,
      message,
      description: 'A deck.',
      recipe: 'aids/a.md',
      makes: 'deck',
    };
    const openers = [
      { message, aid: 'make' },
      { message: { en: 'Quiz me' }, aid: 'practice-drill' },
    ];
    const askForNew = { message, aid: 'make' };
    const items = { deck: { ...JSON_OF_DECKS.items.deck, openers, askForNew } };
    const plugin = put('flashcards', {}, { items, aids: { make: aid } });
    await open(() => ({ plugins: [plugin], running: ['flashcards'] }));
    expect(deck().openers!.map(({ skillId }) => skillId)).toEqual([
      'flashcards/make',
      'practice-drill',
    ]);
    expect(deck().askForNew!.skillId).toBe('flashcards/make');
  });

  it('has only its words while it is off or gone, and none of its code is asked for', async () => {
    const plugin = put('flashcards');
    const nameless = { ...plugin, id: 'broken', json: null };
    await open(() => ({ plugins: [nameless, plugin] }));
    expect(asked).toEqual([]);
    expect(allPlugins().map(({ id }) => id)).toEqual(['flashcards']);
    expect(deck().counted(2)).toBe('2 decks');
    expect(isRunning('flashcards')).toBe(false);
  });
});

describe('a plugin that does not load', () => {
  it.each<[string, Record<string, string>, object, RegExp]>([
    [
      'needs what is not there',
      { 'deck.tsx': "import z from 'zod';\nexport const Deck = z;" },
      {},
      /There is no “zod”, which deck\.tsx needs/,
    ],
    [
      'throws',
      { 'deck.tsx': 'export const Deck = 1;\nthrow new Error("On purpose");' },
      {},
      /On purpose/,
    ],
    [
      'gives nothing',
      { 'plugin.tsx': 'export const plugin = 1;' },
      {},
      /export default definePlugin/,
    ],
    [
      'lacks an item',
      {},
      { items: { ...JSON_OF_DECKS.items, box: JSON_OF_DECKS.items.deck } },
      /plugin\.json has the item “box”, and plugin\.tsx does not/,
    ],
    [
      'has a tool too many',
      {},
      { tools: [] },
      /plugin\.tsx has the tool “flashcards_add”, and plugin\.json does not/,
    ],
    [
      'has no version',
      {
        'plugin.tsx':
          'export default { items: { deck: { View: () => null } }, tools: { flashcards_add() {} } };',
      },
      {},
      /needs a version/,
    ],
    [
      'has a part that could not work',
      {
        'plugin.tsx': `export default {
  homeWidgets: { View: () => null },
  items: { deck: { version: 1, View: 'Deck', toMarkdown: 'Text', toMarkDown: () => '' } },
  ownData: {},
  page: { View: () => null, buttons: ['home'] },
  homeWidget: {},
  header: null,
  selection: { save: {} },
  tools: { flashcards_add: true },
};`,
      },
      { selection: { save: { label: { en: 'Save' } } } },
      new RegExp(
        [
          'plugin.tsx has “homeWidgets”, which is not one of items, ownData, page, homeWidget, .*',
          'The item “deck” has “toMarkDown”, which is not one of version, .*toMarkdown, .*',
          '`toMarkdown` of The item “deck” has to be a function.',
          'The item “deck” needs a View, which is a component.',
          'ownData needs a version: 1, 2, …',
          'page has `buttons` that are not some of projects, days.',
          'homeWidget needs a View, which is a component.',
          'header needs a View, which is a component.',
          'The button for a passage “save” needs `run`, or a View, which is a component.',
          'The tool “flashcards_add” has to be a function.',
        ].join('\n'),
      ),
    ],
    ['can’t be read', { 'deck.tsx': 'let' }, {}, /deck\.tsx could not be loaded/],
  ])(
    'is told to the server when it %s, and keeps nothing else from loading',
    async (_, files, json, says) => {
      const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const broken = put('flashcards', files, json);
      const tool = { ...JSON_OF_DECKS.tools[0], name: 'other_add' };
      const code = FILES['plugin.tsx']!.replace('flashcards_add', 'other_add');
      const other = put('other', { 'plugin.tsx': code }, { tools: [tool] });
      const running = ['flashcards', 'other'];
      const { host, failed } = await open(() => ({ plugins: [broken, other], running }));
      expect(host.textContent).toBe('The app');
      expect(failed.mock.calls).toEqual([
        [{ id: 'flashcards', text: expect.stringMatching(says) as string, isLoading: true }],
      ]);
      expect(running.map(isRunning)).toEqual([false, true]);
      said.mockRestore();
    },
  );

  it('takes nothing else along when it throws something that is nothing', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = put('flashcards', { 'plugin.tsx': 'throw Object.create(null);' });
    const tool = { ...JSON_OF_DECKS.tools[0], name: 'other_add' };
    const code = FILES['plugin.tsx']!.replace('flashcards_add', 'other_add');
    const other = put('other', { 'plugin.tsx': code }, { tools: [tool] });
    const running = ['flashcards', 'other'];
    const { failed } = await open(() => ({ plugins: [broken, other], running }));
    expect(running.map(isRunning)).toEqual([false, true]);
    expect(failed.mock.calls).toMatchObject([[{ id: 'flashcards', isLoading: true }]]);
    said.mockRestore();
  });

  it('counts as one that is there when nothing is known of it, since it can be mended', async () => {
    addPlugins([]);
    expect(hasAdded()).toBe(false);
    await open(() => ({ plugins: [{ ...put('flashcards'), json: null }] }));
    expect(hasAdded()).toBe(true);
  });

  it('never keeps the app from opening, also without an answer from the server', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { host } = await open(() => {
      throw new Error('No connection.');
    });
    expect(host.textContent).toBe('The app');
    said.mockRestore();
  });
});

describe('after Fairuz was not closed properly', () => {
  it.each([
    ['Start without added plugins', false],
    ['Start as usual', true],
  ])('it asks first: “%s”', async (button, withAdded) => {
    const plugin = put('flashcards');
    const { host, started, press } = await open((answer) =>
      answer === undefined
        ? { plugins: [plugin], mustAsk: true }
        : { plugins: [plugin], running: answer ? ['flashcards'] : [] },
    );
    expect(host.textContent).toContain('wasn’t closed properly');
    expect(asked).toEqual([]);
    await press(button);
    expect(host.textContent).toBe('The app');
    expect(started).toEqual([undefined, withAdded]);
    expect(asked.length > 0).toBe(withAdded);
  });

  it('says only after the answer that one is off since its files changed', async () => {
    useTurnedOff.setState({ plugins: [] });
    const off = { isOn: false, isAgreed: false };
    const plugins = [
      { ...put('flashcards'), ...off, offByChange: 'new' as const },
      { ...put('read'), ...off, offByChange: 'told' as const },
      { ...put('never'), ...off },
    ];
    const names = () => useTurnedOff.getState().plugins.map(({ id }) => id);
    const { press } = await open((answer) =>
      answer === undefined ? { plugins, mustAsk: true } : { plugins, isPaused: !answer },
    );
    expect(names()).toEqual([]);
    await press('Start as usual');
    expect(names()).toEqual(['flashcards']);
    // While all of them are off, one more is no news. It is said at the next start with them.
    await open(() => ({ plugins, isPaused: true }));
    expect(names()).toEqual([]);
  });
});
