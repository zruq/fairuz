// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../i18n/i18n.ts';
import { isFullPage, parseWorkbenchSearch } from '../lib/workbench-search.ts';
import { DEFAULT_APP_SETTINGS } from '../state/provider-selection.ts';
import { queryKeys } from '../state/query-keys.ts';
import { useSettingsNavigation } from '../state/use-settings-navigation.ts';
import type { Plugin } from './plugin.ts';
import { PluginPageView } from './plugin-page.tsx';
import { replacePlugins } from './plugins.ts';
import { usePagesWithButton } from './use-plugins.ts';

const words = (message: string) => ({ id: message, message });
const stars: Plugin = {
  id: 'stars',
  name: words('Stars'),
  page: { View: () => <p>A sky full of them</p>, icon: () => null, buttons: ['projects'] },
};
const plain: Plugin = { id: 'plain', name: words('Plain') };
/** Only the plugin itself opens its page. */
const inner: Plugin = {
  id: 'inner',
  name: words('Inner'),
  page: { View: () => <p>Further in</p>, icon: () => null },
};
const broken: Plugin = {
  id: 'broken',
  name: words('Broken'),
  page: {
    View: () => {
      throw new Error('On purpose');
    },
    icon: () => null,
  },
};

let close = () => {};
let putBack = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', () => undefined);
  putBack = replacePlugins([stars, plain, inner, broken]);
});
afterEach(() => {
  close();
  putBack();
  vi.unstubAllGlobals();
});

const settle = (change: () => void = () => undefined) =>
  act(async () => {
    change();
    await new Promise((done) => setTimeout(done, 10));
  });

/** The addresses of the app that matter here, and buttons for what the app does with them. */
async function open(address: string) {
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const turn = (plugins: Record<string, boolean>) =>
    settle(() => cache.setQueryData(queryKeys.settings, { ...DEFAULT_APP_SETTINGS, plugins }));
  cache.setQueryData(queryKeys.settings, DEFAULT_APP_SETTINGS);

  function App() {
    const { cameFrom, openSettings, leaveSettings } = useSettingsNavigation();
    const projects = usePagesWithButton('projects').map(({ id }) => id);
    const plan = usePagesWithButton('days').map(({ id }) => id);
    return (
      <>
        <button type="button" onClick={() => openSettings()}>
          Open settings
        </button>
        <button type="button" onClick={leaveSettings}>
          Leave settings
        </button>
        <output>{`from ${cameFrom?.id ?? 'the app'}; ${projects.join()}; ${plan.join()}`}</output>
        <Outlet />
      </>
    );
  }
  const root = createRootRoute({ component: App, validateSearch: parseWorkbenchSearch });
  const page = createRoute({
    getParentRoute: () => root,
    path: '/plugin/$pluginId',
    component: function Page() {
      return <PluginPageView pluginId={page.useParams().pluginId} />;
    },
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: '/', component: () => <p>Home</p> }),
      createRoute({ getParentRoute: () => root, path: '/settings', component: () => <p>Set</p> }),
      page,
    ]),
    history: createMemoryHistory({ initialEntries: [address] }),
  });
  const host = document.body.appendChild(document.createElement('div'));
  const app = createRoot(host);
  close = () => {
    act(() => app.unmount());
    host.remove();
  };
  await settle(() =>
    app.render(
      <QueryClientProvider client={cache}>
        <I18nProvider i18n={i18n}>
          <RouterProvider router={router as never} />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );
  return {
    turn,
    go: (to: string) => settle(() => void router.navigate({ to } as never)),
    text: () => host.textContent,
    at: () => router.state.location.pathname,
    press: (name: string) =>
      settle(() =>
        [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
      ),
  };
}

it('shows the page of a plugin over the whole window, and Settings goes back to it', async () => {
  const t = await open('/plugin/stars');
  expect(isFullPage(t.at())).toBe(true);
  expect(t.text()).toContain('A sky full of them');
  await t.press('Open settings');
  expect(t.at()).toBe('/settings');
  expect(t.text()).toContain('from stars');
  // “Update available” is there on the other pages of Settings.
  await t.press('Open settings');
  expect(t.text()).toContain('from stars');
  await t.press('Leave settings');
  expect(t.at()).toBe('/plugin/stars');
});

it('leaves the page when its plugin is turned off, also on the way back from Settings', async () => {
  const t = await open('/plugin/stars');
  expect(t.text()).toContain('; stars; ');
  await t.press('Open settings');
  await t.turn({ stars: false });
  expect(t.text()).toContain('from the app; ; ');
  await t.press('Leave settings');
  expect(t.at()).toBe('/');

  close();
  const again = await open('/plugin/stars');
  await again.turn({ stars: false });
  expect(again.at()).toBe('/');
});

it('works for a page without a button of the app', async () => {
  const t = await open('/plugin/inner');
  expect(t.text()).toContain('; stars; ');
  expect(t.text()).toContain('Further in');
});

it('shows the next page after one that stopped', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const t = await open('/plugin/broken');
  expect(t.text()).toContain('“Broken” stopped working.');
  await t.go('/plugin/stars');
  expect(t.text()).toContain('A sky full of them');
  expect(t.text()).not.toContain('stopped working');
  said.mockRestore();
});

it('leads back to the app from an address without a page', async () => {
  for (const id of ['plain', 'nobody']) {
    const t = await open(`/plugin/${id}`);
    expect(t.at(), id).toBe('/');
    close();
    close = () => {};
  }
});
