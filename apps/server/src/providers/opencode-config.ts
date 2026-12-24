import type { ProviderTurnRequest } from './types.ts';

/** The oldest version whose sessions have our tools and nothing else (tested 2026-12-26). */
export const OLDEST_OPENCODE = '2.2.7';

/** Ours, so that no agent of the learner's own goes by this name. */
export const OPENCODE_AGENT = 'fairuz';

/**
 * OpenCode is made of plugins, its own parts included. All are switched off, and these on again: those
 * that know services and their models, and those that read a setting below (`opencode.config.…`), which
 * does nothing without its part, and has the learner's values for what is left out. So a part that a later version adds is off until it is looked at,
 * and nothing of the learner's own runs: plugins, MCP servers, instructions, skills, commands.
 */
const PLUGINS = [
  '-*',
  'opencode.agent',
  'opencode.config.agent',
  'opencode.config.compaction',
  'opencode.config.identity',
  'opencode.config.provider',
  'opencode.config.snapshot',
  'opencode.config.tool-output',
  'opencode.models.dev',
  'opencode.provider.*',
  // It runs Claude Code, with what the learner set up there.
  '-opencode.provider.claude-agent',
  'opencode.tool.input.repair',
];

/**
 * Its web search, and what knows the services for that. Not `opencode.tool.webfetch`: an address that
 * is opened can have something private in it, which a file could talk the tutor into.
 */
const SEARCH_PLUGINS = [
  'opencode.config.websearch',
  'opencode.tool.websearch',
  'opencode.websearch.*',
];
export const OPENCODE_SEARCH = 'websearch';

/** A longer result goes into a file, which the tutor cannot open. */
const TOOL_OUTPUT = { max_lines: 100_000, max_bytes: 1_000_000 };

/**
 * What a session runs with, on top of the learner's own configuration, which nothing is written to: it
 * has the services and models they added. `systemPromptFile` is left out where nothing is asked.
 */
export function openCodeConfig(input: {
  systemPromptFile?: string;
  mcpServer?: Pick<NonNullable<ProviderTurnRequest['mcpServer']>, 'name' | 'tools'>;
  /** It may search the web, with this service. Null for the one in the learner's own settings. */
  webSearch?: { service: string | null };
}): string {
  const { systemPromptFile, mcpServer, webSearch } = input;
  const allowed = (mcpServer?.tools ?? []).map((tool) => ({
    action: `${mcpServer!.name}_${tool}`,
    resource: '*',
    effect: 'allow',
  }));
  const deny = (action: string) => ({ action, resource: '*', effect: 'deny' });
  return JSON.stringify({
    default_agent: OPENCODE_AGENT,
    plugins: webSearch ? [...PLUGINS, ...SEARCH_PLUGINS] : PLUGINS,
    ...(webSearch?.service ? { websearch: { provider: webSearch.service } } : {}),
    // Plugins that are off would still be loaded, and the servers of others connected to.
    policies: [
      deny('plugin.use'),
      deny('skill.use'),
      deny('mcp.use'),
      ...(mcpServer ? [{ action: 'mcp.use', resource: mcpServer.name, effect: 'allow' }] : []),
    ],
    agents: {
      [OPENCODE_AGENT]: {
        mode: 'primary',
        // OpenCode puts files and variables into its configuration wherever it says `{file:…}` or
        // `{env:…}`, but not into what comes out of a file. So the prompt, which has names and notes in
        // it that can say anything, is one.
        ...(systemPromptFile ? { system: `{file:${systemPromptFile.replaceAll('\\', '/')}}` } : {}),
        permissions: [
          deny('*'),
          ...allowed,
          ...(webSearch ? [{ action: OPENCODE_SEARCH, resource: '*', effect: 'allow' }] : []),
        ],
      },
      // It would ask the model for a title of every chat, on the learner's account.
      title: { disabled: true },
      // The learner can have set a model of another service for summing up a chat that gets too long,
      // which would get all that was said. Without this agent, the model of the chat does it.
      compaction: { disabled: true },
    },
    // Near the limit of the model a chat is summed up when the next message needs the room. OpenCode would
    // also write a summary ahead at the end of a reply, and keep it in a process that ends with the reply:
    // each message would pay for the whole chat twice.
    // What is left out here is taken from the learner, and a buffer for a large model means a summary with
    // every message on a smaller one.
    compaction: { auto: true, background: false, buffer: '15%', keep: { tokens: 15_000 } },
    tool_output: TOOL_OUTPUT,
    share: 'disabled',
    update: 'disable',
    automations: false,
    warming: false,
    snapshots: false,
    formatter: false,
    lsp: false,
  });
}

export const OPENCODE_ENV: Readonly<Record<string, string>> = {
  OPENCODE_CONFIG_PROJECT_DISABLE: '1',
  OPENCODE_DISABLE_AUTOUPDATE: '1',
  OPENCODE_DISABLE_CLAUDE_CODE: '1',
  // Nothing it reads changes during a turn.
  OPENCODE_DISABLE_FILEWATCHER: '1',
  // They come without an account and are what it would start with, but some train on what they are sent,
  // which can be whole books, and the limit is one for everybody at an address (as of 2026-12-26).
  OPENCODE_DISABLE_FREE_MODELS: '1',
};

/** The version in what `opencode --version` says: `opencode v2.6.7`, and `1.19.6` before. */
export const openCodeVersionIn = (output: string): string | null =>
  /\d+\.\d+\.\d+(?:-[\w.-]+)?/u.exec(output)?.[0] ?? null;

export function isTooOldOpenCode(version: string): boolean {
  const parts = (value: string) => value.split('-')[0]!.split('.').map(Number);
  const own = parts(version);
  for (const [i, oldest] of parts(OLDEST_OPENCODE).entries()) {
    if ((own[i] ?? 0) !== oldest) return (own[i] ?? 0) < oldest;
  }
  return false;
}
