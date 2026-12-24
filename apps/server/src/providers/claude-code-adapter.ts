import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  type ProviderCapabilities,
  type ProviderEvent,
  type ProviderHealth,
  type ProviderModelOption,
  type ProviderModelsResult,
  type ServerMessage,
  serverMessage,
  WEB_SEARCH_TOOL,
  webPagesOf,
} from '@fairuz/contracts';
import { resetTime, turnErrorNotice } from './turn-notice.ts';
import { z } from 'zod';
import { removeLeftoverSoon } from '../managed-files.ts';
import { accountOf } from './account.ts';
import { buildLoginPathEnv, execCli, resolveCliBinary, spawnCli } from './cli-env.ts';
import { killProcess, stopProcess } from './process-tree.ts';
import { ListedModels } from './listed-models.ts';
import { parseModelEfforts } from './model-efforts.ts';
import { type PlaceCounting, placesCountedBy } from './places-in-pictures.ts';
import { makePromptFolder } from './prompt-folder.ts';
import {
  type ModelList,
  type ProviderAdapter,
  type ProviderAttachment,
  type ProviderTurnCallbacks,
  type ProviderTurnHandle,
  type ProviderTurnRequest,
  TOOL_TIMEOUT_SECONDS,
  attachmentText,
} from './types.ts';

/**
 * Environment variable carrying the per-turn MCP Bearer token into the `claude` child. The inline
 * `--mcp-config` references it as `${FAIRUZ_MCP_BEARER_TOKEN}` (Claude Code expands env vars in MCP
 * configs), so the token never appears in argv, where any local user could read it via `ps`.
 */
export const CLAUDE_MCP_TOKEN_ENV = 'FAIRUZ_MCP_BEARER_TOKEN';

/** Claude Code's own web search: it returns titles, addresses and a summary, and opens no page. */
const CLAUDE_WEB_SEARCH_TOOL = 'WebSearch';

/**
 * Defence in depth on top of `--tools` (which already leaves out every built-in tool but the web
 * search, when that is allowed): deny the host-reaching built-ins by name too, in case a future CLI
 * changes what `--tools` means.
 */
export const CLAUDE_DISALLOWED_BUILTIN_TOOLS = [
  'Bash',
  'BashOutput',
  'KillShell',
  'PowerShell',
  'Read',
  'Write',
  'Edit',
  'MultiEdit',
  'NotebookEdit',
  'Glob',
  'Grep',
  'LS',
  'WebFetch',
  'WebSearch',
  'Task',
  'Agent',
  'Skill',
  'SlashCommand',
] as const;

/**
 * Model aliases `claude --model` accepts (as of 2.1.354, 2026-12-21). Only used when the CLI does
 * not answer with its own list, so they name no version, default or effort levels.
 */
const FALLBACK_MODELS: ProviderModelOption[] = [
  { id: 'opus', label: 'Opus', supportsVision: true },
  { id: 'sonnet', label: 'Sonnet', supportsVision: true },
  { id: 'haiku', label: 'Haiku', supportsVision: true },
  { id: 'fable', label: 'Fable', supportsVision: true },
];

/** `claude` with nothing but its control channel: no tools, MCP, user settings or saved session. */
const CLAUDE_LIST_MODELS_ARGS = [
  '-p',
  '--output-format',
  'stream-json',
  '--input-format',
  'stream-json',
  '--verbose',
  '--tools',
  '',
  '--strict-mcp-config',
  '--setting-sources',
  '',
  '--disable-slash-commands',
  '--no-chrome',
  '--no-session-persistence',
];

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ClaudeCodeAdapterOptions {
  binaryPath?: string;
  /** Args placed before Fairuz's own (tests point `binaryPath` at node and this at a fake script). */
  spawnArgsPrefix?: string[];
  /** Timeout for asking the CLI for its model list. */
  listModelsTimeoutMs?: number;
  /** A list came in with another default model than the one before. */
  onDefaultModelChanged?: () => void;
  /** Timeout for the passive `--version` / `auth status` probes. */
  probeTimeoutMs?: number;
  /** Optional wall-clock cap for a whole turn; `null` (default) means no cap. */
  turnTimeoutMs?: number | null;
  /** Grace between SIGTERM and SIGKILL when stopping the CLI. */
  killGraceMs?: number;
  /** How long the CLI may take to exit on its own after its `result` event (stdin is closed then). */
  exitGraceMs?: number;
  /**
   * Emit `tool.call` / `tool.result` for every tool in the CLI stream. Off by default: Fairuz's MCP
   * server already reports its own tool calls through the session hooks, so emitting them here too
   * would record every study step twice. Web searches never reach it, so they are always emitted.
   */
  emitToolEvents?: boolean;
}

export interface ClaudeTurnArgsInput {
  /** A file holding Fairuz's system prompt (multi-line text cannot go through a Windows `.cmd`). */
  systemPromptFile: string;
  model?: string;
  effort?: string;
  resumeSessionId: string | null;
  mcpServer?: { name: string; url: string; tools: readonly string[] };
  webSearch?: boolean;
  oneShot: boolean;
}

/**
 * The exact argv after the binary. Hard rules (docs/security.md): no built-in tools except the web
 * search when the learner allows it, no ambient MCP servers, no user settings/hooks/plugins/slash commands, `dontAsk` so only the
 * pre-approved Fairuz study tools run, and never `bypassPermissions` / skip-permissions flags.
 */
