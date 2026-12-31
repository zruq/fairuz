import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import {
  type PermissionOption,
  type PermissionRequest,
  type ProviderCapabilities,
  type ProviderHealth,
  type ProviderModelOption,
  type ProviderModelsResult,
  type ServerMessage,
  serverMessage,
} from '@fairuz/contracts';
import { RUN_PYTHON_TOOL } from '../tools/python-tool.ts';
import { userError } from '../user-error.ts';
import { ListedModels } from './listed-models.ts';
import { z } from 'zod';
import { assertNotInTmp, isInsideTmp } from '../paths.ts';
import { accountOf, addressIn } from './account.ts';
import {
  AcpConnection,
  acpMcpServers,
  acpPrompt,
  acpReplyText,
  acpSessionId,
  acpStopReason,
} from './acp-connection.ts';
import { acpWebSearches } from './acp-web-search.ts';
import { agyLimitNotice, agySafeLength, classifyAgyError } from './agy-limits.ts';
import { buildLoginPathEnv, execCli, resolveCliBinary } from './cli-env.ts';
import { type PlaceCounting, placesCountedBy } from './places-in-pictures.ts';
import { turnErrorNotice } from './turn-notice.ts';
import {
  type ModelList,
  type ProviderAdapter,
  type ProviderTurnCallbacks,
  type ProviderTurnHandle,
  type ProviderTurnRequest,
} from './types.ts';

const hasPython = ({ mcpServer }: ProviderTurnRequest): boolean =>
  mcpServer?.tools.includes(RUN_PYTHON_TOOL) === true;

/** It still sees its own shell, and tries it on the files that long results of tools are saved to. */
const longResultsRule = (request: ProviderTurnRequest): string =>
  '\n\nNever call run_command: it is always refused. When the result of a tool was large and was saved to a file, open that file with read_file right away, without looking at its size first.' +
  (hasPython(request)
    ? ` To work through it with code instead, call ${RUN_PYTHON_TOOL}. It can't open the path that you were given, but has the same result: /results/get_pdf_outline-1.json is from your first call of get_pdf_outline, -2 from the second.`
    : '');

/**
 * It ends its reply when something is refused, so it is told to go on. `agy` also tells it not to get
 * around a refusal with other tools, so what it may still do is named.
 */
const goOnPrompt = (request: ProviderTurnRequest): string =>
  '[From the app, not from the learner: what you tried last is not allowed here, and that cut your reply off. Do not try it again.' +
  (hasPython(request)
    ? ` Python in ${RUN_PYTHON_TOOL} is allowed, and no way around that: what your tools returned in this reply is there in /results.`
    : '') +
  (request.mcpServer
    ? ' A result of a tool that was saved to a file can still be opened with read_file.'
    : '') +
  ' Go on from where you were, and write your reply.]';

const RAW_INPUT_PATH_KEYS = [
  'Path',
  'path',
  'file_path',
  'filePath',
  'TargetFile',
  'target_file',
  'AbsolutePath',
  'absolute_path',
  'DirectoryPath',
  'directory_path',
  'SearchPath',
  'search_path',
  'TargetDirectory',
  'target_directory',
  'SourcePath',
  'source_path',
  'DestPath',
  'dest_path',
  'destination',
  'cwd',
  'Cwd',
] as const;

const RAW_INPUT_COMMAND_KEYS = ['CommandLine', 'command', 'cmd'] as const;
const RAW_INPUT_URL_KEYS = ['Url', 'url', 'uri', 'URI'] as const;

const NETWORK_TOOL_RE =
  /^(?:(?:mcp[_/:-]{1,2})?[a-z0-9-]+[_/:.-]{1,2})?(?:read_url|execute_url|download_url|webfetch|web_fetch|websearch|web_search|search_web|http_request|fetch_url|read_url_content|browser_[a-z0-9_]*)(?:\s*\([^)]*\))?$/i;

/** Its own search. Up to `1.6.4` it does not ask before it searches. */
const AGY_SEARCH = 'search_web';

const SHELL_TOOL_RE =
  /^(?:(?:mcp[_/:-]{1,2})?[a-z0-9-]+[_/:.-]{1,2})?(?:run_command|execute_command|exec_command|send_command_input|bash|shell|powershell|terminal)(?:\s*\([^)]*\))?$/i;

/** Placeholder session ID emitted by `AgyAcpProviderAdapter` before ACP returns a real session ID. */
export function pendingAgySessionId(turnId: string): string {
  return `agy_pending_${turnId}`;
}

const WORKSPACE_READ_ONLY_TOOLS = new Set([
  'read_file',
  'view_file',
  'view_file_outline',
  'view_code_item',
  'list_dir',
  'find_by_name',
  'grep_search',
]);

