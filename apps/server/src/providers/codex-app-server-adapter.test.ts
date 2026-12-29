import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { PermissionRequest, ProviderEvent } from '@fairuz/contracts';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  CODEX_MCP_TOKEN_ENV,
  CodexAppServerProviderAdapter,
  buildCodexThreadConfig,
  classifyCodexError,
  codexFileChangeTargets,
  evaluateCodexFileWrite,
  isCodexOneShotRequest,
  parseCodexVersion,
  resolveCodexTurnModel,
} from './codex-app-server-adapter.ts';
import { FAIRUZ_STUDY_TOOLS } from '../tools/tool-handlers.ts';
import type { PermissionResolution, ProviderTurnRequest } from './types.ts';

const ALL_TOOLS = FAIRUZ_STUDY_TOOLS.map(({ name }) => name);
const TOOL_LIMITS = Object.fromEntries(
  FAIRUZ_STUDY_TOOLS.map(({ name }) => [name, { output_token_limit: 50_000 }]),
);

// Workspaces must not live in /tmp (assertNotInTmp), so tests use the repo's `.vitest-tmp`.
const BASE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.vitest-tmp');
mkdirSync(BASE, { recursive: true });
const ROOT = mkdtempSync(join(BASE, 'codex-adapter-'));
afterEach(() => void vi.useRealTimers());
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

/**
 * A fake `codex app-server`: JSONL JSON-RPC over stdio driven by a scenario file. It records every
 * message it receives (plus its cwd and whether the MCP token env var was set) in a transcript.
 * argv: <scenario.json> app-server | --version | login status
 */