export function buildClaudeTurnArgs(input: ClaudeTurnArgsInput): string[] {
  const webSearch = input.webSearch === true && !input.oneShot;
  const allowedTools: string[] = webSearch ? [CLAUDE_WEB_SEARCH_TOOL] : [];
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--input-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    // Replace (not append) Claude Code's coding-agent prompt: the tutor has no coding tools, and
    // the default prompt costs tokens on every turn and pulls answers toward a coding persona.
    '--system-prompt-file',
    input.systemPromptFile,
    '--tools',
    webSearch ? CLAUDE_WEB_SEARCH_TOOL : '',
    '--disallowedTools',
    CLAUDE_DISALLOWED_BUILTIN_TOOLS.filter(
      (name) => !(webSearch && name === CLAUDE_WEB_SEARCH_TOOL),
    ).join(','),
    '--strict-mcp-config',
  ];
  const server = input.mcpServer;
  if (server) {
    args.push(
      '--mcp-config',
      JSON.stringify({
        mcpServers: {
          [server.name]: {
            type: 'http',
            url: server.url,
            // Without it the CLI gives up after 300 s, however alive the answer is kept.
            timeout: TOOL_TIMEOUT_SECONDS * 1000,
            headers: { Authorization: `Bearer \${${CLAUDE_MCP_TOKEN_ENV}}` },
          },
        },
      }),
    );
    allowedTools.push(...server.tools.map((tool) => `mcp__${server.name}__${tool}`));
  }
  if (allowedTools.length > 0) args.push('--allowedTools', allowedTools.join(','));
  args.push(
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
    // Empty list: ignore user/project/local settings, so their hooks, plugins, MCP servers and
    // CLAUDE.md files stay out of the tutor's session.
    '--setting-sources',
    '',
    '--disable-slash-commands',
    '--no-chrome',
  );
  // Always named: on its own, a resumed session stays on the model it last ran, and a new one
  // follows the learner's `ANTHROPIC_MODEL`, which the model list does not count as the default.
  args.push('--model', input.model?.trim() || 'default');
  if (input.effort) args.push('--effort', input.effort);
  if (input.oneShot) args.push('--no-session-persistence');
  if (input.resumeSessionId) args.push('--resume', input.resumeSessionId);
  return args;
}

/**
 * The `textGeneration` lane (manager.runTextGeneration) is one-shot and thread-less: it passes no
 * MCP grant, no session, and uses the turn id as its thread id. A `helper` is the same with an MCP
 * grant of its own.
 */
export function isClaudeOneShotRequest(request: ProviderTurnRequest): boolean {
  if (request.lane) return request.lane !== 'thread';
  return !request.mcpServer && request.sessionId === null && request.threadId === request.turnId;
}

const NOT_INSTALLED = 'Claude is not installed yet. Set it up from Settings.';

type TurnErrorCode = 'rate_limited' | 'quota_exceeded' | 'auth_error' | 'provider_error';

/**
 * Maps a Claude CLI failure to a turn.error code. `errorKind` is the assistant message's `error`
 * field (`rate_limit`, `billing_error`, `authentication_failed`, ...) when the CLI sent one.
 */
export function classifyClaudeError(text: string, errorKind?: string | null): TurnErrorCode {
  const kind = errorKind?.trim().toLowerCase() ?? '';
  const lower = text.toLowerCase();
  if (
    kind === 'billing_error' ||
    /usage limit|limit reached|hit your (?:usage )?limit|quota|credit balance|billing|out of (?:extra )?usage|spend(?:ing)? limit|weekly limit/.test(
      lower,
    )
  ) {
    return 'quota_exceeded';
  }
  if (
    kind === 'authentication_failed' ||
    /not (?:logged|signed) in|\/login|invalid api key|unauthori[sz]ed|\b401\b|authentication|oauth token|token (?:has )?expired|log ?in again|sign ?in again/.test(
      lower,
    )
  ) {
    return 'auth_error';
  }
  if (
    kind === 'rate_limit' ||
    /rate.?limit|\b429\b|overloaded|\b529\b|too many requests/.test(lower)
  ) {
    return 'rate_limited';
  }
  return 'provider_error';
}

function friendlyErrorMessage(code: TurnErrorCode, detail: string): string {
  const clipped = detail.trim().slice(0, 300);
  const lead =
    code === 'auth_error'
      ? 'Claude is not signed in. Sign in from Settings.'
      : code === 'quota_exceeded'
        ? 'Your Claude usage limit is reached. Try again after it resets, or switch provider.'
        : code === 'rate_limited'
          ? 'Claude is busy right now. Try again in a moment.'
          : null;
  if (!lead) return clipped || 'Claude stopped unexpectedly.';
  return clipped ? `${lead} (${clipped})` : lead;
}

// Permissive stream-json schemas: unknown fields pass through, malformed fields fall back to
// undefined, and unknown event types are ignored, so CLI updates cannot crash a turn.
const LineSchema = z
  .object({
    type: z.string(),
    subtype: z.string().optional().catch(undefined),
    session_id: z.string().optional().catch(undefined),
    parent_tool_use_id: z.string().nullable().optional().catch(undefined),
  })
  .passthrough();

const ContentBlockSchema = z
  .object({
    type: z.string(),
    text: z.string().optional().catch(undefined),
    id: z.string().optional().catch(undefined),
    name: z.string().optional().catch(undefined),
    input: z.unknown().optional(),
    tool_use_id: z.string().optional().catch(undefined),
    content: z.unknown().optional(),
    is_error: z.boolean().optional().catch(undefined),
  })
  .passthrough();

const MessageLineSchema = z
  .object({
    message: z
      .object({
        id: z.string().optional().catch(undefined),
        content: z
          .union([z.string(), z.array(z.unknown())])
          .optional()
          .catch(undefined),
      })
      .passthrough(),
    error: z.unknown().optional(),
    /** The tool's own result object, next to the text the model gets. */
    tool_use_result: z.unknown().optional(),
  })
  .passthrough();

