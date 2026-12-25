// @vitest-environment jsdom
import { PluginJsonSchema } from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vite-plus/test';
import calendar from '../../../../plugins/calendar/plugin.tsx';
import conceptMap from '../../../../plugins/concept-map/plugin.tsx';
import glossary from '../../../../plugins/glossary/plugin.tsx';
import interactive from '../../../../plugins/interactive/plugin.tsx';
import knowFirst from '../../../../plugins/know-first/plugin.tsx';
import newPlugin from '../../../../plugins/new-plugin/plugin.json' with { type: 'json' };
import studyPlan from '../../../../plugins/study-plan/plugin.tsx';
import whiteboards from '../../../../plugins/whiteboards/plugin.tsx';
import { mismatchOf } from './added/join.tsx';
import { OURS } from './ours.ts';

// Its canvas needs a real browser.
vi.mock('@excalidraw/excalidraw', () => ({}));

/** The one to start from is like ours in this. */
const start = PluginJsonSchema.parse(newPlugin);

it('have the code of all that their plugin.json names, and nothing else', () => {
  const code = {
    calendar,
    whiteboards,
    interactive,
    glossary,
    'concept-map': conceptMap,
    'know-first': knowFirst,
    'study-plan': studyPlan,
  };
  for (const json of OUR_PLUGINS) {
    expect(mismatchOf(json, code[json.id as keyof typeof code]), json.id).toBeNull();
  }
  expect(OURS.map(({ id }) => id)).toEqual([
    'calendar',
    'whiteboards',
    'interactive',
    'glossary',
    'concept-map',
    'know-first',
    'study-plan',
  ]);
});

it('say everything in English, French and Arabic', () => {
  const look = (value: unknown, at: string) => {
    if (typeof value !== 'object' || value === null) return;
    if ('en' in value) expect(Object.keys(value), at).toEqual(['en', 'fr', 'ar']);
    else for (const [name, inside] of Object.entries(value)) look(inside, `${at}.${name}`);
  };
  for (const json of OUR_PLUGINS) look(json, json.id);
});

it('have a line and a picture for Settings, one for all languages and both themes', () => {
  for (const { id, about, picture } of [...OUR_PLUGINS, start]) {
    expect(about, id).toBeDefined();
    const svg = read(`${id}/${picture}`);
    expect(svg, id).toMatch(/viewBox="0 0 480 300"/);
    expect(svg, id).toContain('prefers-color-scheme: dark');
    // Letters would be in the font of the system, and in one language.
    expect(svg, id).not.toMatch(/<text|<image|<script|href=|url\((?!#)/);
  }
  for (const { about, picture } of OURS) {
    expect(about).toBeDefined();
    expect(picture).toContain('<svg');
  }
});

const plugins = resolve(import.meta.dirname, '../../../../plugins');
const read = (path: string) => readFileSync(join(plugins, path), 'utf8');

it('keep a sign of French on the line of its word, as the catalogs of the app do', () => {
  const files = readdirSync(plugins, { recursive: true, encoding: 'utf8' });
  const own = files.filter((name) => /\.(?:tsx?|json)$/.test(name) && !/node_modules/.test(name));
  const texts = own.flatMap((file) => read(file).match(/'[^'\n]*'|"[^"\n]*"/g) ?? []);
  expect(texts.filter((text) => /[\p{L}\p{N}}] [?!;:»]|« /u.test(text))).toEqual([]);
  expect(texts).toContain('"Que manque-t-il\u202f?"');
});

it('use nothing of the app but what every plugin gets', () => {
  const { dependencies } = JSON.parse(read('package.json')) as { dependencies: object };
  // Types that the server and the window share are no part of the API either.
  const known = new Set(['fairuz', ...Object.keys(dependencies)]);
  known.delete('@fairuz/contracts');
  // Its other half is in the server and in the desktop shell, and no plugin could bring that.
  const more: Record<string, string[]> = { interactive: ['@fairuz/contracts', 'fairuz/app'] };
  for (const { id } of OUR_PLUGINS) {
    const files = readdirSync(join(plugins, id), { recursive: true, encoding: 'utf8' });
    for (const file of files.filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'))) {
      const imports = read(join(id, file)).matchAll(/(?:from|import|import\() ?'([^']+)'/g);
      for (const [, from = ''] of imports) {
        const [scope, name] = from.split('/');
        const library = scope!.startsWith('@') ? `${scope}/${name}` : scope!;
        const isKnown =
          (known.has(library) && from !== 'fairuz/app') || more[id]?.includes(from) === true;
        const isInside =
          from.startsWith('.') && join(id, file, '..', from).startsWith(join(id, '/'));
        expect(isKnown || isInside, `${id}/${file} imports ${from}`).toBe(true);
      }
    }
  }
});