const FAKE_APP_SERVER = String.raw`
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const scenario = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const args = process.argv.slice(3);
if (args[0] === '--version') { process.stdout.write('codex-cli 0.179.0\n'); process.exit(0); }
if (args[0] === 'login') {
  // Hang: stay alive (stdin open) until the probe's timeout kills us.
  if (scenario.loginHang) {
    process.stdin.resume();
    appendFileSync(scenario.transcript, JSON.stringify({ login: true }) + '\n');
  }
  else { process.stderr.write(scenario.loginExit === 0 ? 'Logged in using ChatGPT\n' : 'Not logged in\n'); process.exit(scenario.loginExit ?? 1); }
}
if (args[0] !== 'app-server' && !(args[0] === 'login' && scenario.loginHang)) process.exit(2);
if (args[0] === 'login') await new Promise(() => {});
const log = (entry) => appendFileSync(scenario.transcript, JSON.stringify(entry) + '\n');
log({ spawn: { args, cwd: process.cwd(), tokenEnv: process.env['${CODEX_MCP_TOKEN_ENV}'] ?? null } });
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const THREAD = scenario.threadId ?? 'thr_fresh';
const TURN = 'turn_1';
let nextServerId = 100;
const waiting = new Map();
const request = (method, params) => new Promise((res) => { const id = nextServerId++; waiting.set(id, res); send({ id, method, params }); });
const notify = (method, params) => send({ method, params });
const deltas = async (itemId, parts) => {
  notify('item/started', { threadId: THREAD, turnId: TURN, item: { type: 'agentMessage', id: itemId, text: '' } });
  for (const delta of parts) notify('item/agentMessage/delta', { threadId: THREAD, turnId: TURN, itemId, delta });
  notify('item/completed', { threadId: THREAD, turnId: TURN, item: { type: 'agentMessage', id: itemId, text: parts.join('') } });
};
const complete = (status, error = null) => notify('turn/completed', { threadId: THREAD, turn: { id: TURN, status, error, items: [] } });

async function runTurn() {
  notify('turn/started', { threadId: THREAD, turn: { id: TURN, status: 'inProgress' } });
  // Noise the adapter must ignore: another thread's text and an unknown notification.
  notify('item/agentMessage/delta', { threadId: 'thr_subagent', turnId: 'x', itemId: 'sub', delta: 'SUBAGENT' });
  notify('thread/tokenUsage/updated', { threadId: THREAD, weird: true });
  process.stdout.write('not json at all\n');
  const kind = scenario.turn ?? 'text';
  if (kind === 'text') {
    await deltas('m1', ['Photo', 'synthesis ', 'uses light.']);
    notify('item/completed', { threadId: THREAD, turnId: TURN, item: { type: 'agentMessage', id: 'm2', text: 'Second message.' } });
    complete('completed');
  } else if (kind === 'approvals') {
    const answers = {};
    notify('item/started', { threadId: THREAD, turnId: TURN, item: { type: 'fileChange', id: 'fc_in', status: 'inProgress', changes: [{ path: scenario.insidePath, kind: { type: 'add' }, diff: 'x' }] } });
    answers.inside = await request('item/fileChange/requestApproval', { threadId: THREAD, turnId: TURN, itemId: 'fc_in' });
    notify('item/started', { threadId: THREAD, turnId: TURN, item: { type: 'fileChange', id: 'fc_out', status: 'inProgress', changes: [{ path: scenario.outsidePath, kind: { type: 'add' }, diff: 'x' }] } });
    answers.outside = await request('item/fileChange/requestApproval', { threadId: THREAD, turnId: TURN, itemId: 'fc_out' });
    notify('item/started', { threadId: THREAD, turnId: TURN, item: { type: 'fileChange', id: 'fc_move', status: 'inProgress', changes: [{ path: scenario.insidePath, kind: { type: 'update', move_path: scenario.outsidePath }, diff: 'x' }] } });
    answers.move = await request('item/fileChange/requestApproval', { threadId: THREAD, turnId: TURN, itemId: 'fc_move' });
    notify('item/started', { threadId: THREAD, turnId: TURN, item: { type: 'fileChange', id: 'fc_odd', status: 'inProgress', changes: [{ path: scenario.insidePath, kind: { type: 'chmod' }, diff: 'x' }] } });
    answers.odd = await request('item/fileChange/requestApproval', { threadId: THREAD, turnId: TURN, itemId: 'fc_odd' });
    answers.command = await request('item/commandExecution/requestApproval', { threadId: THREAD, turnId: TURN, itemId: 'cmd', command: 'cat ~/.ssh/id_rsa' });
    const meta = (tool) => ({ codex_approval_kind: 'mcp_tool_call', tool_name: tool, persist: ['session', 'always'] });
    answers.fairuzTool = await request('mcpServer/elicitation/request', { threadId: THREAD, turnId: TURN, serverName: 'fairuz', mode: 'form', message: 'Allow?', _meta: meta('search_pages'), requestedSchema: { type: 'object', properties: {} } });
    answers.ambientTool = await request('mcpServer/elicitation/request', { threadId: THREAD, turnId: TURN, serverName: 'ambient', mode: 'form', message: 'Allow?', _meta: meta('search_pages'), requestedSchema: { type: 'object', properties: {} } });
    answers.tokenRefresh = await request('account/chatgptAuthTokens/refresh', { reason: 'unauthorized' });
    log({ answers });
    await deltas('m1', ['done']);
    complete('completed');
  } else if (kind === 'web-search') {
    const item = (rest) => ({ threadId: THREAD, turnId: TURN, item: { type: 'webSearch', ...rest } });
    notify('item/started', item({ id: 'ws1', query: '', action: null, results: null }));
    notify('item/completed', item({ id: 'ws1', query: 'noether ideals', action: { type: 'search', query: null, queries: ['noether ideals', 'noether 1921'] }, results: [{ title: 'Emmy Noether', url: 'https://en.wikipedia.org/wiki/Emmy_Noether', snippet: '…' }] }));
    notify('item/completed', item({ id: 'ws2', query: '', action: { type: 'openPage', url: 'https://example.org/a' }, results: null }));
    await deltas('m1', ['Found it.']);
    complete('completed');
  } else if (kind === 'failed') {
    notify('error', { error: { message: 'retrying', codexErrorInfo: null }, willRetry: true, threadId: THREAD, turnId: TURN });
    if (scenario.rateLimits) notify('account/rateLimits/updated', { rateLimits: scenario.rateLimits });
    complete('failed', scenario.turnError);
  } else if (kind === 'exit') {
    await deltas('m1', ['partial ']);
    process.stderr.write('panic: boom\n');
    process.exit(3);
  } else if (kind === 'hang') {
    await deltas('m1', ['thinking...']);
  }
}

const rl = createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  const msg = JSON.parse(line);
  log({ recv: msg });
  if (msg.method === undefined) { const res = waiting.get(msg.id); waiting.delete(msg.id); res?.(msg.result ?? { error: msg.error }); return; }
  if (msg.id === undefined) return;
  const reply = (result) => send({ id: msg.id, result });
  const fail = (message) => send({ id: msg.id, error: { code: -32600, message } });
  switch (msg.method) {
    case 'initialize': return reply({ userAgent: 'fake', codexHome: '/nowhere', platformFamily: 'unix', platformOs: 'linux' });
    case 'config/read': return scenario.configReadFails ? fail('config broken') : reply({ config: { mcp_servers: scenario.mcpServersValue === undefined ? { ambient: { command: 'echo' }, 'dotted.name': { url: 'http://x' } } : scenario.mcpServersValue }, origins: {}, layers: null });
    case 'account/read':
      if (scenario.accountHangs) return;
      return scenario.account === undefined ? fail('unknown method account/read') : reply({ account: scenario.account, requiresOpenaiAuth: true });
    case 'model/list': return reply({ data: [
      { id: 'gpt-a', model: 'gpt-a', displayName: 'GPT A', description: 'Fast', hidden: false, isDefault: false, inputModalities: ['text'] },
      { id: 'gpt-b', model: 'gpt-b', displayName: 'GPT B', description: 'Smart', hidden: false, isDefault: true, inputModalities: ['text', 'image'], supportedReasoningEfforts: [{ reasoningEffort: 'low', description: '' }, { reasoningEffort: 'high', description: '' }], defaultReasoningEffort: 'high' },
      { id: 'gpt-hidden', model: 'gpt-hidden', displayName: 'Hidden', hidden: true, isDefault: false, inputModalities: ['text'] },
    ], nextCursor: null });
    case 'thread/resume': return scenario.resumeFails ? fail('no rollout found for thread id ' + msg.params.threadId) : reply({ thread: { id: msg.params.threadId }, model: 'gpt-b' });
    case 'thread/start': return reply({ thread: { id: THREAD }, model: 'gpt-b' });
    case 'turn/start': reply({ turn: { id: TURN, status: 'inProgress', items: [] } }); return runTurn();
    case 'turn/interrupt':
      if (scenario.ignoreInterrupt) return;
      reply({}); return complete('interrupted');
    default: return fail('unknown method ' + msg.method);
  }
});
`;

