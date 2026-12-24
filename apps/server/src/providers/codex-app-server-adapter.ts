import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import {
  type PermissionRequest,
  type ProviderCapabilities,
  type ProviderEvent,
  type ProviderHealth,
  type ProviderModelsResult,
  serverMessage,
  WEB_SEARCH_TOOL,
  webPagesOf,
} from '@fairuz/contracts';
import { userError } from '../user-error.ts';
import { accountOf } from './account.ts';
import { ListedModels } from './listed-models.ts';
import { resetTime, turnErrorNotice } from './turn-notice.ts';
import { assertNotInTmp } from '../paths.ts';
import { APP_VERSION } from '../version.ts';
import { buildLoginPathEnv, execCli, resolveCliBinary, spawnCli } from './cli-env.ts';
import { stopProcess } from './process-tree.ts';
import {
  CodexAccountResponseSchema,
  CodexAgentMessageDeltaSchema,
  CodexCommandApprovalSchema,
  CodexConfigReadResponseSchema,
  CodexElicitationRequestSchema,
  CodexErrorNotificationSchema,
  CodexFileChangeApprovalSchema,
  CodexItemNotificationSchema,
  CodexModelListResponseSchema,
  type CodexRateLimits,
  CodexRateLimitsNotificationSchema,
  type CodexRpcMessage,
  CodexRpcMessageSchema,
  CodexThreadResponseSchema,
  type CodexThreadItem,
  type CodexTurnError,
  CodexTurnNotificationSchema,
  CodexTurnStartResponseSchema,
} from './codex-protocol.ts';
import { parseModelEfforts } from './model-efforts.ts';
import { PIXELS, type PlaceCounting } from './places-in-pictures.ts';
import {
  type ModelList,
  type ProviderAdapter,
  type ProviderAttachment,
  type ProviderTurnCallbacks,
  type ProviderTurnHandle,
  type ProviderTurnRequest,
  type ProviderTurnResult,
  TOOL_TIMEOUT_SECONDS,
  attachmentText,
} from './types.ts';

/*
 * Codex CLI adapter ("ChatGPT" to students), driving an unmodified `codex app-server` (JSONL
 * JSON-RPC over stdio), one process per turn. Protocol verified against `codex-cli 0.179.0`
 * (as of 2026-12-21); see `codex-protocol.ts`.
 *
 * Hard rules (docs/security.md):
 * - `read-only` sandbox, `on-request` approvals routed to Fairuz (`approvalsReviewer: "user"`,
 *   never Codex's auto-reviewer), never `danger-full-access` / bypass flags.
 * - Codex's read-only sandbox still lets shell commands READ the whole disk, so the shell, PTY and
 *   image-viewer tools are switched off outright; with them gone the model has no filesystem
 *   reads at all. Writes (`apply_patch`) always raise an approval: denied outside the workspace,
 *   otherwise asked of the learner, once.
 * - Web search only when the learner allows it, and then only OpenAI's own index (`cached`), never a
 *   live page.
 * - No hooks, apps/connectors, plugins, skills or ambient MCP servers: every MCP
 *   server Codex's own config defines is disabled by name for the thread, and only Fairuz's
 *   server is added (Streamable HTTP; its bearer token travels in an env var of the child, never
 *   in a file or on the command line).
 * - Never reads, copies or logs `~/.codex/auth.json` or any token: sign-in status comes only from
 *   `codex login status`'s exit code.
 */

/**
 * The child env var Codex reads Fairuz's MCP bearer token from (`bearer_token_env_var`). It must
 * not start with `FAIRUZ_` (those are Fairuz-internal and stripped from CLI children), and its
 * `TOKEN` suffix keeps it out of any shell Codex might run (its default env-exclude patterns).
 */
export const CODEX_MCP_TOKEN_ENV = 'STUDY_TOOLS_MCP_BEARER_TOKEN';

/** `threadSource` tags (never `"user"`): Codex records them for analytics and history filtering. */
export const CODEX_STUDY_THREAD_SOURCE = 'fairuz_study';
export const CODEX_TEXT_GENERATION_THREAD_SOURCE = 'fairuz_text_generation';

/**
 * Thread config overrides applied to every Fairuz thread (Codex's session-flags layer, which
 * outranks the learner's `config.toml`). Unknown keys only raise a `configWarning`, so legacy
 * aliases (`connectors`, `codex_hooks`) stay for older CLIs.
 */
export const CODEX_LOCKDOWN_CONFIG: Readonly<Record<string, unknown>> = {
  'features.apps': false,
  'features.connectors': false,
  'features.plugins': false,
  'features.hooks': false,
  'features.codex_hooks': false,
  // The read-only sandbox does not isolate reads; without these the model cannot read any file.
  'features.shell_tool': false,
  'features.unified_exec': false,
  'features.view_image': false,
  'features.image_generation': false,
  'features.browser_use': false,
  'features.computer_use': false,
  'features.in_app_browser': false,
  'features.goals': false,
  'features.memories': false,
  'features.tool_suggest': false,
  'features.multi_agent': false,
  'features.skill_mcp_dependency_install': false,
  web_search: 'disabled',
  'sandbox_workspace_write.network_access': false,
  'skills.include_instructions': false,
  'tools.experimental_request_user_input.enabled': false,
  // No project AGENTS.md: Codex would otherwise load instruction files from the workspace and every
  // parent folder up to the repo root. (The learner's own ~/.codex/AGENTS.md still applies.)
  project_doc_max_bytes: 0,
};

/**
 * Codex cuts a longer tool result in the middle. Fairuz limits each of its own, and none is longer:
 * a run of pages, the answers of several helpers, or the source of something a plugin made.
 */
const TOOL_OUTPUT_TOKENS = 50_000;
/**
 * Codex takes every description out of the schema of a tool that is larger than this, 5,000 bytes when
 * nothing is said (in its source, as of 0.180.0; before 0.158.0 there was no such setting). More than
 * any of Fairuz's has (`TOOL_SCHEMA_MAX_BYTES`), so that they always arrive whole.
 */
const CODEX_SCHEMA_MAX_BYTES = 16_384;
const STDERR_TAIL_CHARS = 1000;

type TurnErrorCode = 'rate_limited' | 'quota_exceeded' | 'auth_error' | 'provider_error';

