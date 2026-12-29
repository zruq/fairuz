// @vitest-environment jsdom
import { type StartupState, serverMessage } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../i18n/i18n.ts';
import { BootGate } from './boot-screen.tsx';

afterEach(() => vi.unstubAllGlobals());

it('is seen at once when the server is not ready, also after a restart', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const uncover = vi.fn();
  const asked = Promise.withResolvers<StartupState>();
  vi.stubGlobal('fairuz', {
    getStartupState: () => asked.promise,
    onStartupState: () => () => undefined,
    look: { uncover },
  });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <BootGate>The app</BootGate>
      </I18nProvider>,
    ),
  );
  // Nobody knows yet, and it would be a flash.
  expect(uncover).not.toHaveBeenCalled();
  await act(async () =>
    asked.resolve({ phase: 'failed', error: serverMessage('startup_stopped', {}, 'No.') }),
  );
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  expect(uncover).toHaveBeenCalled();
  act(() => root.unmount());
});

it('shows the mark late while it starts, and at once when there is something to say', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.resetModules();
  const { BootGate: Gate } = await import('./boot-screen.tsx');
  let tell: (state: StartupState) => void = () => undefined;
  vi.stubGlobal('fairuz', {
    getStartupState: () => new Promise(() => undefined),
    onStartupState: (told: typeof tell) => {
      tell = told;
      return () => undefined;
    },
  });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <Gate>The app</Gate>
      </I18nProvider>,
    ),
  );
  const delay = () =>
    Number.parseFloat(host.querySelector<HTMLElement>('.fairuz-late')!.style.animationDelay);
  const first = delay();
  expect(first).toBeGreaterThan(300);
  // Still the same wait.
  act(() => tell({ phase: 'starting' }));
  expect(delay()).toBe(first);
  act(() => tell({ phase: 'migrating' }));
  expect(delay()).toBe(0);
  act(() => root.unmount());
});
