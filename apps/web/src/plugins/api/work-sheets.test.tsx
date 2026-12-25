// @vitest-environment jsdom
import type { PluginItem, WorkPlaceInWindow } from '@fairuz/contracts';
import type { WorkPart } from 'fairuz/next';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { PluginPart } from '../plugin-part.tsx';
import type { Plugin } from '../plugin.ts';
import { DECK, notable } from '../testing/deck.tsx';
import { deckItem, layNothingOut, setUpWindow, show } from '../testing/window.tsx';
import { queryKeys } from '../../state/query-keys.ts';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { WorkSheets } from './work.tsx';

/** What a part is worked on in, as small sheets on the page of a plugin. */

let shown: string | undefined;
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async () => undefined,
  useRouter: () => ({ state: { location: { search: {} } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: shown }),
}));

const PAINT: Plugin = { ...notable, id: 'paint' };
setUpWindow([notable, PAINT]);
beforeEach(() => {
  shown = 'p';
  layNothingOut();
});

const DECK_ID = 'pi_deck00000001';
const PICTURE = 'pi_picture00001';
const ITEMS: PluginItem[] = [
  deckItem({ title: 'Verbs' }),
  deckItem({ id: PICTURE, pluginId: 'paint', title: 'The heart' }),
];
const partWith = (...steps: WorkPart['steps']): WorkPart => ({
  id: 'a',
  title: 'Chapter 1',
  about: '',
  steps,
});

async function open(
  part: WorkPart | undefined,
  { places = [], off }: { places?: Partial<WorkPlaceInWindow>[]; off?: string } = {},
) {
  const t = await show(
    ITEMS,
    <PluginPart pluginId={DECK.pluginId}>
      <WorkSheets itemId={DECK_ID} part={part as WorkPart} width={200} />
    </PluginPart>,
    {},
    { listWorkPlaces: async () => places as WorkPlaceInWindow[], listNotePages: async () => [] },
  );
  const seen = () => [...t.host.querySelectorAll('.work-sheet')].map((s) => s.textContent);
  if (off) {
    t.cache.setQueryData(queryKeys.settings, {
      ...DEFAULT_APP_SETTINGS,
      plugins: { [off]: false },
    });
    await t.render(
      <PluginPart pluginId={DECK.pluginId}>
        <WorkSheets itemId={DECK_ID} part={part!} width={200} />
      </PluginPart>,
    );
  }
  return { ...t, seen };
}

it('shows the item itself that the part is of, and another one that a step is done in', async () => {
  const { seen } = await open(
    partWith(
      { id: '1', text: 'Go through them', doneIn: { thisItem: true } },
      { id: '2', text: 'Look at it', doneIn: { itemId: PICTURE } },
    ),
  );
  expect(seen()).toEqual(['Verbs', 'The heart']);
});

it('names nothing of a plugin that is off', async () => {
  const part = partWith({ id: '2', text: 'Look at it', doneIn: { itemId: PICTURE } });
  const { seen } = await open(part, { off: 'paint' });
  expect(seen()).toEqual(['Chapter 1']);
});

it('is there on a page for all projects as well, where nothing was begun', async () => {
  shown = undefined;
  const t = await open(partWith({ id: '1', text: 'Say it aloud' }));
  // The plugin has its items from there, with what is in them.
  t.cache.setQueryData(queryKeys.itemsOfPlugin(DECK.pluginId, true), [
    { item: ITEMS[0], data: null },
  ]);
  await t.render(
    <WorkSheets itemId={DECK_ID} part={partWith({ id: '1', text: 'Say it aloud' })} width={200} />,
  );
  expect(t.seen()).toEqual([expect.stringContaining('Say it aloud')]);
});

it('says the same without a part, whether something was begun or not', async () => {
  const said = vi.spyOn(console, 'error').mockReturnValue(undefined);
  await open(undefined);
  expect(said.mock.calls.flat().map(String).join('\n')).toContain('WorkSheets: `part`');
});

it('has a tick on what is done, on the sheet on top', async () => {
  const part = {
    ...partWith(
      { id: '1', text: 'Write it down', doneIn: { note: {} } },
      { id: '2', text: 'Say it' },
    ),
    isDone: true,
  };
  const { host } = await open(part);
  const [top] = host.querySelectorAll('.work-front');
  expect(top!.textContent).toContain('Chapter 1');
  expect(top!.querySelector('[aria-label="Done"]')).not.toBeNull();
  expect(host.querySelectorAll('[aria-label="Done"]')).toHaveLength(1);
});