/** `WebSearch`'s result: one entry per search it ran, among its written summaries. */
const WebSearchResultSchema = z
  .object({ results: z.array(z.unknown()).optional().catch(undefined) })
  .passthrough();

const StreamEventLineSchema = z
  .object({
    event: z
      .object({
        type: z.string(),
        message: z
          .object({ id: z.string().optional().catch(undefined) })
          .passthrough()
          .optional()
          .catch(undefined),
        content_block: z
          .object({
            type: z.string().optional().catch(undefined),
            name: z.string().optional().catch(undefined),
          })
          .passthrough()
          .optional()
          .catch(undefined),
        delta: z
          .object({
            type: z.string().optional().catch(undefined),
            text: z.string().optional().catch(undefined),
          })
          .passthrough()
          .optional()
          .catch(undefined),
      })
      .passthrough(),
  })
  .passthrough();

const ResultLineSchema = z
  .object({
    subtype: z.string().optional().catch(undefined),
    is_error: z.boolean().optional().catch(undefined),
    result: z.string().optional().catch(undefined),
    stop_reason: z.string().nullable().optional().catch(undefined),
    errors: z.array(z.unknown()).optional().catch(undefined),
    startup_failure_reason: z.string().nullable().optional().catch(undefined),
    api_error_status: z.unknown().optional(),
    permission_denials: z.array(z.unknown()).optional().catch(undefined),
  })
  .passthrough();

/** Comes with every change of a limit; `rejected` is one that is reached. */
const RateLimitLineSchema = z.object({
  rate_limit_info: z.object({
    status: z.string(),
    /** In seconds since 1970. */
    resetsAt: z.number().optional().catch(undefined),
  }),
});

const PermissionDenialSchema = z
  .object({
    tool_name: z.string().optional().catch(undefined),
    tool_use_id: z.string().optional().catch(undefined),
  })
  .passthrough();

const ControlRequestSchema = z
  .object({
    request_id: z.string(),
    request: z
      .object({
        subtype: z.string().optional().catch(undefined),
        tool_name: z.string().optional().catch(undefined),
      })
      .passthrough()
      .optional()
      .catch(undefined),
  })
  .passthrough();

const AuthStatusSchema = z
  .object({
    loggedIn: z.boolean().optional().catch(undefined),
    // Missing for a key or token of the environment, and at times null for a real plan.
    email: z.string().min(1).nullable().catch(null).default(null),
    subscriptionType: z.string().min(1).nullable().catch(null).default(null),
  })
  .passthrough();

const ControlResponseSchema = z
  .object({
    type: z.literal('control_response'),
    response: z
      .object({ request_id: z.string(), subtype: z.string(), response: z.unknown().optional() })
      .passthrough(),
  })
  .passthrough();

const ReportedModelSchema = z
  .object({
    value: z.string().min(1),
    resolvedModel: z.string().optional().catch(undefined),
    displayName: z.string().optional().catch(undefined),
    description: z.string().optional().catch(undefined),
    /** Older models the CLI keeps out of its short list. */
    overflow: z.boolean().optional().catch(undefined),
    supportsEffort: z.boolean().optional().catch(undefined),
    supportedEffortLevels: z.array(z.string()).optional().catch(undefined),
  })
  .passthrough();

const InitializeResponseSchema = z.object({ models: z.array(z.unknown()) }).passthrough();

const AppliedSettingsSchema = z
  .object({ applied: z.object({ effort: z.string().nullable() }).passthrough() })
  .passthrough();

type ContentBlock = z.infer<typeof ContentBlockSchema>;

function parseBlocks(content: unknown): ContentBlock[] {
  if (!Array.isArray(content)) return [];
  const blocks: ContentBlock[] = [];
  for (const item of content) {
    const parsed = ContentBlockSchema.safeParse(item);
    if (parsed.success) blocks.push(parsed.data);
  }
  return blocks;
}

function errorKindOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    for (const key of ['type', 'kind', 'code']) {
      if (typeof rec[key] === 'string') return rec[key];
    }
  }
  return null;
}

/**
 * Model options from the CLI's `initialize` reply. Its `default` entry is a pointer, not a model:
 * it becomes `defaultModelId`, naming the listed model it resolves to.
 */
