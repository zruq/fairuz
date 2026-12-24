import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import {
  ModelEffortSchema,
  type ProviderCapabilities,
  type ProviderEvent,
  type ProviderHealth,
  type ProviderModelOption,
  type ProviderModelsResult,
  type ServerMessage,
  serverMessage,
} from '@fairuz/contracts';
import { z } from 'zod';
import { removeLeftoverSoon } from '../managed-files.ts';
import { userError } from '../user-error.ts';
import {
  AcpConnection,
  AcpError,
  acpMcpServers,
  acpPrompt,
  acpReplyText,
  acpSessionId,
  acpStopReason,
} from './acp-connection.ts';
import { acpWebSearches } from './acp-web-search.ts';
import { buildLoginPathEnv, execCli, resolveCliBinary } from './cli-env.ts';
import { ListedModels } from './listed-models.ts';
import { type PlaceCounting, placesCountedBy } from './places-in-pictures.ts';
import { makePromptFolder } from './prompt-folder.ts';
import { resetTime } from './turn-notice.ts';
import {
  isTooOldOpenCode,
  OLDEST_OPENCODE,
  OPENCODE_AGENT,
  OPENCODE_ENV,
  openCodeConfig,
  openCodeVersionIn,
  OPENCODE_SEARCH,
} from './opencode-config.ts';
import type {
  ModelList,
  ProviderAdapter,
  ProviderTurnCallbacks,
  ProviderTurnHandle,
  ProviderTurnRequest,
} from './types.ts';

const NAME = 'OpenCode';
const CONNECT_COMMAND = 'opencode auth login';
const UPDATE_COMMAND = 'opencode upgrade';

/** The first start makes a database, which can take a while. */
const REQUEST_TIMEOUT_MS = 60_000;
/**
 * How long a look at the AIs waits for this one. With a model it takes about a second; without any,
 * OpenCode itself waits 5 s for one, and longer on a slow computer.
 */
const PROBE_WAIT_MS = 2000;
/** What a list came to counts for the look that it leads to. */
const CHECKED_MS = 5000;
/** A model server on this computer is asked for its models beside the start of a session. */
const LOCAL_MODELS_MS = 500;
const LOCAL_MODEL_WAIT_MS = 8000;
/** How long OpenCode may try again before the learner hears about it. By itself it takes 90 s to an hour. */
const RETRY_LIMIT_MS = 20_000;
/** Longer than a slow model thinks before a connection that broke is tried again. */
const SILENCE_MS = 60_000;
/** How long OpenCode gets to end a turn that was stopped. */
const CANCEL_TIMEOUT_MS = 1500;
/** How long a session that is not to be kept gets to be deleted. */
const DELETE_TIMEOUT_MS = 1500;
/** The first start of a program this large can take seconds. With the look at its models it stays below 8 s. */
const VERSION_TIMEOUT_MS = 5000;
const CLOSE_WAIT_MS = 500;
const SETTINGS_TIMEOUT_MS = 5000;

/** Works without a key, and answers in time or not at all (25 s). */
const SEARCH_WITHOUT_KEY = 'exa';
/** All that OpenCode can search with, as of 2.6.7. */
const SEARCH_SERVICES = new Set([
  'exa',
  'firecrawl',
  'parallel',
  'perplexity',
  'tavily',
  'tinyfish',
]);
/** Of `opencode debug config`, which has the keys taken out. */
const SettingsSchema = z.array(
  z.object({ info: z.object({ websearch: z.unknown() }).optional().catch(undefined) }),
);
/** Of `opencode auth list`, which has names only. */
const ConnectedSchema = z.array(z.object({ id: z.string() }));

const ConfigOptionsSchema = z.object({
  configOptions: z.array(
    z
      .object({
        id: z.string(),
        currentValue: z.string().optional().catch(undefined),
        options: z
          .array(z.object({ value: z.string().min(1), name: z.string().optional() }).passthrough())
          .catch([]),
      })
      .passthrough(),
  ),
});
type ConfigOptions = z.infer<typeof ConfigOptionsSchema>['configOptions'];

const SessionUpdateSchema = z.object({
  update: z
    .object({ sessionUpdate: z.string(), name: z.string().optional().catch(undefined) })
    .passthrough(),
});

const ToolUpdateSchema = z.object({
  toolCallId: z.string(),
  status: z.string().optional().catch(undefined),
  content: z
    .array(
      z
        .object({ content: z.object({ text: z.string() }) })
        .nullable()
        .catch(null),
    )
    .catch([]),
});

/**
 * What went wrong with a call, without what was sent: OpenCode repeats that at the end, all of it or
 * the beginning of what it could not read as JSON.
 */
