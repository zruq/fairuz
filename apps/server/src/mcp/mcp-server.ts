import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { addressOf } from '../auth.ts';
import type { ToldCall } from '../providers/types.ts';
import { type FairuzToolExecutor, type ToolExecutionScope } from '../tools/tool-handlers.ts';
import { APP_VERSION } from '../version.ts';
import { RepeatedFailures } from './repeated-failures.ts';

const MAX_MCP_IMAGE_BYTES = 8 * 1024 * 1024;

/**
 * Claude Code puts a longer text result in a file, which the tutor has no tool to open. Its own
 * limit without this is 50,000 characters or 25,000 tokens (as of 2.1.355, 2026-12-22).
 */
const MAX_RESULT_CHARS = 200_000;
const DEFAULT_HEARTBEAT_MS = 15_000;

/**
 * The versions of MCP that are spoken, the newest first (as of 2026-12-26). What Fairuz uses is the same
 * in all of them. The oldest also has several requests in one, which later ones took out again and no
 * app is known to send. From 2026-07-28 on there is no `initialize`; apps that know that version still
 * open like this with a server that does not.
 */
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

const McpJsonRpcRequestSchema = z
  .object({
    jsonrpc: z.string().optional(),
    id: z.union([z.number(), z.string(), z.null()]).optional(),
    method: z.string().min(1),
    params: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export interface McpSessionGrant {
  name: string;
  url: string;
  token: string;
  /** The names of the tools it gives, the same until it is released. */
  tools: string[];
  /** For what the app tells of its calls. */
  heard: (call: ToldCall) => void;
  release: () => void;
}

export interface McpSessionHooks {
  onToolCall?: (event: { callId: string; toolName: string; input: unknown }) => void;
  onToolResult?: (event: {
    callId: string;
    toolName: string;
    output: unknown;
    isError: boolean;
  }) => void;
  /** A tool goes on failing for the same reason, though the model was told: it has to be stopped. */
  onKeepsFailing?: (toolName: string) => void;
}

interface RegisteredMcpSession {
  scope: ToolExecutionScope;
  hooks?: McpSessionHooks;
  failures: RepeatedFailures;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function extractBearerToken(req: IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

function readBodyText(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

/**
 * The answer to a tool call that may take minutes. Claude Code gives up on a plain answer after 60
 * seconds (`2.1.355`, measured 2026-12-22), so a slow one becomes an event stream that shows it is
 * still coming. `clientLeft` aborts when the CLI goes away before the answer.
 */
class SlowAnswer {
  private readonly res: ServerResponse;
  private readonly heartbeat: NodeJS.Timeout | undefined;
  private readonly left = new AbortController();
  readonly clientLeft = this.left.signal;

  constructor(req: IncomingMessage, res: ServerResponse, heartbeatMs: number) {
    this.res = res;
    res.once('close', () => {
      clearInterval(this.heartbeat);
      if (!res.writableEnded) this.left.abort();
    });
    if (!req.headers.accept?.includes('text/event-stream')) return;
    this.heartbeat = setInterval(() => {
      if (!res.headersSent) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      }
      res.write(': still working\n\n');
    }, heartbeatMs);
  }

  send(message: unknown): void {
    clearInterval(this.heartbeat);
    if (this.res.destroyed) return;
    if (!this.res.headersSent) sendJson(this.res, 200, message);
    else this.res.end(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
  }
}

/**
 * Dedicated local Streamable HTTP MCP server (`docs/security.md`):
 * - Bound strictly to `127.0.0.1` on an ephemeral port (isolated from the renderer RPC server).
 * - Rejects ANY request containing an `Origin` header (`403`) to prevent browser CSRF / DNS-rebinding.
 * - Requires a short-lived, per-session Bearer token scoped to a single `(projectId, threadId)`.
 * - Exposes only core's tools and those of the plugins that are on, fewer for a helper,
 *   and no admin/config/filesystem/shell endpoints. The list is fixed when a session is registered.
 */
export class FairuzMcpServer {
  private readonly toolExecutor: FairuzToolExecutor;
  private readonly heartbeatMs: number;
  private readonly sessions = new Map<string, RegisteredMcpSession>();
  private readonly httpServer;
  private mcpUrl = '';
  private started = false;

  constructor(toolExecutor: FairuzToolExecutor, heartbeatMs = DEFAULT_HEARTBEAT_MS) {
    this.toolExecutor = toolExecutor;
    this.heartbeatMs = heartbeatMs;
    this.httpServer = createServer((req, res) => {
      void this.handleRequest(req, res);
    });
  }

  async start(): Promise<string> {
    if (this.started) return this.mcpUrl;
    await new Promise<void>((resolve, reject) => {
      this.httpServer.once('error', reject);
      this.httpServer.listen(0, '127.0.0.1', () => {
        this.httpServer.off('error', reject);
        resolve();
      });
    });
    const addr = this.httpServer.address() as AddressInfo;
    this.mcpUrl = `http://127.0.0.1:${addr.port}/mcp`;
    this.started = true;
    return this.mcpUrl;
  }

  get url(): string {
    return this.mcpUrl;
  }

  registerSession(scope: ToolExecutionScope, hooks?: McpSessionHooks): McpSessionGrant {
    if (!this.started) {
      throw new Error('FairuzMcpServer must be started before registering sessions');
    }
    const token = randomBytes(32).toString('hex');
    const tools = this.toolExecutor.toolNamesFor(scope);
    const failures = new RepeatedFailures();
    this.sessions.set(token, { scope: { ...scope, tools: new Set(tools) }, hooks, failures });
    return {
      name: 'fairuz',
      url: this.mcpUrl,
      token,
      tools,
      heard: (call) => {
        if (failures.heard(call) && call.failed) hooks?.onKeepsFailing?.(call.failed.toolName);
      },
      release: () => {
        this.sessions.delete(token);
      },
    };
  }

  private resolveSession(token: string | null): RegisteredMcpSession | null {
    if (!token) return null;
    let matched: RegisteredMcpSession | null = null;
    for (const [key, session] of this.sessions.entries()) {
      if (constantTimeEquals(key, token)) {
        matched = session;
      }
    }
    return matched;
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Reject any request carrying an Origin header — local CLI processes omit Origin,
    // whereas browsers always attach Origin on cross-origin POSTs.
    if (req.headers.origin) {
      sendJson(res, 403, { error: 'Browser Origin requests are not allowed on local MCP server' });
      return;
    }

    if (addressOf(req)?.pathname !== '/mcp') {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    const session = this.resolveSession(extractBearerToken(req));
    if (!session) {
      sendJson(res, 401, { error: 'Unauthorized MCP session token' });
      return;
    }
    const { scope, hooks, failures } = session;

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed; use POST /mcp' });
      return;
    }

    let parsedBody: unknown;
    try {
      const text = await readBodyText(req);
      parsedBody = JSON.parse(text);
    } catch {
      sendJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      });
      return;
    }

    const parsed = McpJsonRpcRequestSchema.safeParse(parsedBody);
    if (!parsed.success) {
      sendJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC request' },
      });
      return;
    }

    const msg = parsed.data;
    if (msg.method === 'notifications/initialized' || msg.id === undefined) {
      res.writeHead(202, { 'cache-control': 'no-store' });
      res.end();
      return;
    }

    switch (msg.method) {
      case 'initialize': {
        sendJson(res, 200, {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            // The one it asks for, or else the newest there is.
            protocolVersion:
              PROTOCOL_VERSIONS.find((version) => version === msg.params?.protocolVersion) ??
              PROTOCOL_VERSIONS[0],
            capabilities: {
              tools: { listChanged: false },
            },
            serverInfo: {
              name: 'fairuz-mcp',
              version: APP_VERSION,
            },
          },
        });
        return;
      }

      case 'ping': {
        sendJson(res, 200, { jsonrpc: '2.0', id: msg.id, result: {} });
        return;
      }

      case 'tools/list': {
        sendJson(res, 200, {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            tools: (await this.toolExecutor.toolsFor(scope)).map((tool) => ({
              name: tool.name,
              description: tool.description,
              inputSchema: tool.jsonSchema,
              _meta: { 'anthropic/maxResultSizeChars': MAX_RESULT_CHARS },
            })),
          },
        });
        return;
      }

      case 'tools/call': {
        const params = msg.params ?? {};
        const toolName = typeof params.name === 'string' ? params.name : '';
        const args = params.arguments ?? {};
        if (!toolName) {
          sendJson(res, 400, {
            jsonrpc: '2.0',
            id: msg.id,
            error: { code: -32602, message: 'Missing tool name' },
          });
          return;
        }
        const answer = new SlowAnswer(req, res, this.heartbeatMs);
        const callId = `mcp_${msg.id !== undefined && msg.id !== null ? String(msg.id) : 'call'}_${randomBytes(3).toString('hex')}`;
        hooks?.onToolCall?.({ callId, toolName, input: args });
        const begunAt = failures.begins();
        let exec: Awaited<ReturnType<FairuzToolExecutor['execute']>>;
        try {
          exec = await this.toolExecutor.execute(scope, toolName, args, answer.clientLeft);
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          exec = { output: { error: errorMessage }, isError: true };
        }
        let isLast = false;
        if (exec.isError) {
          const said = exec.output as { error?: unknown };
          const failure = failures.failed(toolName, String(said.error), begunAt);
          isLast = failure.isLast;
          if (failure.advice) exec = { ...exec, output: { ...said, advice: failure.advice } };
        } else {
          failures.worked(toolName);
        }
        hooks?.onToolResult?.({
          callId,
          toolName,
          output: exec.output,
          isError: exec.isError,
        });
        const content: Array<Record<string, unknown>> = [
          {
            type: 'text',
            text: JSON.stringify(exec.output),
          },
        ];
        for (const img of exec.images ?? []) {
          // An unreadable image is left out; the JSON still describes the item.
          const bytes = await readFile(img.imagePath).catch(() => null);
          if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_MCP_IMAGE_BYTES) {
            img.onLost?.();
            continue;
          }
          content.push({
            type: 'text',
            text: `[Untrusted study image — ${img.label}${img.workspacePath ? ` (${img.workspacePath})` : ''}]`,
          });
          content.push({
            type: 'image',
            data: bytes.toString('base64'),
            mimeType: img.mimeType,
          });
        }
        answer.send({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content,
            isError: exec.isError,
          },
        });
        if (isLast) hooks?.onKeepsFailing?.(toolName);
        return;
      }

      default: {
        sendJson(res, 200, {
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32601, message: `Method not found: ${msg.method}` },
        });
      }
    }
  }

  async close(): Promise<void> {
    this.sessions.clear();
    if (!this.started) return;
    this.started = false;
    await new Promise<void>((resolve) => {
      this.httpServer.close(() => resolve());
    });
  }
}
