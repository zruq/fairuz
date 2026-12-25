// @vitest-environment jsdom
import type {
  ProviderAuthStatus,
  ProviderDescriptor,
  ProviderId,
  ProviderModelsResult,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { cacheProviderModels, readCachedProviderModels } from '../../lib/provider-models-cache.ts';
import { useDefaultAi } from '../../state/chat-ai.ts';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { createAppQueryClient } from '../../state/query-client.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { useModelsAtStart } from '../../state/use-models-at-start.ts';
import { type RpcClientLike, workbenchStore } from '../../state/workbench-store.ts';
import { ModelSelector } from './model-selector.tsx';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => Promise.resolve() }));

const provider = (id: ProviderId, authStatus: ProviderAuthStatus) =>
  ({
    id,
    capabilities: { modelSelection: true },
    health: { providerId: id, available: true, authStatus, warnings: [] },
  }) as unknown as ProviderDescriptor;

const list = (defaultModelId: string | null): ProviderModelsResult => ({
  providerId: 'claude_code',
  models: [
    { id: 'big', label: 'Big' },
    { id: 'small', label: 'Small' },
  ],
  defaultModelId,
  supportsCustomModel: true,
});
/** What the server gives when Claude did not answer. */
const standIn: ProviderModelsResult = {
  ...list(null),
  models: [{ id: 'alias', label: 'Alias' }],
  isStandIn: true,
};

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  close();
  window.localStorage.clear();
  workbenchStore.setState(workbenchStore.getInitialState(), true);
  vi.unstubAllGlobals();
});

/** The window as it starts, with the model button in it and its picker never opened. */
async function start(
  listProviderModels: (id: ProviderId) => Promise<ProviderModelsResult>,
  authStatus: ProviderAuthStatus = 'ready',
  show = (button: Pick<ComponentProps<typeof ModelSelector>, 'ai' | 'onChoose'>) => (
    <ModelSelector {...button} />
  ),
) {
  let settingsIn = () => {};
  const settings = new Promise((resolve) => {
    settingsIn = () => resolve({ ...DEFAULT_APP_SETTINGS, preferredProviderId: 'claude_code' });
  });
  workbenchStore.setState({
    rpcClient: {
      listProviders: () =>
        Promise.resolve({
          providers: [provider('codex_cli', 'ready'), provider('claude_code', authStatus)],
        }),
      getSettings: () => settings,
      listProviderModels,
    } as unknown as RpcClientLike,
    connection: { status: 'connected' } as never,
  });
  // Apart, so the button is the last to say how to ask, as when it renders again on its own.
  function Startup() {
    useModelsAtStart();
    return null;
  }
  function Button() {
    const { ai, choose } = useDefaultAi();
    return ai && show({ ai, onChoose: choose });
  }
  const queryClient = createAppQueryClient();
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  close = () => {
    act(() => root.unmount());
    container.remove();
  };
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <I18nProvider i18n={i18n}>
          <Startup />
          <Button />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );
  const button = () => container.querySelector('button')?.textContent;
  // Until the settings are in, it looks as if the first one were in use.
  await vi.waitFor(() => expect(button()).toBe('ChatGPT'));
  await act(async () => settingsIn());
  await vi.waitFor(() => expect(button()).not.toBe('ChatGPT'));
  return {
    queryClient,
    button,
    /** The server says that another model is the default now. */
    changeDefault: () =>
      act(async () =>
        workbenchStore
          .getState()
          .handleServerEvent(
            { kind: 'provider.default_model_changed', providerId: 'claude_code' },
            queryClient,
          ),
      ),
  };
}

it('names the default model of the provider in use, and asks no other one', async () => {
  let answer: (models: ProviderModelsResult) => void = () => {};
  const asked = vi
    .fn<(id: ProviderId) => Promise<ProviderModelsResult>>()
    .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    .mockResolvedValueOnce(list('small'))
    .mockResolvedValueOnce(list('big'));
  const { button, changeDefault } = await start(asked);
  expect(button()).toBe('Claude');

  await act(async () => answer(list('big')));
  await vi.waitFor(() => expect(button()).toBe('Big'));

  await changeDefault();
  await vi.waitFor(() => expect(button()).toBe('Small'));
  await changeDefault();
  await vi.waitFor(() => expect(button()).toBe('Big'));
  expect(asked.mock.calls).toEqual([['claude_code'], ['claude_code'], ['claude_code']]);
});

it('goes by the name of the provider when it does not say which model is its default', async () => {
  const { button, queryClient } = await start(() => Promise.resolve(list(null)));
  await vi.waitFor(() =>
    expect(queryClient.getQueryData(queryKeys.providerModels('claude_code'))).toBeDefined(),
  );
  expect(button()).toBe('Claude');
});

it('keeps the name it remembers when the provider does not answer, and asks again', async () => {
  cacheProviderModels(list('big'));
  const { button, queryClient } = await start(() => Promise.resolve(standIn));
  await vi.waitFor(() =>
    expect(queryClient.getQueryData(queryKeys.providerModels('claude_code'))).toBeDefined(),
  );
  expect(button()).toBe('Big');
  expect(readCachedProviderModels().claude_code).toEqual(list('big'));
  const [query] = queryClient.getQueryCache().findAll({
    queryKey: queryKeys.providerModels('claude_code'),
  });
  expect(query?.isStale()).toBe(true);
});

it('asks nobody who may not be signed in, until a chat has shown the default', async () => {
  const asked = vi.fn(() => Promise.resolve(list('big')));
  const { button, changeDefault } = await start(asked, 'unknown');
  expect(button()).toBe('Claude');
  expect(asked).not.toHaveBeenCalled();

  await changeDefault();
  await vi.waitFor(() => expect(button()).toBe('Big'));
});

it('saves the one that is shown when it is picked, which can stand in for another', async () => {
  const onChoose = vi.fn();
  const pickShown = async (ignoresSame: boolean) => {
    await start(
      () => Promise.resolve(list('big')),
      'ready',
      (button) => <ModelSelector {...button} onChoose={onChoose} ignoresSame={ignoresSame} />,
    );
    await act(async () => document.querySelector('button')?.click());
    await vi.waitFor(() => expect(document.querySelector('[role="option"]')).not.toBeNull());
    await act(async () =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((row) => row.textContent?.includes('Big'))!
        .click(),
    );
    close();
  };
  await pickShown(true);
  expect(onChoose).not.toHaveBeenCalled();
  await pickShown(false);
  expect(onChoose).toHaveBeenCalledOnce();
});
