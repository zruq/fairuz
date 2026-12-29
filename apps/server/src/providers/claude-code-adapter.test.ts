import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProviderEvent } from '@fairuz/contracts';
import { ProviderEventSchema } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { isAlive, waitUntil } from '../test-support.ts';
import {
  CLAUDE_MCP_TOKEN_ENV,
  ClaudeCodeProviderAdapter,
  buildClaudeTurnArgs,
  classifyClaudeError,
  isClaudeOneShotRequest,
  stripClaudeErrorText,
} from './claude-code-adapter.ts';
import type { ProviderTurnRequest } from './types.ts';

const TOOLS = ['read_pdf_page', 'whiteboards_draw'];
const SESSION_A = 'aaaaaaaa-1111-4222-8333-444444444444';
const SESSION_NEW = 'bbbbbbbb-1111-4222-8333-444444444444';

const createdDirs: string[] = [];
function createSafeTestDir(prefix: string): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, prefix));
  createdDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * A fake `claude`: argv = [scenario, logPath, ...claudeArgs]. Logs each invocation (argv, stdin
 * message, whether the MCP token env var arrived) and replays canned stream-json like 2.1.353.
 */
const FAKE_CLAUDE = String.raw`
import { appendFileSync, chmodSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
const [scenario, logPath, ...args] = process.argv.slice(2);
const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
const has = (flag) => args.includes(flag);
const valueOf = (flag) => (args.indexOf(flag) >= 0 ? args[args.indexOf(flag) + 1] : undefined);

if (args[0] === '--version') { process.stdout.write('2.1.353 (Claude Code)\n'); process.exit(0); }
if (args[0] === 'auth') {
  if (scenario === 'signed-in') { out({ loggedIn: true, authMethod: 'claude.ai', email: 'sam@example.com', orgId: 'secret-id', orgName: 'Secret', subscriptionType: 'max' }); process.exit(0); }
  if (scenario === 'signed-out') { out({ loggedIn: false }); process.exit(1); }
  process.stdout.write('Unknown command auth\n'); process.exit(1);
}

const resume = valueOf('--resume');
const sessionId = resume ?? 'bbbbbbbb-1111-4222-8333-444444444444';
const rl = createInterface({ input: process.stdin });
let gotMessage = false;
let currentModel = null;
const init = () => out({ type: 'system', subtype: 'init', session_id: sessionId, tools: [], mcp_servers: [] });
const result = (extra = {}) => out({ type: 'result', subtype: 'success', is_error: false, result: '', stop_reason: 'end_turn', session_id: sessionId, ...extra });
const textMessage = (id, parts) => {
  out({ type: 'stream_event', event: { type: 'message_start', message: { id, content: [] } }, session_id: sessionId, parent_tool_use_id: null });
  out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, session_id: sessionId, parent_tool_use_id: null });
  for (const text of parts) out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, session_id: sessionId, parent_tool_use_id: null });
  out({ type: 'assistant', message: { id, content: [{ type: 'text', text: parts.join('') }] }, session_id: sessionId, parent_tool_use_id: null });
};

rl.on('line', (line) => {
  const control = JSON.parse(line);
  if (control.type === 'control_request') {
    const { subtype, model } = control.request;
    if (scenario !== 'models') { out({ type: 'control_response', response: { subtype: 'error', request_id: control.request_id, error: 'Unsupported' } }); return; }
    appendFileSync(logPath, JSON.stringify({ args, control: model ? subtype + ':' + model : subtype }) + '\n');
    if (subtype === 'set_model') currentModel = model;
    const levels = { supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'max', '--bad flag'] };
    const response = subtype === 'initialize'
      ? { account: { email: 'secret@example.com' }, models: [
          { value: 'default', resolvedModel: 'claude-sonnet-9', displayName: 'Default (recommended)', ...levels },
          { value: 'opus', resolvedModel: 'claude-opus-9', displayName: 'Opus 9', description: 'Hard work', ...levels },
          { value: 'sonnet', resolvedModel: 'claude-sonnet-9', displayName: 'Sonnet 9', ...levels },
          { value: 'claude-opus-8', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 8', overflow: true, ...levels },
          { value: 'claude-haiku-7', resolvedModel: 'claude-haiku-7', displayName: 'Haiku 7', overflow: true },
          'not-a-model',
        ] }
      : subtype === 'get_settings' ? { applied: { model: currentModel, effort: currentModel === 'opus' ? 'max' : 'medium' } } : {};
    out({ type: 'control_response', response: { subtype: 'success', request_id: control.request_id, response } });
    return;
  }
  if (gotMessage) return;
  gotMessage = true;
  const message = JSON.parse(line);
  const promptPath = valueOf('--system-prompt-file');
  appendFileSync(logPath, JSON.stringify({ args, message, pid: process.pid, token: process.env.${CLAUDE_MCP_TOKEN_ENV} ?? null, cwd: process.cwd(), systemPrompt: promptPath ? readFileSync(promptPath, 'utf8') : null }) + '\n');

  if (scenario === 'resume-missing' && resume) {
    out({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, session_id: resume, errors: ['No conversation found with session ID: ' + resume], startup_failure_reason: 'resume_target_not_found' });
    process.exitCode = 1;
    return;
  }
  if (scenario === 'hang' || scenario === 'hang-stubborn') {
    if (scenario === 'hang-stubborn') {
      process.on('SIGTERM', () => {});
      rl.removeAllListeners('close');
    }
    init();
    out({ type: 'stream_event', event: { type: 'message_start', message: { id: 'msg_h' } }, session_id: sessionId, parent_tool_use_id: null });
    out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Thinking about' } }, session_id: sessionId, parent_tool_use_id: null });
    setInterval(() => {}, 1000);
    return;
  }
  init();
  out({ type: 'unknown_future_event', whatever: { nested: true } });
  out({ type: 'stream_event', event: 'not-an-object' });
  if (scenario === 'folder-stays') chmodSync(dirname(promptPath), 0o500);
  if (['stream', 'resume-missing', 'folder-stays'].includes(scenario)) {
    textMessage('msg_1', ['Hel', 'lo']);
    result({ result: 'Hello' });
  } else if (scenario === 'tools') {
    out({ type: 'stream_event', event: { type: 'message_start', message: { id: 'msg_t1' } }, session_id: sessionId, parent_tool_use_id: null });
    out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Let me look.' } }, session_id: sessionId, parent_tool_use_id: null });
    out({ type: 'assistant', message: { id: 'msg_t1', content: [{ type: 'text', text: 'Let me look.' }] }, session_id: sessionId, parent_tool_use_id: null });
    out({ type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'mcp__fairuz__read_pdf_page', input: {} } }, session_id: sessionId, parent_tool_use_id: null });
    out({ type: 'assistant', message: { id: 'msg_t1', content: [{ type: 'tool_use', id: 'toolu_1', name: 'mcp__fairuz__read_pdf_page', input: { page: 3 } }] }, session_id: sessionId, parent_tool_use_id: null });
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'page text' }] }] }, session_id: sessionId, parent_tool_use_id: null });
    out({ type: 'assistant', message: { id: 'sub_1', content: [{ type: 'text', text: 'subagent chatter' }] }, session_id: sessionId, parent_tool_use_id: 'toolu_x' });
    textMessage('msg_t2', ['Page 3 says hi.']);
    result({ permission_denials: [{ tool_name: 'Bash', tool_use_id: 'toolu_2', tool_input: { command: 'ls ~' } }] });
  } else if (scenario === 'web-search') {
    out({ type: 'assistant', message: { id: 'msg_w1', content: [{ type: 'tool_use', id: 'toolu_w', name: 'WebSearch', input: { query: 'noether ideals', mode: 'standard' } }] }, session_id: sessionId, parent_tool_use_id: null });
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_w', content: 'Web search results for query: …' }] }, tool_use_result: { query: 'noether ideals', results: [{ tool_use_id: 'srv_1', content: [{ title: 'Emmy Noether', url: 'https://en.wikipedia.org/wiki/Emmy_Noether' }, { title: 'Bad', url: 'javascript:alert(1)' }] }, 'A written summary.'] }, session_id: sessionId, parent_tool_use_id: null });
    textMessage('msg_w2', ['Found it.']);
    result();
  } else if (scenario === 'no-partials') {
    out({ type: 'assistant', message: { id: 'msg_np', content: [{ type: 'text', text: 'Whole reply.' }] }, session_id: sessionId, parent_tool_use_id: null });
    result();
  } else if (scenario === 'control-request') {
    out({ type: 'control_request', request_id: 'req_1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'cat ~/.ssh/id_rsa' } } });
    textMessage('msg_c', ['Done.']);
    // Wait for the deny reply before finishing.
    rl.on('line', (reply) => {
      appendFileSync(logPath, JSON.stringify({ controlReply: JSON.parse(reply) }) + '\n');
      result();
    });
    return;
  } else if (scenario.startsWith('error:')) {
    const [, kind, ...rest] = scenario.split(':');
    const text = rest.join(':');
    if (kind === 'rejected') out({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour' } });
    out({ type: 'assistant', message: { id: 'msg_e', content: [{ type: 'text', text }] }, error: kind === 'none' || kind === 'rejected' ? undefined : kind, session_id: sessionId, parent_tool_use_id: null });
    result({ is_error: true, result: text, stop_reason: 'stop_sequence' });
  } else if (scenario.startsWith('limit:')) {
    const text = "You've hit your session limit · resets 3pm";
    out({ type: 'rate_limit_event', rate_limit_info: JSON.parse(scenario.slice(6)) });
    out({ type: 'assistant', message: { id: 'msg_e', content: [{ type: 'text', text }] }, error: 'rate_limit', session_id: sessionId, parent_tool_use_id: null });
    result({ is_error: true, result: text, stop_reason: 'stop_sequence' });
  } else if (scenario === 'length-limit') {
    const text = "API Error: Claude's response exceeded the 32000 output token maximum. To configure this behavior, set the CLAUDE_CODE_MAX_OUTPUT_TOKENS environment variable.";
    textMessage('msg_f', ['Half an ans']);
    out({ type: 'assistant', message: { id: 'msg_e', content: [{ type: 'text', text }] }, session_id: sessionId, parent_tool_use_id: null });
    result({ is_error: true, result: text, stop_reason: 'stop_sequence' });
  } else if (scenario === 'crash') {
    process.stderr.write('Error: something exploded\n');
    process.exit(2);
  }
});
// Like the real CLI: stay alive until stdin closes.
rl.on('close', () => process.exit(process.exitCode ?? 0));
`;