const WRITE_LIKE_TOOL_RE =
  /(?:^|[\s/:._-])(?:write|edit|replace|delete|remove|move|rename|create|mkdir|patch|unlink|rmdir)(?:$|[\s/:._(-])/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function firstNonEmptyString(
  record: Record<string, unknown>,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
}

function extractMetaServerName(
  obj: Record<string, unknown>,
  toolCall: Record<string, unknown>,
): string | null {
  const metaCandidates = [toolCall._meta, obj._meta];
  for (const rawMeta of metaCandidates) {
    if (typeof rawMeta !== 'object' || rawMeta === null) continue;
    const meta = rawMeta as Record<string, unknown>;
    const server = firstNonEmptyString(meta, [
      'mcpServer',
      'mcp_server',
      'serverName',
      'server_name',
      'server',
    ]);
    if (server) return server;
  }
  return null;
}

function extractExplicitMcpServerPrefix(
  candidate: string,
  allowedServerName?: string | null,
): string | null {
  const trimmed = candidate.trim();
  const doubleMatch = /^mcp__([^_]+(?:_[^_]+)*)__.+$/i.exec(trimmed);
  if (doubleMatch?.[1]) {
    return doubleMatch[1];
  }
  if (allowedServerName) {
    const allowedPrefix = `mcp_${allowedServerName}_`.toLowerCase();
    if (trimmed.toLowerCase().startsWith(allowedPrefix)) {
      return allowedServerName;
    }
  }
  const singleMatch = /^mcp_([a-z0-9-]+)_.+$/i.exec(trimmed);
  if (singleMatch?.[1]) {
    return singleMatch[1];
  }
  return null;
}

const AgyGlobalSettingsSchema = z
  .object({
    agentMode: z.string().optional(),
    allowNonWorkspaceAccess: z.boolean().optional(),
    toolPermission: z.string().optional(),
    model: z.string().optional(),
  })
  .passthrough();

/**
 * Resolves the default Antigravity CLI model ID from non-secret global settings
 * (`~/.gemini/antigravity-cli/settings.json`), falling back to the first listed model.
 */
export function resolveAgyDefaultModelId(
  models: readonly ProviderModelOption[],
  settingsPath?: string,
  fallback: string | null = models[0]?.id ?? null,
): string | null {
  const target = settingsPath ?? join(homedir(), '.gemini', 'antigravity-cli', 'settings.json');
  if (existsSync(target)) {
    try {
      const parsed = AgyGlobalSettingsSchema.safeParse(JSON.parse(readFileSync(target, 'utf8')));
      const configured = parsed.success ? parsed.data.model?.trim() : undefined;
      if (configured) {
        const lower = configured.toLowerCase();
        const match = models.find((m) => m.id === configured || m.label.toLowerCase() === lower);
        if (match) return match.id;
        if (models.length === 0) return configured;
      }
    } catch {
      // Ignore unreadable or malformed settings files.
    }
  }
  return fallback;
}

const AcpSessionModelsSchema = z
  .object({
    currentModelId: z.string().optional(),
    availableModels: z
      .array(
        z
          .object({
            modelId: z.string().min(1),
            name: z.string().optional(),
            description: z.string().optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

const ANSI_ESCAPE_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[a-zA-Z]`, 'g');

/**
 * Parses `agy models` stdout (tab-separated when piped, multi-space-separated in a TTY)
 * into deduplicated model options.
 */
export function parseAgyModelsOutput(stdout: string): ProviderModelOption[] {
  const cleaned = stdout.replace(ANSI_ESCAPE_RE, '').replace(/\r/g, '');
  const models: ProviderModelOption[] = [];
  const seen = new Set<string>();

  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.trim();
    if (!line || /^fetching available models/i.test(line)) continue;
    const match = /^([^\s\t]+)\t+(.+)$/.exec(line) ?? /^([^\s]+)\s{2,}(.+)$/.exec(line);
    if (!match?.[1] || !match[2]) continue;
    const id = match[1].trim();
    const label = match[2].trim();
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label });
  }

  return models;
}

function isMethodNotFoundError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  return (
    lower.includes('-32601') ||
    lower.includes('method not found') ||
    lower.includes('unknown method') ||
    lower.includes('not supported')
  );
}

export interface AgyAcpAdapterOptions {
  binaryPath?: string;
  spawnArgsPrefix?: string[];
  settingsFilePath?: string;
  /** Timeout for short ACP control RPCs (initialize, session/new, session/resume, session/set_mode). */
  requestTimeoutMs?: number;
  /** Optional timeout for full `session/prompt` turns; defaults to `null` (no short wall-clock cap). */
  turnTimeoutMs?: number | null;
  /** A list came in with another default model than the one before. */
  onDefaultModelChanged?: () => void;
}

export { buildLoginPathEnv } from './cli-env.ts';

export function resolveAgyBinary(preferredPath?: string): string {
  return resolveCliBinary('agy', preferredPath);
}

function isPathInside(candidate: string, root: string): boolean {
  const resolvedCandidate = resolve(candidate);
  const resolvedRoot = resolve(root);
  const prefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  return resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(prefix);
}

/**
 * Inspects ~/.gemini/antigravity-cli/settings.json strictly for non-secret
 * sandbox posture warnings (never reads or caches OAuth tokens/sessions).
 */
export function inspectAgyGlobalSettingsWarnings(settingsPath?: string): ServerMessage[] {
  const target = settingsPath ?? join(homedir(), '.gemini', 'antigravity-cli', 'settings.json');
  if (!existsSync(target)) return [];
  try {
    const parsed = AgyGlobalSettingsSchema.safeParse(JSON.parse(readFileSync(target, 'utf8')));
    if (!parsed.success) return [];
    const warnings: ServerMessage[] = [];
    if (parsed.data.agentMode && parsed.data.agentMode.toLowerCase() === 'turbo') {
      warnings.push(
        serverMessage(
          'antigravity_turbo_mode',
          { path: '~/.gemini/antigravity-cli/settings.json' },
          'Global Antigravity settings enable Turbo mode; Fairuz pins ACP default mode, but review ~/.gemini/antigravity-cli/settings.json.',
        ),
      );
    }
    if (parsed.data.allowNonWorkspaceAccess === true) {
      warnings.push(
        serverMessage(
          'antigravity_outside_access',
          {},
          'Global Antigravity settings have allowNonWorkspaceAccess=true; Fairuz enforces workspace permission gating.',
        ),
      );
    }
    return warnings;
  } catch {
    return [];
  }
}

export function evaluateSensitivePermissionBlock(input: {
  toolName: string;
  targetPath: string | null;
  targetPaths?: string[];
  command: string | null;
  url?: string | null;
  toolKind?: string | null;
  toolNames?: string[];
  candidateNames?: string[];
  mcpServerName?: string | null;
  metaServerName?: string | null;
  /** The names of the tools this turn has. */
  studyTools?: ReadonlySet<string>;
  workspaceDir: string;
  protectedDataDir: string;
}): string | null {
  const explicitNames = (input.toolNames ?? []).filter(
    (name): name is string => typeof name === 'string' && name.trim().length > 0,
  );
  const names = [input.toolName, ...(input.candidateNames ?? []), ...explicitNames].filter(
    (name): name is string => typeof name === 'string' && name.trim().length > 0,
  );
  const lowerKind = input.toolKind?.trim().toLowerCase() ?? '';
  // Match shell/network regexes against structured tool names (or anchored names when no
  // structured name exists and kind is not read/search), never free-text read titles.
  const policyToolNames =
    explicitNames.length > 0
      ? explicitNames
      : lowerKind === 'read' || lowerKind === 'search'
        ? []
        : names;

  if (
    lowerKind === 'fetch' ||
    input.url ||
    policyToolNames.some((name) => NETWORK_TOOL_RE.test(name.trim()))
  ) {
    return `Blocked network tool "${input.toolName}" under untrusted-PDF sandbox policy.`;
  }

  if (input.command || policyToolNames.some((name) => SHELL_TOOL_RE.test(name.trim()))) {
    return `Blocked shell command "${input.toolName}" under untrusted-PDF sandbox policy.`;
  }

  const expectedServer = input.mcpServerName?.trim().toLowerCase() || null;
  if (input.metaServerName) {
    const actualServer = input.metaServerName.trim().toLowerCase();
    if (!expectedServer || actualServer !== expectedServer) {
      return `Blocked ambient MCP tool "${input.toolName}" (server "${input.metaServerName}"): only Fairuz study tools are permitted.`;
    }
  }

  for (const name of names) {
    const prefixedServer = extractExplicitMcpServerPrefix(name, input.mcpServerName);
    if (prefixedServer && (!expectedServer || prefixedServer.toLowerCase() !== expectedServer)) {
      return `Blocked ambient MCP tool "${input.toolName}" (server "${prefixedServer}"): only Fairuz study tools are permitted.`;
    }
  }

  const home = homedir();
  const forbiddenDirs = [
    join(input.protectedDataDir, 'library'),
    join(input.protectedDataDir, 'fixtures'),
    join(home, '.ssh'),
    join(home, '.gnupg'),
    join(home, '.aws'),
    join(home, '.gemini'),
    join(home, '.claude'),
  ];

  const allPaths = Array.from(
    new Set(
      [input.targetPath, ...(input.targetPaths ?? [])].filter(
        (p): p is string => typeof p === 'string' && p.trim().length > 0,
      ),
    ),
  );

  for (const pathItem of allPaths) {
    const resolvedTarget = isAbsolute(pathItem)
      ? resolve(pathItem)
      : resolve(input.workspaceDir, pathItem);

    if (isInsideTmp(resolvedTarget)) {
      return `Blocked access to /tmp (${resolvedTarget}): agy --sandbox mounts /tmp read-write.`;
    }
    if (
      isPathInside(resolvedTarget, input.protectedDataDir) &&
      !isPathInside(resolvedTarget, input.workspaceDir)
    ) {
      return `Blocked access to Fairuz storage outside project workspace (${resolvedTarget}).`;
    }
    for (const forbidden of forbiddenDirs) {
      if (isPathInside(resolvedTarget, forbidden)) {
        return `Blocked access to protected path (${resolvedTarget}).`;
      }
    }
    if (resolvedTarget.endsWith('.claude.json') || /\.sqlite(-wal|-shm)?$/i.test(resolvedTarget)) {
      return `Blocked access to protected file (${resolvedTarget}).`;
    }
    if (!isPathInside(resolvedTarget, input.workspaceDir)) {
      return `Blocked access outside project workspace (${resolvedTarget}): PDFs are untrusted input.`;
    }
  }

  // ACP agents like `agy` 1.6.1 tag MCP tool calls with `kind: "execute"` (e.g. "MCP Tool read_pdf_page").
  // Block generic `execute` requests unless they match a registered Fairuz MCP study tool.
  if (lowerKind === 'execute') {
    const matchedStudyTool = matchFairuzMcpStudyTool({
      candidateNames: names,
      studyTools: input.studyTools ?? new Set(),
      mcpServerName: input.mcpServerName ?? null,
      metaServerName: input.metaServerName ?? null,
      toolKind: input.toolKind ?? null,
      targetPaths: allPaths,
      command: input.command,
      url: input.url ?? null,
    });
    if (!matchedStudyTool) {
      return `Blocked shell command "${input.toolName}" under untrusted-PDF sandbox policy.`;
    }
  }

  return null;
}

export type AcpPermissionDecision =
  | { action: 'deny'; reason: string }
  | { action: 'allow_once'; reason: string }
  | { action: 'ask_user' };

export function matchFairuzMcpStudyTool(input: {
  candidateNames: string[];
  studyTools: ReadonlySet<string>;
  mcpServerName: string | null;
  metaServerName: string | null;
  toolKind: string | null;
  targetPaths: string[];
  command: string | null;
  url: string | null;
}): string | null {
  const serverName = input.mcpServerName?.trim();
  if (!serverName) return null;
  if (input.targetPaths.length > 0 || input.command || input.url) return null;

  const lowerKind = input.toolKind?.trim().toLowerCase() ?? '';
  if (lowerKind === 'fetch') return null;

  if (
    input.metaServerName &&
    input.metaServerName.trim().toLowerCase() !== serverName.toLowerCase()
  ) {
    return null;
  }

  const metaMatchesServer =
    input.metaServerName !== null &&
    input.metaServerName.trim().toLowerCase() === serverName.toLowerCase();

  const escapedServer = escapeRegex(serverName);
  const qualifiedRe = new RegExp(
    `^(?:(?:call|use|invoke|run|mcp(?:\\s+tool)?)\\s+)?(?:mcp[_/:-]{1,2})?${escapedServer}[_/:.-]{1,2}\\s*([a-z][a-z0-9_]*)(?:\\s*\\([^)]*\\))?$`,
    'i',
  );
  // Antigravity CLI (`agy` 1.6.1) formats MCP permission titles as `"MCP Tool <tool_name>"`
  // with `kind: "execute"` and no server prefix in `title`.
  const agyMcpTitleRe = /^mcp\s+tool\s+([a-z][a-z0-9_]*)(?:\s*\([^)]*\))?$/i;
  const bareWithArgsRe = /^([a-z][a-z0-9_]*)\s*\([^)]*\)$/;

  for (const rawName of input.candidateNames) {
    const trimmed = rawName.trim();
    if (!trimmed || trimmed.includes('\n')) continue;

    // Bare names are only trusted when ACP `_meta` explicitly identifies the Fairuz server;
    // otherwise an ambient MCP server exposing a same-named tool would bypass approval.
    if (metaMatchesServer) {
      if (input.studyTools.has(trimmed)) {
        return trimmed;
      }

      const bareMatch = bareWithArgsRe.exec(trimmed);
      if (bareMatch?.[1] && input.studyTools.has(bareMatch[1])) {
        return bareMatch[1];
      }
    }

    const qualifiedMatch = qualifiedRe.exec(trimmed);
    if (qualifiedMatch?.[1]) {
      const normalized = qualifiedMatch[1].toLowerCase();
      if (input.studyTools.has(normalized)) {
        return normalized;
      }
    }

    const agyMcpMatch = agyMcpTitleRe.exec(trimmed);
    if (agyMcpMatch?.[1]) {
      const normalized = agyMcpMatch[1].toLowerCase();
      if (input.studyTools.has(normalized)) {
        return normalized;
      }
    }
  }

  return null;
}

function isWorkspaceReadOnlyTool(input: {
  candidateNames: string[];
  toolKind: string | null;
  targetPaths: string[];
  command: string | null;
  url: string | null;
  workspaceDir: string;
}): boolean {
  if (input.targetPaths.length === 0 || input.command || input.url) return false;
  const lowerKind = input.toolKind?.trim().toLowerCase() ?? '';
  if (
    lowerKind === 'execute' ||
    lowerKind === 'edit' ||
    lowerKind === 'delete' ||
    lowerKind === 'move' ||
    lowerKind === 'fetch'
  ) {
    return false;
  }
  if (input.candidateNames.some((name) => WRITE_LIKE_TOOL_RE.test(name))) {
    return false;
  }
  const allInsideWorkspace = input.targetPaths.every((p) => {
    const resolvedTarget = isAbsolute(p) ? resolve(p) : resolve(input.workspaceDir, p);
    return isPathInside(resolvedTarget, input.workspaceDir);
  });
  if (!allInsideWorkspace) return false;

  if (lowerKind === 'read' || lowerKind === 'search') return true;
  return input.candidateNames.some((name) =>
    WORKSPACE_READ_ONLY_TOOLS.has(name.trim().toLowerCase()),
  );
}

/**
 * 3-tier client-side permission policy for ACP CLI sessions (`docs/security.md`):
 * 1. Auto-deny: shell commands, opening web pages, any path outside the project workspace
 *    (including `/tmp`, Fairuz SQLite/library, dotfiles), and ambient non-Fairuz MCP servers.
 * 2. Auto-allow (once-scoped only): Fairuz's own registered MCP study tools, a web search in a turn
 *    that may search, and read-only access strictly inside the project's ephemeral workspace.
 * 3. Ask user (`ApprovalDialog`): rare remaining workspace-scoped write escalations.
 */
export function evaluateAcpPermissionPolicy(input: {
  toolName: string;
  toolNames?: string[];
  candidateNames: string[];
  toolKind: string | null;
  targetPath: string | null;
  targetPaths: string[];
  command: string | null;
  url: string | null;
  mcpServerName: string | null;
  metaServerName: string | null;
  studyTools: ReadonlySet<string>;
  /** The turn may search the web. */
  webSearch?: boolean;
  hasAllowOnceOption: boolean;
  workspaceDir: string;
  protectedDataDir: string;
}): AcpPermissionDecision {
  // Only words go out with a search. With an address in it, it is about opening that.
  const isSearch =
    input.webSearch &&
    input.toolNames?.length === 1 &&
    input.toolNames[0] === AGY_SEARCH &&
    !input.metaServerName &&
    !input.url &&
    !input.command &&
    input.targetPaths.length === 0;
  if (isSearch && input.hasAllowOnceOption) {
    return { action: 'allow_once', reason: 'Auto-allowed a web search.' };
  }

  const hardBlockReason = evaluateSensitivePermissionBlock({
    toolName: input.toolName,
    toolNames: input.toolNames,
    candidateNames: input.candidateNames,
    toolKind: input.toolKind,
    targetPath: input.targetPath,
    targetPaths: input.targetPaths,
    command: input.command,
    url: input.url,
    mcpServerName: input.mcpServerName,
    metaServerName: input.metaServerName,
    studyTools: input.studyTools,
    workspaceDir: input.workspaceDir,
    protectedDataDir: input.protectedDataDir,
  });
  if (hardBlockReason) {
    return { action: 'deny', reason: hardBlockReason };
  }

  const matchedStudyTool = matchFairuzMcpStudyTool({
    candidateNames: input.candidateNames,
    studyTools: input.studyTools,
    mcpServerName: input.mcpServerName,
    metaServerName: input.metaServerName,
    toolKind: input.toolKind,
    targetPaths: input.targetPaths,
    command: input.command,
    url: input.url,
  });
  if (matchedStudyTool) {
    if (input.hasAllowOnceOption) {
      return {
        action: 'allow_once',
        reason: `Auto-allowed Fairuz study tool "${matchedStudyTool}".`,
      };
    }
    return {
      action: 'deny',
      reason: `Denied Fairuz study tool "${matchedStudyTool}": provider offered no once-scoped allow option.`,
    };
  }

  if (
    input.hasAllowOnceOption &&
    isWorkspaceReadOnlyTool({
      candidateNames: input.candidateNames,
      toolKind: input.toolKind,
      targetPaths: input.targetPaths,
      command: input.command,
      url: input.url,
      workspaceDir: input.workspaceDir,
    })
  ) {
    return {
      action: 'allow_once',
      reason: `Auto-allowed read-only workspace access (${input.toolName}).`,
    };
  }

  return { action: 'ask_user' };
}

/**
 * Whether Antigravity would be let use a tool of this name, in each way it writes one. A plugin with
 * a tool it would not is refused, instead of failing in the middle of a chat.
 */
export const agyMayUse = (toolName: string): boolean =>
  [`MCP Tool ${toolName}`, `fairuz/${toolName}`, `mcp__fairuz__${toolName}`].every(
    (title) =>
      evaluateAcpPermissionPolicy({
        toolName: title,
        toolNames: [toolName],
        candidateNames: [title],
        toolKind: 'execute',
        targetPath: null,
        targetPaths: [],
        command: null,
        url: null,
        mcpServerName: 'fairuz',
        metaServerName: null,
        studyTools: new Set([toolName]),
        hasAllowOnceOption: true,
        workspaceDir: '/workspace',
        protectedDataDir: '/data',
      }).action === 'allow_once',
  );

/** A request with one of these names something else than a study tool to Antigravity's policy. */
export const AGY_REFUSED_INPUTS: ReadonlySet<string> = new Set([
  ...RAW_INPUT_PATH_KEYS,
  ...RAW_INPUT_COMMAND_KEYS,
  ...RAW_INPUT_URL_KEYS,
]);

function isPersistentOption(kind: string, optionId: string): boolean {
  const combined = `${kind} ${optionId}`.toLowerCase();
  return (
    combined.includes('always') ||
    combined.includes('forever') ||
    combined.includes('persist') ||
    combined.includes('session')
  );
}

function extractPermissionDetails(
  params: unknown,
  workspaceDir: string,
  sessionId: string,
  turnId: string,
  requestId: string,
): {
  permission: PermissionRequest;
  toolNames: string[];
  candidateNames: string[];
  toolKind: string | null;
  targetPaths: string[];
  url: string | null;
  metaServerName: string | null;
  rawAllowOptionId: string | null;
  allowedOnceOptionIds: Set<string>;
  rawDenyOptionId: string | null;
} {
  const obj =
    typeof params === 'object' && params !== null ? (params as Record<string, unknown>) : {};
  const toolCall =
    typeof obj.toolCall === 'object' && obj.toolCall !== null
      ? (obj.toolCall as Record<string, unknown>)
      : {};
  const rawInput =
    typeof toolCall.rawInput === 'object' && toolCall.rawInput !== null
      ? (toolCall.rawInput as Record<string, unknown>)
      : {};

  const toolKind =
    typeof toolCall.kind === 'string' && toolCall.kind.trim().length > 0
      ? toolCall.kind.trim()
      : null;

  const toolNames = Array.from(
    new Set(
      [toolCall.name, obj.toolName].filter(
        (value): value is string => typeof value === 'string' && value.trim().length > 0,
      ),
    ),
  );

  const candidateNames = Array.from(
    new Set(
      [...toolNames, toolCall.title].filter(
        (value): value is string => typeof value === 'string' && value.trim().length > 0,
      ),
    ),
  );

  const toolName =
    (typeof toolCall.title === 'string' && toolCall.title.trim()) ||
    (typeof toolCall.name === 'string' && toolCall.name.trim()) ||
    (typeof obj.toolName === 'string' && obj.toolName.trim()) ||
    toolKind ||
    'tool_call';

  const locations = Array.isArray(toolCall.locations) ? toolCall.locations : [];
  const extractedPaths: string[] = [];
  for (const loc of locations) {
    if (loc && typeof loc === 'object') {
      const pathVal = (loc as Record<string, unknown>).path;
      if (typeof pathVal === 'string' && pathVal.trim().length > 0) {
        extractedPaths.push(pathVal.trim());
      }
    }
  }
  for (const key of RAW_INPUT_PATH_KEYS) {
    const pathVal = rawInput[key];
    if (typeof pathVal === 'string' && pathVal.trim().length > 0) {
      extractedPaths.push(pathVal.trim());
    }
  }
  if (typeof obj.targetPath === 'string' && obj.targetPath.trim().length > 0) {
    extractedPaths.push(obj.targetPath.trim());
  }

  const targetPaths = Array.from(new Set(extractedPaths));
  const targetPath = targetPaths[0] ?? null;

  const command =
    firstNonEmptyString(rawInput, RAW_INPUT_COMMAND_KEYS) ??
    (typeof obj.command === 'string' && obj.command.trim().length > 0 ? obj.command.trim() : null);

  const url =
    firstNonEmptyString(rawInput, RAW_INPUT_URL_KEYS) ??
    (typeof obj.url === 'string' && obj.url.trim().length > 0 ? obj.url.trim() : null);

  const metaServerName = extractMetaServerName(obj, toolCall);

  const outsideWorkspace = targetPaths.some((p) => {
    const resolvedTarget = isAbsolute(p) ? resolve(p) : resolve(workspaceDir, p);
    return !isPathInside(resolvedTarget, workspaceDir);
  });

  const rawOptions = Array.isArray(obj.options) ? obj.options : [];
  const parsedOptions: PermissionOption[] = [];
  const allowedOnceOptionIds = new Set<string>();
  let rawAllowOptionId: string | null = null;
  let rawDenyOptionId: string | null = null;
  let sawRejectOnce = false;

  for (const item of rawOptions) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const optionId = typeof rec.optionId === 'string' ? rec.optionId : '';
    const label = typeof rec.name === 'string' ? rec.name : optionId;
    const kind = typeof rec.kind === 'string' ? rec.kind : '';
    if (!optionId) continue;

    const lowerKind = kind.toLowerCase();
    const lowerId = optionId.toLowerCase();

    // Never relabel persistent `allow_always` options as `allow_once` (one click would then hold for good).
    const isExplicitAllowOnce =
      lowerKind === 'allow_once' ||
      (!lowerKind && lowerId.includes('allow') && !isPersistentOption(lowerKind, lowerId));

    if (isExplicitAllowOnce && !isPersistentOption(lowerKind, lowerId)) {
      if (rawAllowOptionId === null) {
        rawAllowOptionId = optionId;
      }
      allowedOnceOptionIds.add(optionId);
      parsedOptions.push({ optionId, label: label || 'Allow once', kind: 'allow_once' });
    } else if (
      lowerKind.startsWith('reject') ||
      lowerKind.includes('deny') ||
      lowerId.includes('deny') ||
      lowerId.includes('reject')
    ) {
      const isRejectOnce = lowerKind === 'reject_once' || lowerId.includes('reject_once');
      if (rawDenyOptionId === null || (isRejectOnce && !sawRejectOnce)) {
        rawDenyOptionId = optionId;
        if (isRejectOnce) sawRejectOnce = true;
      }
      parsedOptions.push({ optionId, label: label || 'Deny', kind: 'deny' });
    }
  }

  // If ACP did not offer a deny option, still provide a safe deny action (responds with `cancelled`).
  if (!parsedOptions.some((opt) => opt.kind === 'deny')) {
    parsedOptions.push({ optionId: rawDenyOptionId ?? 'deny', label: 'Deny', kind: 'deny' });
  }

  const summaryParts = [toolName];
  if (targetPath) summaryParts.push(`target: ${targetPath}`);
  if (command) summaryParts.push(`command: ${command}`);

  return {
    permission: {
      requestId,
      sessionId,
      turnId,
      providerId: 'antigravity_cli',
      toolName,
      summary: summaryParts.join(' — '),
      targetPath,
      outsideWorkspace,
      command,
      options: parsedOptions,
    },
    toolNames,
    candidateNames,
    toolKind,
    targetPaths,
    url,
    metaServerName,
    rawAllowOptionId,
    allowedOnceOptionIds,
    rawDenyOptionId,
  };
}

export class AgyAcpProviderAdapter implements ProviderAdapter {
  readonly id = 'antigravity_cli' as const;
  readonly displayName = 'Gemini';
  /**
   * Its setting for this, `timeoutSeconds`, is only for servers in its own configuration, and not for
   * those a session brings (`1.6.4`, https://github.com/google-antigravity/antigravity-cli/issues/2548,
   * as of 2026-12-26).
   */
  readonly toolTimeoutMs = 180_000;
  readonly capabilities: ProviderCapabilities = {
    streaming: true,
    imageInput: true,
    resume: true,
    mcp: true,
    modelSelection: true,
    webSearch: true,
    permissionModes: ['default'],
  };
  // ACP's `session/resume` takes no system prompt.
  readonly keepsFirstSystemPrompt = true;

  /** It has models of others too. Until it has listed them, its default is one of Google. */
  countsPlaces(model?: string): PlaceCounting {
    return placesCountedBy(model?.trim() || this.listed.last?.defaultModelId || 'gemini');
  }

  private readonly options: AgyAcpAdapterOptions;
  private readonly listed: ListedModels;
  private sessionDefaultModelId: string | null = null;
  private resumedModelId: string | null = null;

  constructor(options: AgyAcpAdapterOptions = {}) {
    this.options = options;
    this.listed = new ListedModels(options.onDefaultModelChanged);
  }

  /**
   * Antigravity never names its default. A new session starts with it; until there was one, it is
   * the one in the settings, else what a resumed chat runs, else the first listed.
   */
  private keepModels(models: ProviderModelOption[]): ModelList {
    const defaultModelId =
      this.sessionDefaultModelId ??
      resolveAgyDefaultModelId(
        models,
        this.options.settingsFilePath,
        this.resumedModelId ?? undefined,
      );
    return this.listed.keep({ models, defaultModelId });
  }

  async listModels(options?: { forceRefresh?: boolean }): Promise<ProviderModelsResult> {
    const result = (list: ModelList): ProviderModelsResult => ({
      providerId: this.id,
      models: list.models,
      defaultModelId: list.defaultModelId,
      supportsCustomModel: false,
    });
    const { fresh } = this.listed;
    if (fresh && !options?.forceRefresh) return result(fresh);

    const binary = resolveAgyBinary(this.options.binaryPath);
    const args = [...(this.options.spawnArgsPrefix ?? []), 'models'];

    return new Promise<ProviderModelsResult>((resolveModels, rejectModels) => {
      execCli(binary, args, { env: buildLoginPathEnv(), timeout: 15_000 }, (err, stdout) => {
        if (err) {
          if (this.listed.last) {
            resolveModels(result(this.listed.last));
            return;
          }
          const detail = err.message.trim() || 'Unable to list Antigravity CLI models';
          rejectModels(
            userError(
              'models_unavailable',
              { provider: 'Gemini' },
              'Failed to list Antigravity CLI models.',
              detail,
            ),
          );
          return;
        }
        resolveModels(result(this.keepModels(parseAgyModelsOutput(stdout))));
      });
    });
  }

  /**
   * Strictly passive health probe (never opens a session, triggers login, hooks, or MCP side effects).
   */
  async probe(): Promise<ProviderHealth> {
    const binary = resolveAgyBinary(this.options.binaryPath);
    const warnings = inspectAgyGlobalSettingsWarnings(this.options.settingsFilePath);

    return new Promise<ProviderHealth>((resolveProbe) => {
      execCli(binary, ['--version'], { env: buildLoginPathEnv(), timeout: 3000 }, (err, stdout) => {
        if (err) {
          const missing =
            (err as NodeJS.ErrnoException).code === 'ENOENT' || err.message.includes('ENOENT');
          resolveProbe({
            providerId: 'antigravity_cli',
            available: false,
            version: null,
            authStatus: missing ? 'missing_binary' : 'unknown',
            detail: missing
              ? serverMessage(
                  'provider_not_installed',
                  { provider: 'Gemini' },
                  'Antigravity CLI (`agy`) not found on PATH. Set it up from Settings.',
                )
              : serverMessage(
                  'health_not_responding',
                  { provider: 'Gemini' },
                  'Antigravity is installed but did not respond.',
                  err.message,
                ),
            warnings,
          });
          return;
        }

        const version = stdout.trim() || 'installed';
        // `agy login --status` only reads the saved sign-in (exit 0 signed in, 1 not) and says whose
        // it is; it never starts a login or a session.
        execCli(
          binary,
          [...(this.options.spawnArgsPrefix ?? []), 'login', '--status'],
          { env: buildLoginPathEnv(), timeout: 5000 },
          (statusErr, status) => {
            const exitCode = statusErr
              ? typeof statusErr.code === 'number'
                ? statusErr.code
                : null
              : 0;
            const authStatus =
              exitCode === 0 ? 'ready' : exitCode === 1 ? 'unauthenticated' : 'unknown';
            resolveProbe({
              providerId: 'antigravity_cli',
              available: true,
              version,
              authStatus,
              detail:
                authStatus === 'unauthenticated'
                  ? serverMessage(
                      'health_not_signed_in',
                      { provider: 'Gemini' },
                      'Not signed in. Sign in with your Google account.',
                    )
                  : authStatus === 'ready'
                    ? serverMessage('health_ready', {}, 'Signed in and ready.')
                    : serverMessage(
                        'health_sign_in_unknown',
                        { provider: 'Gemini' },
                        "Couldn't check your Antigravity sign-in. Check again in a moment.",
                      ),
              // “Signed in as sam@example.com (Google OAuth).” It says nothing of a plan.
              ...(authStatus === 'ready' ? accountOf(addressIn(status), null) : {}),
              warnings,
            });
          },
        );
      });
    });
  }

  startTurn(
    request: ProviderTurnRequest,
    callbacks: ProviderTurnCallbacks,
  ): Promise<ProviderTurnHandle> {
    // Never inside /tmp, which its sandbox leaves open for writing.
    assertNotInTmp(request.workspaceDir, 'Antigravity CLI workspace');
    assertNotInTmp(request.protectedDataDir, 'Fairuz protected data directory');

    const binary = resolveAgyBinary(this.options.binaryPath);
    const spawnArgs = [
      ...(this.options.spawnArgsPrefix ?? []),
      'acp',
      '--sandbox',
      '--process-per-session',
    ];
    const requestTimeoutMs = this.options.requestTimeoutMs ?? 30_000;
    const turnTimeoutMs = this.options.turnTimeoutMs ?? null;

    let connection: AcpConnection | null = null;
    let sequence = 0;
    let activeSessionId = request.sessionId ?? pendingAgySessionId(request.turnId);
    let hasRealSessionId = Boolean(request.sessionId);
    let cancelled = false;

    const done = (async () => {
      let finalText = '';
      let told = 0;
      /** Something was refused, and nothing was written after it. */
      let isCutOff = false;
      /** Tells what was written up to there. */
      const tell = (upTo: number, raw?: unknown) => {
        if (upTo <= told) return;
        const delta = finalText.slice(told, upTo);
        told = upTo;
        callbacks.onEvent({
          kind: 'text.delta',
          sessionId: activeSessionId,
          turnId: request.turnId,
          sequence: sequence++,
          timestamp: new Date().toISOString(),
          delta,
          raw,
        });
      };

      // Whether or not the turn may search: it does not ask, so all that is left is to tell.
      const onSearch = acpWebSearches(AGY_SEARCH, (search) =>
        callbacks.onEvent({
          ...search,
          sessionId: activeSessionId,
          turnId: request.turnId,
          sequence: sequence++,
          timestamp: new Date().toISOString(),
        }),
      );

      const askPermission = (id: number | string, params: unknown) => {
        const reqId = `acp_perm_${request.turnId}_${String(id)}`;
        const {
          permission,
          toolNames,
          candidateNames,
          toolKind,
          targetPaths,
          url,
          metaServerName,
          rawAllowOptionId,
          allowedOnceOptionIds,
          rawDenyOptionId,
        } = extractPermissionDetails(
          params,
          request.workspaceDir,
          activeSessionId,
          request.turnId,
          reqId,
        );

        const sendDenyOutcome = () => {
          isCutOff = true;
          connection?.respond(id, {
            outcome: rawDenyOptionId
              ? { outcome: 'selected', optionId: rawDenyOptionId }
              : { outcome: 'cancelled' },
          });
        };

        const policyDecision = evaluateAcpPermissionPolicy({
          toolName: permission.toolName,
          toolNames,
          candidateNames,
          toolKind,
          targetPath: permission.targetPath,
          targetPaths,
          command: permission.command,
          url,
          mcpServerName: request.mcpServer?.name ?? null,
          metaServerName,
          studyTools: new Set(request.mcpServer?.tools),
          webSearch: request.webSearch,
          hasAllowOnceOption: rawAllowOptionId !== null,
          workspaceDir: request.workspaceDir,
          protectedDataDir: request.protectedDataDir,
        });

        if (policyDecision.action === 'deny') {
          sendDenyOutcome();
          callbacks.onEvent({
            kind: 'permission.resolved',
            sessionId: activeSessionId,
            turnId: request.turnId,
            sequence: sequence++,
            timestamp: new Date().toISOString(),
            requestId: permission.requestId,
            decision: 'deny',
            source: 'policy',
            reason: policyDecision.reason,
          });
          return;
        }

        if (policyDecision.action === 'allow_once' && rawAllowOptionId !== null) {
          connection?.respond(id, {
            outcome: { outcome: 'selected', optionId: rawAllowOptionId },
          });
          return;
        }

        callbacks.onEvent({
          kind: 'permission.request',
          sessionId: activeSessionId,
          turnId: request.turnId,
          sequence: sequence++,
          timestamp: new Date().toISOString(),
          request: permission,
          raw: params,
        });

        void callbacks
          .onPermissionRequest(permission)
          .then((resolution) => {
            const candidateAllowId = resolution.optionId ?? rawAllowOptionId;
            const canAllowOnce =
              resolution.decision === 'allow_once' &&
              candidateAllowId !== null &&
              allowedOnceOptionIds.has(candidateAllowId);

            if (canAllowOnce) {
              connection?.respond(id, {
                outcome: { outcome: 'selected', optionId: candidateAllowId },
              });
              callbacks.onEvent({
                kind: 'permission.resolved',
                sessionId: activeSessionId,
                turnId: request.turnId,
                sequence: sequence++,
                timestamp: new Date().toISOString(),
                requestId: permission.requestId,
                decision: 'allow_once',
                source: 'user',
                reason: 'Approved by user in UI dialog',
              });
              return;
            }

            sendDenyOutcome();
            callbacks.onEvent({
              kind: 'permission.resolved',
              sessionId: activeSessionId,
              turnId: request.turnId,
              sequence: sequence++,
              timestamp: new Date().toISOString(),
              requestId: permission.requestId,
              decision: 'deny',
              source: resolution.decision === 'allow_once' ? 'policy' : 'user',
              reason:
                resolution.decision === 'allow_once'
                  ? 'Denied: provider offered no once-scoped allow option'
                  : 'Denied by user in UI dialog',
            });
          })
          .catch(() => {
            connection?.respond(id, { outcome: { outcome: 'cancelled' } });
          });
      };

      try {
        const cli = new AcpConnection({
          name: 'agy acp',
          binary,
          args: spawnArgs,
          cwd: request.workspaceDir,
          requestTimeoutMs,
          onRequest: (method, id, params) => {
            if (method === 'session/request_permission') askPermission(id, params);
          },
          onNotification: (method, params) => {
            if (method !== 'session/update') return;
            onSearch(params);
            const delta = acpReplyText(params);
            if (!delta) return;
            isCutOff = false;
            finalText += delta;
            // What may be the notice of a limit is never shown as the tutor's words.
            tell(agySafeLength(finalText), params);
          },
        });
        connection = cli;

        // Emit turn.started as soon as the ACP subprocess spawns so the UI immediately shows
        // "Thinking" and a working Stop button during initialize/session setup.
        callbacks.onEvent({
          kind: 'turn.started',
          sessionId: activeSessionId,
          turnId: request.turnId,
          sequence: sequence++,
          timestamp: new Date().toISOString(),
        });

        // 1. ACP initialize
        await cli.initialize();

        // 2. session/resume or session/new (with the grant for our MCP server, which is for this reply only)
        const mcpServers = acpMcpServers(request);

        let sessionResult: unknown;
        let resumedSession = false;
        if (request.sessionId) {
          try {
            sessionResult = await cli.request('session/resume', {
              sessionId: request.sessionId,
              cwd: request.workspaceDir,
              mcpServers,
            });
            resumedSession = true;
          } catch {
            sessionResult = await cli.request('session/new', {
              cwd: request.workspaceDir,
              mcpServers,
              _meta: {
                antigravity: {
                  systemPrompt: { append: `${request.systemPrompt}${longResultsRule(request)}` },
                },
              },
            });
          }
        } else {
          sessionResult = await cli.request('session/new', {
            cwd: request.workspaceDir,
            mcpServers,
            _meta: {
              antigravity: {
                systemPrompt: { append: `${request.systemPrompt}${longResultsRule(request)}` },
              },
            },
          });
        }

        let sessionCurrentModelId: string | null = null;
        if (typeof sessionResult === 'object' && sessionResult !== null) {
          const sessionId = acpSessionId(sessionResult);
          if (sessionId) {
            activeSessionId = sessionId;
            hasRealSessionId = true;
          }
          if ('models' in sessionResult) {
            const parsedModels = AcpSessionModelsSchema.safeParse(
              (sessionResult as { models?: unknown }).models,
            );
            if (parsedModels.success) {
              sessionCurrentModelId = parsedModels.data.currentModelId ?? null;
              // A resumed session keeps the model it last ran, which is not the default. It says
              // nothing about it when the learner has chosen a model.
              if (!resumedSession) {
                this.sessionDefaultModelId = sessionCurrentModelId ?? this.sessionDefaultModelId;
              } else if (!request.model?.trim()) {
                this.resumedModelId = sessionCurrentModelId;
              }
              const available = parsedModels.data.availableModels ?? [];
              const models =
                available.length > 0
                  ? available.map((m) => ({
                      id: m.modelId,
                      label: m.name ?? m.modelId,
                      ...(m.description ? { description: m.description } : {}),
                    }))
                  : this.listed.last?.models;
              if (models) this.keepModels(models);
            }
          }
        }
        callbacks.onSessionId?.(activeSessionId);

        // 3. CRITICAL SECURITY INVARIANT: ALWAYS pin "default" mode (never "auto")
        await cli.request('session/set_mode', {
          sessionId: activeSessionId,
          modeId: 'default',
        });

        // Without a choice, run the model the picker shows as the default.
        const requestedModel = request.model?.trim() || this.listed.last?.defaultModelId;
        if (requestedModel && requestedModel !== sessionCurrentModelId) {
          try {
            await cli.request('session/set_model', {
              sessionId: activeSessionId,
              modelId: requestedModel,
            });
          } catch (modelErr) {
            if (isMethodNotFoundError(modelErr)) {
              await cli.request('session/set_config_option', {
                sessionId: activeSessionId,
                configId: 'model',
                value: requestedModel,
              });
            } else {
              throw modelErr;
            }
          }
        }

        // 4. The message.
        // `session/prompt` stays open for the entire turn (including tool calls & user approvals),
        // so never apply the short control-RPC timeout to it.
        const send = async (prompt: unknown[]) => {
          const answer = await cli.request(
            'session/prompt',
            { sessionId: activeSessionId, prompt },
            turnTimeoutMs,
          );
          if (agyLimitNotice(finalText)) throw new Error('Antigravity reached a limit');
          return answer;
        };
        let promptRes = await send(acpPrompt(request, resumedSession));
        // Once: each time is a message on the learner's account.
        if (isCutOff && !cancelled) {
          if (finalText.trim()) finalText += '\n\n';
          promptRes = await send([{ type: 'text', text: goOnPrompt(request) }]);
        }

        const stopReason = acpStopReason(promptRes);
        tell(finalText.length);

        callbacks.onEvent({
          kind: 'turn.completed',
          sessionId: activeSessionId,
          turnId: request.turnId,
          sequence: sequence++,
          timestamp: new Date().toISOString(),
          stopReason,
          raw: promptRes,
        });
        return { finalText, stopReason };
      } catch (err) {
        const limit = agyLimitNotice(finalText);
        // As with the other AIs, what the tutor wrote until then is kept.
        if (limit) finalText = limit.before;
        tell(finalText.length);
        const rawMsg =
          limit?.said ?? (err instanceof Error ? err.message : 'Antigravity CLI ACP turn failed');
        const failure = classifyAgyError(rawMsg);
        const code = cancelled ? 'cancelled' : failure.code;
        callbacks.onEvent({
          kind: 'turn.error',
          sessionId: activeSessionId,
          turnId: request.turnId,
          sequence: sequence++,
          timestamp: new Date().toISOString(),
          code,
          message: rawMsg,
          notice: turnErrorNotice(code, this.displayName, rawMsg, failure.resetsAt),
        });
        return { finalText, stopReason: code };
      } finally {
        connection?.stop();
      }
    })();

    return Promise.resolve({
      turnId: request.turnId,
      done,
      cancel: () => {
        cancelled = true;
        if (hasRealSessionId && activeSessionId) {
          connection?.notify('session/cancel', { sessionId: activeSessionId });
        }
        connection?.stop();
        return Promise.resolve();
      },
    });
  }
}
