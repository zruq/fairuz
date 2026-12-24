import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_MODULES, apiNames, apiTypes } from '@fairuz/plugins/api-names';
import type { ApiNames } from './plugin-code.ts';

/** The whole API of plugins, from `plugins/` of this repository. */
const API_FILE = 'fairuz.d.ts';

/** What the API has, to know what of it a plugin uses that is not there. */
export function readApiNames(kitDir: string): ApiNames {
  try {
    const text = readFileSync(join(kitDir, API_FILE), 'utf8');
    return new Map(
      API_MODULES.map((module) => [
        module,
        { names: new Set(apiNames(text, module)), types: new Set(apiTypes(text, module)) },
      ]),
    );
  } catch (err) {
    console.warn('[fairuz] the API of plugins could not be read:', err);
    return null;
  }
}

/** Puts it in the folder of one that somebody writes. A newer Fairuz can do more than an older one. */
export function refreshApi(kitDir: string, folder: string): void {
  const now = readFileSync(join(kitDir, API_FILE), 'utf8');
  const path = join(folder, API_FILE);
  let had: string | null = null;
  try {
    had = readFileSync(path, 'utf8');
  } catch {
    // It is not there yet, or no more.
  }
  if (had !== now) writeFileSync(path, now);
}
