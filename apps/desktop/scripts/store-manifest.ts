/**
 * What the package for the Microsoft Store says about itself, where electron-builder has no setting
 * for it: a version that the Store takes, and the name in the Start menu.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta)\.(\d+))?$/;
/** How many builds of one kind fit before the next kind begins. */
const PER_STAGE = 300;
const PER_PATCH = 1000;
/** Windows keeps each number in 16 bits. */
const HIGHEST = 65_535;

/**
 * The Store takes four plain numbers. The first can't be 0 and the last has to be, so `0.1.0-beta.2`
 * becomes `1.1.302.0` and `0.1.0` becomes `1.1.900.0`.
 *
 * Never change how it counts: Windows gives nobody a version with a lower number than theirs.
 */
export function storeVersion(version: string): string {
  const [, major, minor, patch, stage, build] = VERSION.exec(version) ?? [];
  if (!major) throw new Error(`The Store cannot follow version ${version}`);
  if (Number(build ?? 0) >= PER_STAGE) throw new Error(`Too many builds before ${version}`);
  const before = { alpha: 0, beta: PER_STAGE, full: 3 * PER_STAGE }[stage ?? 'full'] ?? 0;
  const numbers = [
    Number(major) + 1,
    Number(minor),
    Number(patch) * PER_PATCH + before + Number(build ?? 0),
    0,
  ];
  if (Math.max(...numbers) > HIGHEST) throw new Error(`Version ${version} is too high for Windows`);
  return numbers.join('.');
}

function replaceOnce(text: string, what: RegExp, by: string): string {
  if (text.match(new RegExp(what, 'g'))?.length !== 1) {
    throw new Error(`Expected ${String(what)} once in the manifest`);
  }
  return text.replace(what, by);
}

export function storeManifest(manifest: string, version: string, name: string): string {
  const numbered = replaceOnce(
    manifest,
    /(?<=<Identity\s[^>]*\sVersion=")[^"]*(?=")/,
    storeVersion(version),
  );
  // In `Properties` it has to be the name that the Store knows. This one is in the Start menu.
  return replaceOnce(numbered, /(?<=<uap:VisualElements\s[^>]*\sDisplayName=")[^"]*(?=")/, name);
}

/** electron-builder calls it by this name (`electron-builder.yml`). */
export function appxManifestCreated(path: string): void {
  const app = resolve(import.meta.dirname, '../package.json');
  const { version } = JSON.parse(readFileSync(app, 'utf8')) as { version: string };
  writeFileSync(path, storeManifest(readFileSync(path, 'utf8'), version, 'Fairuz'));
}
