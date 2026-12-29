import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, it } from 'vite-plus/test';
import { storeManifest, storeVersion } from './store-manifest.ts';

it('counts versions as the Store wants them, in the order they come out', () => {
  const inOrder = {
    '0.1.0-alpha.1': '1.1.1.0',
    '0.1.0-beta.1': '1.1.301.0',
    '0.1.0-beta.12': '1.1.312.0',
    '0.1.0': '1.1.900.0',
    '0.1.1-beta.1': '1.1.1301.0',
    '0.1.1': '1.1.1900.0',
    '0.2.0-alpha.1': '1.2.1.0',
    '1.0.0-beta.1': '2.0.301.0',
    '1.0.0': '2.0.900.0',
  };
  expect(Object.keys(inOrder).map(storeVersion)).toEqual(Object.values(inOrder));
  const sizes = Object.values(inOrder).map((version) =>
    version.split('.').reduce((sum, part) => sum * 65_536 + Number(part), 0),
  );
  expect(sizes).toEqual(sizes.toSorted((a, b) => a - b));
});

it('refuses a version that would come out wrong', () => {
  for (const wrong of ['0.1', '0.1.0-rc.1', '0.1.0-beta.300', '0.1.65', '0.70000.0'])
    expect(() => storeVersion(wrong), wrong).toThrow();
});

it('changes the version and the name in the Start menu, and nothing else', () => {
  // The one electron-builder fills in.
  const require = createRequire(import.meta.url);
  const builder = createRequire(require.resolve('electron-builder/package.json'));
  const library = dirname(builder.resolve('app-builder-lib/package.json'));
  const template = readFileSync(join(library, 'templates/appx/appxmanifest.xml'), 'utf8');
  const filled = template
    .replace('${version}', '0.1.0.0')
    .replaceAll('${displayName}', 'Fairuz AI Tutor');
  const made = storeManifest(filled, '0.1.0-beta.1', 'Fairuz');
  expect(made).toContain('Version="1.1.301.0"');
  expect(made).toContain('<DisplayName>Fairuz AI Tutor</DisplayName>');
  expect(made).toMatch(/<uap:VisualElements[^>]* DisplayName="Fairuz"/);
  expect(
    made
      .replace('1.1.301.0', '0.1.0.0')
      .replace('DisplayName="Fairuz"', 'DisplayName="Fairuz AI Tutor"'),
  ).toBe(filled);
  expect(() => storeManifest('<Package/>', '0.1.0', 'Fairuz')).toThrow();
});
