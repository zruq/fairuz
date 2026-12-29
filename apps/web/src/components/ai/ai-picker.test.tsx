// @vitest-environment jsdom
import { type ProviderDescriptor, type ProviderSetupState, serverMessage } from '@fairuz/contracts';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vite-plus/test';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { AiPicker } from './ai-picker.tsx';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => Promise.resolve() }));

setUpWindow();

const NOT_SIGNED_IN = serverMessage('health_not_signed_in', { provider: 'Claude' }, '');
const claude = (authStatus: ProviderDescriptor['health']['authStatus']) =>
  ({
    id: 'claude_code',
    displayName: 'Claude',
    capabilities: {},
    setup: { canInstall: true, canSignIn: true, installCommand: 'install' },
    health: {
      providerId: 'claude_code',
      available: authStatus !== 'missing_binary',
      authStatus,
      version: null,
      detail: authStatus === 'unauthenticated' ? NOT_SIGNED_IN : undefined,
      warnings: [],
    },
  }) as unknown as ProviderDescriptor;

/** Signed in, with models to choose from. */
const ready = (id: ProviderDescriptor['id'], displayName: string) =>
  ({
    ...claude('ready'),
    id,
    displayName,
    capabilities: { modelSelection: true },
    health: { ...claude('ready').health, providerId: id },
  }) as ProviderDescriptor;

/** The list of AIs, with how the last step for Claude ended before or after it was looked at. */
async function picker(
  looks: (() => ProviderDescriptor)[],
  ended?: Partial<ProviderSetupState> & { isLater: boolean },
) {
  const setup = {
    providerId: 'claude_code',
    startedAt: null,
    updatedAt: new Date(Date.now() + (ended?.isLater ? 60_000 : -60_000)).toISOString(),
    phase: 'succeeded',
    ...ended,
  } as ProviderSetupState;
  const t = await show(
    [],
    <AiPicker />,
    {},
    {
      listProviders: async () => ({
        providers: [looks.shift()!()],
      }),
      providerSetupStatus: async () => (ended ? [setup] : []),
    },
  );
  await settle();
  return { ...t, row: () => t.host.querySelector('.ai-row')?.textContent ?? '' };
}
const fails = () => {
  throw new Error('Too slow');
};

it('offers to check again after a step whose outcome nobody has seen', async () => {
  const t = await picker([() => claude('missing_binary')], {
    isLater: true,
    operation: 'install',
    message: serverMessage(
      'setup_installed',
      { tool: 'Claude Code', version: '2.0.0', account: 'Claude' },
      '',
    ),
  });
  // Not “Set up”, which has just been done.
  expect(t.row()).toContain('Check again');
  expect(t.row()).toContain('Claude Code');
});

it('says what is known now, not what a step ended with', async () => {
  const t = await picker([() => claude('unauthenticated')], {
    isLater: false,
    operation: 'sign_in',
    message: serverMessage('sign_in_done', { account: 'Claude' }, ''),
  });
  expect(t.row()).toContain('Sign in');
  expect(t.row()).toContain('Not signed in to Claude yet.');
  expect(t.row()).not.toContain('Signed in to Claude.');
});

it('can look again when it could not look at all', async () => {
  const t = await picker([fails, () => claude('unauthenticated')]);
  expect(t.host.textContent).toBe('Check again');
  await t.press('Check again');
  expect(t.row()).toContain('Sign in');
});

it('names the model of the account that is chosen, and of no other', async () => {
  const open = async (page: ReactNode) => {
    const { host } = await show(
      [],
      page,
      {},
      {
        listProviders: async () => ({
          providers: [ready('claude_code', 'Claude'), ready('codex_cli', 'ChatGPT')],
        }),
        getSettings: async () => ({ ...DEFAULT_APP_SETTINGS, preferredProviderId: 'claude_code' }),
        listProviderModels: async (providerId) => ({
          providerId,
          models: [{ id: 'big', label: 'Big' }],
          defaultModelId: 'big',
          supportsCustomModel: false,
        }),
        providerSetupStatus: async () => [],
      },
    );
    await settle();
    await settle();
    return [...host.querySelectorAll('.ai-row')].map(
      (row) => row.querySelector('[aria-label^="Model:"]')?.textContent ?? null,
    );
  };
  // ChatGPT is shown before Claude.
  expect(await open(<AiPicker />)).toEqual([null, 'Big']);
  // In a chat, the message box has it.
  expect(await open(<AiPicker isCompact />)).toEqual([null, null]);
});

