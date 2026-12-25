import type { GIVEN_TO_PLUGINS } from '@fairuz/contracts';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
import { fairuzApp } from '../api/app.ts';
import { fairuzFor } from '../api/fairuz.ts';
import { fairuzNextFor } from '../api/next.ts';
import { pluginAddress } from './plugin-address.ts';

/**
 * The code of plugins from outside. The server makes a script of each file, which hands over a
 * function that gets `require`. So the window puts them together like any CommonJS, and a plugin gets
 * the app's own React.
 */
type Require = (name: string) => unknown;
interface Module {
  exports: unknown;
}
interface File {
  /** Which file each name in the code means. What is not in it is from the app, or not there. */
  needs: Record<string, string>;
  make: (require: Require, module: Module, exports: unknown) => void;
}

/** `fairuz` and `fairuz/next` are made for each plugin. */
const FROM_THE_APP: Record<
  Exclude<(typeof GIVEN_TO_PLUGINS)[number], 'fairuz' | 'fairuz/next'>,
  unknown
> = {
  react: React,
  'react/jsx-runtime': jsxRuntime,
  'react-dom': ReactDOM,
  'fairuz/app': fairuzApp,
};

const files = new Map<string, File>();
const keyOf = (id: string, file: string) => `${id}/${file}`;

Object.assign(globalThis, {
  __fairuzPlugin: (id: string, file: string, needs: File['needs'], make: File['make']) => {
    files.set(keyOf(id, file), { needs, make });
  },
});

const IS_CODE = /\.(?:tsx?|jsx?|mjs|cjs|json)$/;
const MAIN = 'plugin.tsx';

/** Runs the code of a plugin, and returns what `plugin.tsx` gives. Rejects when any of it fails. */
export async function runPlugin(id: string): Promise<unknown> {
  await loadScripts(id, MAIN, new Set());
  await loadStyles(id);

  // So that `import { definePlugin }` finds what is in it by name.
  const fromTheApp = {
    ...FROM_THE_APP,
    fairuz: { __esModule: true, ...fairuzFor(id) },
    'fairuz/next': { __esModule: true, ...fairuzNextFor(id) },
  };
  const made = new Map<string, Module>();
  const run = (file: string): unknown => {
    const before = made.get(file);
    if (before) return before.exports;
    const { needs, make } = files.get(keyOf(id, file))!;
    const module: Module = { exports: {} };
    // Before it runs: two files can need each other.
    made.set(file, module);
    make(
      (name) => {
        const need = needs[name];
        // A picture or a sound is its address, and a style sheet is there already.
        if (need) return IS_CODE.test(need) ? run(need) : pluginAddress(id, need);
        if (Object.hasOwn(fromTheApp, name)) return fromTheApp[name as keyof typeof fromTheApp];
        throw new Error(
          `There is no “${name}”, which ${file} needs. A library has to be a file in the folder. Fairuz gives react, react-dom and fairuz.`,
        );
      },
      module,
      module.exports,
    );
    return module.exports;
  };
  const main = run(MAIN) as { default?: unknown };
  return main.default;
}

/** A file and all that it needs, each once. */
async function loadScripts(id: string, file: string, seen: Set<string>): Promise<void> {
  if (seen.has(file) || !IS_CODE.test(file)) return;
  seen.add(file);
  const script = document.createElement('script');
  // Without this a mistake in it would only be “Script error.”, with no file and no line.
  script.crossOrigin = 'anonymous';
  script.src = `${pluginAddress(id, file)}?module`;
  await isLoaded(script, file);
  const { needs } = files.get(keyOf(id, file)) ?? {};
  if (!needs) throw new Error(`${file} could not be read.`);
  await Promise.all(Object.values(needs).map((need) => loadScripts(id, need, seen)));
}

/** In the order the code names them, since a later one wins. */
async function loadStyles(id: string): Promise<void> {
  const styles: string[] = [];
  const seen = new Set<string>();
  const look = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const need of Object.values(files.get(keyOf(id, file))?.needs ?? {})) {
      if (need.endsWith('.css')) styles.push(need);
      else look(need);
    }
  };
  look(MAIN);
  await Promise.all(
    [...new Set(styles)].map((file) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = pluginAddress(id, file);
      return isLoaded(link, file);
    }),
  );
}

function isLoaded(element: HTMLScriptElement | HTMLLinkElement, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    element.addEventListener('load', () => resolve());
    element.addEventListener('error', () => reject(new Error(`${file} could not be loaded.`)));
    document.head.append(element);
  });
}