export interface CodexAppServerAdapterOptions {
  binaryPath?: string;
  /** Args placed before Fairuz's own (tests point `binaryPath` at node and this at a fake script). */
  spawnArgsPrefix?: string[];
  /** Timeout for control RPCs (initialize, config/read, thread/start|resume, turn/start). */
  requestTimeoutMs?: number;
  /** Optional wall-clock cap for a whole turn; `null` (default) means no cap. */
  turnTimeoutMs?: number | null;
  /** Timeout for each passive probe command (`--version`, `login status`). */
  probeTimeoutMs?: number;
  /** Timeout for the whole `model/list` exchange. */
  listModelsTimeoutMs?: number;
  /** A list came in with another default model than the one before. */
  onDefaultModelChanged?: () => void;
  /** How long Stop waits for Codex to acknowledge `turn/interrupt` before killing the process. */
  cancelGraceMs?: number;
  /** Grace between SIGTERM and SIGKILL when stopping the app-server. */
  killGraceMs?: number;
  /**
   * Emit `tool.call` / `tool.result` from Codex's `mcpToolCall` items (web searches always are, as
   * nothing else reports them). Off by default: Fairuz's
   * MCP server already reports its own tool calls through the session hooks, so emitting them
   * here too would record every study step twice.
   */
  emitToolEvents?: boolean;
}

export function resolveCodexBinary(preferredPath?: string): string {
  return resolveCliBinary('codex', preferredPath);
}

/**
 * The `textGeneration` lane (`runTextGeneration`) and `helper` turns. Older callers without `lane` are recognised by
 * shape: no MCP grant, no session, and a thread id equal to the turn id.
 */
export function isCodexOneShotRequest(request: ProviderTurnRequest): boolean {
  if (request.lane !== undefined) return request.lane !== 'thread';
  return !request.mcpServer && request.sessionId === null && request.threadId === request.turnId;
}

/** `codex-cli 0.179.0` → `0.179.0` (falls back to the trimmed first line). */
export function parseCodexVersion(stdout: string): string | null {
  const match = /(\d+\.\d+\.\d+[\w.+-]*)/.exec(stdout);
  if (match?.[1]) return match[1];
  const firstLine = stdout.trim().split('\n')[0]?.trim();
  return firstLine || null;
}

/** Per-thread config: the lockdown plus every ambient MCP server disabled and Fairuz's added. */
export function buildCodexThreadConfig(input: {
  ambientMcpServerNames: readonly string[];
  mcpServer?: { name: string; url: string; tools: readonly string[] };
  webSearch?: boolean;
}): Record<string, unknown> {
  const mcpServers: Record<string, unknown> = {};
  for (const name of input.ambientMcpServerNames) {
    // Only names Codex actually defines: a partial entry for an unknown server fails the thread.
    if (name !== input.mcpServer?.name) mcpServers[name] = { enabled: false };
  }
  if (input.mcpServer) {
    mcpServers[input.mcpServer.name] = {
      enabled: true,
      url: input.mcpServer.url,
      bearer_token_env_var: CODEX_MCP_TOKEN_ENV,
      // Fairuz's server exposes only its own study tools (allowed without a question, once each).
      default_tools_approval_mode: 'approve',
      startup_timeout_sec: 20,
      tool_timeout_sec: TOOL_TIMEOUT_SECONDS,
      tool_input_schema_max_bytes: CODEX_SCHEMA_MAX_BYTES,
      tools: Object.fromEntries(
        input.mcpServer.tools.map((name) => [name, { output_token_limit: TOOL_OUTPUT_TOKENS }]),
      ),
    };
  }
  return {
    ...CODEX_LOCKDOWN_CONFIG,
    ...(input.webSearch ? { web_search: 'cached' } : {}),
    ...(Object.keys(mcpServers).length > 0 ? { mcp_servers: mcpServers } : {}),
  };
}

/** Parameters shared by `thread/start` and `thread/resume`. */
export function buildCodexThreadParams(input: {
  workspaceDir: string;
  systemPrompt: string;
  model?: string;
  oneShot: boolean;
  config: Record<string, unknown>;
}): Record<string, unknown> {
  return {
    cwd: input.workspaceDir,
    ...(input.model ? { model: input.model } : {}),
    sandbox: 'read-only',
    approvalPolicy: 'on-request',
    approvalsReviewer: 'user',
    // One-shot generation needs no tools, so Codex's coding-agent base prompt is replaced
    // outright (cheaper, no coding persona). Study turns keep it for its tool-calling guidance and
    // add the tutor prompt as developer instructions.
    ...(input.oneShot
      ? { baseInstructions: input.systemPrompt }
      : { developerInstructions: input.systemPrompt }),
    config: input.config,
  };
}

/** What a `webSearch` item looked for: its queries, or the stored copy of a page it opened. */
function codexWebLookups(item: CodexThreadItem): Array<{ query: string } | { url: string }> {
  const { action } = item;
  if (action?.url) return [{ url: action.url }];
  const queries = action?.queries?.length ? action.queries : [action?.query ?? item.query ?? ''];
  return [...new Set(queries.map((query) => query.trim()).filter(Boolean))].map((query) => ({
    query,
  }));
}

function errorInfoKey(info: unknown): { key: string; httpStatus: number | null } {
  if (typeof info === 'string') return { key: info, httpStatus: null };
  if (info && typeof info === 'object') {
    const [key, value] = Object.entries(info as Record<string, unknown>)[0] ?? [];
    const status =
      value && typeof value === 'object'
        ? (value as Record<string, unknown>).httpStatusCode
        : undefined;
    return { key: key ?? '', httpStatus: typeof status === 'number' ? status : null };
  }
  return { key: '', httpStatus: null };
}

/**
 * Maps a Codex failure to a turn.error code. `codexErrorInfo` (when present) wins over the text:
 * ChatGPT plan usage limits are `usageLimitExceeded` and spend caps `*SpendLimitExceeded`.
 */