function parseClaudeModels(initializeResponse: unknown): ModelList {
  const reported = InitializeResponseSchema.parse(initializeResponse).models.flatMap((entry) => {
    const parsed = ReportedModelSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
  const pointer = reported.find((model) => model.value === 'default');
  const listed = reported.filter((model) => model.value !== 'default');
  if (listed.length === 0) throw new Error('Claude listed no models');
  const defaultModel = pointer?.resolvedModel
    ? listed.find((model) => model.resolvedModel === pointer.resolvedModel)
    : undefined;
  return {
    models: listed.map((model) => ({
      id: model.value,
      label: model.displayName?.trim() || model.value,
      ...(model.description ? { description: model.description } : {}),
      supportsVision: true,
      ...(model.supportsEffort ? parseModelEfforts(model.supportedEffortLevels) : {}),
      ...(model.overflow ? { isLegacy: true } : {}),
    })),
    defaultModelId: defaultModel?.value ?? null,
    standsFor: Object.fromEntries(
      reported.flatMap(({ value, resolvedModel }) =>
        resolvedModel ? [[value, resolvedModel]] : [],
      ),
    ),
  };
}

/** Tool results arrive as MCP content blocks; text-only results are flattened to one string. */
function toolResultOutput(content: unknown): unknown {
  if (typeof content === 'string') return content;
  const blocks = parseBlocks(content);
  if (blocks.length > 0 && blocks.every((b) => b.type === 'text' && typeof b.text === 'string')) {
    return blocks.map((b) => b.text).join('');
  }
  return content;
}

/** The pages a `WebSearch` result lists. */
function webSearchPages(result: unknown) {
  const parsed = WebSearchResultSchema.safeParse(result);
  const entries = parsed.success ? (parsed.data.results ?? []) : [];
  return webPagesOf(
    entries.flatMap((entry) => {
      const content =
        entry && typeof entry === 'object' ? (entry as Record<string, unknown>).content : null;
      return Array.isArray(content) ? (content as unknown[]) : [];
    }),
  );
}

/** Builds the stream-json user message: image blocks, untrusted excerpts, restored history, prompt. */
export function buildClaudeUserMessage(
  request: ProviderTurnRequest,
  reseed: boolean,
): Record<string, unknown> {
  const attachments: ProviderAttachment[] = reseed
    ? (() => {
        const merged = new Map<string, ProviderAttachment>();
        for (const att of request.fallbackAttachments ?? []) merged.set(att.id, att);
        for (const att of request.attachments) merged.set(att.id, att);
        return Array.from(merged.values());
      })()
    : request.attachments;

  const content: Array<Record<string, unknown>> = [];
  for (const att of attachments) {
    const hasPicture = att.imagePath !== null && existsSync(att.imagePath);
    if (att.imagePath && hasPicture) {
      content.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: att.mimeType ?? 'image/png',
          data: readFileSync(att.imagePath).toString('base64'),
        },
      });
    }
    const words = attachmentText(att, hasPicture, request.places);
    if (words) {
      content.push({
        type: 'text',
        text: words,
      });
    }
  }
  if (reseed && request.history.length > 0) {
    const transcript = request.history
      .map((msg) => `${msg.role === 'user' ? 'Learner' : 'Tutor'}: ${msg.content}`)
      .join('\n\n');
    content.push({
      type: 'text',
      text: `[Previous thread conversation restored for continuity]\n${transcript}\n\n[Current learner message]`,
    });
  }
  content.push({ type: 'text', text: request.prompt });

  return {
    type: 'user',
    message: { role: 'user', content },
    parent_tool_use_id: null,
    session_id: '',
  };
}

type AttemptOutcome =
  | { kind: 'completed'; stopReason: string }
  | { kind: 'resume_failed'; message: string }
  | {
      kind: 'error';
      code: TurnErrorCode;
      message: string;
      notice?: ServerMessage;
      cliText?: string;
    }
  | { kind: 'cancelled' };

/** "Claude's response exceeded the 32000 output token maximum." (CLI 2.1.354, as of 2026-12-22). */
const LENGTH_LIMIT_RE = /exceeded the \d+ output token maximum/i;

/**
 * The reply to keep after a failed turn: drops the CLI's own failure text (a failed `result`
 * repeats the error it printed as an assistant message) while keeping real partial answer text.
 */
export function stripClaudeErrorText(finalText: string, cliText: string | undefined): string {
  const error = cliText?.trim();
  const text = finalText.trimEnd();
  if (!error || !text.endsWith(error)) return finalText;
  return text.slice(0, text.length - error.length).trimEnd();
}

interface ExecResult {
  error: (Error & { code?: unknown }) | null;
  stdout: string;
}

function execCapture(
  binary: string,
  args: string[],
  timeoutMs: number,
  cwd?: string,
): Promise<ExecResult> {
  return new Promise((resolveExec) => {
    execCli(
      binary,
      args,
      { env: buildLoginPathEnv(), timeout: timeoutMs, cwd },
      (error, stdout) => {
        resolveExec({ error, stdout });
      },
    );
  });
}

export class ClaudeCodeProviderAdapter implements ProviderAdapter {
  readonly id = 'claude_code' as const;
  readonly displayName = 'Claude';
  readonly capabilities: ProviderCapabilities = {
    streaming: true,
    imageInput: true,
    resume: true,
    mcp: true,
    modelSelection: true,
    webSearch: true,
    // Only pre-approved Fairuz study tools run; anything else is denied without a prompt.
    permissionModes: ['dontAsk'],
  };

  /** An alias, or none, is what the CLI last said it stands for. */
  countsPlaces(model?: string): PlaceCounting {
    const name = model?.trim() || 'default';
    return placesCountedBy(this.listed.last?.standsFor?.[name] ?? `claude ${name}`);
  }

  private readonly options: ClaudeCodeAdapterOptions;
  private readonly listed: ListedModels;

  constructor(options: ClaudeCodeAdapterOptions = {}) {
    this.options = options;
    this.listed = new ListedModels(options.onDefaultModelChanged);
  }

  /** The CLI's own model list, cached for a few minutes; plain aliases when it does not answer. */
  async listModels(options?: { forceRefresh?: boolean }): Promise<ProviderModelsResult> {
    if (options?.forceRefresh || !this.listed.fresh) {
      try {
        this.listed.keep(await this.fetchModels());
      } catch {
        // Too old a CLI, or it did not start: keep the last list, else the aliases.
      }
    }
    const { last } = this.listed;
    return {
      providerId: this.id,
      models: (last?.models ?? FALLBACK_MODELS).map((model) => ({ ...model })),
      defaultModelId: last?.defaultModelId ?? null,
      supportsCustomModel: true,
      ...(last ? {} : { isStandIn: true }),
    };
  }

