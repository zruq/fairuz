// @vitest-environment jsdom
import { type AddedPlugin, PluginJsonSchema, serverMessage } from '@fairuz/contracts';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import type { Plugin } from './plugin.ts';
import { PluginsInHeader } from './plugins-in-header.tsx';
import { notable } from './testing/deck.tsx';
import { setUpWindow, show } from './testing/window.tsx';

vi.mock('@tanstack/react-router', () => ({
  useLocation: ({ select }: { select: (location: object) => unknown }) => select({ pathname: '/' }),
}));
const restarts = vi.hoisted(() => [] as unknown[]);
vi.mock('./added/restart.ts', () => ({ restartWindow: async () => void restarts.push('again') }));
vi.mock('./plugins.ts', async (original) => ({
  ...(await original<object>()),
  hasAdded: () => true,
}));

let isBroken = false;
const timer: Plugin = {
  ...notable,
  header: {
    View: () => {
      if (isBroken) throw new Error('On purpose');
      return <p>24:59</p>;
    },
  },
};
setUpWindow([timer]);
beforeEach(() => {
  isBroken = false;
  restarts.length = 0;
});

const added = (id: string, more: Partial<AddedPlugin> = {}): AddedPlugin => ({
  id,
  json: PluginJsonSchema.parse({ id, version: '1.0.0', api: 1, name: { en: id.toUpperCase() } }),
  icons: {},
  files: 'as-it-is',
  isThere: true,
  isOn: true,
  isAgreed: true,
  isOwn: true,
  isChanged: false,
  offByChange: null,
  problem: null,
  saved: [],
  isNew: false,
  ...more,
});
const open = (plugins: AddedPlugin[]) =>
  show(
    [],
    <PluginsInHeader />,
    {},
    { listPlugins: async () => ({ plugins, isPaused: false, oursWithItems: [] }) },
  );

it('has what plugins put there, and goes on without one that throws', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const t = await open([]);
  expect(t.host.textContent).toBe('24:59');
  isBroken = true;
  await t.render(<PluginsInHeader key="again" />);
  expect(t.host.textContent).toBe('“Decks” stopped working.');
  isBroken = false;
  await t.press('“Decks” stopped working.');
  expect(t.host.textContent).toBe('24:59');
  said.mockRestore();
});

it('offers to load a plugin again whose files changed, once nothing is wrong with them', async () => {
  const problem = serverMessage('plugin_unusable', {}, 'No.', 'plugin.tsx:3');
  const half = await open([added('mine', { isChanged: true, problem })]);
  expect(half.host.textContent).toBe('24:59');
  half.host.remove();
  const t = await open([added('mine', { isChanged: true }), added('other')]);
  await t.press('Reload “MINE”');
  expect(restarts).toEqual(['again']);
  t.host.remove();
  const both = await open([added('a', { isChanged: true }), added('b', { isChanged: true })]);
  expect(both.host.textContent).toContain('Reload plugins');
});