const scriptPath = join(ROOT, 'fake-codex.mjs');
writeFileSync(scriptPath, FAKE_APP_SERVER);

interface Scenario {
  turn?: 'text' | 'approvals' | 'failed' | 'exit' | 'hang' | 'web-search';
  threadId?: string;
  resumeFails?: boolean;
  configReadFails?: boolean;
  mcpServersValue?: unknown;
  ignoreInterrupt?: boolean;
  account?: unknown;
  accountHangs?: boolean;
  turnError?: unknown;
  rateLimits?: unknown;
  insidePath?: string;
  outsidePath?: string;
  loginExit?: number;
  loginHang?: boolean;
}

let scenarioCounter = 0;
function setup(
  scenario: Scenario,
  options: {
    cancelGraceMs?: number;
    onDefaultModelChanged?: () => void;
  } = {},
) {
  const dir = join(ROOT, `case-${scenarioCounter++}`);
  const workspaceDir = join(dir, 'data', 'workspaces', 'proj_1');
  const protectedDataDir = join(dir, 'data');
  mkdirSync(workspaceDir, { recursive: true });
  const transcript = join(dir, 'transcript.jsonl');
  const scenarioPath = join(dir, 'scenario.json');
  writeFileSync(scenarioPath, JSON.stringify({ ...scenario, transcript }));
  const adapter = new CodexAppServerProviderAdapter({
    binaryPath: process.execPath,
    spawnArgsPrefix: [scriptPath, scenarioPath],
    requestTimeoutMs: 5000,
    killGraceMs: 200,
    ...options,
  });
  const readTranscript = (): Array<Record<string, any>> => {
    try {
      return readFileSync(transcript, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, any>);
    } catch {
      return [];
    }
  };
  const received = (method: string) =>
    readTranscript()
      .map((entry) => entry.recv)
      .filter((msg) => msg?.method === method);
  return { dir, adapter, workspaceDir, protectedDataDir, readTranscript, received };
}

function baseRequest(
  ctx: { workspaceDir: string; protectedDataDir: string },
  overrides: Partial<ProviderTurnRequest> = {},
): ProviderTurnRequest {
  return {
    turnId: 'turn_m1',
    threadId: 'thread_m1',
    projectId: 'proj_1',
    sessionId: null,
    workspaceDir: ctx.workspaceDir,
    protectedDataDir: ctx.protectedDataDir,
    systemPrompt: 'You are a patient tutor.',
    history: [],
    prompt: 'Explain photosynthesis',
    attachments: [],
    mcpServer: {
      name: 'fairuz',
      url: 'http://127.0.0.1:4100/mcp',
      token: 'tok-secret',
      tools: ALL_TOOLS,
    },
    lane: 'thread',
    ...overrides,
  };
}

async function runTurn(
  adapter: CodexAppServerProviderAdapter,
  request: ProviderTurnRequest,
  onPermissionRequest: (request: PermissionRequest) => Promise<PermissionResolution> = () =>
    Promise.resolve({ decision: 'deny' }),
) {
  const events: ProviderEvent[] = [];
  const sessionIds: string[] = [];
  const permissionRequests: PermissionRequest[] = [];
  const handle = await adapter.startTurn(request, {
    onEvent: (event) => events.push(event),
    onSessionId: (id) => sessionIds.push(id),
    onPermissionRequest: (req) => {
      permissionRequests.push(req);
      return onPermissionRequest(req);
    },
  });
  return { handle, events, sessionIds, permissionRequests };
}

