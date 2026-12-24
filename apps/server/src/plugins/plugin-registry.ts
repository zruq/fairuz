import {
  manifestOf,
  PLUGIN_TOOL_TEXT_MAX_CHARS,
  PluginIdSchema,
  type PluginItemType,
  type PluginManifest,
  type PluginToolDefinition,
  type SkillDefinition,
  type ToolJsonDefinition,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { AGY_REFUSED_INPUTS, agyMayUse } from '../providers/agy-acp-adapter.ts';
import { geminiSchemaProblems } from '../providers/gemini-schema.ts';
import { inputProblem } from '../tools/input-problem.ts';
import { checkOf, objectsWithoutFields, problemsOfSchema } from './input-schema.ts';

/** Both OpenAI and Gemini take 64 characters (as of 2026-12), and the CLIs add `mcp__fairuz__`. */
const NAME_MAX_CHARS = 50;
/** Without a double `_`, which separates the server from the tool in a CLI's name for it. */
const NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
/** Anthropic refuses a tool with an input of another name (as of 2026-12). */
const INPUT_NAME = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
/** Claude Code before version 2.1.296 drops the rest (as of 2026-12). */
export const TOOL_DESCRIPTION_MAX_CHARS = 2_048;
/** All of them go out with every first request, and Codex keeps no more of one than it is told to. */
export const TOOL_SCHEMA_MAX_BYTES = 8_000;
const INSTRUCTIONS_MAX_CHARS = 600;
/** Gemini takes no more in one request (as of 2026-12). Counted as if every plugin were on. */
const TOOLS_MAX = 128;

/** What the plugins give the tutor. A plugin that any provider would stumble over is refused. */
export class PluginRegistry {
  readonly #coreTools: readonly ToolJsonDefinition[];
  /** Those that come with Fairuz. */
  readonly #ours: readonly PluginManifest[];
  /** Those from outside that run now. */
  #added: readonly PluginManifest[] = [];
  readonly #ourAids: readonly SkillDefinition[];
  #addedAids: readonly SkillDefinition[] = [];
  #byTool = new Map<string, PluginManifest>();

  /** One of ours that can't be used is a mistake of ours, so nothing starts with it. */
  constructor(
    coreTools: readonly ToolJsonDefinition[],
    ours: readonly PluginManifest[] = OUR_PLUGINS.map(manifestOf),
    ourAids: readonly SkillDefinition[] = [],
  ) {
    this.#coreTools = coreTools;
    this.#ours = ours;
    this.#ourAids = ourAids;
    const problems = problemsOf(ours, coreTools);
    if (problems.length > 0)
      throw new Error(`These plugins can't be used:\n${problems.join('\n')}`);
    this.setAdded([]);
  }

  get all(): readonly PluginManifest[] {
    return [...this.#ours, ...this.#added];
  }

  get added(): readonly PluginManifest[] {
    return this.#added;
  }

  isOurs(pluginId: string): boolean {
    return this.#ours.some(({ id }) => id === pluginId);
  }

  /** Whether the Markdown of such items is a text for people too, and is searched. */
  isReadable({ pluginId, kind }: PluginItemType): boolean {
    return this.all.some(({ id, readable = [] }) => id === pluginId && readable.includes(kind));
  }

  /** The study aids of all of them, also of those that are off. */
  get aids(): readonly SkillDefinition[] {
    return [...this.#ourAids, ...this.#addedAids];
  }

  /** From the next turn on. Each of them was asked about with `problemWith`. */
  setAdded(added: readonly PluginManifest[], aids: readonly SkillDefinition[] = []): void {
    this.#added = added;
    this.#addedAids = aids;
    this.#byTool = new Map(
      this.all.flatMap((plugin) => (plugin.tools ?? []).map(({ name }) => [name, plugin])),
    );
  }

  /** Why a plugin from outside can't be used beside what is there, or null. */
  problemWith(plugin: PluginManifest): string | null {
    const others = this.all.filter(({ id }) => id !== plugin.id);
    const taken = [...this.#coreTools, ...others.flatMap(({ tools }) => tools ?? [])];
    return problemsOf([plugin], taken).join('\n') || null;
  }

  get tools(): PluginToolDefinition[] {
    return this.all.flatMap(({ tools }) => tools ?? []);
  }

  /** All that is known of one tool. */
  tool(name: string): PluginToolDefinition | null {
    return this.#byTool.get(name)?.tools?.find((tool) => tool.name === name) ?? null;
  }

  /**
   * What the tutor sent to a tool, or what is wrong with it. Only that for plugins from outside is
   * looked at: ours check it themselves, and forgive more than their description says.
   */
  inputFor(toolName: string, input: unknown): { input: unknown } | { problem: string } {
    const tool = this.tool(toolName);
    if (!tool || !this.#added.includes(this.pluginOf(toolName)!)) return { input };
    const { data, error } = checkOf(tool.jsonSchema).safeParse(input);
    return error ? { problem: inputProblem(error) } : { input: data };
  }

  /** The plugin a tool is from. Never told from its name: `flash` and `flash-cards` both exist. */
  pluginOf(toolName: string): PluginManifest | null {
    return this.#byTool.get(toolName) ?? null;
  }

  toolsOf(pluginId: string): readonly PluginToolDefinition[] {
    return this.all.find(({ id }) => id === pluginId)?.tools ?? [];
  }
}

/** What is drawn on by hand, of a plugin that is on. Null when there is none. */
export function drawingOf(
  plugins: readonly PluginManifest[],
  isOn: (pluginId: string) => boolean,
): PluginItemType | null {
  const plugin = plugins.find(({ id, drawing }) => drawing !== undefined && isOn(id));
  return plugin ? { pluginId: plugin.id, kind: plugin.drawing! } : null;
}

function problemsOf(
  manifests: readonly PluginManifest[],
  otherTools: readonly ToolJsonDefinition[],
): string[] {
  const taken = new Set(otherTools.map(({ name }) => name));
  const ids = new Set<string>();
  const problems: string[] = [];
  for (const { id, instructions = '', tools = [] } of manifests) {
    if (!PluginIdSchema.safeParse(id).success) problems.push(`${id}: not an id`);
    if (ids.has(id)) problems.push(`${id}: there are two of them`);
    ids.add(id);
    if (instructions.length > INSTRUCTIONS_MAX_CHARS) {
      problems.push(`${id}: its instructions are longer than ${INSTRUCTIONS_MAX_CHARS} characters`);
    }
    for (const tool of tools) {
      const say = (problem: string) => problems.push(`${tool.name}: ${problem}`);
      if (!tool.name.startsWith(`${id.replaceAll('-', '_')}_`)) say(`does not start with ${id}`);
      if (!NAME.test(tool.name)) say('only lower-case letters, digits and single _ are taken');
      if (tool.name.length > NAME_MAX_CHARS) say(`longer than ${NAME_MAX_CHARS} characters`);
      if (taken.has(tool.name)) say('the name is taken');
      taken.add(tool.name);
      if (!agyMayUse(tool.name)) say('Antigravity takes it for a shell or network tool');
      if (!tool.description.trim()) say('has no description');
      if (tool.description.length > TOOL_DESCRIPTION_MAX_CHARS) {
        say(`its description is longer than ${TOOL_DESCRIPTION_MAX_CHARS} characters`);
      }
      if (schemaBytes(tool) > TOOL_SCHEMA_MAX_BYTES) {
        say(`its input takes more than ${TOOL_SCHEMA_MAX_BYTES} bytes to describe`);
      }
      if ((tool.answerMaxChars ?? 0) > PLUGIN_TOOL_TEXT_MAX_CHARS) {
        say(`answers with more than ${PLUGIN_TOOL_TEXT_MAX_CHARS} characters`);
      }
      if (tool.jsonSchema.type !== 'object') say('its input is not an object');
      const wrong = problemsOfSchema(tool.jsonSchema);
      for (const problem of wrong) say(problem);
      // What is no description of an input can't be looked through for the rest.
      if (wrong.length > 0) continue;
      for (const problem of objectsWithoutFields(tool.jsonSchema)) say(problem);
      for (const problem of geminiSchemaProblems(tool.jsonSchema)) say(`Gemini: ${problem}`);
      for (const name of inputNames(tool.jsonSchema)) {
        if (AGY_REFUSED_INPUTS.has(name)) say(`Antigravity refuses an input called ${name}`);
        if (!INPUT_NAME.test(name)) say(`Anthropic refuses an input called ${name}`);
      }
    }
  }
  if (taken.size > TOOLS_MAX) problems.push(`More than ${TOOLS_MAX} tools in all`);
  return problems;
}

export const schemaBytes = ({ jsonSchema }: Pick<ToolJsonDefinition, 'jsonSchema'>): number =>
  Buffer.byteLength(JSON.stringify(jsonSchema));

/** The names of everything a tool takes, at any depth. */
function inputNames(schema: unknown): string[] {
  if (!schema || typeof schema !== 'object') return [];
  const { properties, items, additionalProperties } = schema as {
    properties?: Record<string, unknown>;
    items?: unknown;
    additionalProperties?: unknown;
  };
  return [
    ...Object.entries(properties ?? {}).flatMap(([name, value]) => [name, ...inputNames(value)]),
    ...inputNames(items),
    ...inputNames(additionalProperties),
  ];
}
