// @vitest-environment jsdom
import type {
  AiChoice,
  FavoriteModel,
  ProviderDescriptor,
  ProviderId,
  ProviderModelOption,
} from '@fairuz/contracts';
import { act, useState } from 'react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { ModelSelector } from './model-selector.tsx';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => Promise.resolve() }));

setUpWindow();
beforeEach(() => {
  window.localStorage.clear();
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});

const provider = (id: ProviderId) =>
  ({
    id,
    displayName: id,
    capabilities: { modelSelection: true },
    health: { providerId: id, available: true, authStatus: 'ready', warnings: [] },
  }) as unknown as ProviderDescriptor;

/** The model button of a chat that answers with `ai`, where new chats start with `usual`. */
async function button(ai: AiChoice, usual: AiChoice, defaultModelId: string | null = 'big') {
  const asked: ProviderId[] = [];
  const t = await show(
    [],
    <ModelSelector ai={ai} onChoose={() => undefined} />,
    {},
    {
      listProviders: async () => ({
        providers: [provider('claude_code'), provider('codex_cli')],
      }),
      getSettings: async () => ({
        ...DEFAULT_APP_SETTINGS,
        preferredProviderId: usual.providerId,
        preferredModels: usual.model ? { [usual.providerId]: usual.model } : {},
      }),
      listProviderModels: async (providerId) => {
        asked.push(providerId);
        return {
          providerId,
          models: [
            { id: 'big', label: 'Big' },
            { id: 'small', label: 'Small' },
          ],
          defaultModelId,
          supportsCustomModel: true,
        };
      },
    },
  );
  await settle();
  await settle();
  return {
    asked,
    /** Each row with what it says at its end. */
    rows: async () => {
      await settle(() => t.host.querySelector('button')!.click());
      await settle();
      return [...document.querySelectorAll('[role=option]')].map((row) => row.textContent);
    },
  };
}

const claude = (model: string | null): AiChoice => ({
  providerId: 'claude_code',
  model,
  effort: null,
});

it('marks what new chats start with, and not what this chat has', async () => {
  const t = await button(claude('small'), claude(null));
  expect(await t.rows()).toEqual(['BigClaudeDefault', 'SmallClaude']);
});

it('has a row for what new chats start with when the provider does not list it', async () => {
  const t = await button(claude('small'), claude('old-one'));
  expect(await t.rows()).toEqual(['old-oneClaudeDefault', 'BigClaude', 'SmallClaude']);
});

it('has one row for a model that is not listed, although both start with it', async () => {
  const t = await button(claude('old-one'), claude('old-one'));
  expect(await t.rows()).toEqual(['old-oneClaudeDefault', 'BigClaude', 'SmallClaude']);
});

it('asks the provider of the chat for its models, and no other one until it is opened', async () => {
  const t = await button({ providerId: 'codex_cli', model: 'small', effort: null }, claude(null));
  expect(t.asked).toEqual(['codex_cli']);
  await t.rows();
  expect(t.asked.toSorted()).toEqual(['claude_code', 'codex_cli']);
});

const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const MODELS: Partial<Record<ProviderId, ProviderModelOption[]>> = {
  claude_code: [
    { id: 'big', label: 'Big', efforts: LEVELS, defaultEffort: 'high' },
    { id: 'small', label: 'Small' },
    { id: 'old', label: 'Old', efforts: LEVELS, isLegacy: true },
  ],
  antigravity_cli: [
    { id: 'neon-low', label: 'Neon (Low)' },
    { id: 'neon-high', label: 'Neon (High)' },
  ],
};