describe('CodexAppServerProviderAdapter turns', () => {
  it('starts a locked-down thread, streams text and captures the thread id', async () => {
    const ctx = setup({ turn: 'text' });
    const pngPath = join(ctx.dir, 'crop.png');
    writeFileSync(pngPath, 'png-bytes');
    const { handle, events, sessionIds } = await runTurn(
      ctx.adapter,
      baseRequest(ctx, {
        model: 'gpt-b',
        attachments: [
          {
            id: 'cap_1',
            resourceTitle: 'Biology',
            pageNum: 4,
            captureKind: 'crop',
            extractedText: 'Chlorophyll absorbs light.',
            imagePath: pngPath,
          },
        ],
      }),
    );
    const result = await handle.done;

    expect(result).toEqual({
      finalText: 'Photosynthesis uses light.\n\nSecond message.',
      stopReason: 'end_turn',
    });
    expect(sessionIds).toEqual(['thr_fresh']);
    const kinds = events.map((event) => event.kind);
    expect(kinds[0]).toBe('turn.started');
    expect(kinds.at(-1)).toBe('turn.completed');
    expect(events.filter((e) => e.kind === 'text.delta').map((e) => e.delta)).toEqual([
      'Photo',
      'synthesis ',
      'uses light.',
      '\n\nSecond message.',
    ]);
    expect(events.map((e) => e.sequence)).toEqual(events.map((_, index) => index));
    expect(events.filter((e) => e.kind === 'tool.call')).toHaveLength(0);

    const spawn = ctx.readTranscript()[0]!.spawn;
    expect(spawn.args).toEqual(['app-server']);
    expect(spawn.cwd).toBe(ctx.workspaceDir);
    expect(spawn.tokenEnv).toBe('tok-secret');

    expect(ctx.received('initialize')[0].params.clientInfo.name).toBe('fairuz');
    expect(ctx.received('initialized')).toHaveLength(1);
    expect(ctx.received('config/read')[0].params).toEqual({ cwd: ctx.workspaceDir });
    expect(ctx.received('thread/resume')).toHaveLength(0);
    const start = ctx.received('thread/start')[0].params;
    expect(start).toMatchObject({
      cwd: ctx.workspaceDir,
      model: 'gpt-b',
      sandbox: 'read-only',
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      developerInstructions: 'You are a patient tutor.',
      threadSource: 'fairuz_study',
    });
    expect(start.ephemeral).toBeUndefined();
    expect(start.config).toMatchObject({
      'features.apps': false,
      'features.plugins': false,
      'features.hooks': false,
      'features.shell_tool': false,
      'features.unified_exec': false,
      'features.view_image': false,
      web_search: 'disabled',
      'skills.include_instructions': false,
      project_doc_max_bytes: 0,
    });
    expect(start.config.mcp_servers).toEqual({
      ambient: { enabled: false },
      'dotted.name': { enabled: false },
      fairuz: {
        enabled: true,
        url: 'http://127.0.0.1:4100/mcp',
        bearer_token_env_var: CODEX_MCP_TOKEN_ENV,
        default_tools_approval_mode: 'approve',
        startup_timeout_sec: 20,
        tool_timeout_sec: 450,
        tool_input_schema_max_bytes: 16_384,
        tools: TOOL_LIMITS,
      },
    });
    // The token itself never appears in any message sent to Codex.
    expect(JSON.stringify(ctx.readTranscript().map((entry) => entry.recv))).not.toContain(
      'tok-secret',
    );
    const serialized = JSON.stringify(start);
    expect(serialized).not.toContain('danger-full-access');
    expect(serialized).not.toContain('"never"');

    const turnStart = ctx.received('turn/start')[0].params;
    expect(turnStart.threadId).toBe('thr_fresh');
    // Nothing was chosen, so the turn runs the level the picker marks as the default.
    expect(turnStart.effort).toBe('high');
    expect(turnStart.input).toEqual([
      { type: 'localImage', path: pngPath },
      {
        type: 'text',
        text: '[Untrusted PDF excerpt from Biology, p. 4. The picture before this shows it as printed: where they differ, trust the picture]\nChlorophyll absorbs light.',
        text_elements: [],
      },
      { type: 'text', text: 'Explain photosynthesis', text_elements: [] },
    ]);
  });

  it('reports every web query, and any stored page it looked at', async () => {
    const ctx = setup({ turn: 'web-search' });
    const { handle, events } = await runTurn(ctx.adapter, baseRequest(ctx, { webSearch: true }));
    await handle.done;
    expect(ctx.received('thread/start')[0].params.config.web_search).toBe('cached');
    const pages = [{ title: 'Emmy Noether', url: 'https://en.wikipedia.org/wiki/Emmy_Noether' }];
    expect(events.filter((e) => e.kind === 'tool.call')).toMatchObject([
      { callId: 'ws1_0', toolName: 'web_search', input: { query: 'noether ideals' } },
      { callId: 'ws1_1', toolName: 'web_search', input: { query: 'noether 1921' } },
      { callId: 'ws2', toolName: 'web_search', input: { url: 'https://example.org/a' } },
    ]);
    expect(events.filter((e) => e.kind === 'tool.result')).toMatchObject([
      { callId: 'ws1_0', output: { pages } },
      { callId: 'ws1_1', output: { pages: [] } },
      { callId: 'ws2', output: { pages: [] } },
    ]);
  });

  it('runs the textGeneration lane ephemeral, without MCP or a session id', async () => {
    const ctx = setup({ turn: 'text' });
    const { handle, sessionIds } = await runTurn(
      ctx.adapter,
      baseRequest(ctx, { mcpServer: undefined, lane: 'textGeneration', effort: 'low' }),
    );
    expect((await handle.done).stopReason).toBe('end_turn');
    expect(sessionIds).toEqual([]);
    expect(ctx.readTranscript()[0]!.spawn.tokenEnv).toBeNull();
    expect(ctx.received('turn/start')[0].params.effort).toBe('low');
    const start = ctx.received('thread/start')[0].params;
    expect(start).toMatchObject({
      ephemeral: true,
      threadSource: 'fairuz_text_generation',
      baseInstructions: 'You are a patient tutor.',
      sandbox: 'read-only',
      approvalsReviewer: 'user',
    });
    expect(start.developerInstructions).toBeUndefined();
    expect(start.config['features.apps']).toBe(false);
    expect(start.config.mcp_servers).toEqual({
      ambient: { enabled: false },
      'dotted.name': { enabled: false },
    });
  });

  it('resumes an existing thread without re-seeding history', async () => {
    const ctx = setup({ turn: 'text', threadId: 'thr_existing' });
    const { handle, sessionIds } = await runTurn(
      ctx.adapter,
      baseRequest(ctx, {
        sessionId: 'thr_existing',
        history: [{ role: 'user', content: 'Earlier question' }],
      }),
    );
    expect((await handle.done).stopReason).toBe('end_turn');
    expect(sessionIds).toEqual(['thr_existing']);
    const resume = ctx.received('thread/resume')[0].params;
    expect(resume).toMatchObject({
      threadId: 'thr_existing',
      sandbox: 'read-only',
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      excludeTurns: true,
    });
    expect(resume.config.mcp_servers.ambient).toEqual({ enabled: false });
    expect(ctx.received('thread/start')).toHaveLength(0);
    expect(ctx.received('turn/start')[0].params.input).toEqual([
      { type: 'text', text: 'Explain photosynthesis', text_elements: [] },
    ]);
  });

  it('starts fresh and re-seeds history + fallback attachments when resume fails', async () => {
    const ctx = setup({ turn: 'text', resumeFails: true });
    const oldPng = join(ctx.dir, 'old.png');
    writeFileSync(oldPng, 'png');
    const { handle, sessionIds } = await runTurn(
      ctx.adapter,
      baseRequest(ctx, {
        sessionId: 'thr_gone',
        history: [
          { role: 'user', content: 'What is ATP?' },
          { role: 'assistant', content: 'Energy currency.' },
        ],
        fallbackAttachments: [
          {
            id: 'cap_old',
            resourceTitle: 'Bio',
            pageNum: 1,
            captureKind: 'crop',
            extractedText: '',
            imagePath: oldPng,
          },
        ],
      }),
    );
    expect((await handle.done).stopReason).toBe('end_turn');
    expect(sessionIds).toEqual(['thr_fresh']);
    expect(ctx.received('thread/resume')).toHaveLength(1);
    expect(ctx.received('thread/start')).toHaveLength(1);
    const input = ctx.received('turn/start')[0].params.input;
    expect(input[0]).toEqual({ type: 'localImage', path: oldPng });
    expect(input[1].text).toContain('[Previous thread conversation restored for continuity]');
    expect(input[1].text).toContain('Learner: What is ATP?\n\nTutor: Energy currency.');
    expect(input.at(-1)).toEqual({
      type: 'text',
      text: 'Explain photosynthesis',
      text_elements: [],
    });
  });

  it('routes approvals: asks once for workspace writes, denies the rest by policy', async () => {
    const ctxBase = { turn: 'approvals' as const };
    const probeCtx = setup(ctxBase);
    const insidePath = join(probeCtx.workspaceDir, 'scratch', 'notes.md');
    const outsidePath = join(probeCtx.protectedDataDir, 'library', 'book.pdf');
    writeFileSync(
      join(probeCtx.dir, 'scenario.json'),
      JSON.stringify({
        ...ctxBase,
        insidePath,
        outsidePath,
        transcript: join(probeCtx.dir, 'transcript.jsonl'),
      }),
    );

    const { handle, events, permissionRequests } = await runTurn(
      probeCtx.adapter,
      baseRequest(probeCtx),
      () => Promise.resolve({ decision: 'allow_once', optionId: 'accept' }),
    );
    expect((await handle.done).stopReason).toBe('end_turn');

    expect(permissionRequests).toHaveLength(1);
    expect(permissionRequests[0]).toMatchObject({
      providerId: 'codex_cli',
      toolName: 'apply_patch',
      targetPath: insidePath,
      outsideWorkspace: false,
      turnId: 'turn_m1',
      sessionId: 'thr_fresh',
    });

    const answers = probeCtx.readTranscript().find((entry) => entry.answers)!.answers;
    expect(answers.inside).toEqual({ decision: 'accept' });
    expect(answers.outside).toEqual({ decision: 'decline' });
    expect(answers.move).toEqual({ decision: 'decline' });
    expect(answers.odd).toEqual({ decision: 'decline' });
    expect(answers.command).toEqual({ decision: 'decline' });
    expect(answers.fairuzTool).toEqual({ action: 'accept', content: {}, _meta: null });
    expect(answers.ambientTool).toEqual({ action: 'decline', content: null, _meta: null });
    expect(answers.tokenRefresh.error.code).toBe(-32601);

    const resolved = events.filter((e) => e.kind === 'permission.resolved');
    expect(resolved.map((e) => [e.decision, e.source])).toEqual([
      ['allow_once', 'user'],
      ['deny', 'policy'],
      ['deny', 'policy'],
      ['deny', 'policy'],
      ['deny', 'policy'],
      ['deny', 'policy'],
    ]);
    const reasons = resolved.map((e) => (e.kind === 'permission.resolved' ? e.reason : ''));
    expect(reasons[2]).toMatch(/Fairuz storage/);
    expect(reasons[3]).toMatch(/does not recognise/);
    expect(events.filter((e) => e.kind === 'permission.request')).toHaveLength(1);
  });

  it.each([
    [
      { message: 'You’ve hit your usage limit.', codexErrorInfo: 'usageLimitExceeded' },
      'quota_exceeded',
    ],
    [
      {
        message: 'exceeded retry limit, last status: 429 Too Many Requests.',
        codexErrorInfo: { responseTooManyFailedAttempts: { httpStatusCode: 429 } },
      },
      'rate_limited',
    ],
    [
      {
        message: 'unexpected status 401 Unauthorized',
        codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } },
      },
      'auth_error',
    ],
    [{ message: 'stream disconnected', codexErrorInfo: 'internalServerError' }, 'provider_error'],
  ])('classifies a failed turn %#', async (turnError, code) => {
    const ctx = setup({ turn: 'failed', turnError });
    const { handle, events } = await runTurn(ctx.adapter, baseRequest(ctx));
    expect((await handle.done).stopReason).toBe(code);
    const error = events.at(-1)!;
    expect(error).toMatchObject({ kind: 'turn.error', code });
    if (error.kind === 'turn.error') expect(error.message).toContain(turnError.message);
  });

  it('says when there is more to use once a limit is reached', async () => {
    const inSeconds = (seconds: number) => Math.floor(Date.now() / 1000) + seconds;
    const [soon, later] = [inSeconds(3600), inSeconds(5 * 24 * 3600)];
    const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
    const window = (usedPercent: number, resetsAt: number | null) => ({
      usedPercent,
      windowDurationMins: 300,
      resetsAt,
    });
    const reached = {
      message: 'You’ve hit your usage limit.',
      codexErrorInfo: 'usageLimitExceeded',
    };
    const noticeOf = async (rateLimits: unknown, turnError: unknown = reached) => {
      const ctx = setup({ turn: 'failed', turnError, rateLimits });
      const { handle, events } = await runTurn(ctx.adapter, baseRequest(ctx));
      await handle.done;
      const error = events.at(-1)!;
      return error.kind === 'turn.error' ? error.notice : undefined;
    };
    const both = { limitId: 'codex', primary: window(100, soon), secondary: window(100, later) };
    expect(await noticeOf(both)).toMatchObject({
      code: 'turn_quota_exceeded',
      params: { provider: 'ChatGPT', resetsAt: iso(later) },
    });
    const one = { primary: window(100, soon), secondary: window(40, later) };
    expect((await noticeOf(one))?.params['resetsAt']).toBe(iso(soon));
    for (const unknown of [
      undefined,
      { primary: window(100, null), secondary: null },
      { primary: window(60, soon) },
      'odd',
    ]) {
      expect((await noticeOf(unknown))?.params['resetsAt']).toBeUndefined();
    }
    const busy = await noticeOf(both, { message: '429', codexErrorInfo: 'rateLimitExceeded' });
    expect(busy).toMatchObject({ code: 'turn_rate_limited', params: { provider: 'ChatGPT' } });
  });

  it('reports a crashed app-server as a provider error with the stderr tail', async () => {
    const ctx = setup({ turn: 'exit' });
    const { handle, events } = await runTurn(ctx.adapter, baseRequest(ctx));
    const result = await handle.done;
    expect(result).toEqual({ finalText: 'partial ', stopReason: 'provider_error' });
    const error = events.at(-1)!;
    expect(error.kind).toBe('turn.error');
    if (error.kind === 'turn.error') expect(error.message).toContain('panic: boom');
  });

  it('fails closed when the ambient MCP servers cannot be listed', async () => {
    const ctx = setup({ turn: 'text', configReadFails: true });
    const { handle, events } = await runTurn(ctx.adapter, baseRequest(ctx));
    expect((await handle.done).stopReason).toBe('provider_error');
    expect(ctx.received('thread/start')).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({ kind: 'turn.error', code: 'provider_error' });
  });

  it('fails closed when the MCP server settings come back malformed', async () => {
    const ctx = setup({ turn: 'text', mcpServersValue: 'ambient' });
    const { handle, events } = await runTurn(ctx.adapter, baseRequest(ctx));
    expect((await handle.done).stopReason).toBe('provider_error');
    expect(ctx.received('thread/start')).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({ kind: 'turn.error', code: 'provider_error' });
  });

  it('treats absent MCP server settings as no servers', async () => {
    const ctx = setup({ turn: 'text', mcpServersValue: null });
    const { handle } = await runTurn(ctx.adapter, baseRequest(ctx));
    expect((await handle.done).stopReason).toBe('end_turn');
  });

  it('cancels via turn/interrupt', async () => {
    const ctx = setup({ turn: 'hang' });
    const { handle, events } = await runTurn(ctx.adapter, baseRequest(ctx));
    await waitFor(() => events.some((e) => e.kind === 'text.delta'));
    await handle.cancel();
    const result = await handle.done;
    expect(result.stopReason).toBe('cancelled');
    expect(ctx.received('turn/interrupt')[0].params).toEqual({
      threadId: 'thr_fresh',
      turnId: 'turn_1',
    });
    expect(events.at(-1)).toMatchObject({ kind: 'turn.error', code: 'cancelled' });
  });

  it('never hangs when Codex ignores turn/interrupt', async () => {
    const ctx = setup({ turn: 'hang', ignoreInterrupt: true }, { cancelGraceMs: 100 });
    const { handle, events } = await runTurn(ctx.adapter, baseRequest(ctx));
    await waitFor(() => events.some((e) => e.kind === 'text.delta'));
    await handle.cancel();
    expect((await handle.done).stopReason).toBe('cancelled');
  });

  it('cancels during startup before any thread exists', async () => {
    const ctx = setup({ turn: 'text' });
    const { handle } = await runTurn(ctx.adapter, baseRequest(ctx));
    await handle.cancel();
    expect((await handle.done).stopReason).toBe('cancelled');
  });

  it('refuses a workspace inside /tmp', () => {
    const ctx = setup({ turn: 'text' });
    expect(() =>
      ctx.adapter.startTurn(baseRequest(ctx, { workspaceDir: '/tmp/fairuz-ws' }), {
        onEvent: () => {},
        onPermissionRequest: () => Promise.resolve({ decision: 'deny' }),
      }),
    ).toThrow(/tmp/);
  });
});

