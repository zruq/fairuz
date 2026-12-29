// @vitest-environment jsdom
import {
  type AddedPlugin,
  PluginJsonSchema,
  serverMessage,
  SkillDefinitionSchema,
} from '@fairuz/contracts';
import { type ReactNode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { RpcError } from '../../lib/server-messages.ts';
import type { Plugin } from '../../plugins/plugin.ts';
import { replacePlugins } from '../../plugins/plugins.ts';
import { notable } from '../../plugins/testing/deck.tsx';
import { layNothingOut, setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { queryKeys } from '../../state/query-keys.ts';
import { useUpdateState } from '../../state/update-state.ts';
import { useChosen } from './plugin-changes.tsx';
import { PluginPage } from './plugin-page.tsx';
import { PluginShelf } from './plugin-shelf.tsx';

const restarts = vi.hoisted(() => [] as Array<boolean | undefined>);
/** What a restart waits for, such as the page to be gone. */
const going = vi.hoisted(() => ({ until: Promise.resolve() }));
vi.mock('../../plugins/added/restart.ts', () => ({
  restartWindow: async (withAdded?: boolean) => {
    restarts.push(withAdded);
    await going.until;
  },
}));
/** The ones whose code is in this window. */
const loaded = vi.hoisted(() => new Set<string>());
vi.mock('../../plugins/plugins.ts', async (original) => ({
  ...(await original<object>()),
  isLoaded: (id: string) => loaded.has(id),
}));

setUpWindow([]);
beforeEach(() => {
  restarts.length = 0;
  loaded.clear();
  went.length = 0;
  going.until = Promise.resolve();
  useChosen.setState({}, true);
  vi.stubGlobal('fairuz', { giveFile: async () => 'file_1' });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const added = (more: Partial<AddedPlugin> = {}): AddedPlugin => ({
  id: 'flashcards',
  json: PluginJsonSchema.parse({
    id: 'flashcards',
    version: '1.0.0',
    api: 1,
    name: { en: 'Flashcards' },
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
  }),
  icons: {},
  files: 'as-it-is',
  isThere: true,
  isOn: false,
  isAgreed: false,
  isNew: false,
  isOwn: false,
  isChanged: false,
  offByChange: null,
  problem: null,
  saved: [],
  ...more,
});
const nameplate = (version: string, author: string) => ({
  name: { en: 'Flashcards' },
  version,
  author,
});

/** Where Settings was asked to go from here. */
const went: string[] = [];
/** What the strip over the page has, which the shelf puts its buttons into. */
function UnderBar({ children }: { children: (bar: HTMLElement | null) => ReactNode }) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  return (
    <>
      <div ref={setBar} data-bar />
      {children(bar)}
    </>
  );
}
/** On the shelf, or on the page of one. */
async function open(
  plugins: AddedPlugin[],
  {
    isPaused = false,
    pageOf,
    isAdded = true,
    oursWithItems = [],
    ...more
  }: Partial<FairuzRpcClient> & {
    isPaused?: boolean;
    pageOf?: string;
    isAdded?: boolean;
    oursWithItems?: string[];
  } = {},
) {
  const calls: unknown[] = [];
  const note =
    (name: string) =>
    async (...input: unknown[]) =>
      void calls.push([name, ...input]);
  const t = await show(
    [],
    <UnderBar>
      {(bar) =>
        pageOf ? (
          <PluginPage
            plugin={{ id: pageOf, isAdded }}
            bar={bar}
            onShelf={() => went.push('shelf')}
            onPlugin={({ id }) => went.push(id)}
            onUpdates={() => went.push('updates')}
            onOpen={(id) => went.push(`the page of ${id}`)}
          />
        ) : (
          <PluginShelf
            bar={bar}
            onOpen={(one) => went.push(one.isAdded ? `${one.id}, added` : one.id)}
          />
        )
      }
    </UnderBar>,
    {},
    {
      listPlugins: async () => ({ plugins, isPaused, oursWithItems }),
      turnOnPlugin: note('on'),
      turnOffPlugin: note('off'),
      addPlugin: note('add'),
      allowPluginChanges: note('allow'),
      removePlugin: note('remove'),
      ...more,
    },
  );
  const dialog = () => document.querySelector('[role="dialog"]')?.textContent ?? null;
  const pick = async () => {
    const input = t.host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File([], 'cards.zip')] });
    await settle(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
    await settle();
  };
  /** Turns it on or off. Its name is a button too, which leads to its page. */
  const flip = async (name: string) => {
    const [found] = [...t.host.querySelectorAll<HTMLElement>('[role="switch"]')].filter(
      (one) => one.getAttribute('aria-label') === name,
    );
    await settle(() => found!.click());
    await settle();
  };
  /** Picks something in the menu of its page, by its words. */
  const choose = async (words: string) => {
    await t.press('Options for Flashcards');
    const items = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    await settle(() => items.find((item) => item.textContent === words)!.click());
    await settle();
  };
  return { ...t, calls, dialog, pick, flip, choose };
}

describe('the plugins from outside, in Settings', () => {
  it('asks before one is turned on, and starts the window again', async () => {
    const t = await open([added()]);
    await t.flip('Flashcards');
    expect(t.dialog()).toContain('Turn on “Flashcards”?');
    expect(t.dialog()).toContain('It can read, change and delete everything');
    await t.press('Not now');
    expect([t.dialog(), t.calls, restarts]).toEqual([null, [], []]);

    await t.flip('Flashcards');
    await t.press('Turn on');
    expect(t.calls).toEqual([['on', { id: 'flashcards', files: 'as-it-is' }]]);
    expect(restarts).toEqual([undefined]);
  });

  it('turns one off without a question, which ends its code with the window', async () => {
    loaded.add('flashcards');
    const t = await open([added({ isOn: true, isAgreed: true })]);
    await t.flip('Flashcards');
    expect(t.calls).toEqual([['off', 'flashcards']]);
    expect(restarts).toEqual([{ without: 'flashcards' }]);
  });

  it('has the switch where they put it while the window starts again', async () => {
    going.until = new Promise(() => {});
    for (const id of ['flashcards', 'other']) loaded.add(id);
    const on = { isOn: true, isAgreed: true };
    const own = added({ id: 'own', isOwn: true, isAgreed: true });
    const t = await open([added(on), added({ ...on, id: 'other' }), own]);
    const switches = () =>
      [...t.host.querySelectorAll<HTMLElement>('[role="switch"]')].map(
        (one) => one.ariaChecked ?? one.getAttribute('aria-checked'),
      );
    const press = (which: number) =>
      settle(() => t.host.querySelectorAll<HTMLElement>('[role="switch"]')[which]!.click());
    expect(switches()).toEqual(['true', 'true', 'false']);
    await press(0);
    expect(switches()).toEqual(['false', 'true', 'false']);
    await press(1);
    expect(switches()).toEqual(['false', 'false', 'false']);
    await press(2);
    expect(switches()).toEqual(['false', 'false', 'true']);
  });

  it('has it there on its page as well', async () => {
    going.until = new Promise(() => {});
    loaded.add('flashcards');
    const all = [added({ isOn: true, isAgreed: true })];
    const shelf = await open(all);
    await shelf.flip('Flashcards');
    const page = await open(all, { pageOf: 'flashcards' });
    expect(page.host.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false');
  });

  it('puts the switch back when that did not work', async () => {
    loaded.add('flashcards');
    const t = await open([added({ isOn: true, isAgreed: true })], {
      turnOffPlugin: async () => {
        throw new RpcError(serverMessage('plugin_changed', {}, 'No.'));
      },
    });
    await t.flip('Flashcards');
    expect(t.host.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true');
  });

  it('says why one could not be turned on, and stays as it is', async () => {
    const problem = serverMessage('plugin_unusable', {}, 'No.', 'deck.tsx:3: Unexpected token');
    const t = await open([added()], {
      turnOnPlugin: async () => {
        throw new RpcError(problem);
      },
    });
    await t.flip('Flashcards');
    await t.press('Turn on');
    expect(t.dialog()).toContain('This plugin can’t be used.');
    expect(t.dialog()).toContain('deck.tsx:3: Unexpected token');
    expect(restarts).toEqual([]);
  });

  it('turns it off again with “Not now”, once it is on and only the window did not start again', async () => {
    going.until = Promise.reject(new Error('Files are still being added.'));
    going.until.catch(() => undefined);
    const t = await open([added()]);
    await t.flip('Flashcards');
    await t.press('Turn on');
    expect(t.dialog()).toContain('Files are still being added.');
    expect(t.calls).toHaveLength(1);
    await t.press('Not now');
    expect(t.calls.at(-1)).toEqual(['off', 'flashcards']);
    expect(t.dialog()).toBeNull();
  });

  it('asks about what is there now, once that is another one than they were asked about', async () => {
    let there = added();
    const asked: unknown[] = [];
    const t = await open([], {
      listPlugins: async () => ({ plugins: [there], isPaused: false, oursWithItems: [] }),
      turnOnPlugin: async (input) => {
        asked.push(input.files);
        if (input.files !== there.files)
          throw new RpcError(serverMessage('plugin_changed', {}, 'No.'));
      },
    });
    there = added({ files: 'others', json: { ...there.json!, author: 'Somebody else' } });
    await t.flip('Flashcards');
    await t.press('Turn on');
    expect(t.dialog()).toContain('This plugin has changed since.');
    await t.press('Not now');
    await t.flip('Flashcards');
    expect(t.dialog()).toContain('Somebody else');
    await t.press('Turn on');
    expect(asked).toEqual(['as-it-is', 'others']);
    expect(restarts).toEqual([undefined]);
  });

  it('shows what is wrong with one, which can only be removed', async () => {
    const bad = serverMessage('plugin_unusable', {}, 'No.', 'plugin.json: name');
    const newer = serverMessage('plugin_needs_newer_fairuz', {}, 'It needs Fairuz 9.');
    const both = [
      added({ id: 'cards', json: null, problem: bad }),
      added({ id: 'later', json: null, problem: newer }),
    ];
    const shelf = await open(both);
    expect(shelf.host.textContent).toContain('cardsThis plugin can’t be used.');
    expect(shelf.host.textContent).toContain('laterThis plugin needs a newer version of Fairuz.');
    // What is wrong in the files is for whoever writes it, and is on its page, as is removing it.
    expect(shelf.host.textContent).not.toContain('plugin.json: name');
    expect(shelf.host.querySelector('[role="switch"]')).toBeNull();
    expect(shelf.host.textContent).not.toContain('New');
  });

  it('says on its page what is wrong with it, and what to do about that', async () => {
    const openFolder = vi.fn();
    vi.stubGlobal('fairuz', { openFolder });
    const bad = serverMessage('plugin_unusable', {}, 'No.', 'plugin.json: name');
    const never = await open([added({ json: null, problem: bad })], { pageOf: 'flashcards' });
    // Fairuz writes that file only where it could read the plugin once.
    expect(never.host.textContent).not.toContain('errors.txt');
    expect(never.button('Options for flashcards')).toBeDefined();
    const t = await open([added({ problem: bad })], { pageOf: 'flashcards' });
    expect(t.host.textContent).toContain('This plugin can’t be used.');
    expect(t.host.textContent).toContain('plugin.json: name');
    expect(t.host.textContent).toContain('errors.txt');
    await t.press('Open folder');
    expect(openFolder).toHaveBeenCalledWith('plugins/flashcards');
  });

  it('leads to the updates from one that needs a newer Fairuz, where there are any', async () => {
    const newer = serverMessage('plugin_needs_newer_fairuz', {}, 'It needs Fairuz 9.');
    const gone = [added({ json: null, problem: newer })];
    const t = await open(gone, { pageOf: 'flashcards' });
    // What they can do something about is said in their language, and nothing else.
    expect(t.host.textContent).not.toContain('Fairuz 9');
    expect(t.button('Check for updates')).toBeUndefined();
    await settle(() => useUpdateState.setState({ state: { phase: 'idle' } }));
    await t.press('Check for updates');
    expect(went).toEqual(['updates']);
    useUpdateState.setState({ state: { phase: 'off' } });
  });

  it.each([{ on: 'the shelf' }, { on: 'its page', pageOf: 'flashcards' }])(
    'turns off one that did not load, on $on',
    async ({ pageOf }) => {
      const text = 'Error: On purpose\n    at fairuz-plugin://flashcards/deck.tsx:2:7';
      const problem = serverMessage('plugin_unusable', {}, text, text);
      const t = await open([added({ isOn: true, isAgreed: true, problem })], { pageOf });
      await t.flip('Flashcards');
      expect(t.calls).toEqual([['off', 'flashcards']]);
    },
  );

  it.each([{ on: 'the shelf' }, { on: 'its page', pageOf: 'flashcards' }])(
    'says that one is off because its files changed, on $on',
    async ({ pageOf }) => {
      const t = await open([added({ offByChange: 'told' })], { pageOf });
      expect(t.host.textContent).toContain('Turned off because its files changed.');
    },
  );

  it('has the switch on for one that the server has on, though the window did not start again', async () => {
    going.until = Promise.reject(new Error('Files are still being added.'));
    going.until.catch(() => undefined);
    let there = [added({ isOwn: true, isAgreed: true })];
    const t = await open([], {
      listPlugins: async () => ({ plugins: there, isPaused: false, oursWithItems: [] }),
      turnOnPlugin: async () => {
        there = [added({ isOwn: true, isAgreed: true, isOn: true })];
      },
    });
    await t.flip('Flashcards');
    expect(t.host.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true');
  });

  it('has nothing to open or find of one whose code is not in the window', async () => {
    const on = [added({ isOn: true, isAgreed: true })];
    const t = await open(on, { pageOf: 'flashcards' });
    expect(t.host.textContent).toContain('1.0.0 · Somebody');
    expect(t.host.textContent).not.toContain('Where you find it');
    replacePlugins([{ ...ours, id: 'flashcards' }]);
    loaded.add('flashcards');
    const running = await open(on, { pageOf: 'flashcards' });
    expect(running.host.textContent).toContain('Where you find it');
    expect(running.button('Open')).toBeDefined();
  });

  it('promises nothing for one that can not be turned on', async () => {
    const saved = [{ kind: 'deck', count: 2 }];
    const kept = async (more: Partial<AddedPlugin>) => {
      const t = await open([added({ saved, ...more })], { pageOf: 'flashcards' });
      return t.host.textContent!.includes('What you made with it is kept');
    };
    expect(await kept({})).toBe(true);
    const problem = serverMessage('plugin_needs_newer_fairuz', {}, 'No.');
    expect(await kept({ problem })).toBe(false);
  });

  it('shows the icon of one without a picture, or with one that can not be drawn', async () => {
    const { json } = added();
    const t = await open([added()]);
    expect(t.host.querySelector('li img')).toBeNull();
    expect(t.host.querySelector('li svg')).not.toBeNull();
    const drawn = await open([
      added({ json: { ...json!, picture: 'p.svg' }, icons: { 'p.svg': '<svg/>' } }),
    ]);
    expect(drawn.host.querySelector('li svg')).toBeNull();
    await settle(() => void drawn.host.querySelector('li img')!.dispatchEvent(new Event('error')));
    expect(drawn.host.querySelector('li img')).toBeNull();
    expect(drawn.host.querySelector('li svg')).not.toBeNull();
  });

  it('lets the files of one change, once they said yes to it', async () => {
    const item = () =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')].map((it) => [
        it.textContent,
        it.getAttribute('aria-checked'),
      ]);
    const t = await open([added({ isOn: true, isAgreed: true })], { pageOf: 'flashcards' });
    await t.press('Options for Flashcards');
    expect(item()).toEqual([['Allow changes to its files', 'false']]);
    await settle(() => document.querySelector<HTMLElement>('[role="menuitemcheckbox"]')!.click());
    await settle();
    expect(t.calls).toEqual([['allow', { id: 'flashcards', isAllowed: true }]]);
    // What runs is as it was.
    expect(restarts).toEqual([]);
  });

  it('has no such choice for one that nobody was asked about', async () => {
    const t = await open([added()], { pageOf: 'flashcards' });
    await t.press('Options for Flashcards');
    expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
    expect(document.querySelector('[role="menuitemcheckbox"]')).toBeNull();
  });

  it('has the button to add one in the strip, and on the page of one there is none', async () => {
    const names = (t: { host: Element }) =>
      [...t.host.querySelectorAll('[data-bar] button')].map((one) => one.textContent);
    vi.stubGlobal('fairuz', { openFolder: vi.fn() });
    expect(names(await open([]))).toEqual(['Open folder', 'Add a plugin']);
    expect(names(await open([added()], { pageOf: 'flashcards' }))).toEqual([]);
  });

  it('opens the folder that plugins go in', async () => {
    const openFolder = vi.fn();
    vi.stubGlobal('fairuz', { openFolder });
    const t = await open([]);
    await t.press('Open folder');
    expect(openFolder).toHaveBeenCalledWith('plugins');
  });

  it('turns on one whose files may change without a question, and says that they may', async () => {
    const t = await open([added({ isOwn: true, isAgreed: true })], { pageOf: 'flashcards' });
    expect(t.host.textContent).toContain('1.0.0 · Somebody · Its files may change');
    await t.flip('Flashcards');
    expect(t.calls).toEqual([['on', { id: 'flashcards', files: 'as-it-is' }]]);
    expect([t.dialog(), restarts]).toEqual([null, [undefined]]);
  });

  it('opens its folder, and saves it as a file for somebody else', async () => {
    const openFolder = vi.fn();
    vi.stubGlobal('fairuz', { openFolder });
    const saved: string[] = [];
    const t = await open([added()], {
      pageOf: 'flashcards',
      savePluginAsFile: async (id) => {
        saved.push(id);
      },
    });
    await t.choose('Open folder');
    expect(openFolder).toHaveBeenLastCalledWith('plugins/flashcards');
    await t.choose('Save as a file');
    expect(saved).toEqual(['flashcards']);
    expect(openFolder).toHaveBeenLastCalledWith('exports');
  });

  it('adds one from a file, then asks whether to turn it on', async () => {
    const t = await open([], {
      openPluginFile: async () => ({
        token: 'x',
        id: 'flashcards',
        plugin: nameplate('1.0.0', 'Somebody'),
        files: 'as-in-the-file',
        replaces: null,
      }),
    });
    await t.pick();
    expect(t.calls).toEqual([['add', 'x']]);
    expect(t.dialog()).toContain('Turn on “Flashcards”?');
    await t.press('Turn on');
    expect(t.calls.at(-1)).toEqual(['on', { id: 'flashcards', files: 'as-in-the-file' }]);
  });

  it('shows both before one takes the place of another, whose code ends with the window', async () => {
    loaded.add('flashcards');
    const t = await open([added({ isOn: true, isAgreed: true })], {
      openPluginFile: async () => ({
        token: 'x',
        id: 'flashcards',
        plugin: nameplate('2.0.0', 'Somebody else'),
        files: 'as-in-the-file',
        replaces: nameplate('1.0.0', 'Somebody'),
      }),
    });
    await t.pick();
    expect(t.dialog()).toContain('Flashcards 1.0.0 · Somebody');
    expect(t.dialog()).toContain('Flashcards 2.0.0 · Somebody else');
    expect(t.calls).toEqual([]);
    await t.press('Replace');
    expect(t.calls).toEqual([['add', 'x']]);
    // The old one still runs in this window, also when they don't want the new one yet.
    await t.press('Not now');
    expect(restarts).toEqual([{ without: 'flashcards' }]);
  });

  it('says what is wrong with a file, where they see it', async () => {
    layNothingOut();
    const scrolledTo = vi.spyOn(Element.prototype, 'scrollIntoView');
    const problem = serverMessage('plugin_unusable', {}, 'No.', 'There is no plugin.json in it.');
    const t = await open([], {
      openPluginFile: async () => {
        throw new RpcError(problem);
      },
    });
    await t.pick();
    expect(t.host.textContent).toContain('This plugin can’t be used.');
    expect(t.host.textContent).toContain('There is no plugin.json in it.');
    expect(scrolledTo).toHaveBeenCalledOnce();
  });

  it('has them all off for this time, and a way back', async () => {
    const t = await open([added({ isOn: true, isAgreed: true })], { isPaused: true });
    expect(t.host.textContent).toContain('off until Fairuz starts again');
    await t.press('Turn on again');
    expect(restarts).toEqual([{ withAdded: true }]);
  });

  it('says so on the page of one as well, where its switch alone would not', async () => {
    const all = [added({ isOn: true, isAgreed: true })];
    const t = await open(all, { isPaused: true, pageOf: 'flashcards' });
    expect(t.host.textContent).toContain('off until Fairuz starts again');
    await t.press('Turn on again');
    expect(restarts).toEqual([{ withAdded: true }]);
  });

  it('can turn the bad one off while they are all off, which starts nothing again', async () => {
    const other = added({ id: 'other' });
    const t = await open([added({ isOn: true, isAgreed: true }), other], { isPaused: true });
    await t.flip('Flashcards');
    expect(t.calls).toEqual([['off', 'flashcards']]);
    await settle(() => t.host.querySelectorAll<HTMLElement>('[role="switch"]')[1]!.click());
    await t.press('Turn on');
    expect(t.calls.at(-1)).toEqual(['on', { id: 'other', files: 'as-it-is' }]);
    expect([t.dialog(), restarts]).toEqual([null, []]);
  });

  it('goes by what is in this window, whatever the folder says by now', async () => {
    // Its version was changed while it ran, so nobody said yes to that one.
    loaded.add('flashcards');
    const t = await open([added({ isOn: false, isAgreed: false })]);
    const shown = t.host.querySelector('[role="switch"]');
    expect(shown?.getAttribute('aria-checked')).toBe('true');
    await t.flip('Flashcards');
    expect(t.calls).toEqual([['off', 'flashcards']]);
    expect(restarts).toEqual([{ without: 'flashcards' }]);
  });

  it('keeps what one saved when it is removed, unless they say otherwise', async () => {
    loaded.add('flashcards');
    const saved = [
      { kind: 'deck', count: 2 },
      { kind: 'gone', count: 1 },
      { kind: 'own-data', count: 1 },
    ];
    const t = await open([added({ isOn: true, isAgreed: true, saved })], { pageOf: 'flashcards' });
    await t.choose('Remove…');
    expect(t.dialog()).toContain('Also delete 2 decks, 1 item, and its own data');
    await t.press('Remove');
    expect(t.calls).toEqual([['remove', { id: 'flashcards', withItems: false }]]);
    expect(restarts).toEqual([{ without: 'flashcards' }]);
  });

  it('leaves the page of one that was removed, when nothing of it is in the window', async () => {
    let there = [added()];
    const t = await open([], {
      pageOf: 'flashcards',
      listPlugins: async () => ({ plugins: there, isPaused: false, oursWithItems: [] }),
      removePlugin: async () => {
        there = [];
      },
    });
    await t.choose('Remove…');
    await t.press('Remove');
    expect([went, restarts, t.dialog()]).toEqual([['shelf'], [], null]);
  });

  it('says when the window could not start again without one that was removed', async () => {
    loaded.add('flashcards');
    let there = [added({ isOn: true, isAgreed: true })];
    going.until = Promise.reject(new Error('Files are still being added.'));
    going.until.catch(() => undefined);
    replacePlugins([{ id: 'flashcards', name: { id: 'Flashcards' } }]);
    const t = await open([], {
      pageOf: 'flashcards',
      listPlugins: async () => ({ plugins: there, isPaused: false, oursWithItems: [] }),
      removePlugin: async () => {
        there = [];
      },
    });
    const running = '“Flashcards” was removed, but still runs.';
    await t.choose('Remove…');
    await t.press('Remove');
    // Its code still runs, so they have to be able to try again.
    expect(t.dialog()).toContain('Files are still being added.');
    // Said behind the question, it would also flash up while an ordinary one goes on.
    expect(t.host.textContent).not.toContain(running);
    await t.press('Cancel');
    expect(t.host.textContent).toContain(running);
  });

  it('says of one that is gone and still runs that it does, until the window starts again', async () => {
    replacePlugins([{ id: 'flashcards', name: { id: 'Flashcards' } }]);
    loaded.add('flashcards');
    const t = await open([]);
    expect(t.host.textContent).toContain('“Flashcards” was removed, but still runs.');
    await t.press('Reload');
    expect(restarts).toEqual([{ without: 'flashcards' }]);
    // One that is there, and one that is not in this window, need no such line.
    const there = await open([added({ isOn: true, isAgreed: true })]);
    expect(there.host.textContent).not.toContain('still runs');
  });

  it('lists what removed ones left behind, to delete that as well', async () => {
    const saved = [{ kind: 'deck', count: 2 }];
    const t = await open([added({ isThere: false, files: null, saved })]);
    expect(t.host.textContent).toContain('Saved by plugins you removed');
    expect(t.host.textContent).toContain('Flashcards2 decks');
    expect(t.host.querySelector('[role="switch"]')).toBeNull();
    await t.press('Delete…');
    await t.press('Delete');
    expect(t.calls).toEqual([['remove', { id: 'flashcards', withItems: true }]]);
  });

  it('says of one that nobody said yes to yet that it is new', async () => {
    const isNew = (t: Awaited<ReturnType<typeof open>>) => t.host.textContent!.includes('New');
    expect(isNew(await open([added({ isNew: true })]))).toBe(true);
    expect(isNew(await open([added()]))).toBe(false);
    const problem = serverMessage('plugin_unusable', {}, 'No.');
    expect(isNew(await open([added({ isNew: true, problem })]))).toBe(false);
  });
});

/** One of ours, with something it saves and a page of its own. */
const ours: Plugin = {
  ...notable,
  id: 'stars',
  name: { id: 'Stars' },
  about: { id: 'A sky full of them.' },
  picture: '<svg xmlns="http://www.w3.org/2000/svg"/>',
  page: { View: () => null, icon: () => null, buttons: ['projects', 'days'] },
  homeWidget: { View: () => null },
  selection: {
    add: {
      label: { id: 'Add a star' },
      icon: () => null,
      alsoIn: ['menu', 'replies'],
      action: { run: () => undefined },
    },
  },
  aids: { name: { id: 'Name the stars' } },
  tools: { stars_add: { label: { id: 'Added' }, run: async () => '' } },
  drawing: 'deck',
};

/** Its study aid, as the server has it. Only those that the menu of a passage has are named for it. */
const NAMING = SkillDefinitionSchema.parse({
  frontmatter: {
    schemaVersion: 1,
    id: 'stars/name',
    name: 'Name the stars',
    description: 'Names them.',
    primitive: 'thread',
    chipLabel: 'Name the stars',
  },
  body: 'Name them.',
  pack: 'plugins',
  filePath: 'stars/aids/name.md',
  updatedAt: '2026-12-25T00:00:00.000Z',
  plugin: {
    id: 'stars',
    kind: null,
    tools: [],
    onPassage: true,
    onFirstPages: true,
    recipeOnly: false,
  },
});

describe('a plugin in Settings', () => {
  beforeEach(() => void replacePlugins([ours]));

  it('is on the shelf with its picture and what it adds, and leads to its page', async () => {
    const t = await open([]);
    expect(t.host.textContent).toContain('StarsA sky full of them.');
    // In a window from right to left, English ends with its full stop at the right place.
    expect([...t.host.querySelectorAll('bdi')].map((one) => one.textContent)).toContain(
      'A sky full of them.',
    );
    const picture = t.host.querySelector('img')!;
    expect(picture.src).toContain('data:image/svg+xml');
    // So that the picture has the colours of the theme that is on.
    expect(picture.style.colorScheme).toBe('light');
    await t.press('Stars');
    expect(went).toEqual(['stars']);
  });

  it('is turned off with its switch, and says what is kept', async () => {
    const t = await open([], { pageOf: 'stars', isAdded: false, oursWithItems: ['stars'] });
    expect(t.host.textContent).toContain('Where you find it');
    expect(t.host.textContent).not.toContain('is kept');
    await t.flip('Stars');
    expect(t.switches).toEqual({ stars: false });
    expect(t.host.textContent).toContain('What you made with it is kept');
    expect(t.host.textContent).not.toContain('Where you find it');
    expect(t.button('Open')).toBeUndefined();
  });

  it('says nothing of what is kept where there is nothing', async () => {
    const t = await open([], { pageOf: 'stars', isAdded: false });
    await t.flip('Stars');
    expect(t.switches).toEqual({ stars: false });
    expect(t.host.textContent).not.toContain('is kept');
  });

  it('is another one than an added one with its name, which can be opened and removed', async () => {
    const problem = serverMessage('plugin_unusable', {}, 'No.', 'It comes with Fairuz.');
    const theirs = added({ id: 'stars', json: null, problem });
    const shelf = await open([theirs]);
    await shelf.press('stars');
    expect(went).toEqual(['stars, added']);
    const t = await open([theirs], { pageOf: 'stars' });
    expect(t.host.textContent).toContain('It comes with Fairuz.');
    expect(t.host.textContent).not.toContain('A sky full of them.');
    await t.press('Options for stars');
    expect(document.querySelector('[role="menu"]')?.textContent).toContain('Remove…');
  });

  it('says where it is in the app, by what it has', async () => {
    const t = await open([], {
      pageOf: 'stars',
      isAdded: false,
      listSkills: async () => ({ skills: [NAMING], warnings: [] }),
    });
    const places = [...t.host.querySelectorAll('dt')].map((place) => [
      place.textContent,
      ...[...place.parentElement!.querySelectorAll('dd')].map((line) => line.textContent),
    ]);
    expect(places).toEqual([
      ['Projects', 'Stars, at the top', 'Beside your projects, once there is something to show'],
      [
        'What you work on',
        'Stars, in the menu ⋯ of anything with days',
        'Steps that are done by hand',
      ],
      ['In a project', 'Decks, with your notes'],
      [
        'On a passage',
        'Add a star, once you select it',
        'Name the stars, once you select it, in the menu ⋯',
        'Add a star, with a right click on words in chats, notes and saved work',
      ],
      [
        'In a chat',
        'Fairuz can use it',
        'Type / and choose Name the stars',
        'Name the stars, beside the first pages of a file',
        'Add a star, once you select words of a reply',
      ],
      ['In a note', 'Type / and choose Cards'],
      ['In a quiz', 'In a written answer, type / and choose Sketch'],
    ]);
  });

  it('says nothing of drawing for one that Fairuz does not draw with', async () => {
    // The first one that can draw does it for all of the app.
    const other = { ...ours, id: 'other', name: { id: 'Other' } };
    replacePlugins([ours, other]);
    const t = await open([], { pageOf: 'other', isAdded: false });
    expect(t.host.textContent).toContain('Decks, with your notes');
    expect(t.host.textContent).not.toContain('In a quiz');
    expect(t.host.textContent).not.toContain('done by hand');
  });

  it('says nothing of places for one that is nowhere, such as one with only words for the tutor', async () => {
    replacePlugins([{ id: 'quiet', name: { id: 'Quiet' } }]);
    const t = await open([], { pageOf: 'quiet', isAdded: false });
    expect(t.host.textContent).toContain('Quiet');
    expect(t.host.textContent).not.toContain('Where you find it');
  });

  it('opens its own page from there, and goes back to the shelf', async () => {
    const t = await open([], { pageOf: 'stars', isAdded: false });
    await t.press('Open');
    await t.press('All plugins');
    expect(went).toEqual(['the page of stars', 'shelf']);
  });

  it('is the shelf where there is none like it any more', async () => {
    const t = await open([], { pageOf: 'gone' });
    expect(t.button('Add a plugin')).toBeDefined();
    await t.press('Stars');
    expect(went).toEqual(['stars']);
  });

  it('asks about one that is added there again, whose page is back with that', async () => {
    let there: AddedPlugin[] = [];
    const t = await open([], {
      pageOf: 'flashcards',
      listPlugins: async () => ({ plugins: there, isPaused: false, oursWithItems: [] }),
      openPluginFile: async () => ({
        token: 'x',
        id: 'flashcards',
        plugin: nameplate('1.0.0', 'Somebody'),
        files: 'as-in-the-file',
        replaces: null,
      }),
      addPlugin: async () => {
        there = [added()];
      },
    });
    await t.pick();
    expect(t.host.querySelector('h2')?.textContent).toBe('Flashcards');
    expect(t.dialog()).toContain('Turn on “Flashcards”?');
  });
});

it('starts again also when the place can not be kept', async () => {
  const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('The storage is full.');
  });
  loaded.add('flashcards');
  const t = await open([added({ isOn: true, isAgreed: true })]);
  await t.flip('Flashcards');
  expect(restarts).toEqual([{ without: 'flashcards' }]);
  expect(said).toHaveBeenCalled();
  full.mockRestore();
  said.mockRestore();
});

