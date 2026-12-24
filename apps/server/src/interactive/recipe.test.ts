import { resolve } from 'node:path';
import { expect, it } from 'vite-plus/test';
import { readOurAids } from '../plugins/plugin-aids.ts';
import { skillRecipe } from '../skills/skill-recipe.ts';
import { InteractivePages } from './pages.ts';

const [aid] = readOurAids(resolve(import.meta.dirname, '../../../../plugins')).filter(
  ({ plugin }) => plugin?.id === 'interactive',
);
const pages = new InteractivePages();
const path = pages.add({ title: 'x', page: '<p>', saved: null });
const shelf = async (name: string) => {
  const address = new URL(path.replace(/page$/, `shelf/${name}`), 'http://127.0.0.1');
  return (await pages.serve(address, address.origin))?.bytes.toString() ?? null;
};
const named = (pattern: RegExp) => [
  ...new Set([...aid!.body.matchAll(pattern)].map(([, name]) => name!)),
];

it('is the study aid of the plugin, and says which tools there are for it', () => {
  expect(aid!.frontmatter.id).toBe('interactive/make');
  const recipe = skillRecipe(aid!);
  expect(recipe).toContain('`interactive_make`, `interactive_change`, `interactive_try`');
  for (const name of named(/`(interactive_\w+)`/g)) expect(aid!.plugin!.tools).toContain(name);
  // Something to try need not come from a file, such as a timer.
  expect(recipe).toContain('When it is about their files, look');
});

it('names nothing that a page does not have', async () => {
  const script = await shelf('kit.js');
  const calls = named(/\bfairuz\.(\w+)/g);
  expect(calls).toEqual(expect.arrayContaining(['save', 'tried', 'color']));
  for (const name of calls) expect(script, name).toMatch(new RegExp(`\\b${name}\\b`));

  const styles = await shelf('kit.css');
  const colors = named(/`(--[a-z0-9-]+)`/g);
  expect(colors.length).toBeGreaterThan(10);
  for (const name of colors) expect(styles, name).toContain(`${name}:`);
  for (const name of named(/`\.(\w+)`/g)) expect(styles, name).toContain(`.${name}`);

  const files = named(/shelf\/([\w.]+)/g);
  expect(files).toEqual(['d3.js', 'katex.js']);
  for (const name of files) expect(await shelf(name), name).not.toBeNull();
});