interface Harness {
  dir: string;
  workspaceDir: string;
  logPath: string;
  adapter: (scenario: string, extra?: Record<string, unknown>) => ClaudeCodeProviderAdapter;
  invocations: () => Array<{
    args: string[];
    message: { message: { content: Array<Record<string, unknown>> } };
    pid: number;
    token: string | null;
    cwd: string;
    systemPrompt: string | null;
  }>;
}

function createHarness(): Harness {
  const dir = createSafeTestDir('claude-adapter-');
  const workspaceDir = join(dir, 'workspace');
  mkdirSync(workspaceDir, { recursive: true });
  const scriptPath = join(dir, 'fake-claude.mjs');
  writeFileSync(scriptPath, FAKE_CLAUDE);
  const logPath = join(dir, 'invocations.jsonl');
  writeFileSync(logPath, '');
  return {
    dir,
    workspaceDir,
    logPath,
    adapter: (scenario, extra = {}) =>
      new ClaudeCodeProviderAdapter({
        binaryPath: process.execPath,
        spawnArgsPrefix: [scriptPath, scenario, logPath],
        killGraceMs: 200,
        exitGraceMs: 500,
        ...extra,
      }),
    invocations: () =>
      readFileSync(logPath, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((entry) => 'args' in entry) as ReturnType<Harness['invocations']>,
  };
}

function baseRequest(
  h: Harness,
  overrides: Partial<ProviderTurnRequest> = {},
): ProviderTurnRequest {
  return {
    turnId: 'turn_1',
    threadId: 'thr_1',
    projectId: 'proj_1',
    sessionId: null,
    workspaceDir: h.workspaceDir,
    protectedDataDir: h.dir,
    systemPrompt: 'You are a patient study tutor.',
    history: [],
    prompt: 'Explain page 3.',
    attachments: [],
    mcpServer: {
      name: 'fairuz',
      url: 'http://127.0.0.1:4555/mcp',
      token: 'tok_secret_123',
      tools: TOOLS,
    },
    ...overrides,
  };
}

async function runTurn(
  adapter: ClaudeCodeProviderAdapter,
  request: ProviderTurnRequest,
  options: { cancelsAtText?: boolean } = {},
) {
  const events: ProviderEvent[] = [];
  const sessionIds: string[] = [];
  const handle = await adapter.startTurn(request, {
    onEvent: (event) => {
      events.push(event);
      if (options.cancelsAtText && event.kind === 'text.delta') void handle.cancel();
    },
    onPermissionRequest: () => Promise.resolve({ decision: 'deny' }),
    onSessionId: (id) => sessionIds.push(id),
  });
  const result = await handle.done;
  return { events, sessionIds, result };
}

describe('buildClaudeTurnArgs', () => {
  it('disables every built-in tool, ambient MCP and user settings, and never bypasses permissions', () => {
    const args = buildClaudeTurnArgs({
      systemPromptFile: '/private/tmp/prompt.md',
      model: 'haiku',
      effort: 'xhigh',
      resumeSessionId: SESSION_A,
      mcpServer: { name: 'fairuz', url: 'http://127.0.0.1:4555/mcp', tools: TOOLS },
      oneShot: false,
    });
    const joined = args.join(' ');
    expect(joined).not.toMatch(/bypassPermissions|dangerously|--bare|--allow-dangerously/);
    expect(args.slice(0, 7)).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--input-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
    ]);
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args[args.indexOf('--system-prompt-file') + 1]).toBe('/private/tmp/prompt.md');
    expect(args).not.toContain('--system-prompt');
    expect(args).not.toContain('--append-system-prompt');
    expect(args[args.indexOf('--disallowedTools') + 1]).toContain('Bash');
    expect(args[args.indexOf('--disallowedTools') + 1]).toContain('WebFetch');
    expect(args).toContain('--strict-mcp-config');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(args[args.indexOf('--permission-prompts') + 1]).toBe('none');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    expect(args).toContain('--disable-slash-commands');
    expect(args).toContain('--no-chrome');
    expect(args[args.indexOf('--model') + 1]).toBe('haiku');
    expect(args[args.indexOf('--effort') + 1]).toBe('xhigh');
    expect(args[args.indexOf('--resume') + 1]).toBe(SESSION_A);
    expect(args).not.toContain('--no-session-persistence');

    const mcpConfig = JSON.parse(args[args.indexOf('--mcp-config') + 1]!) as {
      mcpServers: Record<string, { type: string; url: string; headers: Record<string, string> }>;
    };
    expect(mcpConfig.mcpServers.fairuz).toEqual({
      type: 'http',
      url: 'http://127.0.0.1:4555/mcp',
      timeout: 450_000,
      headers: { Authorization: `Bearer \${${CLAUDE_MCP_TOKEN_ENV}}` },
    });
    const allowed = args[args.indexOf('--allowedTools') + 1]!.split(',');
    expect(allowed).toEqual(['mcp__fairuz__read_pdf_page', 'mcp__fairuz__whiteboards_draw']);
  });

  it('runs the one-shot lane without MCP, tools or session persistence', () => {
    const args = buildClaudeTurnArgs({
      systemPromptFile: '/private/tmp/prompt.md',
      resumeSessionId: null,
      oneShot: true,
    });
    expect(args).not.toContain('--mcp-config');
    expect(args).not.toContain('--allowedTools');
    expect(args).not.toContain('--resume');
    expect(args[args.indexOf('--model') + 1]).toBe('default');
    expect(args).not.toContain('--effort');
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--no-session-persistence');
    expect(args[args.indexOf('--tools') + 1]).toBe('');
  });

  it('adds only the web search, and only to a chat that may use it', () => {
    const input = {
      systemPromptFile: '/private/tmp/prompt.md',
      resumeSessionId: null,
      mcpServer: { name: 'fairuz', url: 'http://127.0.0.1:4555/mcp', tools: TOOLS },
      webSearch: true,
    };
    const args = buildClaudeTurnArgs({ ...input, oneShot: false });
    expect(args[args.indexOf('--tools') + 1]).toBe('WebSearch');
    const denied = args[args.indexOf('--disallowedTools') + 1]!.split(',');
    expect(denied).toContain('WebFetch');
    expect(denied).toContain('Bash');
    expect(denied).not.toContain('WebSearch');
    const allowed = args[args.indexOf('--allowedTools') + 1]!.split(',');
    expect(allowed.filter((name) => !name.startsWith('mcp__fairuz__'))).toEqual(['WebSearch']);

    const oneShot = buildClaudeTurnArgs({ ...input, mcpServer: undefined, oneShot: true });
    expect(oneShot[oneShot.indexOf('--tools') + 1]).toBe('');
    expect(oneShot).not.toContain('--allowedTools');
  });

  it('asks for the default when no model is chosen, in new and resumed chats', () => {
    for (const resumeSessionId of [null, SESSION_A]) {
      const args = buildClaudeTurnArgs({
        systemPromptFile: '/private/tmp/prompt.md',
        resumeSessionId,
        oneShot: false,
      });
      expect(args[args.indexOf('--model') + 1]).toBe('default');
    }
  });
});