/** The picker, opened, of a chat that answers with `model` of Claude. */
async function open(
  model: string,
  {
    ids = ['antigravity_cli', 'claude_code'],
    favorites = [],
    isSaved = true,
    isDown = () => false,
  }: {
    ids?: ProviderId[];
    favorites?: FavoriteModel[];
    /** Without it, nothing comes of a choice. */
    isSaved?: boolean;
    /** The AIs do not say which models they have. */
    isDown?: () => boolean;
  } = {},
) {
  const chosen: AiChoice[] = [];
  let ready = ids;
  function Chat() {
    const [ai, setAi] = useState(claude(model));
    return (
      <ModelSelector
        ai={ai}
        onChoose={(next) => {
          chosen.push(next);
          if (isSaved) setAi(next);
        }}
      />
    );
  }
  const t = await show(
    [],
    <Chat />,
    {},
    {
      listProviders: async () => ({
        providers: ready.map(provider),
      }),
      getSettings: async () => ({
        ...DEFAULT_APP_SETTINGS,
        preferredProviderId: 'claude_code',
        favoriteModels: favorites,
      }),
      listProviderModels: async (providerId) => {
        if (isDown()) throw new Error('No.');
        const models = MODELS[providerId]!;
        return { providerId, models, defaultModelId: models[0]!.id, supportsCustomModel: true };
      },
    },
  );
  await settle();
  await settle(() => t.host.querySelector('button')!.click());
  await settle();
  const search = () => document.querySelector<HTMLInputElement>('[role=combobox]')!;
  const key = (name: string, more: KeyboardEventInit = {}, type = 'keydown') =>
    settle(() =>
      search().dispatchEvent(
        new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, ...more }),
      ),
    );
  return {
    key,
    search,
    /** What was picked last, as provider, model and level. */
    last: () => Object.values(chosen.at(-1) ?? {}),
    rows: () => [...document.querySelectorAll('[role=option]')].map((row) => row.textContent),
    pick: (label: string) =>
      settle(() =>
        [...document.querySelectorAll<HTMLElement>('[role=option]')]
          .find((row) => row.textContent?.startsWith(label))!
          .click(),
      ),
    tabs: () =>
      [...document.querySelectorAll('[role=toolbar] button[aria-pressed]')].map(
        (tab) => `${tab.getAttribute('aria-label')}${tab.textContent ? ' (open)' : ''}`,
      ),
    openTab: (name: string) =>
      settle(() =>
        document.querySelector<HTMLElement>(`[role=toolbar] [aria-label="${name}"]`)!.click(),
      ),
    level: () => document.querySelector('input[type=range]')?.getAttribute('aria-valuetext'),
    /** Only these AIs are ready from now on. */
    leaveReady: async (...left: ProviderId[]) => {
      ready = left;
      await settle(() => void t.cache.invalidateQueries({ queryKey: queryKeys.providers }));
      await settle();
    },
    press: (name: string) =>
      settle(() =>
        [...document.querySelectorAll<HTMLElement>('[role=dialog] button')]
          .find((one) => one.textContent === name)!
          .click(),
      ),
    /** Everything in the popup, to look for words in. */
    text: () => document.querySelector('[role=dialog]')!.textContent,
    type: (text: string) =>
      act(async () => {
        // Past React, which otherwise takes it for what it wrote itself.
        Reflect.set(HTMLInputElement.prototype, 'value', text, search());
        search().dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
      }),
  };
}

it('has a tab for each AI, and the open one says its name', async () => {
  const t = await open('big');
  expect(t.tabs()).toEqual(['Favorites', 'Gemini', 'Claude (open)']);
  await t.openTab('Gemini');
  expect(t.tabs()).toEqual(['Favorites', 'Gemini (open)', 'Claude']);
  expect(t.rows()).toEqual(['NeonGemini']);
  // Looking around picks nothing, and the scale says which model it is still about.
  expect(t.last()).toEqual([]);
  expect(t.text()).toContain('Big');
  expect(document.activeElement).toBe(t.search());
});

it('opens on the favorites when the model in use is one', async () => {
  const favorites: FavoriteModel[] = [{ providerId: 'claude_code', modelId: 'small' }];
  expect((await open('small', { favorites })).tabs()[0]).toBe('Favorites (open)');
});

it('has no tabs with one AI, and a button for another one', async () => {
  const t = await open('big', { ids: ['claude_code'] });
  expect(t.tabs()).toEqual([]);
  expect(t.rows()).toEqual(['BigClaudeDefault', 'SmallClaude', 'Older models']);
  expect(t.text()).toContain('Add an AI');
});