  /**
   * Asks the CLI over its control channel. No message is sent, so nothing is generated or billed,
   * and the same flags as a turn keep the learner's hooks, plugins and MCP servers out of it.
   */
  private fetchModels(): Promise<ModelList> {
    const timeoutMs = this.options.listModelsTimeoutMs ?? 15_000;
    return new Promise((resolveList, rejectList) => {
      const child = spawnCli(
        resolveCliBinary('claude', this.options.binaryPath),
        [...(this.options.spawnArgsPrefix ?? []), ...CLAUDE_LIST_MODELS_ARGS],
        { cwd: homedir(), env: buildLoginPathEnv(), stdio: ['pipe', 'pipe', 'ignore'] },
      ) as ChildProcessWithoutNullStreams;
      const waiting = new Map<string, (response: unknown) => void>();
      const timer = setTimeout(() => {
        rejectList(new Error(`Claude did not list its models within ${timeoutMs}ms`));
        killProcess(child);
      }, timeoutMs);
      child.once('error', rejectList);
      child.once('close', () => {
        clearTimeout(timer);
        rejectList(new Error('Claude exited before listing its models'));
      });
      child.stdin.on('error', () => {
        // The CLI exited first; `close` reports it.
      });
      createInterface({ input: child.stdout }).on('line', (line) => {
        let raw: unknown;
        try {
          raw = JSON.parse(line);
        } catch {
          return;
        }
        const parsed = ControlResponseSchema.safeParse(raw);
        if (!parsed.success) return;
        const { request_id: id, subtype, response } = parsed.data.response;
        waiting.get(id)?.(subtype === 'success' ? response : null);
        waiting.delete(id);
      });

      /** Resolves with the reply, or null when the CLI refuses the request. */
      const ask = (request: Record<string, unknown>) =>
        new Promise<unknown>((resolveAsk) => {
          const id = randomUUID();
          waiting.set(id, resolveAsk);
          child.stdin.write(
            `${JSON.stringify({ type: 'control_request', request_id: id, request })}\n`,
          );
        });

      void (async () => {
        const reported = parseClaudeModels(await ask({ subtype: 'initialize' }));
        // The default level of each model, one at a time: the CLI holds one current model.
        for (const model of reported.models) {
          // A full model ID makes the CLI check it with the server first; an alias answers at once.
          if (!model.efforts || model.id.startsWith('claude-')) continue;
          await ask({ subtype: 'set_model', model: model.id });
          const settings = AppliedSettingsSchema.safeParse(await ask({ subtype: 'get_settings' }));
          if (!settings.success) continue;
          Object.assign(model, parseModelEfforts(model.efforts, settings.data.applied.effort));
        }
        resolveList(reported);
        child.stdin.end();
      })().catch((error: unknown) => {
        rejectList(error instanceof Error ? error : new Error(String(error)));
        killProcess(child);
      });
    });
  }

  /**
   * Strictly passive: `claude --version` and `claude auth status --json`. Never starts a session
   * or a login. Of the status it reads whether it is signed in, the address and the plan.
   */
  async probe(): Promise<ProviderHealth> {
    const binary = resolveCliBinary('claude', this.options.binaryPath);
    const prefix = this.options.spawnArgsPrefix ?? [];
    const timeoutMs = this.options.probeTimeoutMs ?? 10_000;

    const versionRun = await execCapture(binary, [...prefix, '--version'], timeoutMs);
    if (versionRun.error) {
      const missing =
        versionRun.error.code === 'ENOENT' || versionRun.error.message.includes('ENOENT');
      return {
        providerId: this.id,
        available: false,
        version: null,
        authStatus: missing ? 'missing_binary' : 'unknown',
        detail: missing
          ? serverMessage('provider_not_installed', { provider: 'Claude' }, NOT_INSTALLED)
          : serverMessage(
              'health_not_responding',
              { provider: 'Claude' },
              'Claude is installed but did not respond. Try again, or reinstall it from Settings.',
            ),
        warnings: [],
      };
    }
    const version =
      /\d+\.\d+\.\d+(?:[-+][\w.]+)?/.exec(versionRun.stdout)?.[0] ??
      (versionRun.stdout.trim() || 'installed');

    // `auth status` exits non-zero when signed out, so parse stdout whatever the exit code.
    const authRun = await execCapture(binary, [...prefix, 'auth', 'status', '--json'], timeoutMs);
    let status: z.infer<typeof AuthStatusSchema> | undefined;
    try {
      status = AuthStatusSchema.safeParse(JSON.parse(authRun.stdout)).data;
    } catch {
      status = undefined;
    }
    const loggedIn = status?.loggedIn;

    if (loggedIn === true) {
      return {
        providerId: this.id,
        available: true,
        version,
        authStatus: 'ready',
        detail: serverMessage('health_ready', {}, 'Signed in and ready.'),
        ...accountOf(status?.email, status?.subscriptionType),
        warnings: [],
      };
    }
    if (loggedIn === false) {
      return {
        providerId: this.id,
        available: true,
        version,
        authStatus: 'unauthenticated',
        detail: serverMessage(
          'health_not_signed_in',
          { provider: 'Claude' },
          'Not signed in. Sign in from Settings.',
        ),
        warnings: [],
      };
    }
    return {
      providerId: this.id,
      available: true,
      version,
      authStatus: 'unknown',
      detail: serverMessage(
        'health_sign_in_unknown',
        { provider: 'Claude' },
        'Could not check whether Claude is signed in. Updating Claude may help.',
      ),
      warnings: [],
    };
  }