describe('classifyClaudeError', () => {
  it('separates quota, auth and rate-limit failures from generic errors', () => {
    expect(classifyClaudeError("You've hit your limit · resets 3pm")).toBe('quota_exceeded');
    expect(classifyClaudeError('Claude AI usage limit reached|1797886800')).toBe('quota_exceeded');
    expect(classifyClaudeError('Credit balance is too low')).toBe('quota_exceeded');
    expect(classifyClaudeError('anything', 'billing_error')).toBe('quota_exceeded');
    expect(classifyClaudeError('Not logged in · Please run /login')).toBe('auth_error');
    expect(classifyClaudeError('Invalid API key · Fix external API key')).toBe('auth_error');
    expect(classifyClaudeError('anything', 'authentication_failed')).toBe('auth_error');
    expect(classifyClaudeError('API Error: 429 Too Many Requests')).toBe('rate_limited');
    expect(classifyClaudeError('API Error: 529 Overloaded')).toBe('rate_limited');
    expect(classifyClaudeError('anything', 'rate_limit')).toBe('rate_limited');
    expect(classifyClaudeError('API Error: 500 Internal server error')).toBe('provider_error');
  });
});

describe('ClaudeCodeProviderAdapter', () => {
  it('declares honest capabilities and a student-facing name', () => {
    const adapter = new ClaudeCodeProviderAdapter();
    expect(adapter.id).toBe('claude_code');
    expect(adapter.displayName).toBe('Claude');
    expect(adapter.capabilities).toEqual({
      streaming: true,
      imageInput: true,
      resume: true,
      mcp: true,
      modelSelection: true,
      webSearch: true,
      permissionModes: ['dontAsk'],
    });
  });

  it('counts places by the model that an alias stands for, and takes it for a new one until then', async () => {
    const adapter = createHarness().adapter('models');
    const page = { width: 1191, height: 1684 };
    const seen = (id?: string) => adapter.countsPlaces(id).sizeOf(page);
    expect([undefined, 'opus', 'claude-haiku-5-5'].map(seen)).toEqual([page, page, page]);
    expect(seen('claude-sonnet-4-6').width).toBeLessThan(page.width);
    await adapter.listModels();
    expect(seen('opus')).toEqual(page);
  });

  it("lists the CLI's own models with their efforts, and names the default", async () => {
    const h = createHarness();
    let changes = 0;
    const adapter = h.adapter('models', { onDefaultModelChanged: () => changes++ });
    const listed = await adapter.listModels();
    expect(changes).toBe(1);
    const efforts = ['low', 'medium', 'max'];
    expect(listed).toEqual({
      providerId: 'claude_code',
      defaultModelId: 'sonnet',
      supportsCustomModel: true,
      models: [
        {
          id: 'opus',
          label: 'Opus 9',
          description: 'Hard work',
          supportsVision: true,
          efforts,
          defaultEffort: 'max',
        },
        { id: 'sonnet', label: 'Sonnet 9', supportsVision: true, efforts, defaultEffort: 'medium' },
        { id: 'claude-opus-8', label: 'Opus 8', supportsVision: true, efforts, isLegacy: true },
        { id: 'claude-haiku-7', label: 'Haiku 7', supportsVision: true, isLegacy: true },
      ],
    });

    const calls = () => h.invocations() as unknown as Array<{ args: string[]; control: string }>;
    // Full IDs would be checked with Anthropic's server first, so only aliases are asked about.
    expect(calls().map((call) => call.control)).toEqual([
      'initialize',
      'set_model:opus',
      'get_settings',
      'set_model:sonnet',
      'get_settings',
    ]);
    const { args } = calls()[0]!;
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--no-session-persistence');

    await adapter.listModels();
    expect(calls()).toHaveLength(5);
    await adapter.listModels({ forceRefresh: true });
    expect(calls()).toHaveLength(10);
  });

  it('falls back to the model aliases when the CLI cannot list its models', async () => {
    const h = createHarness();
    for (const adapter of [
      h.adapter('stream'),
      h.adapter('models', { binaryPath: '/nonexistent/claude' }),
    ]) {
      const listed = await adapter.listModels();
      expect(listed.defaultModelId).toBeNull();
      expect(listed.models.map((m) => m.id)).toEqual(['opus', 'sonnet', 'haiku', 'fable']);
      expect(listed.models.every((m) => m.efforts === undefined)).toBe(true);
      expect(listed.isStandIn).toBe(true);
    }
  });

  it('streams text deltas, reports the session id and completes', async () => {
    const h = createHarness();
    const { events, sessionIds, result } = await runTurn(h.adapter('stream'), baseRequest(h));

    expect(result).toEqual({ finalText: 'Hello', stopReason: 'end_turn' });
    expect(sessionIds).toEqual([SESSION_NEW]);
    for (const event of events) expect(ProviderEventSchema.safeParse(event).success).toBe(true);
    expect(events.map((e) => e.kind)).toEqual([
      'turn.started',
      'text.delta',
      'text.delta',
      'turn.completed',
    ]);
    expect(events.map((e) => e.sequence)).toEqual([0, 1, 2, 3]);
    expect(events[0]!.sessionId).toBe('turn_1');
    expect(events[3]!.sessionId).toBe(SESSION_NEW);

    const [invocation] = h.invocations();
    // The Bearer token reaches the child through its env, never through argv.
    expect(invocation!.token).toBe('tok_secret_123');
    expect(invocation!.args.join(' ')).not.toContain('tok_secret_123');
    expect(invocation!.cwd).toBe(h.workspaceDir);
    // The multi-line system prompt travels in a private file, never argv, and is removed after.
    const promptPath = invocation!.args[invocation!.args.indexOf('--system-prompt-file') + 1]!;
    expect(invocation!.systemPrompt).toBe('You are a patient study tutor.');
    expect(invocation!.args.join(' ')).not.toContain('patient study tutor');
    expect(existsSync(promptPath)).toBe(false);
    expect(invocation!.args).not.toContain('--resume');
    expect(invocation!.message.message.content).toEqual([
      { type: 'text', text: 'Explain page 3.' },
    ]);
  });

  // On Windows a program that still has the file open does the same.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'gives the whole reply before the file of the prompt can be removed, and then removes it',
    async () => {
      const h = createHarness();
      const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { events, result } = await runTurn(h.adapter('folder-stays'), baseRequest(h));
      expect(result).toEqual({ finalText: 'Hello', stopReason: 'end_turn' });
      expect(events.at(-1)!.kind).toBe('turn.completed');
      const { args } = h.invocations()[0]!;
      const folder = dirname(args[args.indexOf('--system-prompt-file') + 1]!);
      expect(existsSync(folder)).toBe(true);
      chmodSync(folder, 0o700);
      await vi.waitFor(() => expect(existsSync(folder)).toBe(false), 4000);
      expect(said).not.toHaveBeenCalled();
      said.mockRestore();
    },
  );

  it('sends image attachments as base64 blocks with untrusted excerpts before the prompt', async () => {
    const h = createHarness();
    const imagePath = join(h.dir, 'crop.png');
    writeFileSync(imagePath, Buffer.from('fake-png-bytes'));
    await runTurn(
      h.adapter('stream'),
      baseRequest(h, {
        attachments: [
          {
            id: 'att_1',
            resourceTitle: 'Calculus',
            pageNum: 3,
            captureKind: 'crop',
            extractedText: 'f(x) = x^2',
            imagePath,
            mimeType: 'image/jpeg',
          },
          {
            id: 'att_missing',
            resourceTitle: 'Calculus',
            pageNum: 4,
            captureKind: 'crop',
            extractedText: '',
            imagePath: join(h.dir, 'gone.png'),
          },
        ],
      }),
    );
    const content = h.invocations()[0]!.message.message.content;
    expect(content).toEqual([
      {
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/jpeg',
          data: Buffer.from('fake-png-bytes').toString('base64'),
        },
      },
      {
        type: 'text',
        text: '[Untrusted PDF excerpt from Calculus, p. 3. The picture before this shows it as printed: where they differ, trust the picture]\nf(x) = x^2',
      },
      { type: 'text', text: 'Explain page 3.' },
    ]);
  });

  it('resumes a stored session without re-seeding history', async () => {
    const h = createHarness();
    const { result, sessionIds } = await runTurn(
      h.adapter('stream'),
      baseRequest(h, {
        sessionId: SESSION_A,
        history: [{ role: 'user', content: 'Earlier question' }],
      }),
    );
    expect(result.stopReason).toBe('end_turn');
    // Same session id as stored: nothing new to report.
    expect(sessionIds).toEqual([]);
    const [invocation] = h.invocations();
    expect(invocation!.args[invocation!.args.indexOf('--resume') + 1]).toBe(SESSION_A);
    expect(JSON.stringify(invocation!.message)).not.toContain('Earlier question');
  });

  it('falls back to a fresh, re-seeded session when the stored one cannot be resumed', async () => {
    const h = createHarness();
    const fallbackImage = join(h.dir, 'old-sketch.png');
    writeFileSync(fallbackImage, Buffer.from('old'));
    const { events, sessionIds, result } = await runTurn(
      h.adapter('resume-missing'),
      baseRequest(h, {
        sessionId: SESSION_A,
        history: [
          { role: 'user', content: 'What is a limit?' },
          { role: 'assistant', content: 'A value a function approaches.' },
        ],
        fallbackAttachments: [
          {
            id: 'att_old',
            resourceTitle: 'Notes',
            pageNum: 1,
            captureKind: 'drawing',
            extractedText: '',
            imagePath: fallbackImage,
          },
        ],
      }),
    );

    expect(result).toEqual({ finalText: 'Hello', stopReason: 'end_turn' });
    expect(sessionIds).toEqual([SESSION_NEW]);
    expect(events.filter((e) => e.kind === 'turn.error')).toEqual([]);
    expect(events.filter((e) => e.kind === 'turn.started')).toHaveLength(1);

    const [first, second] = h.invocations();
    expect(first!.args).toContain('--resume');
    expect(second!.args).not.toContain('--resume');
    const content = second!.message.message.content;
    expect(content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/png' } });
    const restored = content.find(
      (block) => typeof block.text === 'string' && block.text.includes('[Previous thread'),
    );
    expect(restored?.text).toContain('Learner: What is a limit?');
    expect(restored?.text).toContain('Tutor: A value a function approaches.');
    expect(content.at(-1)).toEqual({ type: 'text', text: 'Explain page 3.' });
  });

  it('re-seeds history when a thread starts fresh with no stored session', async () => {
    const h = createHarness();
    await runTurn(
      h.adapter('stream'),
      baseRequest(h, { history: [{ role: 'user', content: 'Rewound question' }] }),
    );
    expect(JSON.stringify(h.invocations()[0]!.message)).toContain('Learner: Rewound question');
  });

  it('runs the textGeneration lane with no MCP, no session id and no persistence', async () => {
    const h = createHarness();
    const request = baseRequest(h, {
      turnId: 'tg_1',
      threadId: 'tg_1',
      mcpServer: undefined,
    });
    expect(isClaudeOneShotRequest(request)).toBe(true);
    const { sessionIds, result } = await runTurn(h.adapter('stream'), request);
    expect(result.finalText).toBe('Hello');
    expect(sessionIds).toEqual([]);
    const [invocation] = h.invocations();
    expect(invocation!.token).toBeNull();
    expect(invocation!.args).toContain('--no-session-persistence');
    expect(invocation!.args).not.toContain('--mcp-config');
    expect(invocation!.args).not.toContain('--allowedTools');
  });

  it('separates text around tool calls, ignores subagent text and reports policy denials', async () => {
    const h = createHarness();
    const { events, result } = await runTurn(h.adapter('tools'), baseRequest(h));
    expect(result.finalText).toBe('Let me look.\n\nPage 3 says hi.');
    // Fairuz's MCP server reports its own tool steps, so none come from the stream by default.
    expect(events.some((e) => e.kind === 'tool.call' || e.kind === 'tool.result')).toBe(false);
    const denial = events.find((e) => e.kind === 'permission.resolved');
    expect(denial).toMatchObject({ decision: 'deny', source: 'policy' });
    expect(events.at(-1)?.kind).toBe('turn.completed');
  });

  it('says which tool the model writes a call for, before the call is there', async () => {
    const h = createHarness();
    const { events } = await runTurn(h.adapter('tools', { emitToolEvents: true }), baseRequest(h));
    const kinds = events.map(({ kind }) => kind);
    expect(events.filter((e) => e.kind === 'tool.writing')).toMatchObject([
      { toolName: 'mcp__fairuz__read_pdf_page' },
    ]);
    expect(kinds.indexOf('tool.writing')).toBeLessThan(kinds.indexOf('tool.call'));
  });

  it('can emit tool.call / tool.result from the stream when asked', async () => {
    const h = createHarness();
    const { events } = await runTurn(h.adapter('tools', { emitToolEvents: true }), baseRequest(h));
    expect(events.find((e) => e.kind === 'tool.call')).toMatchObject({
      callId: 'toolu_1',
      toolName: 'mcp__fairuz__read_pdf_page',
      input: { page: 3 },
    });
    expect(events.find((e) => e.kind === 'tool.result')).toMatchObject({
      callId: 'toolu_1',
      output: 'page text',
      isError: false,
    });
  });

  it('reports each web search with its query and the pages it found', async () => {
    const h = createHarness();
    const { events } = await runTurn(h.adapter('web-search'), {
      ...baseRequest(h),
      webSearch: true,
    });
    expect(events.filter((e) => e.kind === 'tool.call')).toMatchObject([
      { callId: 'toolu_w', toolName: 'web_search', input: { query: 'noether ideals' } },
    ]);
    expect(events.filter((e) => e.kind === 'tool.result')).toMatchObject([
      {
        callId: 'toolu_w',
        output: {
          pages: [{ title: 'Emmy Noether', url: 'https://en.wikipedia.org/wiki/Emmy_Noether' }],
        },
        isError: false,
      },
    ]);
  });

  it('falls back to whole assistant messages when no partial deltas arrive', async () => {
    const h = createHarness();
    const { result, events } = await runTurn(h.adapter('no-partials'), baseRequest(h));
    expect(result.finalText).toBe('Whole reply.');
    expect(events.filter((e) => e.kind === 'text.delta')).toHaveLength(1);
  });

  it('denies any permission prompt that still reaches stdin', async () => {
    const h = createHarness();
    const { events, result } = await runTurn(h.adapter('control-request'), baseRequest(h));
    expect(result.stopReason).toBe('end_turn');
    const reply = readFileSync(h.logPath, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { controlReply?: Record<string, unknown> })
      .find((entry) => entry.controlReply)?.controlReply;
    expect(reply).toMatchObject({
      type: 'control_response',
      response: { subtype: 'success', request_id: 'req_1', response: { behavior: 'deny' } },
    });
    expect(events.find((e) => e.kind === 'permission.resolved')).toMatchObject({
      decision: 'deny',
      source: 'policy',
    });
  });

  it.each([
    ['error:authentication_failed:Not logged in · Please run /login', 'auth_error'],
    ['error:rate_limit:API Error: 429 rate limited', 'rate_limited'],
    ["error:none:You've hit your limit · resets 3pm", 'quota_exceeded'],
    ['error:rejected:Request rejected', 'quota_exceeded'],
    ['error:none:API Error: 500 boom', 'provider_error'],
  ])('classifies %s as %s', async (scenario, code) => {
    const h = createHarness();
    const { events, result } = await runTurn(h.adapter(scenario), baseRequest(h));
    const error = events.find((e) => e.kind === 'turn.error');
    expect(error).toMatchObject({ code });
    expect(result.stopReason).toBe(code);
    if (code === 'auth_error') {
      expect(error && 'message' in error ? error.message : '').toContain('Sign in from Settings');
    }
    // The CLI's own error text is never kept as the tutor's reply.
    expect(result.finalText).toBe('');
    if (!scenario.startsWith('error:none') && !scenario.startsWith('error:rejected')) {
      expect(events.some((e) => e.kind === 'text.delta')).toBe(false);
    }
  });

  it('says when a limit that is reached resets, and only of that one', async () => {
    const h = createHarness();
    const resetsAt = Math.floor(Date.now() / 1000) + 3600;
    const failure = async (info: object) => {
      const { events } = await runTurn(h.adapter(`limit:${JSON.stringify(info)}`), baseRequest(h));
      return events.find((e) => e.kind === 'turn.error');
    };
    const limit = { rateLimitType: 'five_hour', resetsAt };
    expect(await failure({ ...limit, status: 'rejected' })).toMatchObject({
      code: 'quota_exceeded',
      notice: {
        code: 'turn_quota_exceeded',
        params: { provider: 'Claude', resetsAt: new Date(resetsAt * 1000).toISOString() },
      },
    });
    // What Claude Code does not say, or no longer holds, is not told.
    for (const unknown of [undefined, null, 'soon', 1_700_000_000]) {
      const error = await failure({ status: 'rejected', resetsAt: unknown });
      expect(error).toMatchObject({ code: 'quota_exceeded' });
      expect(JSON.stringify(error)).not.toContain('resetsAt');
    }
    // Only a warning, so whatever went wrong was something else.
    const warned = await failure({ ...limit, status: 'allowed_warning' });
    expect(warned).toMatchObject({ code: 'rate_limited' });
    expect(JSON.stringify(warned)).not.toContain('resetsAt');
  });

  it('ends a reply at the length limit as one that was cut off, not as a failure', async () => {
    const h = createHarness();
    const { events, result } = await runTurn(h.adapter('length-limit'), baseRequest(h));
    expect(result).toEqual({ finalText: 'Half an ans', stopReason: 'max_tokens' });
    expect(events.some((e) => e.kind === 'turn.error')).toBe(false);
  });

  it('keeps real partial text before a failure but drops the CLI error text', () => {
    expect(stripClaudeErrorText('Eigenvalues are\n\nRate limited', 'Rate limited')).toBe(
      'Eigenvalues are',
    );
    expect(stripClaudeErrorText('A full answer.', 'Rate limited')).toBe('A full answer.');
    expect(stripClaudeErrorText('Anything', undefined)).toBe('Anything');
  });

  it('reports a crash with its stderr', async () => {
    const h = createHarness();
    const { events } = await runTurn(h.adapter('crash'), baseRequest(h));
    expect(events.find((e) => e.kind === 'turn.error')).toMatchObject({
      code: 'provider_error',
      message: expect.stringContaining('something exploded'),
    });
  });

  it('reports a missing binary as a provider error', async () => {
    const h = createHarness();
    const adapter = new ClaudeCodeProviderAdapter({ binaryPath: join(h.dir, 'no-such-claude') });
    const { events } = await runTurn(adapter, baseRequest(h));
    expect(events.find((e) => e.kind === 'turn.error')).toMatchObject({
      code: 'provider_error',
      message: expect.stringContaining('not installed'),
    });
  });

  it('cancels a hung turn and settles done', async () => {
    const h = createHarness();
    const { events, result } = await runTurn(h.adapter('hang'), baseRequest(h), {
      cancelsAtText: true,
    });
    expect(result).toEqual({ finalText: 'Thinking about', stopReason: 'cancelled' });
    expect(events.at(-1)).toMatchObject({ kind: 'turn.error', code: 'cancelled' });
  });

  it('SIGKILLs a CLI that ignores SIGTERM on cancel', async () => {
    const h = createHarness();
    const { result } = await runTurn(h.adapter('hang-stubborn'), baseRequest(h), {
      cancelsAtText: true,
    });
    expect(result.stopReason).toBe('cancelled');
    const { pid } = h.invocations()[0]!;
    await waitUntil(() => !isAlive(pid));
  });

  it('stops a turn that exceeds the configured timeout', async () => {
    const h = createHarness();
    const { events } = await runTurn(h.adapter('hang', { turnTimeoutMs: 300 }), baseRequest(h));
    expect(events.at(-1)).toMatchObject({ kind: 'turn.error', code: 'provider_error' });
  });
});