it.each(['Gemini', 'Favorites'])('has the models when %s goes while it is open', async (tab) => {
  const t = await open('big');
  await t.openTab(tab);
  await t.leaveReady('claude_code');
  expect(t.tabs()).toEqual([]);
  expect(t.rows()).toEqual(['BigClaudeDefault', 'SmallClaude', 'Older models']);
});

it('says when the models could not be loaded, and asks again', async () => {
  let isDown = true;
  const t = await open('big', { isDown: () => isDown });
  expect(t.text()).toContain('Couldn’t load models');
  isDown = false;
  await t.press('Retry');
  await settle();
  expect(t.rows()).toEqual(['BigClaudeDefault', 'SmallClaude', 'Older models']);
});

it('goes the other way with the arrows from right to left', async () => {
  document.dir = 'rtl';
  try {
    const t = await open('big');
    await t.key('ArrowLeft');
    expect(t.last()).toEqual(['claude_code', null, 'xhigh']);
    await t.key('ArrowRight');
    await t.key('ArrowRight');
    expect(t.last()).toEqual(['claude_code', null, 'medium']);
  } finally {
    document.dir = '';
  }
});

it('goes back to the old level when the new one could not be saved', async () => {
  const t = await open('big', { isSaved: false });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const right = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true });
  await act(async () => void t.search().dispatchEvent(right));
  expect([t.level(), ...t.last()]).toEqual(['Extra high', 'claude_code', null, 'xhigh']);
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(t.level()).toBe('High (default)');
});

it('changes the effort with the arrows of the empty search, within what the model has', async () => {
  const t = await open('big');
  expect(t.level()).toBe('High (default)');
  await t.key('ArrowRight');
  await t.key('ArrowRight');
  await t.key('ArrowRight');
  expect(document.querySelector('[role=status]')?.textContent).toBe('Big, Max effort');
  expect([t.level(), ...t.last()]).toEqual(['Max', 'claude_code', null, 'max']);
  await t.openTab('Gemini');
  await t.pick('Neon');
  // Its own, and not Max, which it does not have.
  expect(t.level()).toBe('Low (default)');
  await t.key('ArrowRight');
  await t.key('ArrowRight');
  expect([t.level(), ...t.last()]).toEqual(['High', 'antigravity_cli', 'neon-high', null]);
});

it('leaves the arrows to what is typed', async () => {
  const t = await open('big');
  await t.type('neon');
  expect(t.rows()).toEqual(['NeonGemini']);
  expect(t.tabs()).toEqual(['Favorites', 'Gemini', 'Claude']);
  await t.key('ArrowRight');
  expect([t.level(), ...t.last()]).toEqual(['High (default)']);
});

it('has a place for the default of a model that does not say which level it is', async () => {
  const t = await open('old');
  expect(t.level()).toBe('Default');
  await t.key('ArrowRight');
  expect([t.level(), ...t.last()]).toEqual(['Low', 'claude_code', 'old', 'low']);
  await t.key('ArrowLeft');
  expect([t.level(), ...t.last()]).toEqual(['Default', 'claude_code', 'old', null]);
});

it('says so when a model has no levels', async () => {
  const t = await open('small');
  expect(t.level()).toBeUndefined();
  expect(t.text()).toContain('No effort levels');
});

it('shows the keys of the rows while Ctrl is held, and picks with them', async () => {
  const t = await open('big');
  await t.key('Control', { ctrlKey: true });
  expect(t.rows()).toEqual(['BigClaudeCtrl+1', 'SmallClaudeCtrl+2', 'Older models']);
  await t.key('2', { ctrlKey: true });
  expect(t.last()).toEqual(['claude_code', 'small', null]);
  await t.key('Control', {}, 'keyup');
  expect(t.rows()).toEqual(['BigClaudeDefault', 'SmallClaude', 'Older models']);
});

it('takes the ID of a model that nobody lists', async () => {
  const t = await open('big');
  await t.type('my-own');
  expect(t.rows()).toEqual(['Use “my-own”']);
  await t.pick('Use');
  expect(t.last()).toEqual(['claude_code', 'my-own', null]);
});
