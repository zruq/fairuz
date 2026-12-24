import type { ProviderEvent, ProviderId } from '@fairuz/contracts';
import type { ProviderAdapter, ProviderTurnRequest } from '../providers/types.ts';

/** Stand-ins for an AI, for tests: they run no CLI, and reach the study tools as the CLIs do. */

async function askMcp(
  { mcpServer }: ProviderTurnRequest,
  method: string,
  params: unknown,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!mcpServer) throw new Error('This turn has no study tools.');
  const response = await fetch(mcpServer.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${mcpServer.token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal,
  });
  if (!response.ok) throw new Error(`The study tools answered ${response.status}.`);
  const { result } = (await response.json()) as { result: Record<string, unknown> };
  return result;
}

/** Calls a study tool with the token of the turn. The window hears of it from the MCP server. */
export async function callStudyTool(
  request: ProviderTurnRequest,
  name: string,
  input: unknown,
  signal?: AbortSignal,
): Promise<{ output: unknown; isError: boolean }> {
  const result = await askMcp(request, 'tools/call', { name, arguments: input }, signal);
  const [said] = result.content as Array<{ text: string }>;
  return { output: JSON.parse(said!.text), isError: result.isError === true };
}

export interface ListedStudyTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export async function listStudyTools(request: ProviderTurnRequest): Promise<ListedStudyTool[]> {
  return (await askMcp(request, 'tools/list', {})).tools as ListedStudyTool[];
}

/** An AI whose every reply is what `reply` makes of the request. */
export function standInAdapter(
  reply: (request: ProviderTurnRequest, signal: AbortSignal) => string | Promise<string>,
  { id = 'opencode', mcp = true }: { id?: ProviderId; mcp?: boolean } = {},
): ProviderAdapter {
  return {
    id,
    displayName: 'Stand-in',
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: false,
      mcp,
      modelSelection: true,
      permissionModes: ['default'],
    },
    probe: () =>
      Promise.resolve({
        providerId: id,
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    startTurn: (request, { onEvent }) => {
      const stop = new AbortController();
      let sequence = 0;
      const base = () => ({
        sessionId: 's',
        turnId: request.turnId,
        sequence: sequence++,
        timestamp: new Date().toISOString(),
      });
      const run = async () => {
        const end = (event: ProviderEvent, finalText: string, stopReason: string) => {
          onEvent(event);
          return { finalText, stopReason };
        };
        onEvent({ kind: 'turn.started', ...base() });
        try {
          const text = await reply(request, stop.signal);
          stop.signal.throwIfAborted();
          onEvent({ kind: 'text.delta', ...base(), delta: text });
          const stopReason = 'end_turn';
          return end({ kind: 'turn.completed', ...base(), stopReason }, text, stopReason);
        } catch (err) {
          const code = stop.signal.aborted ? 'cancelled' : 'provider_error';
          const message = err instanceof Error ? err.message : String(err);
          return end({ kind: 'turn.error', ...base(), code, message }, '', code);
        }
      };
      return Promise.resolve({
        turnId: request.turnId,
        done: run(),
        cancel: () => Promise.resolve(stop.abort()),
      });
    },
  };
}
