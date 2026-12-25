// @vitest-environment jsdom
import { type AddedPlugin, PluginJsonSchema } from '@fairuz/contracts';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { activateLocale } from '../../i18n/i18n.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { setUpWindow, settle, show } from '../testing/window.tsx';
import { TurnedOffLine, useTurnedOff, WhyItIsOff } from './turned-off.tsx';

const went = vi.hoisted(() => [] as unknown[]);
// It knows the way back, also from the page of a plugin and from Settings itself.
vi.mock('../../state/use-settings-navigation.ts', () => ({
  useSettingsNavigation: () => ({ openSettings: (place: string) => void went.push(place) }),
}));
/** The ones whose code is in this window. */
const loaded = vi.hoisted(() => new Set<string>());
vi.mock('../plugins.ts', async (original) => ({
  ...(await original<object>()),
  isLoaded: (id: string) => loaded.has(id),
}));

setUpWindow();
/** Has what is looked at come into view, or not. */
let look: (isInSight: boolean) => void = () => undefined;
beforeEach(() => {
  went.length = 0;
  loaded.clear();
  useTurnedOff.setState({ plugins: [] });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(seen: (entries: object[]) => void) {
        look = (isIntersecting) => seen([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => act(() => activateLocale('en')));

const off = (id: string, name: string, more: Partial<AddedPlugin> = {}): AddedPlugin => ({
  id,
  json: PluginJsonSchema.parse({ id, version: '1.0.0', api: 1, name: { en: name } }),
  icons: {},
  files: `files-of-${id}`,
  isThere: true,
  isOn: false,
  isAgreed: false,
  offByChange: 'new',
  isNew: false,
  isOwn: false,
  isChanged: false,
  problem: null,
  saved: [],
  ...more,
});
/** With what the server lists, which can change. */
const open = async (page: React.ReactNode, there: { plugins: AddedPlugin[] } = { plugins: [] }) => {
  const pluginsTold = vi.fn(async () => undefined);
  const listPlugins = async () => ({ plugins: there.plugins, isPaused: false, oursWithItems: [] });
  const t = await show([], page, {}, { pluginsTold, listPlugins });
  const words = () => t.host.textContent.replace(/[\u2066-\u2069]/g, '');
  return { ...t, pluginsTold, words };
};
const TIMELINE = off('timeline', 'Timeline');

it('says it in one line, which is then known to be read', async () => {
  const t = await open(<TurnedOffLine />, { plugins: [TIMELINE] });
  expect(t.words()).toBe('');
  expect(t.pluginsTold).not.toHaveBeenCalled();
  await settle(() => useTurnedOff.setState({ plugins: [TIMELINE] }));
  expect(t.words()).toContain('“Timeline” was turned off because its files changed.');
  const files = 'files-of-timeline';
  expect(t.pluginsTold.mock.calls).toEqual([[{ plugins: [{ id: 'timeline', files }] }]]);
  await t.press('Dismiss');
  expect(t.words()).toBe('');
  expect(went).toEqual([]);
});

it('counts several, and leads to them in Settings', async () => {
  const plugins = [TIMELINE, off('quotes', 'Quotes'), off('dates', 'Dates')];
  const t = await open(<TurnedOffLine />, { plugins });
  await settle(() => useTurnedOff.setState({ plugins }));
  expect(t.words()).toContain('3 plugins were turned off because their files changed.');
  act(() => activateLocale('ar'));
  expect(t.words()).toContain('أُوقفت 3 إضافات لأن ملفاتها تغيّرت.');
  act(() => activateLocale('en'));
  await t.press('Open settings');
  expect(went).toEqual(['plugins']);
  expect(t.words()).toBe('');
});

it('leads to the page of the one that it is about', async () => {
  const t = await open(<TurnedOffLine />, { plugins: [TIMELINE] });
  await settle(() => useTurnedOff.setState({ plugins: [TIMELINE] }));
  await t.press('Open settings');
  expect(went).toEqual(['plugins/added/timeline']);
});

it('is said beside the plugin too, and read once that is in sight', async () => {
  useTurnedOff.setState({ plugins: [TIMELINE, off('quotes', 'Quotes')] });
  const t = await open(<WhyItIsOff plugin={TIMELINE} />);
  expect(t.words()).toBe('Turned off because its files changed.');
  await settle(() => look(false));
  expect(t.pluginsTold).not.toHaveBeenCalled();
  await settle(() => look(true));
  expect(t.pluginsTold).toHaveBeenCalledOnce();
  expect(useTurnedOff.getState().plugins.map(({ id }) => id)).toEqual(['quotes']);
});

it('goes from the line once it is settled, also after the line was shown', async () => {
  const quotes = off('quotes', 'Quotes');
  // The line itself has told them by now.
  const there = {
    plugins: [TIMELINE, quotes].map((p) => ({ ...p, offByChange: 'told' as const })),
  };
  useTurnedOff.setState({ plugins: [TIMELINE, quotes] });
  const t = await open(
    <>
      <TurnedOffLine />
      <WhyItIsOff plugin={there.plugins[0]!} />
    </>,
    there,
  );
  expect(t.words()).toContain('2 plugins were turned off');
  // Read in Settings.
  t.pluginsTold.mockClear();
  await settle(() => look(true));
  expect(t.words()).toContain('“Quotes” was turned off');
  expect(t.pluginsTold.mock.calls.flat()).not.toMatchObject([{ plugins: [{ id: 'timeline' }] }]);
  // Turned on again, or removed, wherever that was.
  there.plugins = [];
  await settle(() => void t.cache.invalidateQueries({ queryKey: queryKeys.addedPlugins }));
  await settle();
  expect(t.words()).toBe('Turned off because its files changed.');
});

it('stays beside it once they were told, and says nothing of any other that is off', async () => {
  const t = await open(<WhyItIsOff plugin={{ ...TIMELINE, offByChange: 'told' }} />);
  expect(t.words()).toBe('Turned off because its files changed.');
  await t.render(<WhyItIsOff plugin={{ ...TIMELINE, offByChange: null }} />);
  expect(t.words()).toBe('');
  // The window still has the code of the one that was there.
  loaded.add('timeline');
  await t.render(<WhyItIsOff plugin={TIMELINE} />);
  expect(t.words()).toBe('Its files changed, so it will be off when Fairuz starts again.');
});