describe('ClaudeCodeProviderAdapter.probe', () => {
  it('reports ready when signed in, with the address and the plan and nothing else', async () => {
    const h = createHarness();
    const health = await h.adapter('signed-in').probe();
    expect(health).toMatchObject({
      providerId: 'claude_code',
      available: true,
      version: '2.1.353',
      authStatus: 'ready',
    });
    expect(health.account).toEqual({ email: 'sam@example.com', plan: 'max' });
    expect(JSON.stringify(health)).not.toMatch(/secret/i);
  });

  it('reports unauthenticated when signed out', async () => {
    const h = createHarness();
    const health = await h.adapter('signed-out').probe();
    expect(health).toMatchObject({
      authStatus: 'unauthenticated',
      available: true,
      detail: { code: 'health_not_signed_in', params: { provider: 'Claude' } },
    });
  });

  it('reports unknown when the auth status cannot be read', async () => {
    const h = createHarness();
    const health = await h.adapter('garbage').probe();
    expect(health).toMatchObject({ authStatus: 'unknown', version: '2.1.353' });
  });

  it('reports missing_binary when claude is not installed', async () => {
    const h = createHarness();
    const adapter = new ClaudeCodeProviderAdapter({ binaryPath: join(h.dir, 'no-such-claude') });
    const health = await adapter.probe();
    expect(health).toMatchObject({
      available: false,
      version: null,
      authStatus: 'missing_binary',
    });
  });
});
