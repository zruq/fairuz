// @vitest-environment jsdom
import type { ProviderDescriptor } from '@fairuz/contracts';
import { expect, it, vi } from 'vite-plus/test';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { useConnectAiStore } from '../../state/connect-ai.ts';
import { TutorStep } from './tutor-step.tsx';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => Promise.resolve() }));

setUpWindow();

const claude = {
  id: 'claude_code',
  displayName: 'Claude',
  capabilities: { modelSelection: true },
  setup: null,
  health: { providerId: 'claude_code', available: true, authStatus: 'ready', warnings: [] },
} as unknown as ProviderDescriptor;

it('waits after a sign-in, with the model there to change and Continue at hand', async () => {
  const onNext = vi.fn();
  useConnectAiStore.setState({ connecting: { providerId: 'claude_code', since: 0 } as never });
  const { host } = await show(
    [],
    <TutorStep hasTutor opening={false} onBusy={() => {}} onNext={onNext} />,
    {},
    {
      listProviders: async () => ({
        providers: [claude],
      }),
      listProviderModels: async () => ({
        providerId: 'claude_code',
        models: [{ id: 'big', label: 'Big' }],
        defaultModelId: 'big',
        supportsCustomModel: false,
      }),
      providerSetupStatus: async () => [],
    },
  );
  await settle();
  const button = () =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Continue');
  expect(button()).toBeUndefined();
  await settle(() =>
    useConnectAiStore.setState({
      connecting: null,
      connected: { providerId: 'claude_code' } as never,
    }),
  );
  await new Promise((done) => setTimeout(done, 1_000));
  await settle();
  expect(onNext).not.toHaveBeenCalled();
  expect(host.querySelector('[aria-label^="Model:"]')?.textContent).toContain('Big');
  expect(document.activeElement).toBe(button());
  await settle(() => button()?.click());
  expect(onNext).toHaveBeenCalledOnce();
});
