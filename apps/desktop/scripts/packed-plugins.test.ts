import { globSync, readFileSync } from 'node:fs';
import { matchesGlob, resolve } from 'node:path';
import { expect, it } from 'vite-plus/test';

const root = resolve(import.meta.dirname, '../../..');

/**
 * The code of our plugins is in the app itself. What they have for the tutor is read from files, and the
 * server does not start without one: in the repo they are all there, so only a package would show it.
 */
it('packs every file that a plugin of ours names for the tutor', () => {
  const config = readFileSync(resolve(root, 'apps/desktop/electron-builder.yml'), 'utf8');
  const [, filter] = /from: \.\.\/\.\.\/plugins, to: plugins, filter: \[(.*)\]/u.exec(config)!;
  const packed = filter!.split(/,\s+/u).map((glob) => glob.replaceAll("'", ''));
  const named = globSync('*/plugin.json', { cwd: resolve(root, 'plugins') }).flatMap((json) => {
    const files = readFileSync(resolve(root, 'plugins', json), 'utf8').matchAll(
      /"([^"\s]+\.md)"/gu,
    );
    return [...files].map(([, file]) => json.replace('plugin.json', file!));
  });
  expect(named).toContain('study-plan/work/item.md');
  expect(named.filter((file) => !packed.some((glob) => matchesGlob(file, glob)))).toEqual([]);
});