it('is where it was after the window started again', async () => {
  sessionStorage.clear();
  const listPlugins = async () => ({
    plugins: [added({ isOn: true, isAgreed: true })],
    isPaused: false,
    oursWithItems: [],
  });
  const scrolled: number[] = [];
  HTMLElement.prototype.scrollBy = ((_: number, by: number) => void scrolled.push(by)) as never;
  const settings = (
    <div data-scrolls>
      <PluginShelf bar={null} onOpen={() => undefined} />
    </div>
  );
  const calls = { listPlugins, turnOffPlugin: async () => undefined };
  loaded.add('flashcards');
  const t = await show([], settings, {}, calls);
  expect(scrolled).toEqual([]);
  await settle(() => t.host.querySelector<HTMLElement>('[aria-label="Flashcards"]')!.click());
  await settle();
  await t.render(null);
  t.cache.removeQueries({ queryKey: queryKeys.addedPlugins });
  const answer = t.holdAnswer('listPlugins');
  await t.render(settings);
  // Without those from outside the page is too short to be where it was.
  expect(scrolled).toEqual([]);
  await answer();
  await settle();
  expect(scrolled).toHaveLength(1);
  // The next visit starts at the top.
  await t.render(null);
  await t.render(settings);
  await settle();
  expect(scrolled).toHaveLength(1);
});

