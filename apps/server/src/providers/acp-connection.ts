import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { APP_VERSION } from '../version.ts';
import { buildLoginPathEnv, spawnCli } from './cli-env.ts';
import { stopProcess } from './process-tree.ts';
import { attachmentText, type ProviderTurnRequest } from './types.ts';

/** Permissive, so that a newer CLI never crashes Fairuz. */
const JsonRpcMessageSchema = z
  .object({
    jsonrpc: z.string().optional(),
    id: z.union([z.number(), z.string()]).optional(),
    method: z.string().optional(),
    params: z.unknown().optional(),
    result: z.unknown().optional(),
    error: z
      .object({
        code: z.number().optional(),
        message: z.string().optional(),
        data: z.unknown().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

/** Grace between SIGTERM and SIGKILL when stopping the CLI. */
const KILL_GRACE_MS = 1500;

/** What the CLI answered instead of a result. */
export class AcpError extends Error {
  readonly code: number | undefined;
  readonly data: unknown;

  constructor(error: { code?: number; message?: string; data?: unknown }) {
    super(error.message ?? `ACP error ${String(error.code)}`);
    this.name = 'AcpError';
    this.code = error.code;
    this.data = error.data;
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * One CLI that speaks the Agent Client Protocol (JSON-RPC 2.0, a message a line) on its standard
 * streams, for as long as a turn or a question takes. What the CLIs do differently is in their
 * adapters.
 */
export class AcpConnection {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly requestTimeoutMs: number;
  private readonly pending = new Map<number, PendingRequest>();
  private nextId = 1;
  private stderrTail = '';
  /** Why nothing is answered any more. */
  private ended: Error | null = null;

  /** Throws when the CLI cannot be started at all. */
  constructor(options: {
    /** How it is called in an error, such as `agy acp`. */
    name: string;
    binary: string;
    args: readonly string[];
    cwd: string;
    /** On top of the environment every CLI gets. */
    env?: Record<string, string>;
    /** For what is answered at once. A prompt has a limit of its own. */
    requestTimeoutMs: number;
    onNotification?: (method: string, params: unknown) => void;
    /** Something the CLI wants to know. Answered with `respond`. */
    onRequest?: (method: string, id: number | string, params: unknown) => void;
  }) {
    this.requestTimeoutMs = options.requestTimeoutMs;
    this.child = spawnCli(options.binary, options.args, {
      cwd: options.cwd,
      env: { ...buildLoginPathEnv(), ...options.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    }) as ChildProcessWithoutNullStreams;

    this.child.stdin.on('error', () => {
      // The CLI can be gone before a write reaches it.
    });
    this.child.stderr.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-1000);
    });
    this.child.once('error', (err) => this.end(err));
    this.child.once('exit', (code) => {
      const said = this.stderrTail.trim();
      this.end(
        new Error(
          `${options.name} exited unexpectedly with code ${String(code)}${said ? `: ${said}` : ''}`,
        ),
      );
    });

    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const message = parseMessage(line);
      if (!message) return;
      const { id, method, params } = message;
      if (method === undefined) {
        if (id !== undefined) this.settle(Number(id), message);
      } else if (id === undefined) options.onNotification?.(method, params);
      else options.onRequest?.(method, id, params);
    });
  }

  /** `timeoutMs` of null waits for as long as it takes. */
  request(
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number | null = this.requestTimeoutMs,
  ): Promise<unknown> {
    if (this.ended) return Promise.reject(this.ended);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer =
        timeoutMs !== null && timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(id);
              reject(new Error(`ACP request "${method}" timed out after ${timeoutMs}ms`));
            }, timeoutMs)
          : null;
      this.pending.set(id, { resolve, reject, timer });
      this.send({ id, method, params });
    });
  }

  initialize(): Promise<unknown> {
    return this.request('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'fairuz', version: APP_VERSION },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
    });
  }

  notify(method: string, params: Record<string, unknown>): void {
    this.send({ method, params });
  }

  respond(id: number | string, result: unknown): void {
    this.send({ id, result });
  }

  /** For what Fairuz does not do for a CLI. */
  refuse(id: number | string): void {
    this.send({ id, error: { code: -32601, message: 'Method not found' } });
  }

  /** What is still being waited for fails, and the CLI ends with all it started. */
  stop(): void {
    this.end(new Error('ACP process terminated'));
    stopProcess(this.child, KILL_GRACE_MS);
  }

  private send(payload: Record<string, unknown>): void {
    const { stdin } = this.child;
    if (stdin.destroyed || !stdin.writable) return;
    try {
      stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`, () => {
        // Swallow late EPIPE/destroyed-stream errors if the CLI exits concurrently.
      });
    } catch {
      // Stream closed between check and write.
    }
  }

  private settle(id: number, message: z.infer<typeof JsonRpcMessageSchema>): void {
    const request = this.pending.get(id);
    if (!request) return;
    this.pending.delete(id);
    if (request.timer) clearTimeout(request.timer);
    if (message.error) request.reject(new AcpError(message.error));
    else request.resolve(message.result);
  }

  private end(err: Error): void {
    this.ended ??= err;
    for (const { timer, reject } of this.pending.values()) {
      if (timer) clearTimeout(timer);
      reject(err);
    }
    this.pending.clear();
  }
}

function parseMessage(line: string): z.infer<typeof JsonRpcMessageSchema> | null {
  try {
    return JsonRpcMessageSchema.safeParse(JSON.parse(line)).data ?? null;
  } catch {
    return null;
  }
}

/** Fairuz's MCP server for a session, with the token of this turn. */
export function acpMcpServers({ mcpServer }: Pick<ProviderTurnRequest, 'mcpServer'>): unknown[] {
  if (!mcpServer) return [];
  return [
    {
      type: 'http',
      name: mcpServer.name,
      url: mcpServer.url,
      headers: [{ name: 'Authorization', value: `Bearer ${mcpServer.token}` }],
    },
  ];
}

/**
 * The message with its pictures. A new session in a chat that has begun (another AI answered before,
 * or the old session is gone) also gets the conversation and what was attached in it.
 */
export function acpPrompt(
  request: Pick<
    ProviderTurnRequest,
    'attachments' | 'fallbackAttachments' | 'history' | 'places' | 'prompt'
  >,
  isResumed: boolean,
): Array<Record<string, unknown>> {
  const startsOver = !isResumed && request.history.length > 0;
  const attachments = new Map(
    [...(startsOver ? (request.fallbackAttachments ?? []) : []), ...request.attachments].map(
      (att) => [att.id, att],
    ),
  );
  const blocks: Array<Record<string, unknown>> = [];
  for (const att of attachments.values()) {
    const hasPicture = att.imagePath !== null && existsSync(att.imagePath);
    if (att.imagePath && hasPicture) {
      blocks.push({
        type: 'image',
        mimeType: att.mimeType ?? 'image/png',
        data: readFileSync(att.imagePath).toString('base64'),
      });
    }
    const words = attachmentText(att, hasPicture, request.places);
    if (words) blocks.push({ type: 'text', text: words });
  }
  if (startsOver) {
    const transcript = request.history
      .map(({ role, content }) => `${role === 'user' ? 'Learner' : 'Tutor'}: ${content}`)
      .join('\n\n');
    blocks.push({
      type: 'text',
      text: `[Previous thread conversation restored for continuity]\n${transcript}\n\n[Current learner message]`,
    });
  }
  blocks.push({ type: 'text', text: request.prompt });
  return blocks;
}

/** The words of the reply in a `session/update`, or null when it says something else. */
export function acpReplyText(params: unknown): string | null {
  if (typeof params !== 'object' || params === null) return null;
  const obj = params as Record<string, unknown>;
  const update =
    typeof obj.update === 'object' && obj.update !== null
      ? (obj.update as Record<string, unknown>)
      : obj;

  const updateType =
    (typeof update.sessionUpdate === 'string' && update.sessionUpdate) ||
    (typeof update.type === 'string' && update.type) ||
    '';

  if (updateType !== 'agent_message_chunk' && updateType !== 'text_delta') {
    return null;
  }

  const content = update.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts = content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (typeof item === 'object' && item !== null) {
          const rec = item as Record<string, unknown>;
          if (typeof rec.text === 'string') return rec.text;
        }
        return '';
      })
      .filter((part) => part.length > 0);
    if (parts.length > 0) return parts.join('');
  }
  if (typeof content === 'object' && content !== null) {
    const rec = content as Record<string, unknown>;
    if (typeof rec.text === 'string') return rec.text;
  }
  if (typeof update.text === 'string') return update.text;
  return null;
}

/** The session a `session/new` or `session/resume` answered with, when it names one. */
export function acpSessionId(result: unknown): string | null {
  const parsed = z.object({ sessionId: z.string().min(1) }).safeParse(result);
  return parsed.data?.sessionId ?? null;
}

export function acpStopReason(result: unknown): string {
  const parsed = z.object({ stopReason: z.string() }).safeParse(result);
  return parsed.data?.stopReason ?? 'end_turn';
}
