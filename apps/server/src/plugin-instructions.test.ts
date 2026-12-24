import type { PluginItem, PluginManifest } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { changedPlugins, pluginItemsPointer } from './plugins/plugin-instructions.ts';

const tool = (name: string, description = 'Does it.') => ({
  name,
  description,
  jsonSchema: { type: 'object' },
});
const CARDS: PluginManifest = {
  id: 'flashcards',
  name: 'Flashcards',
  instructions: 'Suggest a deck.',
  tools: [tool('flashcards_add'), tool('flashcards_sort')],
};
const BOARDS: PluginManifest = { id: 'whiteboards', name: 'Whiteboards', tools: [tool('draw')] };
const CLOCK: PluginManifest = { id: 'clock', name: 'Clock' };

describe('what a chat that goes on hears of plugins', () => {
  const all = [BOARDS, CARDS, CLOCK];
  const hears = (
    now: readonly PluginManifest[],
    before: readonly PluginManifest[] | null,
    off: readonly string[] = [],
  ) => changedPlugins(now, before, (id) => !off.includes(id));

  it('is nothing while nothing changed, also where a plugin gives the tutor nothing', () => {
    expect(hears(all, all)).toBeNull();
    expect(hears(all, [BOARDS, CARDS])).toBeNull();
    expect(hears([BOARDS, CARDS], all)).toBeNull();
  });

  it('is what was turned on or off, or removed', () => {
    const on =
      '[The plugin Flashcards is on: you have flashcards_add, flashcards_sort. Suggest a deck.]';
    const off =
      '[The plugin Flashcards is off now: flashcards_add, flashcards_sort are gone. Go on without it.]';
    expect(hears(all, [BOARDS])).toBe(on);
    expect(hears(all, all, ['flashcards'])).toBe(off);
    expect(hears([BOARDS], all)).toBe(off);
  });

  it('is what another version of a plugin has', () => {
    const next = { ...CARDS, tools: [tool('flashcards_add', 'Adds cards.')] };
    expect(hears([BOARDS, next], all)).toBe(
      '[The plugin Flashcards was changed: you have flashcards_add; flashcards_sort is gone. Suggest a deck.]',
    );
  });

  it('is how things are when nobody knows what it was told', () => {
    expect(hears([BOARDS, CARDS], null, ['whiteboards'])?.split('\n')).toEqual([
      '[The plugin Whiteboards is off now: draw is gone. Go on without it.]',
      expect.stringMatching(/^\[The plugin Flashcards is on: /),
    ]);
  });
});

describe('what a chat hears of what a project has', () => {
  const MAPS: PluginManifest = {
    id: 'maps',
    name: 'Maps',
    aboutItems: { map: { plural: 'Maps', instructions: 'Keep them up to date.' } },
  };
  const map = (n: number, more: Partial<PluginItem> = {}) =>
    ({
      id: `pi_${n}`,
      pluginId: 'maps',
      kind: 'map',
      title: `Map ${n}`,
      updatedAt: `2026-12-26T00:00:0${n}.000Z`,
      ...more,
    }) as PluginItem;

  it('is what is there, the last one changed first, and what to do with it', () => {
    const items = [map(1), map(2, { title: 'Who] is [who' }), map(3, { kind: 'sheet' })];
    expect(pluginItemsPointer([CARDS, MAPS], items)).toBe(
      '[Maps in this project: "Who) is (who" (itemId=pi_2), "Map 1" (itemId=pi_1). Keep them up to date.]',
    );
  });

  it('is nothing in a project without any, and a few of many', () => {
    expect(pluginItemsPointer([MAPS], [])).toBeNull();
    expect(pluginItemsPointer([CARDS], [map(1)])).toBeNull();
    const many = pluginItemsPointer(
      [MAPS],
      Array.from({ length: 9 }, (_, i) => map(i + 1)),
    )!;
    expect(many.match(/itemId=/g)).toHaveLength(5);
    expect(many).toContain('Map 9');
  });
});
