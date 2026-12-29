// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type PluginJson, PluginJsonSchema } from '@fairuz/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { PluginCode } from '../../../../server/src/plugins/plugin-code.ts';
import { saveAllEditors } from '../../state/autosave.ts';
import { ItemStage } from '../items/item-stage.tsx';
import { addPlugins } from '../plugins.ts';
import { PluginsInHeader } from '../plugins-in-header.tsx';
import { serveFiles } from '../testing/added-files.ts';
import { deckItem, holdSaving, setUpWindow, show } from '../testing/window.tsx';
import { joined, mismatchOf } from './join.tsx';
import { runPlugin } from './modules.ts';
import { withReactErrors } from './react-errors.ts';

/** What `errors.txt` gets to know, which is all that whoever writes a plugin has to go by. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useLocation: () => undefined,
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

const words = (en: string) => ({ en });
const json: PluginJson = PluginJsonSchema.parse({
  id: 'lists',
  version: '1.0.0',
  api: 1,
  name: words('Lists'),
  items: {
    list: {
      name: words('List'),
      plural: words('Lists'),
      create: words('New list'),
      counted: { en: { other: '{count} lists' } },
      icon: 'icon.svg',
    },
  },
  tools: [{ name: 'lists_add', label: words('Added'), description: 'Adds.', input: {} }],
});
const { id } = deckItem();
const item = deckItem({ pluginId: 'lists', kind: 'list', title: 'Verbs' });

let dir = '';
setUpWindow([]);
beforeEach(() => {
  const base = resolve(import.meta.dirname, '../../../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  dir = mkdtempSync(join(base, 'errors-'));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** A window with a list open, of a plugin that has this in `list.tsx`. */
async function open(list: string, more = '', saved = item) {
  writeFileSync(
    join(dir, 'plugin.tsx'),
    `import { definePlugin } from 'fairuz';
import { List } from './list';

export default definePlugin({
  items: { list: { version: 1, View: List } },
  tools: { lists_add: () => undefined as never },
  ${more}
});
`,
  );
  writeFileSync(join(dir, 'list.tsx'), list);
  serveFiles(() => new PluginCode('lists', dir));
  const code = await runPlugin('lists');
  expect(mismatchOf(json, code)).toBeNull();
  addPlugins([{ plugin: joined({ json, icons: {} }, code as never), isRunning: true }]);
  const told: { id: string; text: string; isLoading: boolean }[] = [];
  const page = (
    <>
      <PluginsInHeader />
      <ItemStage itemId={id} onClose={() => undefined} />
    </>
  );
  const pluginFailed = async (input: (typeof told)[number]) => void told.push(input);
  const t = await show([saved], page, { [id]: '{"lines":[]}' }, { pluginFailed });
  return { ...t, told };
}

it.each([
  [
    'an icon that there is not',
    'import { Icon } from \'fairuz\';\nexport const List = () => <Icon name="star" />;',
    /There is no icon “star”\. There are: add, again,/,
  ],
  [
    'a component that is not there',
    "import * as parts from './parts';\nexport const List = () => <parts.Row />;",
    /Element type is invalid/,
  ],
  [
    'an object where words belong',
    "const title = { en: 'Verbs' };\nexport const List = () => <p>{title}</p>;",
    /Objects are not valid as a React child/,
  ],
])('says what and where for %s', async (_, list, what) => {
  writeFileSync(join(dir, 'parts.tsx'), 'export const Line = () => null;');
  const { host, told } = await open(list);
  expect(host.textContent).toContain('“Lists” stopped working.');
  expect(told[0]).toEqual({
    id: 'lists',
    isLoading: false,
    text: expect.stringMatching(what) as string,
  });
  // And nothing of the app.
  expect(told[0]!.text).toMatch(/\nThis was being drawn:\n(?: {4}at p\n)? {4}at List$/);
});

it('says the file and the line where React knows them', async () => {
  const { told } = await open(`import { useState } from 'react';
import { Icon } from 'fairuz';
const Line = () => { const [name] = useState('star'); return <b><Icon name={name as never} /></b>; };
export const List = () => { useState(0); return <ul><li><Line /></li></ul>; };`);
  const at = (name: string, line: number) =>
    ` {4}at ${name} \\(fairuz-plugin://lists/list\\.tsx:${line}:\\d+\\)`;
  const drawn = [' {4}at b', at('Line', 3), ' {4}at li', ' {4}at ul', at('List', 4)].join('\n');
  expect(told[0]!.text).toMatch(new RegExp(`This was being drawn:\n${drawn}$`));
});

it('says it for what is in the header as well', async () => {
  const header = 'header: { View: () => { const no: any = undefined; return no.time; } },';
  const { told } = await open('export const List = () => null;', header);
  expect(told[0]!.text).toMatch(/^TypeError: .*'time'[^]*plugin\.tsx:7/);
});

it('says what a plugin gave where the stack has nothing of it', async () => {
  const { told, press, toolAnswer } = await open(`import { changeOwnData } from 'fairuz';
export const List = ({ onChange }: any) => (
  <>
    <button onClick={() => onChange(() => undefined)}>Change</button>
    <button onClick={() => void changeOwnData((all: any) => { all; }).catch(() => {})}>Keep</button>
  </>
);`);
  holdSaving();
  await press('Change');
  await saveAllEditors();
  expect(told).toMatchObject([{ text: expect.stringMatching(/no data of an item: undefined/) }]);
  told.length = 0;
  await press('Keep');
  expect(told).toMatchObject([
    { text: expect.stringMatching(/data of an item is a plain object/) },
  ]);
  told.length = 0;
  await toolAnswer('lists_add', {});
  expect(told).toMatchObject([{ text: expect.stringMatching(/lists_add answered with no text/) }]);
});

it('asks to update the plugin when a newer one of it made the item', async () => {
  const { host } = await open('export const List = () => null;', '', { ...item, dataVersion: 2 });
  expect(host.textContent).toContain('Update “Lists” to edit this.');
});

it('says what React means where the finished app has only a number', () => {
  const short = (number: number, args = '') =>
    `Error: Minified React error #${number}; visit https://react.dev/errors/${number}${args} for the full message or use the non-minified dev environment for full errors and additional helpful warnings.\n    at x`;
  expect(withReactErrors(short(130, '?args[]=undefined&args[]='))).toMatch(
    /^Error: Element type is invalid: .* but got: undefined\. .*\n {4}at x$/,
  );
  expect(withReactErrors(short(31, '?args[]=object%20with%20keys%20%7Ben%7D&args[]='))).toContain(
    '(found: object with keys {en})',
  );
  expect(withReactErrors(short(999))).toBe(short(999));
});
