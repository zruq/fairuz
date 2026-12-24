import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  PLUGIN_API_VERSION,
  type PluginJson,
  PluginJsonSchema,
  type PluginManifest,
  ReleaseVersionSchema,
  type ServerMessage,
  type SkillDefinition,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { z } from 'zod';
import { problemWithOpeners, readManifest, readPluginAids } from './plugin-aids.ts';
import { PLUGIN_MAIN, PluginProblem, problemOf } from './plugin-code.ts';
import { fileInside } from './plugin-files.ts';

/** What Fairuz writes there for whoever makes the plugin. */
export const ERRORS_FILE = 'errors.txt';
export const JSON_FILE = 'plugin.json';

const ICON_MAX_CHARS = 50_000;
/** Kept for later plugins of ours. */
const OUR_PREFIX = 'fairuz-';
/** Names of plugins we may make. An added one of that name would lose its place to ours, and its data. */
const KEPT_IDS: readonly string[] = ['chart', 'dictionary', 'pomodoro', 'worth-keeping'];

/** What is in the folder of an added plugin, apart from its code. */
export interface PluginFolder {
  json: PluginJson | null;
  /** What the server goes by. Null with a problem in what is read here. */
  manifest: PluginManifest | null;
  icons: Record<string, string>;
  aids: readonly SkillDefinition[];
  problem: ServerMessage | null;
}

/** Reads a folder. What is wrong with it is an answer too: it stops nothing else. */
export function readPluginFolder(folder: string, appVersion: string): PluginFolder {
  let json: PluginJson | null = null;
  try {
    json = readJson(folder, appVersion);
    if (!existsSync(join(folder, PLUGIN_MAIN)))
      throw new PluginProblem(`There is no ${PLUGIN_MAIN}.`);
    const icons = readIcons(folder, json);
    const manifest = readManifest(folder, json);
    return { json, manifest, icons, aids: readPluginAids(folder, json), problem: null };
  } catch (err) {
    return { json, manifest: null, icons: {}, aids: [], problem: problemOf(err) };
  }
}

function readJson(folder: string, appVersion: string): PluginJson {
  const path = join(folder, JSON_FILE);
  if (!existsSync(path)) throw new PluginProblem(`There is no ${JSON_FILE}.`, 'plugin_not_one');
  let content: unknown;
  try {
    content = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new PluginProblem(`${JSON_FILE}: ${(err as Error).message}`);
  }
  checkVersions(content, appVersion);
  const read = PluginJsonSchema.safeParse(content);
  if (!read.success) throw new PluginProblem(`${JSON_FILE}:\n${z.prettifyError(read.error)}`);
  const { id, drawing, items } = read.data;
  checkId(id);
  if (drawing !== undefined && !(drawing in items)) {
    throw new PluginProblem(`${JSON_FILE}: drawing: it has no items called “${drawing}”.`);
  }
  const problem = problemWithOpeners(read.data);
  if (problem) throw new PluginProblem(`${JSON_FILE}: ${problem}`);
  return read.data;
}

/** Before the rest: one that is made for another version can say things this one doesn't know. */
function checkVersions(content: unknown, appVersion: string): void {
  const { api, fairuz } = VersionsSchema.parse(content);
  if (api !== null && api !== PLUGIN_API_VERSION) {
    throw new PluginProblem(
      `It is made for version ${api}. This Fairuz has version ${PLUGIN_API_VERSION} of the API.`,
      api > PLUGIN_API_VERSION ? 'plugin_needs_newer_fairuz' : 'plugin_too_old',
    );
  }
  if (fairuz !== null && isOlder(appVersion, fairuz)) {
    throw new PluginProblem(
      `It needs Fairuz ${fairuz} or later. This is ${appVersion}.`,
      'plugin_needs_newer_fairuz',
    );
  }
}
const VersionsSchema = z
  .object({
    api: z.number().nullable().catch(null),
    fairuz: ReleaseVersionSchema.nullable().catch(null),
  })
  .catch({ api: null, fairuz: null });

function checkId(id: string): void {
  if (OUR_PLUGINS.some((plugin) => plugin.id === id)) {
    throw new PluginProblem(`${JSON_FILE}: the plugin “${id}” comes with Fairuz.`);
  }
  if (id.startsWith(OUR_PREFIX)) {
    throw new PluginProblem(
      `${JSON_FILE}: ids that begin with “${OUR_PREFIX}” are kept for Fairuz.`,
    );
  }
  if (KEPT_IDS.includes(id)) {
    throw new PluginProblem(`${JSON_FILE}: the id “${id}” is kept for Fairuz. Choose another.`);
  }
}

function readIcons(folder: string, json: PluginJson): Record<string, string> {
  const named = [...Object.values(json.items), ...Object.values(json.selection)];
  const names = new Set([json.icon, json.picture, ...named.map((one) => one.icon)]);
  const icons: Record<string, string> = {};
  for (const name of names) {
    if (!name) continue;
    const path = fileInside(folder, name);
    if (!path) throw new PluginProblem(`There is no ${name}, which ${JSON_FILE} names.`);
    if (statSync(path).size > ICON_MAX_CHARS) {
      throw new PluginProblem(`${name} is longer than ${ICON_MAX_CHARS} characters.`);
    }
    icons[name] = readFileSync(path, 'utf8');
  }
  return icons;
}

/** By the numbers alone: a version that is still being tested counts as finished. */
function isOlder(version: string, than: string): boolean {
  const numbers = (of: string) => of.split('-')[0]!.split('.').map(Number);
  const [a, b] = [numbers(version), numbers(than)];
  const at = a.findIndex((number, i) => number !== b[i]);
  return at >= 0 && a[at]! < b[at]!;
}
