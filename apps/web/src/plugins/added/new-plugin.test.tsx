// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  AssessmentModeSchema,
  manifestOf,
  AIDS_TO_START,
  PLUGIN_AID_MAKES,
  type PluginJson,
  PluginJsonAidSchema,
  PluginJsonKindSchema,
  PluginJsonToolSchema,
  PluginJsonSchema,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import type { Passage } from 'fairuz';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { PluginCode } from '../../../../server/src/plugins/plugin-code.ts';
import { readPluginFolder } from '../../../../server/src/plugins/plugin-folder.ts';
import { PluginRegistry } from '../../../../server/src/plugins/plugin-registry.ts';
import { ItemStage } from '../items/item-stage.tsx';
import { saveAllEditors } from '../../state/autosave.ts';
import type { Plugin } from '../plugin.ts';
import { replacePlugins } from '../plugins.ts';
import { serveFiles } from '../testing/added-files.ts';
import { deckItem, setUpWindow, settle, show } from '../testing/window.tsx';
import { joined, mismatchOf } from './join.tsx';
import { runPlugin } from './modules.ts';

/**
 * What people start from in `plugins/`: the smallest plugin and the guide. It is loaded as if somebody
 * had added it, from its files alone, with what the API gives it and nothing else.
 */
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useLocation: ({ select }: { select: (location: object) => unknown }) => select({ pathname: '/' }),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

const FOLDER = resolve(import.meta.dirname, '../../../../../plugins');
const KIT = 'new-plugin';

let putBack = () => {};
beforeEach(() => {
  serveFiles((id) => new PluginCode(id, join(FOLDER, id)));
});
afterEach(() => {
  putBack();
  vi.restoreAllMocks();
});

// After the hooks above, which then run once the window is closed.
setUpWindow([]);

const jsonOf = (id: string): PluginJson => {
  const { json, problem } = readPluginFolder(join(FOLDER, id), '1.0.0');
  expect(problem).toBeNull();
  return json!;
};

async function load(id: string): Promise<Plugin> {
  const { icons } = readPluginFolder(join(FOLDER, id), '1.0.0');
  const json = jsonOf(id);
  const code = await runPlugin(id);
  expect(mismatchOf(json, code)).toBeNull();
  const plugin = joined({ json, icons }, code as never);
  putBack = replacePlugins([plugin]);
  return plugin;
}

const PASSAGE: Passage = {
  text: 'estar',
  sentences: 'Hay que estar aquí.',
  projectId: 'p',
  file: { id: 'res_1', title: 'Curso' },
  page: 3,
  pageName: 'xii',
};