it('keeps the keyboard at the model when one of another account is picked', async () => {
  let settings = { ...DEFAULT_APP_SETTINGS, preferredProviderId: 'claude_code' as const };
  const { host } = await show(
    [],
    <AiPicker />,
    {},
    {
      listProviders: async () => ({
        providers: [ready('claude_code', 'Claude'), ready('codex_cli', 'ChatGPT')],
      }),
      getSettings: async () => settings,
      updateSettings: async (patch) => (settings = { ...settings, ...patch } as typeof settings),
      listProviderModels: async (providerId) => ({
        providerId,
        models: [{ id: 'm', label: `Model of ${providerId}` }],
        defaultModelId: 'm',
        supportsCustomModel: false,
      }),
      providerSetupStatus: async () => [],
    },
  );
  await settle();
  await settle();
  const press = (element?: HTMLElement | null) => settle(() => element!.click());
  await press(host.querySelector<HTMLElement>('.fairuz-field'));
  await settle();
  await press(document.querySelector<HTMLElement>('[role="toolbar"] [aria-label="ChatGPT"]'));
  await press(document.querySelector<HTMLElement>('[role="option"]'));
  await settle();
  const field = host.querySelector('[data-chosen] .fairuz-field');
  expect(field?.textContent).toContain('Model of codex_cli');
  expect(document.activeElement).toBe(field);
});

const openCode = (health: object, setup: object = {}) =>
  ({
    id: 'opencode',
    displayName: 'OpenCode',
    capabilities: { modelSelection: true },
    setup: { canInstall: true, canSignIn: false, installCommand: null, guideUrl: null, ...setup },
    health: { providerId: 'opencode', available: true, version: '2.6.7', warnings: [], ...health },
  }) as unknown as ProviderDescriptor;

it('says what to run where only a terminal gets it ready', async () => {
  const t = await picker([
    () =>
      openCode({
        authStatus: 'unauthenticated',
        detail: serverMessage('opencode_no_models', {}, ''),
        command: 'opencode auth login',
      }),
    () => openCode({ authStatus: 'ready' }),
  ]);
  expect(t.row()).toContain('OpenCode has no model yet.');
  expect(t.host.querySelector('.ai-row code')?.textContent).toBe('opencode auth login');
  // The row looks again. It has no sign-in of its own.
  expect(t.row()).not.toContain('Sign in');
  expect(t.row()).toContain('Check again');
  await settle(() => t.host.querySelector<HTMLElement>('.ai-pick')!.click());
  await settle();
  expect(t.row()).not.toContain('Check again');
  expect(t.host.querySelector('.ai-row code')).toBeNull();
});

it('leads to the page of an app that has no installer for this computer', async () => {
  const guideUrl = 'https://opencode.ai/docs';
  const health = { authStatus: 'missing_binary', available: false, version: null };
  const t = await picker([() => openCode(health, { canInstall: false, guideUrl })]);
  expect(t.host.querySelector('.ai-row a')?.getAttribute('href')).toBe(guideUrl);
  expect(t.row()).not.toContain('Set up');
});

it('says what a model of Ollama needs, and nothing for others', async () => {
  const says = async (model: string) => {
    const { host } = await show(
      [],
      <AiPicker />,
      {},
      {
        listProviders: async () => ({ providers: [openCode({ authStatus: 'ready' })] }),
        getSettings: async () => ({
          ...DEFAULT_APP_SETTINGS,
          preferredProviderId: 'opencode',
          preferredModels: { opencode: model },
        }),
        listProviderModels: async (providerId) => ({
          providerId,
          models: [{ id: model, label: model }],
          defaultModelId: model,
          supportsCustomModel: false,
        }),
        providerSetupStatus: async () => [],
      },
    );
    await settle();
    await settle();
    return host.querySelector('.ai-row')?.textContent ?? '';
  };
  expect(await says('ollama/qwen3:8b')).toContain('context length in Ollama');
  expect(await says('openai/gpt-6-sol')).not.toContain('context length');
});