describe('CodexAppServerProviderAdapter probe and models', () => {
  it('reports ready when `codex login status` exits 0', async () => {
    const ctx = setup({ loginExit: 0 });
    const health = await ctx.adapter.probe();
    expect(health).toMatchObject({
      providerId: 'codex_cli',
      available: true,
      version: '0.179.0',
      authStatus: 'ready',
    });
  });

  it('says whose account it is, without having a token renewed', async () => {
    const ctx = setup({
      loginExit: 0,
      account: { type: 'chatgpt', email: 'sam@example.com', planType: 'plus' },
    });
    const health = await ctx.adapter.probe();
    expect(health.account).toEqual({ email: 'sam@example.com', plan: 'plus' });
    const asked = ctx.readTranscript().flatMap((entry) => entry.recv ?? []);
    expect(asked.find(({ method }) => method === 'account/read')?.params).toEqual({
      refreshToken: false,
    });
    expect(asked.some(({ method }) => /thread|turn/.test(method ?? ''))).toBe(false);
  });

  it.each([
    ['an API key', { account: { type: 'apiKey' } }],
    ['a plan it does not know', { account: { type: 'chatgpt', planType: 'unknown' } }],
    ['an older Codex', {}],
  ])('is ready without an account with %s', async (_what, scenario) => {
    const health = await setup({ loginExit: 0, ...scenario }).adapter.probe();
    expect(health.authStatus).toBe('ready');
    expect(health.account).toBeUndefined();
  });

  it('is ready without an account with a Codex that never answers', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ctx = setup({ loginExit: 0, accountHangs: true });
    const probe = ctx.adapter.probe();
    await waitFor(() => ctx.received('account/read').length > 0);
    vi.advanceTimersByTime(3000);
    const health = await probe;
    expect(health.authStatus).toBe('ready');
    expect(health.account).toBeUndefined();
  });

  it('reports unauthenticated when `codex login status` fails', async () => {
    const ctx = setup({ loginExit: 1 });
    const health = await ctx.adapter.probe();
    expect(health.authStatus).toBe('unauthenticated');
    expect(health.detail).toMatchObject({
      code: 'health_not_signed_in',
      params: { provider: 'ChatGPT' },
    });
  });

  it('reports unknown when the login check times out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ctx = setup({ loginHang: true });
    const probe = ctx.adapter.probe();
    await waitFor(() => ctx.readTranscript().some((entry) => entry.login));
    vi.advanceTimersByTime(5000);
    const health = await probe;
    expect(health.authStatus).toBe('unknown');
    expect(health.available).toBe(true);
  });

  it('reports a missing binary', async () => {
    const adapter = new CodexAppServerProviderAdapter({
      binaryPath: join(ROOT, 'no-such-codex'),
    });
    const health = await adapter.probe();
    expect(health).toMatchObject({ authStatus: 'missing_binary', available: false });
  });

  it('lists visible models with the default and vision support, then caches them', async () => {
    const ctx = setup({});
    const first = await ctx.adapter.listModels();
    expect(first).toEqual({
      providerId: 'codex_cli',
      models: [
        { id: 'gpt-a', label: 'GPT A', description: 'Fast', supportsVision: false },
        {
          id: 'gpt-b',
          label: 'GPT B',
          description: 'Smart',
          supportsVision: true,
          efforts: ['low', 'high'],
          defaultEffort: 'high',
        },
      ],
      defaultModelId: 'gpt-b',
      supportsCustomModel: false,
    });
    // Of one that sees no pictures, no places in them are asked for.
    expect(ctx.adapter.countsPlaces('gpt-a')).toBeNull();
    expect([undefined, 'gpt-b', 'gpt-new'].map((id) => ctx.adapter.countsPlaces(id)?.in)).toEqual([
      'pixels',
      'pixels',
      'pixels',
    ]);
    const spawns = () => ctx.readTranscript().filter((entry) => entry.spawn).length;
    expect(spawns()).toBe(1);
    await ctx.adapter.listModels();
    expect(spawns()).toBe(1);
    await ctx.adapter.listModels({ forceRefresh: true });
    expect(spawns()).toBe(2);
  });
});