const callError = (content: z.infer<typeof ToolUpdateSchema>['content']): string =>
  content
    .map((block) => block?.content.text ?? '')
    .join('\n')
    .split(/\s*(?:Arguments provided:|Input excerpt \()/)[0]!
    .trim();

/** What only comes from a model that answers. */
const ANSWERS = new Set([
  'agent_message_chunk',
  'agent_thought_chunk',
  'tool_call',
  'tool_call_update',
]);

/** How long the service asked to wait, from when it failed. */
const retryAfterMs = z.number().optional().catch(undefined);

const RetrySchema = z.object({
  nextRetryAt: z.string(),
  error: z
    .object({
      type: z.string().catch('provider.unknown'),
      message: z.string().catch(''),
      status: z.number().optional().catch(undefined),
      retryAfterMs,
    })
    .passthrough(),
});

const FailureSchema = z
  .object({
    errorName: z.string().optional(),
    modelId: z.string().optional(),
    status: z.number().optional().catch(undefined),
    retryAfterMs,
  })
  .passthrough()
  .catch({});

const optionsIn = (value: unknown): ConfigOptions | null =>
  ConfigOptionsSchema.safeParse(value).data?.configOptions ?? null;

const option = (options: ConfigOptions, id: string) => options.find((item) => item.id === id);

const hasNoModels = (err: unknown): boolean =>
  err instanceof AcpError && FailureSchema.parse(err.data).errorName === 'CatalogNotReady';

class NoModelError extends Error {}

const closingError = () => new Error('Fairuz is closing.');

/** What a service said when it failed, in the names OpenCode has for that. */
class ServiceError extends Error {
  readonly type: string;
  readonly status: number | undefined;
  readonly retryAfterMs: number | undefined;

  constructor(
    type: string,
    message: string,
    more: { status?: number; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = 'ServiceError';
    this.type = type;
    this.status = more.status;
    this.retryAfterMs = more.retryAfterMs;
  }
}

export interface OpenCodeAdapterOptions {
  binaryPath?: string;
  spawnArgsPrefix?: string[];
  requestTimeoutMs?: number;
  retryLimitMs?: number;
  probeWaitMs?: number;
  /** The folder to ask for the models in, which nothing is read from. */
  cwd?: string;
  /** A list came in with another default model than the one before. */
  onDefaultModelChanged?: () => void;
  /** It is known now whether it has a model, which a look at it did not wait for. */
  onChecked?: () => void;
}

/**
 * OpenCode, which reaches the services and local models the learner connected to it. A turn is a
 * process of its own that speaks ACP and has nothing but Fairuz's tools (`opencode-config.ts`).
 */
export class OpenCodeProviderAdapter implements ProviderAdapter {
  readonly id = 'opencode' as const;
  readonly displayName = NAME;
  readonly capabilities: ProviderCapabilities = {
    streaming: true,
    imageInput: true,
    resume: true,
    mcp: true,
    modelSelection: true,
    webSearch: true,
    permissionModes: ['default'],
  };

  private readonly options: OpenCodeAdapterOptions;
  private readonly listed: ListedModels;
  /** What a session without a choice had when they were listed. */
  private first: string | null = null;
  private listing: {
    hasModels: Promise<boolean | Error>;
    first: Promise<string | null>;
    list: Promise<ModelList>;
  } | null = null;
  /** Settles when Fairuz closes. */
  private readonly closing = Promise.withResolvers<void>();
  private isClosing = false;
  private searchService: Promise<string | null> | null = null;
  /** What the last look came to. Only a look can find that something is wrong, no other list can. */
  private checked: { at: number; hasModels: boolean | Error } | null = null;

  constructor(options: OpenCodeAdapterOptions = {}) {
    this.options = options;
    this.listed = new ListedModels(options.onDefaultModelChanged);
  }

  private binary(): string {
    return resolveCliBinary('opencode', this.options.binaryPath);
  }

  private connect(
    cwd: string,
    config: string,
    on: Pick<ConstructorParameters<typeof AcpConnection>[0], 'onNotification' | 'onRequest'>,
  ): AcpConnection {
    return new AcpConnection({
      name: 'opencode acp',
      binary: this.binary(),
      args: [...(this.options.spawnArgsPrefix ?? []), 'acp'],
      cwd,
      env: { ...OPENCODE_ENV, OPENCODE_CONFIG_CONTENT: config },
      requestTimeoutMs: this.options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS,
      ...on,
    });
  }

  /**
   * What to search the web with: null when the learner's settings name a service, else one they have
   * connected, else one that needs nothing. When none is named OpenCode asks, and the answer would
   * hold for the learner's own chats there too.
   */
  private async findSearchService(): Promise<string | null> {
    // One after the other: at its very first start, two of them at once can fail.
    const { data: sources } = SettingsSchema.safeParse(await this.settings(['debug', 'config']));
    if (sources?.some(({ info }) => info?.websearch !== undefined)) return null;
    const { data: services } = ConnectedSchema.safeParse(
      sources && (await this.settings(['auth', 'list', '--format', 'json'])),
    );
    if (!services) {
      // Not known, so theirs may be another one. It is asked again next time.
      this.searchService = null;
      return null;
    }
    return services.find(({ id }) => SEARCH_SERVICES.has(id))?.id ?? SEARCH_WITHOUT_KEY;
  }

  /** What a command says of the learner's settings, as JSON. Null when it does not. */
  private settings(args: string[]): Promise<unknown> {
    const cwd = this.options.cwd ?? homedir();
    mkdirSync(cwd, { recursive: true });
    const env = {
      ...buildLoginPathEnv(),
      ...OPENCODE_ENV,
      OPENCODE_CONFIG_CONTENT: openCodeConfig({ webSearch: { service: null } }),
    };
    return new Promise((resolve) => {
      execCli(
        this.binary(),
        // Without the last it would use, or leave behind, a server of the learner's own.
        [...(this.options.spawnArgsPrefix ?? []), ...args, '--standalone'],
        { env, cwd, timeout: SETTINGS_TIMEOUT_MS },
        (_err, stdout) => {
          try {
            resolve(JSON.parse(stdout));
          } catch {
            resolve(null);
          }
        },
      );
    });
  }

  /** A version, `missing`, or what went wrong. */
  private version(): Promise<{ version: string | null } | { missing: boolean; said: string }> {
    return new Promise((resolve) => {
      execCli(
        this.binary(),
        [...(this.options.spawnArgsPrefix ?? []), '--version'],
        { env: buildLoginPathEnv(), timeout: VERSION_TIMEOUT_MS },
        (err, stdout) => {
          if (!err) resolve({ version: openCodeVersionIn(stdout) });
          else {
            const missing = err.code === 'ENOENT' || err.message.includes('ENOENT');
            resolve({ missing, said: err.message });
          }
        },
      );
    });
  }

  /**
   * Whether it is there, new enough and has a model. Nobody has to be signed in for that: a model can
   * run on this computer. Asks no model anything, and starts nothing of the learner's own.
   */
  async probe({ recheck = false }: { recheck?: boolean } = {}): Promise<ProviderHealth> {
    if (recheck) this.searchService = null;
    const found = await this.version();
    const health = (
      rest: Pick<ProviderHealth, 'available' | 'authStatus' | 'detail'> & { command?: string },
    ): ProviderHealth => ({
      providerId: this.id,
      version: 'version' in found ? (found.version ?? 'installed') : null,
      warnings: [],
      ...rest,
    });
    if ('missing' in found) {
      return health({
        available: false,
        authStatus: found.missing ? 'missing_binary' : 'unknown',
        detail: found.missing
          ? serverMessage(
              'provider_not_installed',
              { provider: NAME },
              'OpenCode is not installed.',
            )
          : serverMessage(
              'health_not_responding',
              { provider: NAME },
              'OpenCode is installed but did not respond.',
              found.said,
            ),
      });
    }
    // Asking one from before 2 for its models would do something else, and it is not for Fairuz to
    // update it: 2 changes the database that both use.
    if (found.version && isTooOldOpenCode(found.version)) {
      return health({
        available: true,
        authStatus: 'outdated',
        detail: tooOld(found.version),
        command: UPDATE_COMMAND,
      });
    }
    const hasModels = await this.hasModels(recheck);
    if (hasModels === null) return health({ available: true, authStatus: 'checking' });
    if (hasModels instanceof Error) {
      return health({
        available: false,
        authStatus: 'unknown',
        detail: serverMessage(
          'health_check_failed',
          { provider: NAME },
          "Couldn't check OpenCode.",
          hasModels.message,
        ),
      });
    }
    if (hasModels) return health({ available: true, authStatus: 'ready' });
    return health({
      available: true,
      authStatus: 'unauthenticated',
      detail: serverMessage(
        'opencode_no_models',
        {},
        'OpenCode has no model yet. Connect a service to it, or start a local model.',
      ),
      command: CONNECT_COMMAND,
    });
  }

  /**
   * Whether it has a model. One that had any has them until the learner asks to look again. A look does
   * not wait long: it says what was known before, or null, and `onChecked` follows if that was wrong.
   */
  private async hasModels(recheck: boolean): Promise<boolean | Error | null> {
    const before = this.checked;
    const holds = before?.hasModels === true || Date.now() - (before?.at ?? 0) < CHECKED_MS;
    if (before && holds && !recheck) return before.hasModels;
    let told: boolean | Error | null | undefined;
    const asked = this.ask().hasModels.then((hasModels) => {
      if (hasModels instanceof Error) this.checked = { at: Date.now(), hasModels };
      if (told !== undefined && told !== hasModels) this.options.onChecked?.();
    });
    await Promise.race([
      asked,
      after(this.options.probeWaitMs ?? PROBE_WAIT_MS, null, { ref: false }),
    ]);
    const known = this.checked;
    // What went wrong before can have been put right since.
    const isOldError = known === before && known?.hasModels instanceof Error;
    told = isOldError ? null : (known?.hasModels ?? null);
    return told;
  }

  async listModels(options?: { forceRefresh?: boolean }): Promise<ProviderModelsResult> {
    const result = ({ models, defaultModelId }: ModelList): ProviderModelsResult => ({
      providerId: this.id,
      models,
      defaultModelId,
      supportsCustomModel: false,
    });
    const { fresh } = this.listed;
    // One that is on its way was asked for because something may have changed.
    if (fresh && !options?.forceRefresh && !this.listing) return result(fresh);
    const found = await this.version();
    if ('version' in found && found.version && isTooOldOpenCode(found.version)) {
      throw userError(
        'opencode_outdated',
        { found: found.version, oldest: OLDEST_OPENCODE },
        tooOld(found.version).message,
      );
    }
    try {
      return result(await this.ask().list);
    } catch (err) {
      if (this.listed.last) return result(this.listed.last);
      throw userError(
        'models_unavailable',
        { provider: NAME },
        'Failed to list the models of OpenCode.',
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  /**
   * OpenCode has no default that stays. Unless the learner set one there, it takes the model of
   * whichever session was last, those of other chats included.
   */
  async firstModel(): Promise<string | null> {
    // Known long before the end of the list.
    return this.listed.last?.models.length ? this.first : this.ask().first;
  }

  /**
   * A list that was cut off would leave its session behind, and what OpenCode begins with, for the
   * learner too, would be the model that was tried last in it.
   */
  async close(): Promise<void> {
    this.isClosing = true;
    this.closing.resolve();
    await this.listing?.list.catch(() => undefined);
  }

  /** It does not say which models see pictures. One that does not is told so instead of each. */
  countsPlaces(model?: string): PlaceCounting {
    return placesCountedBy(model);
  }

  /** `openrouter` of `openrouter/anthropic/claude-opus-5.6`. */
  serviceOf(model: string): string {
    return model.split('/')[0]!;
  }

  /**
   * Asked by a health check and the window at the same time, it is asked once. Only `list` can fail:
   * `hasModels` has the error instead, since not everybody who asks for the one waits for the other.
   */
  private ask() {
    if (this.listing) return this.listing;
    if (this.isClosing) throw closingError();
    const { promise: hasModels, resolve } = Promise.withResolvers<boolean | Error>();
    const tell = (value: boolean | Error) => {
      if (!(value instanceof Error)) this.checked = { at: Date.now(), hasModels: value };
      resolve(value);
    };
    const first = Promise.withResolvers<string | null>();
    const list = this.askForModels(tell, (model) => {
      this.first = model;
      first.resolve(model);
    }).finally(() => {
      this.listing = null;
      first.resolve(null);
    });
    list.then(
      ({ models }) => tell(models.length > 0),
      (err: unknown) => tell(err instanceof Error ? err : new Error(String(err))),
    );
    this.listing = { hasModels, first: first.promise, list };
    return this.listing;
  }

  /**
   * A session lists the models, and the levels of the one it has chosen, so each is chosen once: about
   * 4 ms each, and nothing is sent anywhere. The session is deleted again. Whether there are any is
   * known long before the end.
   */
  private async askForModels(
    tell: (hasModels: boolean) => void,
    tellFirst: (model: string | null) => void,
  ): Promise<ModelList> {
    const cwd = this.options.cwd ?? homedir();
    mkdirSync(cwd, { recursive: true });
    let latest: ConfigOptions | null = null;
    const cli = this.connect(cwd, openCodeConfig({}), {
      onNotification: (_method, params) => {
        const { data } = SessionUpdateSchema.safeParse(params);
        if (data?.update.sessionUpdate === 'config_option_update') {
          latest = optionsIn(data.update) ?? latest;
        }
      },
      onRequest: (_method, id) => cli.refuse(id),
    });
    let sessionId: string | null = null;
    // A session can be there a moment before it is told of. Without any model, it takes seconds.
    const closed = async (): Promise<never> => {
      await this.closing.promise;
      await after(CLOSE_WAIT_MS);
      throw closingError();
    };
    const unlessClosing = <T>(step: Promise<T>): Promise<T> => Promise.race([step, closed()]);
    try {
      await unlessClosing(cli.initialize());
      let created: unknown;
      try {
        created = await unlessClosing(cli.request('session/new', { cwd, mcpServers: [] }));
      } catch (err) {
        if (!hasNoModels(err)) throw err;
        tellFirst(null);
        return this.listed.keep({ models: [], defaultModelId: null });
      }
      if (option(optionsIn(created) ?? [], 'model')?.options.length) tell(true);
      sessionId = acpSessionId(created);
      await Promise.race([after(LOCAL_MODELS_MS), this.closing.promise]);
      const options = latest ?? optionsIn(created) ?? [];
      const model = option(options, 'model');
      tellFirst(model?.currentValue ?? null);
      const models: ProviderModelOption[] = [];
      for (const { value, name } of model?.options ?? []) {
        if (this.isClosing) break;
        const chosen = await cli
          .request('session/set_config_option', { sessionId, configId: 'model', value })
          .catch((err: unknown) => {
            // One that is gone by now. Anything else is not about this model.
            if (err instanceof AcpError) return null;
            throw err;
          });
        if (!chosen) continue;
        const efforts = (option(optionsIn(chosen) ?? [], 'effort')?.options ?? [])
          .map(({ value: effort }) => effort)
          .filter((effort) => effort !== 'default' && ModelEffortSchema.safeParse(effort).success);
        models.push({ id: value, ...nameOf(value, name), ...(efforts.length ? { efforts } : {}) });
      }
      if (this.isClosing) throw closingError();
      return this.listed.keep({ models: withServices(models), defaultModelId: null });
    } finally {
      if (sessionId) {
        await cli
          .request('session/delete', { sessionId }, DELETE_TIMEOUT_MS)
          .catch(() => undefined);
      }
      cli.stop();
    }
  }

  startTurn(
    request: ProviderTurnRequest,
    callbacks: ProviderTurnCallbacks,
  ): Promise<ProviderTurnHandle> {
    const isKept = request.lane === undefined || request.lane === 'thread';
    let connection: AcpConnection | null = null;
    let sessionId: string | null = null;
    let isCancelled = false;
    let hasPrompted = false;
    let sequence = 0;
    let finalText = '';
    const base = () => ({
      sessionId: sessionId ?? request.sessionId ?? `opencode_pending_${request.turnId}`,
      turnId: request.turnId,
      sequence: sequence++,
      timestamp: new Date().toISOString(),
    });
    const emit = (event: ProviderEvent) => callbacks.onEvent(event);

    const retryLimitMs = this.options.retryLimitMs ?? RETRY_LIMIT_MS;
    const { promise: gaveUp, reject: giveUp } = Promise.withResolvers<never>();
    gaveUp.catch(() => undefined);
    let failingSince: number | null = null;
    /** When the model last said something, or was asked. */
    let heardAt = 0;
    const onRetry = (value: unknown) => {
      // Null at the start of each new try, which says nothing about how that goes.
      const retry = RetrySchema.safeParse(value).data;
      if (!retry) return;
      const { type, message, status, retryAfterMs } = retry.error;
      // A service that does not even refuse is only given up after minutes, which count as well.
      failingSince ??= isAway(type) && Date.now() - heardAt > SILENCE_MS ? heardAt : Date.now();
      if (Date.parse(retry.nextRetryAt) - failingSince <= retryLimitMs) return;
      const said = status ? `${message} (status ${status})` : message;
      giveUp(new ServiceError(type, said, { status, retryAfterMs }));
    };

    /** The folder of the system prompt, which has notes of the learner's in it. */
    let promptDir: string | null = null;

    let forgetting: Promise<unknown> | undefined;
    /** Out of the learner's own list of chats, where nothing reads it again. */
    const forget = async () => {
      const isEmpty = !hasPrompted && sessionId !== request.sessionId;
      if ((isKept && !isEmpty) || !sessionId) return;
      forgetting ??= connection
        ?.request('session/delete', { sessionId }, DELETE_TIMEOUT_MS)
        .catch(() => undefined);
      await forgetting;
    };

    const run = async () => {
      try {
        emit({ kind: 'turn.started', ...base() });
        promptDir = makePromptFolder('opencode');
        const systemPromptFile = join(promptDir, 'system-prompt.md');
        writeFileSync(systemPromptFile, request.systemPrompt, { mode: 0o600 });
        const model = request.model?.trim();
        const webSearch = request.webSearch
          ? { service: await (this.searchService ??= this.findSearchService()) }
          : undefined;
        const config = openCodeConfig({
          systemPromptFile,
          mcpServer: request.mcpServer,
          webSearch,
        });
        const onSearch = acpWebSearches(OPENCODE_SEARCH, (search) =>
          emit({ ...search, ...base() }),
        );

        const toolPrefix = request.mcpServer ? `${request.mcpServer.name}_` : null;
        /** Our tools, by the id of the call. */
        const called = new Map<string, string>();
        const cli = this.connect(request.workspaceDir, config, {
          onNotification: (method, params) => {
            if (method !== 'session/update' || !hasPrompted) return;
            const update = SessionUpdateSchema.safeParse(params).data?.update;
            // It got through.
            if (update && ANSWERS.has(update.sessionUpdate)) {
              failingSince = null;
              heardAt = Date.now();
            }
            const delta = acpReplyText(params);
            if (delta) {
              finalText += delta;
              emit({ kind: 'text.delta', ...base(), delta });
              return;
            }
            onSearch(params);
            // The call itself is told by the server that runs it.
            if (update?.sessionUpdate === 'tool_call' && toolPrefix) {
              if (!update.name?.startsWith(toolPrefix)) return;
              const toolName = update.name.slice(toolPrefix.length);
              if (!toolName) return;
              emit({ kind: 'tool.writing', ...base(), toolName });
              const callId = ToolUpdateSchema.safeParse(update).data?.toolCallId;
              if (!callId) return;
              called.set(callId, toolName);
              callbacks.onToldCall?.({ callId });
            } else if (update?.sessionUpdate === 'tool_call_update') {
              const { data } = ToolUpdateSchema.safeParse(update);
              const toolName = data?.status === 'failed' && called.get(data.toolCallId);
              if (!data || !toolName) return;
              const { toolCallId: callId } = data;
              callbacks.onToldCall?.({
                callId,
                failed: { toolName, error: callError(data.content) },
              });
            } else if (update?.sessionUpdate === 'session_info_update') {
              const meta = update._meta;
              if (typeof meta === 'object' && meta !== null && 'opencode/retry' in meta) {
                onRetry(meta['opencode/retry']);
              }
            }
          },
          onRequest: (method, id) => {
            if (method !== 'session/request_permission') return cli.refuse(id);
            // All it may do needs no asking, so whatever this is, the answer is no.
            cli.respond(id, { outcome: { outcome: 'cancelled' } });
            emit({
              kind: 'permission.resolved',
              ...base(),
              requestId: `opencode_perm_${request.turnId}_${String(id)}`,
              decision: 'deny',
              source: 'policy',
              reason: 'Denied: OpenCode may use only the study tools and its web search.',
            });
          },
        });
        connection = cli;
        await cli.initialize();
        if (isCancelled) throw new Error('Stopped');

        const where = { cwd: request.workspaceDir, mcpServers: acpMcpServers(request) };
        let isResumed = false;
        let opened: unknown;
        if (request.sessionId) {
          try {
            opened = await cli.request('session/resume', {
              sessionId: request.sessionId,
              ...where,
            });
            isResumed = true;
          } catch (err) {
            // Deleted in OpenCode, most likely.
            if (!(err instanceof AcpError) || hasNoModels(err)) throw err;
          }
        }
        if (!isResumed) opened = await cli.request('session/new', where);
        const active = isResumed ? request.sessionId : acpSessionId(opened);
        if (!active) throw new Error('OpenCode gave no session.');
        sessionId = active;
        if (isCancelled) throw new Error('Stopped');

        let options = optionsIn(opened) ?? [];
        const choose = async (configId: string, value: string) => {
          const answer = await cli.request('session/set_config_option', {
            sessionId: active,
            configId,
            value,
          });
          options = optionsIn(answer) ?? options;
        };
        const current = (id: string) => option(options, id)?.currentValue;

        // Another agent has other tools and another prompt, so a turn never runs with one.
        if (current('mode') !== OPENCODE_AGENT) await choose('mode', OPENCODE_AGENT);
        if (current('mode') !== OPENCODE_AGENT) {
          throw new Error('OpenCode did not take the settings Fairuz needs.');
        }

        // Always, whatever the session says it has: without a choice of its own it names the model of
        // whichever session was last, and may run another.
        if (!model) throw new NoModelError('No model was chosen for this turn.');
        await untilFound(
          () => choose('model', model),
          () => isCancelled,
        );
        const levels = option(options, 'effort');
        const effort = request.effort ?? 'default';
        if (levels && effort !== levels.currentValue) {
          if (levels.options.some(({ value }) => value === effort)) await choose('effort', effort);
        }

        if (isCancelled) throw new Error('Stopped');
        if (isKept) callbacks.onSessionId?.(active);
        hasPrompted = true;
        heardAt = Date.now();
        const answer = await Promise.race([
          cli.request(
            'session/prompt',
            { sessionId: active, prompt: withoutCommand(acpPrompt(request, isResumed)) },
            null,
          ),
          gaveUp,
        ]);
        const stopReason = acpStopReason(answer);
        if (isCancelled || stopReason === 'cancelled') throw new Error('Stopped');
        if (stopReason === 'refusal') {
          throw new ServiceError('provider.content-filter', 'The service declined the message.');
        }
        emit({ kind: 'turn.completed', ...base(), stopReason });
        return { finalText, stopReason };
      } catch (err) {
        const failure = describeFailure(err, isCancelled, request.model?.trim());
        emit({ kind: 'turn.error', ...base(), ...failure });
        return { finalText, stopReason: failure.code };
      } finally {
        await forget();
        connection?.stop();
        // Not waited for: the reply is saved only after this.
        if (promptDir) removeLeftoverSoon(promptDir);
      }
    };

    const done = run();
    return Promise.resolve({
      turnId: request.turnId,
      done,
      cancel: async () => {
        if (isCancelled) return;
        isCancelled = true;
        if (hasPrompted && sessionId) connection?.notify('session/cancel', { sessionId });
        // So that the session has the end of this turn in it and is one to go on with, or is deleted.
        await Promise.race([done, after(CANCEL_TIMEOUT_MS)]);
        connection?.stop();
      },
    });
  }
}

const tooOld = (version: string): ServerMessage =>
  serverMessage(
    'opencode_outdated',
    { found: version, oldest: OLDEST_OPENCODE },
    `OpenCode ${version} is too old. Fairuz needs ${OLDEST_OPENCODE} or later.`,
  );

/** `OpenRouter / Claude Opus 5.6` in its two parts. OpenCode 2.2 wrote `openrouter/Claude Opus 5.6`. */
function nameOf(id: string, name = id): Pick<ProviderModelOption, 'label' | 'service'> {
  const providerId = id.slice(0, id.indexOf('/'));
  for (const separator of [' / ', '/']) {
    const at = name.indexOf(separator);
    const service = name.slice(0, Math.max(at, 0)).trim();
    const label = name.slice(at + separator.length).trim();
    if (service && label && (separator === ' / ' || service === providerId)) {
      return { label, service };
    }
  }
  return { label: name };
}

/** Which service a model is of is said only where there is more than one. */
function withServices(models: ProviderModelOption[]): ProviderModelOption[] {
  if (new Set(models.map(({ service }) => service)).size > 1) return models;
  return models.map((model) => ({ ...model, service: undefined }));
}

/** A model of a server on this computer is known only a moment after the start. */
async function untilFound(choose: () => Promise<void>, isOver: () => boolean): Promise<void> {
  const until = Date.now() + LOCAL_MODEL_WAIT_MS;
  for (;;) {
    try {
      return await choose();
    } catch (err) {
      const isMissing = err instanceof AcpError && FailureSchema.parse(err.data).modelId;
      if (!isMissing || isOver() || Date.now() >= until) throw err;
      await after(250);
    }
  }
}

/** A message that begins with a slash is a command to OpenCode (`/compact`), so it begins with this. */
function withoutCommand(blocks: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const first = blocks.find(({ type }) => type === 'text')?.text;
  if (typeof first !== 'string' || !first.trimStart().startsWith('/')) return blocks;
  return [{ type: 'text', text: '[Learner message]' }, ...blocks];
}

const SERVICE_PROBLEMS = {
  opencode_sign_in_refused:
    'The service of this model did not accept your sign-in or key. Connect it again in OpenCode.',
  opencode_rate_limited: 'The service of this model is busy right now. Try again in a moment.',
  opencode_quota_exceeded:
    'Your limit or credit at the service of this model is used up. Choose another one, or try again later.',
  opencode_unreachable:
    'This model cannot be reached. Check that you are online or, for a local model, that its app is running.',
  opencode_no_tools:
    'This model cannot use tools, which the tutor needs to read your files. Choose another model.',
  opencode_context_full:
    'This is more than the model can take in at once. Give a local model a longer context, or choose another model.',
} as const;
/** As Ollama, OpenRouter, vLLM and others word it. Not one tool that is refused. */
const NO_TOOLS =
  /\btool[- ]choice\b[^.]*\brequires\b|\b(?:not|n['’]t) support(?:ed)?\b[^.]*\btools?\b|\btools?\b[^.]*\bnot (?:be )?supported\b|\bno endpoints\b[^.]*\btool use\b/iu;

/** What gateways answer while the service behind them cannot. */
const OVERLOADED = new Set([502, 503, 504, 529]);

const isAway = (type: string) => type === 'provider.transport' || type === 'provider.timeout';

type ServiceProblem = keyof typeof SERVICE_PROBLEMS;

type Failure = Pick<Extract<ProviderEvent, { kind: 'turn.error' }>, 'code' | 'message' | 'notice'>;

/** OpenCode names what went wrong at the service. Only of a request that was refused, it says no more. */
function describeFailure(err: unknown, isCancelled: boolean, model = ''): Failure {
  const said = (err instanceof Error ? err.message : String(err)).replace(/^Internal error: /u, '');
  if (isCancelled) return { code: 'cancelled', message: said };
  if (hasNoModels(err)) {
    return {
      code: 'auth_error',
      message: said,
      notice: serverMessage(
        'opencode_no_models',
        {},
        'OpenCode has no model yet. Connect a service to it, or start a local model.',
      ),
    };
  }
  if (err instanceof NoModelError) {
    return {
      code: 'provider_error',
      message: said,
      notice: serverMessage(
        'opencode_choose_model',
        {},
        'Fairuz could not find out which model OpenCode begins with. Choose one, then try again.',
      ),
    };
  }
  const data = err instanceof AcpError ? FailureSchema.parse(err.data) : {};
  // The same type is used for a service that is not set up completely, and then says what is missing.
  const missing = data.modelId ?? (said.startsWith('Model unavailable:') ? model : '');
  if (missing) {
    return {
      code: 'provider_error',
      message: said,
      notice: serverMessage(
        'opencode_model_missing',
        { model: missing },
        `OpenCode does not have ${missing} right now. Choose another model.`,
      ),
    };
  }
  const isRefused = err instanceof AcpError && err.code === -32000;
  const type = isRefused
    ? 'provider.auth'
    : err instanceof ServiceError
      ? err.type
      : (data.errorName ?? '');
  // The name goes along for the log, which has none of the sentence.
  const message = type.startsWith('provider.') ? `${said} (${type})` : said;
  const wait = err instanceof ServiceError ? err.retryAfterMs : data.retryAfterMs;
  const failed = (code: Failure['code'], kind: ServiceProblem): Failure => {
    const isLimit = kind === 'opencode_quota_exceeded' || kind === 'opencode_rate_limited';
    const params = isLimit ? { resetsAt: resetTime(wait && Date.now() + wait) } : {};
    return { code, message, notice: serverMessage(kind, params, SERVICE_PROBLEMS[kind], message) };
  };
  const isInvalid = type === 'provider.invalid-request';
  if (type === 'provider.auth') return failed('auth_error', 'opencode_sign_in_refused');
  if (type === 'provider.rate-limit') return failed('rate_limited', 'opencode_rate_limited');
  // Not any problem of its own: a local model that needs more memory than there is never gets better.
  const status = err instanceof ServiceError ? err.status : data.status;
  if (type === 'provider.internal' && OVERLOADED.has(status ?? 0)) {
    return failed('provider_error', 'opencode_rate_limited');
  }
  // `go-…`: a plan at OpenCode that is not running.
  if (type === 'provider.quota' || type.endsWith('-limit') || type.startsWith('provider.go-')) {
    return failed('quota_exceeded', 'opencode_quota_exceeded');
  }
  if (isAway(type)) {
    return failed('provider_error', 'opencode_unreachable');
  }
  if (isInvalid && NO_TOOLS.test(said)) return failed('provider_error', 'opencode_no_tools');
  // OpenCode sums a chat up to make room, and could not.
  const isFull = isInvalid && /\bcontext\b|\btoo (?:long|large)\b/iu.test(said);
  if (isFull || /^Compaction\b/u.test(said)) {
    return failed('provider_error', 'opencode_context_full');
  }
  if (type === 'provider.content-filter') {
    return {
      code: 'provider_error',
      message,
      notice: serverMessage(
        'turn_declined',
        { provider: NAME },
        `${NAME} declined to answer this message.`,
      ),
    };
  }
  return { code: 'provider_error', message };
}