it.each(['wheel', 'pointerdown', 'keydown'])(
  'stays where it was until there is a %s',
  async (does) => {
    sessionStorage.setItem('fairuz.pluginsAt', '300');
    let resized = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        #callback: () => void;
        constructor(callback: () => void) {
          this.#callback = callback;
        }
        observe(part: Element) {
          if (part.parentElement?.matches('[data-scrolls]')) resized = this.#callback;
        }
        unobserve() {}
        disconnect() {
          resized = () => {};
        }
      },
    );
    const scrolled: number[] = [];
    HTMLElement.prototype.scrollBy = ((_: number, by: number) => void scrolled.push(by)) as never;
    const listPlugins = async () => ({ plugins: [added()], isPaused: false, oursWithItems: [] });
    const settings = (
      <div data-scrolls>
        <div>
          <PluginShelf bar={null} onOpen={() => undefined} />
        </div>
      </div>
    );
    await show([], settings, {}, { listPlugins });
    await settle();
    // The list is at 0 here.
    expect(scrolled).toEqual([-300]);
    resized();
    expect(scrolled).toEqual([-300, -300]);
    window.dispatchEvent(new Event(does));
    resized();
    expect(scrolled).toEqual([-300, -300]);
    expect(sessionStorage.getItem('fairuz.pluginsAt')).toBeNull();
  },
);

it('forgets where it was when the window did not start again', async () => {
  loaded.add('flashcards');
  going.until = Promise.reject(new Error('Not now.'));
  going.until.catch(() => undefined);
  const t = await open([added({ isOn: true, isAgreed: true })]);
  await t.flip('Flashcards');
  expect(restarts).toHaveLength(1);
  expect(sessionStorage.getItem('fairuz.pluginsAt')).toBeNull();
});
