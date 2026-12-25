import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite-plus';
import { type API_MODULES, apiNames } from '../../plugins/api-names.ts';

/** As Vite writes paths, also on Windows. */
const pathOf = (path: string) => resolve(import.meta.dirname, path).replaceAll('\\', '/');
const PLUGINS = pathOf('../../plugins');
/** Those that only tests use. */
const TESTING = pathOf('src/plugins/testing');
const API = pathOf('src/plugins/api');
const FOR = '\0fairuz:';
const NEXT_FOR = '\0fairuz/next:';
const APP = '\0fairuz/app';

/**
 * `import … from 'fairuz'` in a plugin of ours. An added plugin gets its own API as it is
 * loaded, since what it asks for depends on who asks. Ours are built with the app, so the folder a
 * file is in says which plugin it is of.
 *
 * `fairuz/app` is the same for all. Of ours only `interactive` has a reason to go past the API.
 */
export function fairuzForOurs(): Plugin {
  return {
    name: 'fairuz-for-ours',
    enforce: 'pre',
    resolveId(source, importer) {
      const folder = [PLUGINS, TESTING].find((path) => importer?.startsWith(`${path}/`));
      if (!importer || !folder) return;
      if (source === 'fairuz/app') return APP;
      if (source !== 'fairuz' && source !== 'fairuz/next') return;
      const pluginId = importer.slice(folder.length + 1).split('/')[0];
      return `${source === 'fairuz' ? FOR : NEXT_FOR}${pluginId}`;
    },
    load(id) {
      const namesOf = (module: (typeof API_MODULES)[number]) =>
        apiNames(readFileSync(`${PLUGINS}/fairuz.d.ts`, 'utf8'), module).join(', ');
      if (id === APP) {
        return [
          `import { fairuzApp } from ${JSON.stringify(`${API}/app.ts`)};`,
          `export const { ${namesOf('fairuz/app')} } = fairuzApp;`,
        ].join('\n');
      }
      const made = (start: string, module: 'fairuz' | 'fairuz/next', file: string, by: string) =>
        [
          `import { ${by} } from ${JSON.stringify(`${API}/${file}`)};`,
          `export const { ${namesOf(module)} } = ${by}(${JSON.stringify(id.slice(start.length))});`,
        ].join('\n');
      if (id.startsWith(NEXT_FOR)) return made(NEXT_FOR, 'fairuz/next', 'next.ts', 'fairuzNextFor');
      if (id.startsWith(FOR)) return made(FOR, 'fairuz', 'fairuz.ts', 'fairuzFor');
    },
  };
}
