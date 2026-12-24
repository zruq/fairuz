import { readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import { Script } from 'node:vm';
import { GIVEN_TO_PLUGINS, type ServerMessage, serverMessage } from '@fairuz/contracts';
import { transform } from 'sucrase';
import { canBePart, fileInside } from './plugin-files.ts';

/** What is wrong with a plugin, for whoever writes it. */
export class PluginProblem extends Error {
  /** For the learner, where it is something they can do something about. */
  readonly notice: ServerMessage;

  constructor(message: string, code: PluginProblemCode = 'plugin_unusable') {
    super(message);
    const isForWriter = code === 'plugin_unusable';
    this.notice = serverMessage(code, {}, message, isForWriter ? message : null);
  }
}

type PluginProblemCode =
  | 'plugin_unusable'
  | 'plugin_not_one'
  | 'plugin_too_large'
  | 'plugin_needs_newer_fairuz'
  | 'plugin_too_old';

/** Of anything that was caught while reading one. */
export const problemOf = (err: unknown): ServerMessage =>
  (err instanceof PluginProblem ? err : new PluginProblem(textOf(err))).notice;

const textOf = (err: unknown) => (err instanceof Error && err.message) || String(err);

export const PLUGIN_MAIN = 'plugin.tsx';

const CODE = /\.(?:tsx?|jsx?|mjs|cjs)$/;
/** What an import gives as a value. All else is asked for by its address. */
const IS_MODULE = /\.(?:tsx?|jsx?|mjs|cjs|json)$/;
/** What an import can leave out, and `.js` where the file is TypeScript. */
const ENDINGS = ['', '.tsx', '.ts', '.jsx', '.js', '.cjs', '.mjs', '.json'];
/** Sucrase needs about half a second for this, and nothing else goes on in the server meanwhile. */
const MOST_CHARS = 1_000_000;

const REQUIRED = /\brequire\((['"])([^'"\n]+)\1\)/g;
/** What Sucrase makes of an import of the API. Types are gone by then. */
const API_IMPORT = /\bvar (\w+) = require\((['"])(fairuz(?:\/(?:app|next))?)\2\)/g;

/** What Sucrase makes of `export { Item }`, up to what is passed on. */
const PASSED_ON = /\bexports\.\s*\w+ = $/;

/** What each module of the API has, by its name. Null when that can't be read. */
export type ApiNames = ReadonlyMap<
  string,
  { names: ReadonlySet<string>; types: ReadonlySet<string> }
> | null;

/** A file made into JavaScript, and what it imports from the folder. */
interface Made {
  /** When the file was saved, and how long it was. */
  changed: string;
  code: string;
  names: string[];
  /** What it imports, and what of the API it uses, to say what of that is not there. */
  imports: { name: string; line: number }[];
  uses: { module: string; name: string; line: number; isPassedOn: boolean }[];
}

/** What the window runs. All before the code is on its first line, so that the others stay in place. */
function wrapped(id: string, file: string, needs: Record<string, string>, { code }: Made): string {
  const names = [id, file, needs].map((name) => JSON.stringify(name)).join(',');
  return `__fairuzPlugin(${names},function(require,module,exports){${code}\n});`;
}

/**
 * The code of an added plugin as the window runs it. It is TypeScript without a build step, so
 * what somebody reads is what runs. Each file becomes a function that gets `require`, with its lines
 * where they were, and is made again only when it changed.
 */
export class PluginCode {
  readonly #id: string;
  readonly #folder: string;
  readonly #api: ApiNames;
  readonly #made = new Map<string, Made>();

  constructor(id: string, folder: string, api: ApiNames = null) {
    this.#id = id;
    this.#folder = folder;
    this.#api = api;
  }

  /** What the window runs for a file; null when that is not code. */
  scriptOf(file: string): string | null {
    return IS_MODULE.test(file)
      ? wrapped(this.#id, file, this.#needsOf(file), this.#make(file))
      : null;
  }

  /** Goes through everything that `plugin.tsx` needs. Throws where something is not there or wrong. */
  check(): string[] {
    const seen = new Set<string>();
    const look = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      if (!IS_MODULE.test(file)) return;
      this.#checkImports(file);
      for (const need of Object.values(this.#needsOf(file))) look(need);
    };
    look(PLUGIN_MAIN);
    return [...seen];
  }

  #checkImports(file: string): void {
    const { imports, uses } = this.#make(file);
    for (const { name, line } of imports) {
      const isFile = name.startsWith('.');
      if (isFile ? this.#find(file, name) : GIVEN.has(name)) continue;
      const hint = !isFile
        ? ` A library has to be a file in the folder. ${WHAT_THERE_IS}`
        : canBePart(posix.join(posix.dirname(file), name))
          ? ''
          : ' Nothing in “node_modules”, or in what begins with a dot, is part of a plugin.';
      throw new PluginProblem(`${file}:${line}: There is no “${name}”.${hint}`);
    }
    for (const { module, name, line, isPassedOn } of uses) {
      const has = this.#api?.get(module);
      if (!has || has.names.has(name)) continue;
      // Somebody may have left out that it is one, and then there is only nothing to pass on.
      const isType = has.types.has(name);
      if (isType && isPassedOn) continue;
      const what = isType
        ? `“${name}” of “${module}” is only a type`
        : `“${module}” has no “${name}”`;
      // What is new begins in one module and moves to another.
      const other = [...this.#api!].find(([, { names }]) => names.has(name))?.[0];
      const hint = other ? ` It is in “${other}”.` : '';
      throw new PluginProblem(`${file}:${line}: ${what}.${hint}`);
    }
  }

  /** Which file each import means. Looked up anew: one that was missing can be there by now. */
  #needsOf(file: string): Record<string, string> {
    return Object.fromEntries(
      this.#make(file).names.flatMap((name) => {
        const found = this.#find(file, name);
        return found ? [[name, found]] : [];
      }),
    );
  }

  #make(file: string): Made {
    const path = fileInside(this.#folder, file);
    if (!path) throw new PluginProblem(`There is no ${file}.`);
    const { mtimeMs, size } = statSync(path);
    const changed = `${mtimeMs} ${size}`;
    const before = this.#made.get(file);
    if (before?.changed === changed) return before;

    const source = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
    const code = file.endsWith('.json')
      ? `module.exports = ${jsonOf(file, source)};`
      : javaScriptOf(file, source);
    const made = { changed, code, ...importsOf(file, source, code) };
    // Only read, never run: the server runs no code of a plugin.
    parse(file, wrapped(this.#id, file, {}, made));
    this.#made.set(file, made);
    return made;
  }

  /** The file that an import means. */
  #find(from: string, name: string): string | null {
    const named = posix.join(posix.dirname(from), name);
    const asTypeScript = named.replace(/\.jsx?$/, '');
    const paths = [
      ...ENDINGS.map((ending) => named + ending),
      ...ENDINGS.slice(1, 3).map((ending) => asTypeScript + ending),
      ...ENDINGS.slice(1).map((ending) => `${named}/index${ending}`),
    ];
    return paths.find((path) => fileInside(this.#folder, path)) ?? null;
  }
}

const GIVEN: ReadonlySet<string> = new Set(GIVEN_TO_PLUGINS);
const WHAT_THERE_IS = `Fairuz gives ${GIVEN_TO_PLUGINS.filter((name) => !name.endsWith('runtime')).join(', ')}.`;

/** `code` has its lines where `source` has them. */
function importsOf(
  file: string,
  source: string,
  code: string,
): Pick<Made, 'names' | 'imports' | 'uses'> {
  if (!CODE.test(file)) return { names: [], imports: [], uses: [] };
  const lineAt = (index: number) => code.slice(0, index).split('\n').length;
  const required = [...code.matchAll(REQUIRED)].map(({ 2: name = '', index }) => ({ name, index }));
  // One that is written as `require` can stand where it is only asked for if it is there, and in a
  // comment. All others were an import.
  const written = new Set([...source.matchAll(REQUIRED)].map(({ 2: name }) => name));
  return {
    names: required.map(({ name }) => name).filter((name) => name.startsWith('.')),
    imports: required
      .filter(({ name }) => !written.has(name))
      .map(({ name, index }) => ({ name, line: lineAt(index) })),
    uses: [...code.matchAll(API_IMPORT)].flatMap(({ 1: variable, 3: module = '' }) =>
      [...code.matchAll(new RegExp(`\\b${variable}\\.(\\w+)`, 'g'))].map(
        ({ 1: name = '', index }) => ({
          module,
          name,
          line: lineAt(index),
          isPassedOn: PASSED_ON.test(code.slice(0, index)),
        }),
      ),
    ),
  };
}

function jsonOf(file: string, source: string): string {
  try {
    return JSON.stringify(JSON.parse(source));
  } catch (err) {
    throw new PluginProblem(`${file}: ${(err as Error).message}`);
  }
}

function javaScriptOf(file: string, source: string): string {
  // A finished library. Most are too large to go through again, and telling from the text whether it
  // is an ES module goes wrong.
  if (file.endsWith('.cjs')) return source;
  if (source.length > MOST_CHARS) {
    throw new PluginProblem(
      `${file} is longer than ${MOST_CHARS / 1_000_000} million characters. Make it a CommonJS file with a name that ends in .cjs: that is taken as it is.`,
    );
  }
  try {
    return transform(source, {
      transforms: ['typescript', 'jsx', 'imports'],
      jsxRuntime: 'automatic',
      production: true,
    }).code;
  } catch (err) {
    // “Unexpected token (12:5)”
    const { message } = err as Error;
    const at = /^(?:Error transforming [^:]*: )?(.*) \((\d+):(\d+)\)$/s.exec(message);
    throw new PluginProblem(at ? `${file}:${at[2]}:${at[3]}: ${at[1]}` : `${file}: ${message}`);
  }
}

function parse(file: string, script: string): void {
  try {
    new Script(script, { filename: file });
  } catch (err) {
    // “cards.tsx:12”, the line, a mark under it, and what is wrong.
    const { message, stack = '' } = err as Error;
    const line = /^.*:(\d+)\n/.exec(stack)?.[1];
    throw new PluginProblem(`${file}${line ? `:${line}` : ''}: ${message}`);
  }
}