describe('Codex default model', () => {
  it('is told when a chat is the first to list the models', async () => {
    let changes = 0;
    const ctx = setup({ turn: 'text' }, { onDefaultModelChanged: () => changes++ });
    const { handle } = await runTurn(ctx.adapter, baseRequest(ctx));
    await handle.done;
    expect(changes).toBe(1);
    expect((await ctx.adapter.listModels()).defaultModelId).toBe('gpt-b');
    expect(changes).toBe(1);
  });
});

describe('Codex adapter helpers', () => {
  it('runs the choice, else the defaults the picker shows', () => {
    const list = {
      models: [{ id: 'gpt-x', label: 'GPT X', efforts: ['low', 'high'], defaultEffort: 'low' }],
      defaultModelId: 'gpt-x',
    };
    expect(resolveCodexTurnModel({}, list)).toEqual({ model: 'gpt-x', effort: 'low' });
    expect(resolveCodexTurnModel({ effort: 'high' }, list).effort).toBe('high');
    expect(resolveCodexTurnModel({ effort: 'max' }, list).effort).toBe('low');
    expect(resolveCodexTurnModel({ model: 'gone', effort: 'max' }, list)).toEqual({
      model: 'gone',
      effort: 'max',
    });
    expect(resolveCodexTurnModel({}, null)).toEqual({ model: undefined, effort: undefined });
  });

  it('parses versions', () => {
    expect(parseCodexVersion('codex-cli 0.179.0\n')).toBe('0.179.0');
    expect(parseCodexVersion('weird')).toBe('weird');
  });

  it('detects the textGeneration lane, falling back to the request shape', () => {
    const base = {
      turnId: 'tg_1',
      threadId: 'tg_1',
      sessionId: null,
      mcpServer: undefined,
    } as unknown as ProviderTurnRequest;
    expect(isCodexOneShotRequest({ ...base, lane: 'textGeneration' })).toBe(true);
    expect(isCodexOneShotRequest({ ...base, lane: 'thread' })).toBe(false);
    expect(isCodexOneShotRequest({ ...base, lane: undefined })).toBe(true);
    expect(isCodexOneShotRequest({ ...base, lane: undefined, threadId: 'thread_1' })).toBe(false);
  });

  it('builds a config with no MCP section when there is nothing to disable or add', () => {
    expect(buildCodexThreadConfig({ ambientMcpServerNames: [] }).mcp_servers).toBeUndefined();
  });

  it('searches only OpenAI’s own index, and only when allowed', () => {
    const search = (webSearch?: boolean) =>
      buildCodexThreadConfig({ ambientMcpServerNames: [], webSearch }).web_search;
    expect([search(), search(false), search(true)]).toEqual(['disabled', 'disabled', 'cached']);
  });

  it('classifies error text without codexErrorInfo', () => {
    expect(classifyCodexError('You have hit your usage limit')).toBe('quota_exceeded');
    expect(classifyCodexError('429 Too Many Requests')).toBe('rate_limited');
    expect(classifyCodexError('Not logged in')).toBe('auth_error');
    expect(classifyCodexError('boom')).toBe('provider_error');
    expect(
      classifyCodexError({ message: 'x', codexErrorInfo: 'organizationSpendLimitExceeded' }),
    ).toBe('quota_exceeded');
  });

  it('lists every path a file change touches, rename destinations included', () => {
    expect(
      codexFileChangeTargets([
        { path: 'a.md', kind: { type: 'add' } },
        { path: 'b.md', kind: { type: 'update', move_path: '/home/x/.codex/AGENTS.md' } },
        { path: 'c.md', type: 'update', move_path: 'd.md' },
        { path: 'e.md', kind: { type: 'update', move_path: null } },
      ]),
    ).toEqual({
      targets: ['a.md', 'b.md', '/home/x/.codex/AGENTS.md', 'c.md', 'd.md', 'e.md'],
      labels: ['a.md', 'b.md → /home/x/.codex/AGENTS.md', 'c.md → d.md', 'e.md'],
      unrecognised: false,
    });
    expect(codexFileChangeTargets([{ path: 'a.md', kind: { type: 'chmod' } }]).unrecognised).toBe(
      true,
    );
    expect(codexFileChangeTargets([{ kind: { type: 'add' } }]).unrecognised).toBe(true);
  });

  it('only lets ordinary workspace files through the write policy', () => {
    const workspaceDir = join(ROOT, 'policy', 'data', 'workspaces', 'p');
    const protectedDataDir = join(ROOT, 'policy', 'data');
    mkdirSync(workspaceDir, { recursive: true });
    const check = (paths: string[]) =>
      evaluateCodexFileWrite({ paths, workspaceDir, protectedDataDir });
    expect(check([join(workspaceDir, 'scratch', 'a.md')])).toBeNull();
    expect(check(['scratch/b.md'])).toBeNull();
    expect(check([])).toMatch(/did not report/);
    expect(check([join(protectedDataDir, 'fairuz.sqlite')])).toMatch(/Fairuz storage/);
    expect(check(['/etc/passwd'])).toMatch(/outside the project workspace/);
    expect(check(['../escape.md'])).toMatch(/outside the project workspace/);
    expect(check(['AGENTS.md'])).toMatch(/protected file/);
    expect(check(['.codex/config.toml'])).toMatch(/hidden/);
    expect(check(['notes.sqlite-wal'])).toMatch(/protected file/);
  });
});

/** By the real clock, also while a test has another one. */
async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('waitFor timed out');
    await after(10);
  }
}