  startTurn(
    request: ProviderTurnRequest,
    callbacks: ProviderTurnCallbacks,
  ): Promise<ProviderTurnHandle> {
    const binary = resolveCliBinary('claude', this.options.binaryPath);
    const prefix = this.options.spawnArgsPrefix ?? [];
    const killGraceMs = this.options.killGraceMs ?? 1500;
    const exitGraceMs = this.options.exitGraceMs ?? 3000;
    const turnTimeoutMs = this.options.turnTimeoutMs ?? null;
    const emitToolEvents = this.options.emitToolEvents ?? false;
    const webSearchCallIds = new Set<string>();
    const oneShot = isClaudeOneShotRequest(request);

    let activeSessionId = request.sessionId ?? request.turnId;
    let reportedSessionId: string | null = request.sessionId;
    let sequence = 0;
    let cancelled = false;
    let finalText = '';
    let lastTextMessageKey: string | null = null;
    let stopActiveAttempt: ((reason: 'cancel' | 'timeout') => void) | null = null;
    // Fairuz's system prompt goes in a private temp file, not argv: it is multi-line (cmd.exe
    // cannot carry that to a `.cmd` launcher) and can outgrow Windows' 32k command line.
    let promptDir: string | null = null;
    const promptFile = (): string => {
      if (!promptDir) {
        promptDir = makePromptFolder('claude');
        writeFileSync(join(promptDir, 'system-prompt.md'), request.systemPrompt, { mode: 0o600 });
      }
      return join(promptDir, 'system-prompt.md');
    };

    const emit = (event: ProviderEvent) => {
      callbacks.onEvent(event);
    };
    const base = () => ({
      sessionId: activeSessionId,
      turnId: request.turnId,
      sequence: sequence++,
      timestamp: new Date().toISOString(),
    });

    const emitText = (text: string, messageKey: string, raw?: unknown) => {
      if (!text) return;
      // Separate consecutive assistant messages (e.g. text before and after a tool call).
      const separator =
        finalText.length > 0 && lastTextMessageKey !== null && lastTextMessageKey !== messageKey
          ? '\n\n'
          : '';
      lastTextMessageKey = messageKey;
      const delta = `${separator}${text}`;
      finalText += delta;
      emit({ kind: 'text.delta', ...base(), delta, raw });
    };

    const runAttempt = (resumeSessionId: string | null, reseed: boolean) =>
      new Promise<AttemptOutcome>((resolveAttempt) => {
        if (cancelled) {
          resolveAttempt({ kind: 'cancelled' });
          return;
        }
        const args = [
          ...prefix,
          ...buildClaudeTurnArgs({
            systemPromptFile: promptFile(),
            model: request.model,
            effort: request.effort,
            resumeSessionId,
            mcpServer: request.mcpServer,
            webSearch: request.webSearch,
            oneShot,
          }),
        ];
        const env = buildLoginPathEnv();
        if (request.mcpServer) env[CLAUDE_MCP_TOKEN_ENV] = request.mcpServer.token;

        let child: ChildProcessWithoutNullStreams;
        try {
          child = spawnCli(binary, args, {
            cwd: request.workspaceDir,
            env,
            stdio: ['pipe', 'pipe', 'pipe'],
          }) as ChildProcessWithoutNullStreams;
        } catch (err) {
          resolveAttempt({
            kind: 'error',
            code: 'provider_error',
            message: err instanceof Error ? err.message : 'Could not start Claude.',
          });
          return;
        }

        let finished = false;
        let sawInit = false;
        let stopReason: 'cancel' | 'timeout' | null = null;
        let resultLine: z.infer<typeof ResultLineSchema> | null = null;
        let errorKindHint: string | null = null;
        let limitReached = false;
        let resetsAt: string | undefined;
        let spawnError: (Error & { code?: unknown }) | null = null;
        let stderrTail = '';
        let currentMessageId: string | null = null;
        const streamedMessageIds = new Set<string>();
        const timers: Array<ReturnType<typeof setTimeout>> = [];

        const finish = (outcome: AttemptOutcome) => {
          if (finished) return;
          finished = true;
          for (const timer of timers) clearTimeout(timer);
          stopActiveAttempt = null;
          resolveAttempt(outcome);
        };

        const terminate = () => {
          if (!child.stdin.destroyed) child.stdin.end();
          stopProcess(child, killGraceMs);
        };
        const outcomeFromState = (): AttemptOutcome => {
          if (stopReason === 'cancel' || cancelled) return { kind: 'cancelled' };
          if (stopReason === 'timeout') {
            return {
              kind: 'error',
              code: 'provider_error',
              message: `Claude did not finish within ${Math.round((turnTimeoutMs ?? 0) / 1000)} s.`,
              notice: serverMessage(
                'turn_timed_out',
                { provider: 'Claude' },
                'Claude took too long to reply.',
              ),
            };
          }
          if (resultLine) {
            const errors = (resultLine.errors ?? [])
              .map((e) => (typeof e === 'string' ? e : JSON.stringify(e)))
              .join('; ');
            const failed = resultLine.is_error === true || resultLine.subtype?.startsWith('error');
            if (!failed) {
              return { kind: 'completed', stopReason: resultLine.stop_reason ?? 'end_turn' };
            }
            const raw = errors || resultLine.result || stderrTail.trim();
            const detail = raw || `Claude stopped (${resultLine.subtype ?? 'error'}).`;
            if (
              resumeSessionId &&
              (resultLine.startup_failure_reason === 'resume_target_not_found' ||
                (!sawInit && /no conversation found/i.test(detail)))
            ) {
              return { kind: 'resume_failed', message: detail };
            }
            // `rate_limit` alone can also be a service that is busy.
            const kind =
              limitReached && (errorKindHint ?? 'rate_limit') === 'rate_limit'
                ? 'billing_error'
                : errorKindHint;
            const code = classifyClaudeError(detail, kind);
            return {
              kind: 'error',
              code,
              message: friendlyErrorMessage(code, detail),
              notice: turnErrorNotice(code, 'Claude', raw?.slice(0, 300), resetsAt),
              cliText: resultLine.result,
            };
          }
          if (spawnError) {
            const missing = spawnError.code === 'ENOENT' || spawnError.message.includes('ENOENT');
            return {
              kind: 'error',
              code: 'provider_error',
              message: missing ? NOT_INSTALLED : spawnError.message,
            };
          }
          const detail = stderrTail.trim() || 'Claude exited before finishing the reply.';
          if (resumeSessionId && !sawInit) return { kind: 'resume_failed', message: detail };
          const code = classifyClaudeError(detail, errorKindHint);
          return {
            kind: 'error',
            code,
            message: friendlyErrorMessage(code, detail),
            notice: turnErrorNotice(code, 'Claude', stderrTail.trim().slice(0, 300)),
          };
        };

        const scheduleSettle = (delayMs: number) => {
          const timer = setTimeout(() => finish(outcomeFromState()), delayMs);
          timers.push(timer);
        };

        stopActiveAttempt = (reason) => {
          if (stopReason === null) stopReason = reason;
          terminate();
          // Settle even if the process never reports `close` (e.g. pipes held open).
          scheduleSettle(killGraceMs + 1000);
        };

        const writeLine = (payload: Record<string, unknown>) => {
          if (child.stdin.destroyed || !child.stdin.writable) return;
          try {
            child.stdin.write(`${JSON.stringify(payload)}\n`, () => {
              // Swallow late EPIPE if the CLI exits concurrently.
            });
          } catch {
            // Stream closed between check and write.
          }
        };

        child.stdin.on('error', () => {
          // Prevent uncaught EPIPE crashes if claude exits before a write flushes.
        });
        child.stderr.on('data', (chunk: Buffer) => {
          stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
        });
        child.once('error', (err) => {
          spawnError = err;
          finish(outcomeFromState());
        });
        child.once('close', () => {
          finish(outcomeFromState());
        });

        const handleLine = (raw: unknown) => {
          const parsedLine = LineSchema.safeParse(raw);
          if (!parsedLine.success) return;
          const line = parsedLine.data;
          // Subagent traffic (none expected: Task is disabled) never reaches the learner.
          const topLevel = !line.parent_tool_use_id;

          if (line.type === 'system' && line.subtype === 'init') {
            sawInit = true;
            if (line.session_id) {
              activeSessionId = line.session_id;
              if (!oneShot && reportedSessionId !== line.session_id) {
                reportedSessionId = line.session_id;
                callbacks.onSessionId?.(line.session_id);
              }
            }
            return;
          }

          if (line.type === 'stream_event') {
            if (!topLevel) return;
            const parsed = StreamEventLineSchema.safeParse(raw);
            if (!parsed.success) return;
            const event = parsed.data.event;
            if (event.type === 'message_start') {
              currentMessageId = event.message?.id ?? null;
              return;
            }
            if (event.type === 'content_block_start') {
              const { type, name } = event.content_block ?? {};
              if (type === 'tool_use' && name) {
                emit({ kind: 'tool.writing', ...base(), toolName: name });
              }
              return;
            }
            if (
              event.type === 'content_block_delta' &&
              event.delta?.type === 'text_delta' &&
              event.delta.text
            ) {
              const key = currentMessageId ?? 'stream';
              streamedMessageIds.add(key);
              emitText(event.delta.text, key, raw);
            }
            return;
          }

          if (line.type === 'assistant') {
            const parsed = MessageLineSchema.safeParse(raw);
            if (!parsed.success) return;
            const kind = errorKindOf(parsed.data.error);
            if (kind) errorKindHint = kind;
            if (!topLevel) return;
            // An error line's text is the CLI's own message ("Not logged in · Please run
            // /login", a rate-limit notice): it becomes the turn.error, never the tutor's reply.
            if (parsed.data.error !== undefined && parsed.data.error !== null) return;
            const messageId = parsed.data.message.id ?? null;
            const blocks = parseBlocks(parsed.data.message.content);
            // Fallback when partial messages were not streamed for this message.
            if (!messageId || !streamedMessageIds.has(messageId)) {
              for (const block of blocks) {
                if (block.type === 'text' && block.text) {
                  emitText(block.text, messageId ?? `assistant_${sequence}`, raw);
                }
              }
            }
            for (const block of blocks) {
              if (block.type !== 'tool_use' || !block.id || !block.name) continue;
              const isWebSearch = block.name === CLAUDE_WEB_SEARCH_TOOL;
              if (!isWebSearch && !emitToolEvents) continue;
              if (isWebSearch) webSearchCallIds.add(block.id);
              emit({
                kind: 'tool.call',
                ...base(),
                callId: block.id,
                toolName: isWebSearch ? WEB_SEARCH_TOOL : block.name,
                input: block.input ?? {},
              });
            }
            return;
          }

          if (line.type === 'user') {
            if (!topLevel) return;
            const parsed = MessageLineSchema.safeParse(raw);
            if (!parsed.success) return;
            for (const block of parseBlocks(parsed.data.message.content)) {
              if (block.type !== 'tool_result' || !block.tool_use_id) continue;
              const isWebSearch = webSearchCallIds.has(block.tool_use_id);
              if (!isWebSearch && !emitToolEvents) continue;
              emit({
                kind: 'tool.result',
                ...base(),
                callId: block.tool_use_id,
                output: isWebSearch
                  ? { pages: webSearchPages(parsed.data.tool_use_result) }
                  : toolResultOutput(block.content),
                isError: block.is_error === true,
              });
            }
            return;
          }

          if (line.type === 'rate_limit_event') {
            const info = RateLimitLineSchema.safeParse(raw).data?.rate_limit_info;
            if (info?.status !== 'rejected') return;
            limitReached = true;
            resetsAt = resetTime(info.resetsAt && info.resetsAt * 1000);
            return;
          }

          if (line.type === 'control_request') {
            // `--permission-prompts none` should mean none arrive; deny any that still do.
            const parsed = ControlRequestSchema.safeParse(raw);
            if (!parsed.success) return;
            const { request_id: requestId, request: controlRequest } = parsed.data;
            if (controlRequest?.subtype === 'can_use_tool') {
              const toolName = controlRequest.tool_name ?? 'tool';
              const reason = `Blocked "${toolName}": Fairuz only lets Claude use its own study tools.`;
              writeLine({
                type: 'control_response',
                response: {
                  subtype: 'success',
                  request_id: requestId,
                  response: { behavior: 'deny', message: reason },
                },
              });
              emit({
                kind: 'permission.resolved',
                ...base(),
                requestId: `claude_perm_${request.turnId}_${requestId}`,
                decision: 'deny',
                source: 'policy',
                reason,
              });
            } else {
              writeLine({
                type: 'control_response',
                response: {
                  subtype: 'error',
                  request_id: requestId,
                  error: 'Unsupported by Fairuz',
                },
              });
            }
            return;
          }

          if (line.type === 'result') {
            const parsed = ResultLineSchema.safeParse(raw);
            resultLine = parsed.success ? parsed.data : { is_error: true };
            for (const denial of resultLine.permission_denials ?? []) {
              const d = PermissionDenialSchema.safeParse(denial);
              const toolName = (d.success && d.data.tool_name) || 'tool';
              const id = (d.success && d.data.tool_use_id) || String(sequence);
              emit({
                kind: 'permission.resolved',
                ...base(),
                requestId: `claude_denial_${request.turnId}_${id}`,
                decision: 'deny',
                source: 'policy',
                reason: `Blocked "${toolName}": Fairuz only lets Claude use its own study tools.`,
              });
            }
            // The CLI waits for more stdin after a result: close it so the process exits.
            if (!child.stdin.destroyed) child.stdin.end();
            const exitTimer = setTimeout(() => {
              terminate();
              scheduleSettle(killGraceMs + 1000);
            }, exitGraceMs);
            timers.push(exitTimer);
          }
        };

        const rl = createInterface({ input: child.stdout });
        rl.on('line', (text) => {
          const trimmed = text.trim();
          if (!trimmed || finished) return;
          let raw: unknown;
          try {
            raw = JSON.parse(trimmed);
          } catch {
            return;
          }
          handleLine(raw);
        });

        writeLine(buildClaudeUserMessage(request, reseed));
      });

    const done = (async () => {
      emit({ kind: 'turn.started', ...base() });
      let turnTimer: ReturnType<typeof setTimeout> | null = null;
      if (turnTimeoutMs !== null && turnTimeoutMs > 0) {
        turnTimer = setTimeout(() => stopActiveAttempt?.('timeout'), turnTimeoutMs);
      }
      try {
        const resumeId =
          request.sessionId && SESSION_ID_RE.test(request.sessionId) ? request.sessionId : null;
        let outcome = await runAttempt(resumeId, resumeId === null && request.history.length > 0);
        if (outcome.kind === 'resume_failed' && !cancelled) {
          // The stored session is gone (deleted, other machine, rewound): start fresh and re-seed
          // the prior conversation and captures so the follow-up keeps its context.
          activeSessionId = request.turnId;
          outcome = await runAttempt(null, request.history.length > 0);
        }
        if (cancelled && outcome.kind !== 'completed') outcome = { kind: 'cancelled' };

        if (outcome.kind === 'completed') {
          emit({ kind: 'turn.completed', ...base(), stopReason: outcome.stopReason });
          return { finalText, stopReason: outcome.stopReason };
        }
        if (outcome.kind === 'cancelled') {
          emit({ kind: 'turn.error', ...base(), code: 'cancelled', message: 'Turn cancelled.' });
          return { finalText, stopReason: 'cancelled' };
        }
        const kept =
          outcome.kind === 'error' ? stripClaudeErrorText(finalText, outcome.cliText) : finalText;
        // The CLI retries at the length limit, then fails; the text it wrote is still an answer.
        if (
          outcome.kind === 'error' &&
          kept.trim() &&
          LENGTH_LIMIT_RE.test(outcome.cliText ?? '')
        ) {
          emit({ kind: 'turn.completed', ...base(), stopReason: 'max_tokens' });
          return { finalText: kept, stopReason: 'max_tokens' };
        }
        const code = outcome.kind === 'resume_failed' ? 'provider_error' : outcome.code;
        emit({
          kind: 'turn.error',
          ...base(),
          code,
          message: outcome.message,
          ...(outcome.kind === 'error' && outcome.notice ? { notice: outcome.notice } : {}),
        });
        return { finalText: kept, stopReason: code };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Claude turn failed.';
        emit({ kind: 'turn.error', ...base(), code: 'provider_error', message });
        return { finalText, stopReason: 'provider_error' };
      } finally {
        if (turnTimer) clearTimeout(turnTimer);
        // Not waited for: the reply is saved only after this.
        if (promptDir) removeLeftoverSoon(promptDir);
      }
    })();

    return Promise.resolve({
      turnId: request.turnId,
      done,
      cancel: () => {
        cancelled = true;
        stopActiveAttempt?.('cancel');
        return Promise.resolve();
      },
    });
  }
}