export function classifyCodexError(error: CodexTurnError | string): TurnErrorCode {
  const message = typeof error === 'string' ? error : (error.message ?? '');
  const { key, httpStatus } = errorInfoKey(typeof error === 'string' ? null : error.codexErrorInfo);
  const lowerKey = key.toLowerCase();
  if (
    lowerKey === 'usagelimitexceeded' ||
    lowerKey === 'sessionbudgetexceeded' ||
    lowerKey.endsWith('spendlimitexceeded')
  ) {
    return 'quota_exceeded';
  }
  if (lowerKey === 'ratelimitexceeded' || httpStatus === 429) return 'rate_limited';
  if (lowerKey === 'unauthorized' || httpStatus === 401 || httpStatus === 403) return 'auth_error';

  const lower = message.toLowerCase();
  if (lower.includes('usage limit') || lower.includes('quota') || lower.includes('credits')) {
    return 'quota_exceeded';
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('429') ||
    lower.includes('too many requests')
  ) {
    return 'rate_limited';
  }
  if (
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('not logged in') ||
    lower.includes('log in') ||
    lower.includes('login') ||
    lower.includes('sign in')
  ) {
    return 'auth_error';
  }
  return 'provider_error';
}

/** There is more to use once every limit that is used up has reset. */
function codexResetTime(limits: CodexRateLimits | null): string | undefined {
  const seconds = [limits?.primary, limits?.secondary].flatMap((window) =>
    window?.resetsAt && window.usedPercent >= 100 ? [window.resetsAt] : [],
  );
  return seconds.length > 0 ? resetTime(Math.max(...seconds) * 1000) : undefined;
}

function studentFacingErrorMessage(code: TurnErrorCode, raw: string): string {
  if (code === 'auth_error') {
    return `ChatGPT isn't signed in (or the sign-in expired). Sign in from Settings, then try again. (${raw})`;
  }
  return raw;
}

/** Resolves symlinks of the deepest existing ancestor so a link cannot smuggle a path out. */
function realPathLoose(target: string): string {
  let current = resolve(target);
  const rest: string[] = [];
  for (;;) {
    try {
      return resolve(realpathSync(current), ...rest.reverse());
    } catch {
      const parent = dirname(current);
      if (parent === current) return resolve(target);
      rest.push(basename(current));
      current = parent;
    }
  }
}

function isPathInside(candidate: string, root: string): boolean {
  const resolvedCandidate = realPathLoose(candidate);
  const resolvedRoot = realPathLoose(root);
  const prefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  return resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(prefix);
}

/**
 * Policy for a Codex file write (`apply_patch`). Returns a deny reason, or `null` when the write
 * may be put to the learner. Writes outside the project workspace, into Fairuz's own storage,
 * into SQLite files, or into dot-folders / agent instruction files (which would steer later
 * turns, e.g. `AGENTS.md`, `.codex/`) are always denied.
 */
export function evaluateCodexFileWrite(input: {
  paths: readonly string[];
  workspaceDir: string;
  protectedDataDir: string;
}): string | null {
  if (input.paths.length === 0) {
    return 'Blocked a file change whose target Codex did not report.';
  }
  for (const rawPath of input.paths) {
    const target = isAbsolute(rawPath) ? resolve(rawPath) : resolve(input.workspaceDir, rawPath);
    if (!isPathInside(target, input.workspaceDir)) {
      if (isPathInside(target, input.protectedDataDir)) {
        return `Blocked access to Fairuz storage outside the project workspace (${target}).`;
      }
      return `Blocked a write outside the project workspace (${target}): PDFs are untrusted input.`;
    }
    const segments = relative(realPathLoose(input.workspaceDir), realPathLoose(target)).split(sep);
    if (segments.some((segment) => segment.startsWith('.'))) {
      return `Blocked a write to a hidden file or folder (${target}).`;
    }
    const name = basename(target).toLowerCase();
    if (/^agents(\.override)?\.md$/.test(name) || /\.sqlite(-wal|-shm)?$/.test(name)) {
      return `Blocked a write to a protected file (${target}).`;
    }
  }
  return null;
}

const KNOWN_FILE_CHANGE_KINDS = new Set(['add', 'delete', 'update']);

/**
 * Every path a `fileChange` item touches. An `update` can also move the file (`kind.move_path`
 * in app-server v2, `move_path` on the older inline shape, as of codex-cli 0.179.0), and the
 * destination is a write too: a "workspace edit" must not be able to land in `~/.codex/AGENTS.md`.
 * A change kind Fairuz does not know is reported so the request can be declined.
 */
export function codexFileChangeTargets(changes: readonly Record<string, unknown>[]): {
  targets: string[];
  labels: string[];
  unrecognised: boolean;
} {
  const targets: string[] = [];
  const labels: string[] = [];
  let unrecognised = false;
  const str = (value: unknown) => (typeof value === 'string' && value ? value : null);
  for (const change of changes) {
    const path = str(change.path);
    const kind =
      change.kind && typeof change.kind === 'object'
        ? (change.kind as Record<string, unknown>)
        : change;
    if (!path || !KNOWN_FILE_CHANGE_KINDS.has(String(kind.type))) unrecognised = true;
    if (!path) continue;
    targets.push(path);
    const movedTo = str(kind.move_path) ?? str(change.move_path);
    if (movedTo) {
      targets.push(movedTo);
      labels.push(`${path} → ${movedTo}`);
    } else {
      labels.push(path);
    }
  }
  return { targets, labels, unrecognised };
}

function mergeAttachments(
  primary: ProviderAttachment[],
  fallback: ProviderAttachment[] | undefined,
): ProviderAttachment[] {
  const merged = new Map<string, ProviderAttachment>();
  for (const att of fallback ?? []) merged.set(att.id, att);
  for (const att of primary) merged.set(att.id, att);
  return Array.from(merged.values());
}

