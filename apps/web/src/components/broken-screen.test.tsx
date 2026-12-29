// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, expect, it, vi } from 'vite-plus/test';
import { App } from '../app.tsx';
import { applyLocalePreference } from '../lib/locale.ts';
import { createAppRouter } from '../router.tsx';

vi.mock('./workbench-layout.tsx', () => ({
  WorkbenchLayout: () => {
    throw new Error('It broke.');
  },
}));

// The page is loaded when it is first shown, which can take longer than this waits for it.
beforeAll(async () => {
  const router = createAppRouter();
  await router.loadRouteChunk(router.routesById['/']);
}, 60_000);
afterEach(() => {
  applyLocalePreference('en');
  vi.unstubAllGlobals();
});

it('shows a page of the app, in the learner’s language, when the whole window throws', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', () => undefined);
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  applyLocalePreference('fr');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => root.render(<App />));
  // The router starts in its own time.
  for (let i = 0; i < 50 && !host.querySelector('[role="alert"]'); i++) {
    await act(() => new Promise((done) => setTimeout(done, 20)));
  }
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('Une erreur s’est produite.');
  const buttons = [...host.querySelectorAll('button')].map((button) => button.textContent);
  expect(buttons).toEqual(['Réessayer', 'Tous les projets']);
  expect(host.textContent).not.toContain('Something went wrong');
  act(() => root.unmount());
  said.mockRestore();
});