describe('the one that a new plugin starts from', () => {
  it('is the only one here that does not come with Fairuz, and every provider takes its tools', () => {
    const folders = readdirSync(FOLDER, { withFileTypes: true });
    const names = folders.filter((f) => f.isDirectory() && f.name !== 'node_modules');
    const ours = OUR_PLUGINS.map(({ id }) => id);
    expect(names.map(({ name }) => name).sort()).toEqual([KIT, ...ours].sort());
    expect(new PluginRegistry([]).problemWith(manifestOf(jsonOf(KIT)))).toBeNull();
  });

  it('works: a list to write in, to add to from a file, and that the tutor adds to', async () => {
    const plugin = await load(KIT);
    const type = { pluginId: KIT, kind: 'list', title: 'List' };
    const { id } = deckItem();
    const tab = <ItemStage itemId={id} onClose={() => {}} />;
    const t = await show([deckItem(type)], tab, { [id]: '{"lines":["ser"]}' });
    expect(t.host.textContent).toContain('ser');
    const { action } = plugin.selection!.add!;
    await settle(() => void ('run' in action && action.run(PASSAGE)));
    const lines = ['ir'];
    expect(await t.toolAnswer('new_plugin_add', { lines })).toMatchObject({
      text: 'Added 1 lines to “List”.',
    });
    // One with a name of its own, for what is made in another chat.
    const other = { lines: ['gato'], title: 'Animals' };
    expect(await t.toolAnswer('new_plugin_add', other)).toMatchObject({
      text: 'Added 1 lines to “Animals”.',
    });
    await vi.waitFor(() => expect(t.host.textContent).toContain('ir'));
    await t.press('Delete');
    await settle(() => void saveAllEditors());
    expect(t.data.get(id)).toBe('{"lines":["estar","ir"]}');
  });

  it('keeps what is half typed when its tab goes and comes back', async () => {
    await load(KIT);
    const { id } = deckItem();
    const tab = <ItemStage itemId={id} onClose={() => {}} />;
    const t = await show([deckItem({ pluginId: KIT, kind: 'list' })], tab);
    const field = () => t.host.querySelector('form input') as HTMLInputElement;
    await settle(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        field(),
        'es',
      );
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await t.render(null);
    await t.render(tab);
    await vi.waitFor(() => expect(field().value).toBe('es'));
    await t.press('Add');
    expect(t.host.querySelector('li')!.textContent).toBe('es');
    expect(field().value).toBe('');
  });

  it('is written down whole in the guide for whoever writes one', () => {
    const guide = readFileSync(join(FOLDER, 'AGENTS.md'), 'utf8');
    for (const file of ['plugin.json', 'plugin.tsx', 'icon.svg', 'picture.svg', 'plugin.css']) {
      expect(guide, file).toContain(`\n${readFileSync(join(FOLDER, KIT, file), 'utf8')}\`\`\``);
    }
    // What else a kind of item can have, as the guide shows it.
    const [, more = ''] = /```json\n(\{\n  "about".*?)```/s.exec(guide) ?? [];
    const json = JSON.parse(readFileSync(join(FOLDER, KIT, 'plugin.json'), 'utf8')) as PluginJson;
    Object.assign(json.items.list!, JSON.parse(more));
    expect(PluginJsonSchema.parse(json).items.list).toMatchObject(JSON.parse(more) as object);
    const fields = Object.keys(PluginJsonKindSchema.shape).filter((name) => name !== 'next');
    expect(Object.keys(json.items.list!).sort()).toEqual(fields.sort());
    // What may still change is where the rest of that is.
    const [, work = ''] = /```json\n(\{\n  "items": \{ "sheet".*?)```/s.exec(guide) ?? [];
    const { items, tools } = JSON.parse(work) as {
      items: { sheet: { next: object } };
      tools: { next: object }[];
    };
    const nextOf = (schema: { shape: { next: { unwrap: () => { shape: object } } } }) =>
      Object.keys(schema.shape.next.unwrap().shape);
    expect(Object.keys(items.sheet.next)).toEqual(nextOf(PluginJsonKindSchema));
    // Those of a tool are for different ones, so each is where it is explained.
    expect(tools[0]!.next).toEqual({ onlyAtWork: true });
    for (const name of nextOf(PluginJsonToolSchema)) expect(guide).toContain(`"${name}": true`);
  });

  it('says how a tool is told where something is from, as ours are', () => {
    const guide = readFileSync(join(FOLDER, 'AGENTS.md'), 'utf8');
    const [, shown = ''] = /```json\n( *\{\s*"resourceId".*?)```/s.exec(guide) ?? [];
    const { tools } = OUR_PLUGINS.find(({ id }) => id === 'interactive')!;
    const make = tools.find(({ name }) => name === 'interactive_make')!;
    const { about } = make.input.properties as { about: { properties: Record<string, object> } };
    const types = (properties: object) =>
      Object.entries(properties).map(([name, { type }]) => [name, type]);
    expect(types(JSON.parse(shown) as object)).toEqual(types(about.properties));
  });

  it('has study aids as the guide shows them', () => {
    const guide = readFileSync(join(FOLDER, 'AGENTS.md'), 'utf8');
    const [, shown = ''] = /```json\n(\{\n  "aids".*?)```/s.exec(guide) ?? [];
    const json = JSON.parse(readFileSync(join(FOLDER, KIT, 'plugin.json'), 'utf8')) as object;
    const { aids, items } = PluginJsonSchema.parse({ ...json, ...(JSON.parse(shown) as object) });
    const { next, ...make } = aids.make!;
    expect({ make }).toEqual((JSON.parse(shown) as Pick<PluginJson, 'aids'>).aids);
    // Every field is in it, and all that can stand there is said below it.
    const fields = Object.keys(PluginJsonAidSchema.shape).filter((name) => name !== 'next');
    expect(Object.keys(make).sort()).toEqual(fields.sort());
    // What may still change is where the rest of that is.
    const [, switches = ''] = /```json\n(\{ "next".*?)```/s.exec(guide) ?? [];
    const on = Object.fromEntries(Object.keys(next).map((name) => [name, true]));
    expect(JSON.parse(switches)).toEqual({ next: on });
    expect(Object.keys(items)).toContain(aids.make!.makes);
    const [, below = ''] = /### Aids\n(.*?)\n## /s.exec(guide) ?? [];
    // The other ones are what comes without a word about it.
    const quizzes = AssessmentModeSchema.exclude(['practice']).options;
    for (const word of [...PLUGIN_AID_MAKES, ...quizzes]) {
      expect(below).toContain(`\`${word}\``);
    }
    // One that is gone would be refused every time.
    const [, named = ''] = /can name another `mode`: (.*?)\. /.exec(below) ?? [];
    const known = [...quizzes, 'quiz'];
    const words = [...named.matchAll(/`([a-z_]+)`/g)].map(([, word]) => word);
    expect(words).toEqual(expect.arrayContaining(quizzes));
    expect(known).toEqual(expect.arrayContaining(words));
  });

  it('can start the study aids that the guide names', () => {
    const skills = resolve(FOLDER, '../skills');
    const files = readdirSync(skills, { recursive: true, encoding: 'utf8' });
    const ids = files
      .filter((file) => file.endsWith('.md') && file !== 'README.md')
      .map((file) => /^id: (\S+)$/m.exec(readFileSync(join(skills, file), 'utf8'))![1]);
    const guide = readFileSync(join(FOLDER, 'AGENTS.md'), 'utf8');
    const [line] = /^.*can be an `aid`.*$/m.exec(guide)!;
    const named = [...line.matchAll(/`([a-z]+(?:-[a-z]+)+)`/g)].map(([, one]) => one);
    expect(named).toEqual([...AIDS_TO_START]);
    expect(ids).toEqual(expect.arrayContaining(named));
    for (const { items, aids } of [jsonOf(KIT), ...OUR_PLUGINS]) {
      for (const { openers: some = [], askForNew } of Object.values(items)) {
        const started = [...some, askForNew].flatMap((opener) => opener?.aid ?? []);
        expect([...Object.keys(aids), ...AIDS_TO_START]).toEqual(expect.arrayContaining(started));
      }
    }
  });

  it('has the colours and sizes that the guide names, and no others', () => {
    const read = (path: string) => readFileSync(join(FOLDER, path), 'utf8');
    const named = (text: string) => [...new Set(text.match(/--fairuz-[a-z-]+[a-z]/g))].sort();
    const there = named(read('../apps/web/src/styles/plugins.css'));
    expect(named(read('AGENTS.md'))).toEqual(there);
    const used = read(join(KIT, 'plugin.css')).match(/--[a-z][a-z-]+/g) ?? [];
    expect(there).toEqual(expect.arrayContaining(used));
  });
});