/** `turn/start` input items: local image paths (Codex reads and inlines them) plus text. */
export function buildCodexTurnInput(input: {
  prompt: string;
  attachments: ProviderAttachment[];
  history: ProviderTurnRequest['history'];
  places?: ProviderTurnRequest['places'];
  reseed: boolean;
}): Array<Record<string, unknown>> {
  const items: Array<Record<string, unknown>> = [];
  const text = (value: string) => items.push({ type: 'text', text: value, text_elements: [] });
  for (const att of input.attachments) {
    const hasPicture = att.imagePath !== null && existsSync(att.imagePath);
    if (att.imagePath && hasPicture) {
      items.push({ type: 'localImage', path: att.imagePath });
    }
    const words = attachmentText(att, hasPicture, input.places);
    if (words) {
      text(words);
    }
  }
  if (input.reseed && input.history.length > 0) {
    const transcript = input.history
      .map((msg) => `${msg.role === 'user' ? 'Learner' : 'Tutor'}: ${msg.content}`)
      .join('\n\n');
    text(
      `[Previous thread conversation restored for continuity]\n${transcript}\n\n[Current learner message]`,
    );
  }
  text(input.prompt);
  return items;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

interface AppServerConnection {
  child: ChildProcessWithoutNullStreams;
  call: (method: string, params: unknown, timeoutMs?: number | null) => Promise<unknown>;
  notify: (method: string, params?: unknown) => void;
  respond: (id: number | string, result: unknown) => void;
  respondError: (id: number | string, code: number, message: string) => void;
  /** Rejects every pending call and stops the process (SIGTERM, then SIGKILL). */
  close: (reason: Error) => void;
  stderrTail: () => string;
}

/**
 * Spawns `codex app-server` and wires JSONL JSON-RPC both ways. Notifications and server→client
 * requests go to the handlers; malformed lines are ignored.
 */
function openAppServer(input: {
  binary: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  requestTimeoutMs: number;
  killGraceMs: number;
  onNotification: (method: string, params: unknown) => void;
  onServerRequest: (id: number | string, method: string, params: unknown) => void;
  onExit: (err: Error) => void;
}): AppServerConnection {
  const child = spawnCli(input.binary, input.args, {
    cwd: input.cwd,
    env: input.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams;
  let nextId = 1;
  let closed = false;
  let stderrTail = '';
  const pending = new Map<number, PendingRpc>();

  const rejectAll = (err: Error) => {
    for (const [id, entry] of pending) {
      if (entry.timer) clearTimeout(entry.timer);
      pending.delete(id);
      entry.reject(err);
    }
  };

  const write = (payload: Record<string, unknown>) => {
    if (closed || child.stdin.destroyed || !child.stdin.writable) return;
    try {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`, () => {
        // Late EPIPE when Codex exits concurrently is expected.
      });
    } catch {
      // Stream closed between the check and the write.
    }
  };

  child.stdin.on('error', () => {
    // Prevent uncaught EPIPE if Codex exits before a write flushes.
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-STDERR_TAIL_CHARS);
  });
  child.once('error', (err) => {
    rejectAll(err);
    input.onExit(err);
  });
  child.once('exit', (code, signal) => {
    const tail = stderrTail.trim();
    const err = new Error(
      `Codex app-server exited unexpectedly (${signal ?? `code ${String(code)}`})${tail ? `: ${tail}` : ''}`,
    );
    rejectAll(err);
    input.onExit(err);
  });

  const rl = createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return;
    }
    const parsed = CodexRpcMessageSchema.safeParse(raw);
    if (!parsed.success) return;
    const msg: CodexRpcMessage = parsed.data;
    if (msg.method !== undefined) {
      if (msg.id !== undefined) input.onServerRequest(msg.id, msg.method, msg.params);
      else input.onNotification(msg.method, msg.params);
      return;
    }
    if (msg.id === undefined) return;
    const id = typeof msg.id === 'number' ? msg.id : Number(msg.id);
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (entry.timer) clearTimeout(entry.timer);
    if (msg.error) {
      entry.reject(
        new Error(msg.error.message ?? `Codex app-server error ${String(msg.error.code)}`),
      );
    } else {
      entry.resolve(msg.result);
    }
  });

  return {
    child,
    call: (method, params, timeoutMs = input.requestTimeoutMs) => {
      if (closed) return Promise.reject(new Error('Codex app-server is closed'));
      const id = nextId++;
      return new Promise((resolveCall, rejectCall) => {
        const timer =
          timeoutMs !== null && timeoutMs > 0
            ? setTimeout(() => {
                pending.delete(id);
                rejectCall(new Error(`Codex request "${method}" timed out after ${timeoutMs}ms`));
              }, timeoutMs)
            : null;
        pending.set(id, { resolve: resolveCall, reject: rejectCall, timer });
        write({ id, method, params });
      });
    },
    notify: (method, params) => write(params === undefined ? { method } : { method, params }),
    respond: (id, result) => write({ id, result }),
    respondError: (id, code, message) => write({ id, error: { code, message } }),
    close: (reason) => {
      if (closed) return;
      closed = true;
      rejectAll(reason);
      rl.close();
      stopProcess(child, input.killGraceMs);
    },
    stderrTail: () => stderrTail,
  };
}

const CLIENT_INFO = { name: 'fairuz', title: 'Fairuz', version: APP_VERSION };

class TurnAbort extends Error {}

/** Every page of `model/list`, on a connection that is already initialized. */
async function readCodexModels(conn: AppServerConnection): Promise<ModelList> {
  const list: ModelList = { models: [], defaultModelId: null };
  let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const parsed = CodexModelListResponseSchema.safeParse(
      await conn.call('model/list', cursor ? { cursor } : {}),
    );
    if (!parsed.success) break;
    for (const model of parsed.data.data) {
      if (model.hidden) continue;
      const id = model.model || model.id;
      if (model.isDefault) list.defaultModelId ??= id;
      list.models.push({
        id,
        label: model.displayName?.trim() || id,
        ...(model.description ? { description: model.description } : {}),
        ...(model.inputModalities
          ? { supportsVision: model.inputModalities.includes('image') }
          : {}),
        ...parseModelEfforts(
          model.supportedReasoningEfforts?.map((level) => level.reasoningEffort),
          model.defaultReasoningEffort,
        ),
      });
    }
    cursor = parsed.data.nextCursor ?? null;
    if (!cursor) break;
  }
  list.defaultModelId ??= list.models[0]?.id ?? null;
  return list;
}

/**
 * The model and effort of a turn: the learner's choice, else the defaults the picker shows. Sent
 * explicitly, because on its own Codex would follow the learner's `config.toml` instead.
 */
export function resolveCodexTurnModel(
  choice: { model?: string; effort?: string },
  list: ModelList | null,
): { model: string | undefined; effort: string | undefined } {
  const model = choice.model?.trim() || list?.defaultModelId || undefined;
  const option = list?.models.find((candidate) => candidate.id === model);
  if (!option) return { model, effort: choice.effort };
  const offered = choice.effort && option.efforts?.includes(choice.effort);
  return { model, effort: offered ? choice.effort : option.defaultEffort };
}

/** Less than a check of the provider may take, which would fail as a whole. */
const ACCOUNT_TIMEOUT_MS = 3_000;

export class CodexAppServerProviderAdapter implements ProviderAdapter {
  readonly id = 'codex_cli' as const;
  readonly displayName = 'ChatGPT';
  /** A resumed thread is given the newer one, but Codex does not say that it goes by it. */
  readonly keepsFirstSystemPrompt = true;
  readonly capabilities: ProviderCapabilities = {
    streaming: true,
    imageInput: true,
    resume: true,
    mcp: true,
    modelSelection: true,
    webSearch: true,
    // Codex's own policy is pinned to `on-request` in a read-only sandbox; nothing else is offered.
    permissionModes: ['default'],
  };

  private readonly options: CodexAppServerAdapterOptions;
  private readonly listed: ListedModels;

  constructor(options: CodexAppServerAdapterOptions = {}) {
    this.options = options;
    this.listed = new ListedModels(options.onDefaultModelChanged);
  }

  /**
   * Codex sends pictures as they are, up to 6000 pixels (from 0.170.0 on, in its source), and says
   * which of its models see any.
   */
  countsPlaces(model?: string): PlaceCounting | null {
    const list = this.listed.last;
    const { model: runs } = resolveCodexTurnModel({ model }, list);
    const listed = list?.models.find(({ id }) => id === runs);
    return listed?.supportsVision === false ? null : PIXELS;
  }

  private spawnArgs(...args: string[]): string[] {
    return [...(this.options.spawnArgsPrefix ?? []), ...args];
  }

  /**
   * Strictly passive: `codex --version`, then `codex login status` (exit 0 = signed in), and
   * meanwhile whose account it is. Never starts a session, a login, or reads Codex's credential files.
   */
  async probe(): Promise<ProviderHealth> {
    const binary = resolveCodexBinary(this.options.binaryPath);
    const timeout = this.options.probeTimeoutMs ?? 5000;
    const env = buildLoginPathEnv();

    const run = (args: string[]) =>
      new Promise<{ err: NodeJS.ErrnoException | null; stdout: string; killed: boolean }>(
        (resolveRun) => {
          execCli(binary, args, { env, timeout }, (err, stdout) => {
            resolveRun({
              err: err as NodeJS.ErrnoException | null,
              stdout,
              killed: Boolean(err && (err as { killed?: boolean }).killed),
            });
          });
        },
      );

    const versionRun = await run(this.spawnArgs('--version'));
    if (versionRun.err) {
      const missing =
        versionRun.err.code === 'ENOENT' || String(versionRun.err.message).includes('ENOENT');
      return {
        providerId: this.id,
        available: false,
        version: null,
        authStatus: missing ? 'missing_binary' : 'unknown',
        detail: missing
          ? serverMessage(
              'provider_not_installed',
              { provider: 'ChatGPT' },
              'ChatGPT (Codex CLI) is not installed. Set it up from Settings.',
            )
          : serverMessage(
              'health_not_responding',
              { provider: 'ChatGPT' },
              "Couldn't start the Codex CLI.",
              versionRun.err.message,
            ),
        warnings: [],
      };
    }
    const version = parseCodexVersion(versionRun.stdout) ?? 'installed';

    const [loginRun, account] = await Promise.all([
      run(this.spawnArgs('login', 'status')),
      this.readAccount(),
    ]);
    if (!loginRun.err) {
      return {
        providerId: this.id,
        available: true,
        version,
        authStatus: 'ready',
        detail: serverMessage('health_ready', {}, `Signed in to ChatGPT (Codex CLI ${version}).`),
        ...account,
        warnings: [],
      };
    }
    if (loginRun.killed || typeof loginRun.err.code !== 'number') {
      return {
        providerId: this.id,
        available: true,
        version,
        authStatus: 'unknown',
        detail: serverMessage(
          'health_sign_in_unknown',
          { provider: 'ChatGPT' },
          "Couldn't check your ChatGPT sign-in. Try again in a moment.",
        ),
        warnings: [],
      };
    }
    return {
      providerId: this.id,
      available: true,
      version,
      authStatus: 'unauthenticated',
      detail: serverMessage(
        'health_not_signed_in',
        { provider: 'ChatGPT' },
        'Not signed in. Sign in with your ChatGPT account from Settings.',
      ),
      warnings: [],
    };
  }

  /** Nothing when Codex can't say, which is no reason to doubt the sign-in. No token is renewed. */
  private async readAccount(): Promise<ReturnType<typeof accountOf>> {
    try {
      const { account } = CodexAccountResponseSchema.parse(
        await this.askAppServer('account/read', ACCOUNT_TIMEOUT_MS, (conn) =>
          conn.call('account/read', { refreshToken: false }),
        ),
      );
      return accountOf(account?.email, account?.planType === 'unknown' ? null : account?.planType);
    } catch {
      return {};
    }
  }

  /** Asks an app-server of its own, without a thread or MCP, and ends it. */
  private async askAppServer<T>(
    what: string,
    timeoutMs: number,
    ask: (conn: AppServerConnection) => Promise<T>,
  ): Promise<T> {
    let connection: AppServerConnection | null = null;
    let deadline: ReturnType<typeof setTimeout> | null = null;
    try {
      return await new Promise<T>((resolveAsk, rejectAsk) => {
        deadline = setTimeout(
          () => rejectAsk(new Error(`${what} timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
        connection = openAppServer({
          binary: resolveCodexBinary(this.options.binaryPath),
          args: this.spawnArgs('app-server'),
          cwd: homedir(),
          env: buildLoginPathEnv(),
          requestTimeoutMs: timeoutMs,
          killGraceMs: this.options.killGraceMs ?? 1500,
          onNotification: () => {},
          onServerRequest: (id) => connection?.respondError(id, -32601, 'Not supported'),
          onExit: rejectAsk,
        });
        const conn: AppServerConnection = connection;
        void (async () => {
          await conn.call('initialize', { clientInfo: CLIENT_INFO, capabilities: null });
          conn.notify('initialized');
          resolveAsk(await ask(conn));
        })().catch(rejectAsk);
      });
    } finally {
      if (deadline) clearTimeout(deadline);
      (connection as AppServerConnection | null)?.close(new Error(`${what} finished`));
    }
  }

  /** Lists models via app-server `model/list` (no thread, no MCP), cached for a few minutes. */
  async listModels(options?: { forceRefresh?: boolean }): Promise<ProviderModelsResult> {
    const result = (list: ModelList): ProviderModelsResult => ({
      providerId: this.id,
      models: list.models,
      defaultModelId: list.defaultModelId,
      supportsCustomModel: false,
    });
    const { fresh } = this.listed;
    if (fresh && !options?.forceRefresh) return result(fresh);

    const timeoutMs = this.options.listModelsTimeoutMs ?? 15_000;
    try {
      const fetched = await this.askAppServer('model/list', timeoutMs, readCodexModels);
      return result(this.listed.keep(fetched));
    } catch (err) {
      if (this.listed.last) return result(this.listed.last);
      const detail = err instanceof Error ? err.message : String(err);
      throw userError(
        'models_unavailable',
        { provider: 'ChatGPT' },
        'Failed to list ChatGPT models.',
        detail,
      );
    }
  }

  startTurn(
    request: ProviderTurnRequest,
    callbacks: ProviderTurnCallbacks,
  ): Promise<ProviderTurnHandle> {
    assertNotInTmp(request.workspaceDir, 'Codex CLI workspace');
    assertNotInTmp(request.protectedDataDir, 'Fairuz protected data directory');

    const requestTimeoutMs = this.options.requestTimeoutMs ?? 30_000;
    const turnTimeoutMs = this.options.turnTimeoutMs ?? null;
    const cancelGraceMs = this.options.cancelGraceMs ?? 1500;
    const killGraceMs = this.options.killGraceMs ?? 1500;
    const emitToolEvents = this.options.emitToolEvents ?? false;
    const oneShot = isCodexOneShotRequest(request);
    const mcpServer = request.mcpServer;

    let sequence = 0;
    let sessionId = request.sessionId ?? `codex_pending_${request.turnId}`;
    let codexThreadId: string | null = null;
    let codexTurnId: string | null = null;
    let cancelled = false;
    let settled = false;
    let connection: AppServerConnection | null = null;
    let finalText = '';
    let lastTextItemId: string | null = null;
    const itemsWithDeltas = new Set<string>();
    const fileChanges = new Map<string, ReturnType<typeof codexFileChangeTargets>>();
    let lastErrorNotification: CodexTurnError | null = null;
    let rateLimits: CodexRateLimits | null = null;

    let resolveTurnEnd!: (turn: {
      status: string;
      error: CodexTurnError | null;
      raw: unknown;
    }) => void;
    let rejectTurnEnd!: (err: Error) => void;
    const turnEnd = new Promise<{ status: string; error: CodexTurnError | null; raw: unknown }>(
      (res, rej) => {
        resolveTurnEnd = res;
        rejectTurnEnd = rej;
      },
    );
    turnEnd.catch(() => {});

    const now = () => new Date().toISOString();
    const emit = (event: Record<string, unknown>) => {
      callbacks.onEvent({
        ...event,
        sessionId,
        turnId: request.turnId,
        sequence: sequence++,
        timestamp: now(),
      } as ProviderEvent);
    };

    const emitText = (itemId: string, delta: string) => {
      if (!delta) return;
      let text = delta;
      // Separate consecutive assistant messages (e.g. text before and after a tool call).
      if (
        lastTextItemId !== null &&
        lastTextItemId !== itemId &&
        finalText &&
        !/\n\s*$/.test(finalText)
      ) {
        text = `\n\n${text}`;
      }
      lastTextItemId = itemId;
      finalText += text;
      emit({ kind: 'text.delta', delta: text });
    };

    const isOurThread = (threadId: string | undefined) =>
      codexThreadId !== null && threadId === codexThreadId;

    const onNotification = (method: string, params: unknown) => {
      switch (method) {
        case 'item/agentMessage/delta': {
          const parsed = CodexAgentMessageDeltaSchema.safeParse(params);
          if (!parsed.success || !isOurThread(parsed.data.threadId)) return;
          itemsWithDeltas.add(parsed.data.itemId);
          emitText(parsed.data.itemId, parsed.data.delta);
          return;
        }
        case 'item/started':
        case 'item/completed': {
          const parsed = CodexItemNotificationSchema.safeParse(params);
          if (!parsed.success) return;
          const item = parsed.data.item;
          if (item.type === 'fileChange' && item.changes) {
            // Remember the targets: the approval request itself only carries the item id.
            fileChanges.set(item.id, codexFileChangeTargets(item.changes));
          }
          if (!isOurThread(parsed.data.threadId)) return;
          if (item.type === 'agentMessage' && method === 'item/completed') {
            if (!itemsWithDeltas.has(item.id) && item.text) emitText(item.id, item.text);
            return;
          }
          if (item.type === 'webSearch' && method === 'item/completed') {
            // Only the finished item has every query it ran.
            const lookups = codexWebLookups(item);
            lookups.forEach((input, i) => {
              const callId = lookups.length > 1 ? `${item.id}_${i}` : item.id;
              emit({ kind: 'tool.call', callId, toolName: WEB_SEARCH_TOOL, input });
              // Its results are for all of its queries together.
              const pages = i === 0 ? webPagesOf(item.results) : [];
              emit({ kind: 'tool.result', callId, output: { pages }, isError: false });
            });
            return;
          }
          if (item.type === 'mcpToolCall' && emitToolEvents) {
            const toolName = [item.server, item.tool].filter(Boolean).join('.') || 'mcp_tool';
            if (method === 'item/started') {
              emit({ kind: 'tool.call', callId: item.id, toolName, input: item.arguments ?? {} });
            } else {
              emit({
                kind: 'tool.result',
                callId: item.id,
                output: item.result ?? item.error ?? null,
                isError: item.status === 'failed' || Boolean(item.error),
              });
            }
          }
          return;
        }
        case 'turn/started': {
          const parsed = CodexTurnNotificationSchema.safeParse(params);
          if (parsed.success && isOurThread(parsed.data.threadId) && !codexTurnId) {
            codexTurnId = parsed.data.turn.id;
          }
          return;
        }
        case 'turn/completed': {
          const parsed = CodexTurnNotificationSchema.safeParse(params);
          if (!parsed.success || !isOurThread(parsed.data.threadId)) return;
          if (codexTurnId && parsed.data.turn.id !== codexTurnId) return;
          resolveTurnEnd({
            status: parsed.data.turn.status ?? 'completed',
            error: parsed.data.turn.error ?? null,
            raw: params,
          });
          return;
        }
        case 'error': {
          const parsed = CodexErrorNotificationSchema.safeParse(params);
          if (!parsed.success || parsed.data.willRetry) return;
          if (parsed.data.threadId && !isOurThread(parsed.data.threadId)) return;
          lastErrorNotification = parsed.data.error;
          return;
        }
        case 'account/rateLimits/updated': {
          rateLimits = CodexRateLimitsNotificationSchema.safeParse(params).data?.rateLimits ?? null;
          return;
        }
        default:
          // Unknown or uninteresting notifications (token usage, warnings, MCP startup, ...).
          return;
      }
    };

    const permissionRequestId = (rpcId: number | string) =>
      `codex_perm_${request.turnId}_${String(rpcId)}`;

    const policyDeny = (rpcId: number | string, reason: string) => {
      emit({
        kind: 'permission.resolved',
        requestId: permissionRequestId(rpcId),
        decision: 'deny',
        source: 'policy',
        reason,
      });
    };

    const onServerRequest = (id: number | string, method: string, params: unknown) => {
      const conn = connection;
      if (!conn) return;
      switch (method) {
        case 'item/fileChange/requestApproval': {
          const parsed = CodexFileChangeApprovalSchema.safeParse(params);
          const change = parsed.success ? fileChanges.get(parsed.data.itemId) : undefined;
          const paths = change?.targets ?? [];
          const denyReason = !parsed.success
            ? 'Blocked a malformed file-change approval request.'
            : parsed.data.grantRoot
              ? `Blocked a request for lasting write access (${parsed.data.grantRoot}).`
              : change?.unrecognised
                ? 'Blocked a file change of a kind Fairuz does not recognise.'
                : evaluateCodexFileWrite({
                    paths,
                    workspaceDir: request.workspaceDir,
                    protectedDataDir: request.protectedDataDir,
                  });
          if (denyReason) {
            conn.respond(id, { decision: 'decline' });
            policyDeny(id, denyReason);
            return;
          }
          const permission: PermissionRequest = {
            requestId: permissionRequestId(id),
            sessionId,
            turnId: request.turnId,
            providerId: this.id,
            toolName: 'apply_patch',
            summary: [
              `Edit ${change?.labels.length === 1 ? 'a file' : `${change?.labels.length ?? 0} files`} in the project workspace`,
              `target: ${(change?.labels ?? []).join(', ')}`,
            ].join(' — '),
            summaryMessage: serverMessage(
              'permission_edit_files',
              { count: change?.labels.length ?? 0, files: (change?.labels ?? []).join(', ') },
              'Edit files in the project workspace.',
            ),
            targetPath: paths[0] ?? null,
            outsideWorkspace: false,
            command: null,
            options: [
              { optionId: 'accept', label: 'Allow once', kind: 'allow_once' },
              { optionId: 'decline', label: 'Deny', kind: 'deny' },
            ],
          };
          emit({ kind: 'permission.request', request: permission, raw: params });
          void callbacks
            .onPermissionRequest(permission)
            .then((resolution) => {
              // Never `acceptForSession`: every write is approved once.
              const allow = resolution.decision === 'allow_once';
              conn.respond(id, { decision: allow ? 'accept' : 'decline' });
              // The turn may have ended (Stop, crash) while the learner was deciding.
              if (settled) return;
              emit({
                kind: 'permission.resolved',
                requestId: permission.requestId,
                decision: allow ? 'allow_once' : 'deny',
                source: 'user',
                reason: allow ? 'Approved by user in UI dialog' : 'Denied by user in UI dialog',
              });
            })
            .catch(() => conn.respond(id, { decision: 'cancel' }));
          return;
        }
        case 'item/commandExecution/requestApproval': {
          const parsed = CodexCommandApprovalSchema.safeParse(params);
          const command = parsed.success ? parsed.data.command : null;
          conn.respond(id, { decision: 'decline' });
          policyDeny(
            id,
            `Blocked shell command${command ? ` "${command}"` : ''} under untrusted-PDF sandbox policy.`,
          );
          return;
        }
        case 'execCommandApproval':
        case 'applyPatchApproval': {
          // Legacy (v1) approvals: Fairuz never runs commands and only approves v2 file changes.
          conn.respond(id, { decision: { denied: { rejection: 'Blocked by Fairuz.' } } });
          policyDeny(id, `Blocked legacy ${method} under untrusted-PDF sandbox policy.`);
          return;
        }
        case 'item/permissions/requestApproval': {
          conn.respond(id, { permissions: {}, scope: 'turn' });
          policyDeny(id, 'Blocked a request for extra network or filesystem permissions.');
          return;
        }
        case 'mcpServer/elicitation/request': {
          const parsed = CodexElicitationRequestSchema.safeParse(params);
          const meta = parsed.success ? parsed.data._meta : null;
          const serverName = parsed.success ? parsed.data.serverName : undefined;
          const toolName = meta?.tool_name;
          const isFairuzStudyTool =
            meta?.codex_approval_kind === 'mcp_tool_call' &&
            mcpServer !== undefined &&
            serverName === mcpServer.name &&
            toolName !== undefined &&
            mcpServer.tools.includes(toolName);
          if (isFairuzStudyTool) {
            // Once-scoped: no `persist` choice in the content.
            conn.respond(id, { action: 'accept', content: {}, _meta: null });
            return;
          }
          conn.respond(id, { action: 'decline', content: null, _meta: null });
          policyDeny(
            id,
            meta?.codex_approval_kind === 'mcp_tool_call'
              ? `Blocked ambient MCP tool "${toolName ?? 'unknown'}" (server "${serverName ?? 'unknown'}"): only Fairuz study tools are permitted.`
              : `Declined an input request from MCP server "${serverName ?? 'unknown'}".`,
          );
          return;
        }
        case 'item/tool/requestUserInput':
          conn.respond(id, { answers: {} });
          return;
        case 'item/tool/call':
          conn.respond(id, {
            contentItems: [{ type: 'inputText', text: 'This tool is not available in Fairuz.' }],
            success: false,
          });
          return;
        default:
          // Includes `account/chatgptAuthTokens/refresh`: Fairuz never handles Codex tokens.
          conn.respondError(id, -32601, `Fairuz does not support "${method}".`);
      }
    };

    const abort = (reason: Error) => {
      rejectTurnEnd(reason);
      connection?.close(reason);
    };

    const done = (async (): Promise<ProviderTurnResult> => {
      try {
        const env = buildLoginPathEnv();
        if (mcpServer) env[CODEX_MCP_TOKEN_ENV] = mcpServer.token;
        connection = openAppServer({
          binary: resolveCodexBinary(this.options.binaryPath),
          args: this.spawnArgs('app-server'),
          cwd: request.workspaceDir,
          env,
          requestTimeoutMs,
          killGraceMs,
          onNotification,
          onServerRequest,
          onExit: (err) => rejectTurnEnd(err),
        });
        const conn = connection;

        // Show "Thinking" and a working Stop button while Codex starts.
        emit({ kind: 'turn.started' });

        await conn.call('initialize', { clientInfo: CLIENT_INFO, capabilities: null });
        conn.notify('initialized');
        if (cancelled) throw new TurnAbort('cancelled');

        // Fail closed: without the list of the learner's own MCP servers they could not all be
        // switched off for this thread.
        let ambientMcpServerNames: string[];
        try {
          const raw = await conn.call('config/read', { cwd: request.workspaceDir });
          const parsed = CodexConfigReadResponseSchema.parse(raw);
          ambientMcpServerNames = Object.keys(parsed.config.mcp_servers ?? {});
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          throw new Error(
            `Couldn't read Codex's MCP server settings to switch them off for this chat (${detail}).`,
          );
        }
        if (cancelled) throw new TurnAbort('cancelled');

        if (!this.listed.last) {
          try {
            this.listed.keep(await readCodexModels(conn));
          } catch {
            // Codex cannot list its models: the turn still runs, on Codex's own defaults.
          }
          if (cancelled) throw new TurnAbort('cancelled');
        }
        const { model, effort } = resolveCodexTurnModel(request, this.listed.last);

        const threadParams = buildCodexThreadParams({
          workspaceDir: request.workspaceDir,
          systemPrompt: request.systemPrompt,
          model,
          oneShot,
          config: buildCodexThreadConfig({
            ambientMcpServerNames,
            mcpServer: mcpServer && {
              name: mcpServer.name,
              url: mcpServer.url,
              tools: mcpServer.tools,
            },
            webSearch: request.webSearch === true && !oneShot,
          }),
        });

        let resumed = false;
        let threadResult: unknown = null;
        if (request.sessionId && !oneShot) {
          try {
            threadResult = await conn.call('thread/resume', {
              threadId: request.sessionId,
              ...threadParams,
              excludeTurns: true,
            });
            resumed = true;
          } catch {
            // Stale or unknown thread: start fresh and re-seed the context below.
          }
        }
        if (!resumed) {
          threadResult = await conn.call('thread/start', {
            ...threadParams,
            threadSource: oneShot ? CODEX_TEXT_GENERATION_THREAD_SOURCE : CODEX_STUDY_THREAD_SOURCE,
            ...(oneShot ? { ephemeral: true } : {}),
          });
        }
        const thread = CodexThreadResponseSchema.parse(threadResult).thread;
        codexThreadId = thread.id;
        sessionId = thread.id;
        if (!oneShot) callbacks.onSessionId?.(thread.id);
        if (cancelled) throw new TurnAbort('cancelled');

        const reseed = !resumed && request.history.length > 0;
        const input = buildCodexTurnInput({
          prompt: request.prompt,
          attachments: reseed
            ? mergeAttachments(request.attachments, request.fallbackAttachments)
            : request.attachments,
          history: request.history,
          places: request.places,
          reseed,
        });
        const turnStart = CodexTurnStartResponseSchema.safeParse(
          await conn.call('turn/start', {
            threadId: thread.id,
            input,
            ...(effort ? { effort } : {}),
          }),
        );
        if (turnStart.success && !codexTurnId) codexTurnId = turnStart.data.turn.id;

        const turnTimer =
          turnTimeoutMs !== null && turnTimeoutMs > 0
            ? setTimeout(
                () => abort(new Error(`Codex turn timed out after ${turnTimeoutMs}ms`)),
                turnTimeoutMs,
              )
            : null;
        let end: Awaited<typeof turnEnd>;
        try {
          end = await turnEnd;
        } finally {
          if (turnTimer) clearTimeout(turnTimer);
        }

        settled = true;
        if (end.status === 'completed') {
          emit({ kind: 'turn.completed', stopReason: 'end_turn', raw: end.raw });
          return { finalText, stopReason: 'end_turn' };
        }
        if (end.status === 'interrupted' || cancelled) {
          emit({ kind: 'turn.error', code: 'cancelled', message: 'Turn cancelled.' });
          return { finalText, stopReason: 'cancelled' };
        }
        const error: CodexTurnError = end.error ??
          lastErrorNotification ?? { message: `Codex turn ended with status "${end.status}".` };
        const code = classifyCodexError(error);
        const raw = error.message?.trim() || 'Codex turn failed.';
        emit({
          kind: 'turn.error',
          code,
          message: studentFacingErrorMessage(code, raw),
          notice: turnErrorNotice(code, 'ChatGPT', raw, codexResetTime(rateLimits)),
        });
        return { finalText, stopReason: code };
      } catch (err) {
        settled = true;
        if (cancelled) {
          emit({ kind: 'turn.error', code: 'cancelled', message: 'Turn cancelled.' });
          return { finalText, stopReason: 'cancelled' };
        }
        const raw =
          (err instanceof Error ? err.message : String(err)).trim() || 'Codex turn failed.';
        // Assigned from the notification handler, which control-flow narrowing cannot see.
        const lastError = lastErrorNotification as CodexTurnError | null;
        const code = classifyCodexError(lastError ?? raw);
        const message = lastError?.message?.trim() || raw;
        emit({
          kind: 'turn.error',
          code,
          message: studentFacingErrorMessage(code, message),
          notice: turnErrorNotice(code, 'ChatGPT', message, codexResetTime(rateLimits)),
        });
        return { finalText, stopReason: code };
      } finally {
        connection?.close(new Error('Codex turn finished'));
      }
    })();

    return Promise.resolve({
      turnId: request.turnId,
      done,
      cancel: () => {
        if (settled) return done.then(() => undefined);
        cancelled = true;
        const conn = connection;
        if (conn && codexThreadId && codexTurnId) {
          // Let Codex close the turn cleanly (so a later resume sees it), but never wait long.
          conn
            .call('turn/interrupt', { threadId: codexThreadId, turnId: codexTurnId }, cancelGraceMs)
            .catch(() => {});
          const timer = setTimeout(() => abort(new TurnAbort('cancelled')), cancelGraceMs);
          timer.unref();
          void done.finally(() => clearTimeout(timer));
        } else {
          abort(new TurnAbort('cancelled'));
        }
        return done.then(() => undefined);
      },
    });
  }
}
