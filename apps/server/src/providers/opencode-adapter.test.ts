import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import type { ProviderEvent, ServerMessage } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createTestDir, removeTestDir, waitUntil } from '../test-support.ts';
import { OpenCodeProviderAdapter } from './opencode-adapter.ts';
import {
  isTooOldOpenCode,
  OLDEST_OPENCODE,
  openCodeConfig,
  openCodeVersionIn,
} from './opencode-config.ts';
import type { ProviderTurnRequest, ToldCall } from './types.ts';

let dir = '';
/** Of all that a test set up, one after the other. */
const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const one of dirs.splice(0)) removeTestDir(one);
});

/**
 * Plays `opencode acp` as 2.6.7 answers (recorded 2026-12-26 with a stand-in model server), and writes
 * down what it is asked. `plan` says what is there and how the prompt goes.
 */
const CLI = `
import { appendFileSync, chmodSync, existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as after } from 'node:timers/promises';
const { log, plan } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { version, models, agent, sessions, reply, failure, retry, asks, hangs, lateModel, slowMs, slowSessionMs, isStuck, listWaits, turnsDown, unread, folderStays, settings, connected } = plan;
const note = (entry) => appendFileSync(log, JSON.stringify(entry) + '\\n');
if (process.argv.includes('--version')) { process.stdout.write(version + '\\n'); appendFileSync(log + '-versions', '.'); process.exit(0); }
const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT);
// Only with a server of its own, or it would use one of the learner's.
const says = !process.argv.includes('--standalone') ? null : process.argv.includes('debug') ? settings : process.argv.includes('auth') ? connected : null;
if (process.argv.includes('--standalone')) { note({ listed: process.argv.slice(3).join(' '), config }); if (says) process.stdout.write(JSON.stringify(says)); process.exit(0); }
const system = /^\\{file:(.*)\\}$/.exec(config.agents.fairuz.system ?? '')?.[1];
note({ started: true, config, prompt: system ? readFileSync(system, 'utf8') : null, noFree: process.env.OPENCODE_DISABLE_FREE_MODELS });
if (folderStays) chmodSync(dirname(system), 0o500);
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n');
const update = (sessionId, update) => send({ method: 'session/update', params: { sessionId, update } });
// What it says a session has. Without a choice of its own it runs the one it ran last (\`ran\`).
let chosen = plan.current ?? Object.keys(models)[0];
let own = null;
let effort = 'default';
let mode = agent ?? config.default_agent;
let tries = 0;
let waiting = null;
const options = () => {
  const levels = models[chosen]?.efforts ?? [];
  return [
    { id: 'model', type: 'select', currentValue: chosen, options: Object.entries(models).map(([value, { name }]) => ({ value, name })) },
    ...(levels.length ? [{ id: 'effort', type: 'select', currentValue: effort, options: [...levels, 'default'].map((value) => ({ value, name: value })) }] : []),
    { id: 'mode', type: 'select', currentValue: mode, options: [{ value: 'fairuz', name: 'fairuz' }, { value: 'build', name: 'Build' }] },
  ];
};
createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params, result } = JSON.parse(line);
  note({ method, params, ...(result ? { result } : {}) });
  const answer = (result) => send({ id, result });
  const refuse = (error) => send({ id, error });
  if (method === 'initialize') answer({ protocolVersion: 1 });
  else if (method === 'session/new') {
    if (!Object.keys(models).length) return setTimeout(() => refuse({ code: -32603, message: 'Internal error: No models are available', data: { errorName: 'CatalogNotReady' } }), slowMs ?? 0);
    setTimeout(() => answer({ sessionId: 'ses_new', configOptions: options() }), slowSessionMs ?? 0);
  } else if (method === 'session/resume') {
    if (!(sessions ?? []).includes(params.sessionId)) return refuse({ code: -32602, message: 'Invalid params: session not found', data: { sessionId: params.sessionId } });
    answer({ configOptions: options() });
  } else if (method === 'session/set_config_option') {
    if (isStuck) return;
    while (listWaits && !existsSync(log + '-goes-on')) await after(5);
    if (params.configId === 'model') {
      const isThere = models[params.value] && !(lateModel === params.value && tries++ < 2);
      if (!isThere) return refuse({ code: -32602, message: 'Invalid params: model not found', data: { providerId: 'x', modelId: params.value } });
      chosen = own = params.value; effort = 'default';
    } else if (params.configId === 'effort') effort = params.value;
    else if (!plan.keepsAgent) mode = params.value;
    answer({ configOptions: options() });
  } else if (method === 'session/cancel') send({ id: waiting, result: { stopReason: 'cancelled' } });
  else if (method === 'session/delete') answer({});
  else if (method === 'session/prompt') {
    const sessionId = params.sessionId;
    note({ ran: own ?? plan.ran ?? chosen });
    if (retry) {
      const tell = (value) => update(sessionId, { sessionUpdate: 'session_info_update', _meta: { 'opencode/retry': value } });
      const fail = () => tell({ attempt: 2, nextRetryAt: new Date(Date.now() + 150).toISOString(), error: retry });
      // As each try begins and ends.
      setInterval(() => { tell(null); fail(); }, 150);
      return fail();
    }
    if (hangs) { waiting = id; return; }
    if (asks) send({ id: 'ask', method: 'session/request_permission', params: { sessionId, toolCall: { name: 'read' }, options: [{ optionId: 'once', kind: 'allow_once', name: 'Allow once' }] } });
    if (failure) return refuse(failure);
    update(sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Hm.' } });
    update(sessionId, { sessionUpdate: 'tool_call', toolCallId: 'c1', name: 'fairuz_read_pdf_page', status: 'pending', rawInput: {} });
    if (unread) {
      update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'failed', title: 'fairuz_read_pdf_page', content: [{ type: 'content', content: { type: 'text', text: 'The tool input is not valid JSON.\\n\\nInput excerpt (first ' + unread.length + ' of 900 characters):\\n' + unread } }] });
    }
    if (turnsDown) {
      const said = (text) => ({ type: 'content', content: { type: 'text', text } });
      update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'in_progress', title: 'fairuz_read_pdf_page', rawInput: turnsDown });
      update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'failed', title: 'fairuz_read_pdf_page', rawInput: turnsDown, content: [said('Invalid arguments for tool "fairuz_read_pdf_page":\\n- pageNum: Missing key\\n\\nArguments provided:\\n' + JSON.stringify(turnsDown) + '\\n\\nUpdate the arguments and call the tool again.')] });
    }
    if (config.agents.fairuz.permissions.some(({ action }) => action === 'websearch')) {
      const search = (rest) => update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'w1', ...rest });
      search({ sessionUpdate: 'tool_call', name: 'websearch', status: 'pending', rawInput: {} });
      search({ status: 'in_progress', rawInput: { query: 'moons of Vrill' } });
      search({ status: 'completed', content: [{ type: 'content', content: { type: 'text', text: '## [Vrill](https://vrill.example/)\\n\\nTwo of them.' } }] });
    }
    for (const text of reply) update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
    setTimeout(() => answer({ stopReason: plan.stopReason ?? 'end_turn' }), 20);
  }
});
`;

interface Plan {
  version?: string;
  models?: Record<string, { name: string; efforts?: string[] }>;
  /** The model a session says it has, the one it ran last, and its agent when not ours. */
  current?: string;
  ran?: string;
  agent?: string;
  keepsAgent?: boolean;
  sessions?: string[];
  reply?: string[];
  stopReason?: string;
  failure?: object;
  retry?: object;
  asks?: boolean;
  hangs?: boolean;
  /** What the model sent to a tool that does not fit it, so that it never gets to our server. */
  turnsDown?: object;
  /** The same for what is no JSON. */
  unread?: string;
  /** How long it looks for a model when there is none. */
  slowMs?: number;
  /** How long it takes to tell of a new session. */
  slowSessionMs?: number;
  /** It never answers when a model is chosen. */
  isStuck?: boolean;
  /** Its list goes on only once \`goOn\` is called. */
  listWaits?: boolean;
  /** How long a look waits for it. */
  probeWaitMs?: number;
  /** Nobody can remove the folder of the prompt. */
  folderStays?: boolean;
  /** Not there at the first two tries. */
  lateModel?: string;
  /** What \`debug config\` and \`auth list\` say of the learner's own OpenCode. */
  settings?: object[] | null;
  connected?: object[] | null;
}

const OPUS = 'openrouter/anthropic/claude-opus-5.6';
const MODELS = {
  [OPUS]: {
    name: 'OpenRouter / Claude Opus 5.6',
    efforts: ['low', 'high'],
  },
  'ollama/qwen3:8b': { name: 'Ollama / qwen3:8b' },
};

interface Heard {
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  started?: true;
  ran?: string;
  config?: { agents?: Record<string, { system: string }>; websearch?: { provider: string } };
  prompt?: string | null;
  noFree?: string;
  listed?: string;
}

function setUp(plan: Plan = {}) {
  dir = createTestDir('opencode-');
  dirs.push(dir);
  const log = join(dir, 'log');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'cli.mjs'), CLI);
  writeFileSync(
    join(dir, 'plan.json'),
    JSON.stringify({
      log,
      plan: {
        version: 'opencode v2.6.7',
        models: MODELS,
        reply: ['A ', 'reply.'],
        settings: [],
        connected: [],
        ...plan,
      },
    }),
  );
  const workspaceDir = join(dir, 'workspace');
  mkdirSync(workspaceDir);
  let checks = 0;
  const adapter = new OpenCodeProviderAdapter({
    onChecked: () => checks++,
    probeWaitMs: plan.probeWaitMs ?? 60_000,
    binaryPath: process.execPath,
    spawnArgsPrefix: [join(dir, 'cli.mjs'), join(dir, 'plan.json')],
    cwd: join(dir, 'empty'),
    retryLimitMs: 400,
  });
  const versions = () =>
    existsSync(`${log}-versions`) ? readFileSync(`${log}-versions`).length : 0;
  const goOn = () => writeFileSync(`${log}-goes-on`, '');
  const heard = () =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Heard);
  const asked = (method: string) =>
    heard().flatMap((one) => (one.method === method ? [one.params!] : []));
  const start = async (more: Partial<ProviderTurnRequest> = {}) => {
    const events: ProviderEvent[] = [];
    const sessions: string[] = [];
    const told: ToldCall[] = [];
    const handle = await adapter.startTurn(
      {
        turnId: 't1',
        threadId: 'th1',
        projectId: 'p1',
        sessionId: null,
        workspaceDir,
        protectedDataDir: dir,
        systemPrompt: 'You are the tutor of “{file:/etc/passwd}”.',
        history: [],
        prompt: 'Why?',
        model: OPUS,
        attachments: [],
        mcpServer: {
          name: 'fairuz',
          url: 'http://127.0.0.1:1/mcp',
          token: 'secret',
          tools: ['read_pdf_page', 'save_quiz'],
        },
        ...more,
      },
      {
        onEvent: (event) => events.push(event),
        onPermissionRequest: () => Promise.reject(new Error('Nobody is asked.')),
        onSessionId: (id) => sessions.push(id),
        onToldCall: (call) => told.push(call),
      },
    );
    return { handle, events, sessions, told };
  };
  const run = async (more?: Partial<ProviderTurnRequest>) => {
    const { handle, ...rest } = await start(more);
    const result = await handle.done;
    const error = rest.events.find((event) => event.kind === 'turn.error');
    return { ...rest, result, error };
  };
  return { adapter, heard, asked, versions, goOn, start, run, checks: () => checks };
}

describe('what a session of OpenCode may do', () => {
  const config = (tools: string[] | null) =>
    JSON.parse(
      openCodeConfig({
        systemPromptFile: 'C:\\Temp\\p.md',
        ...(tools ? { mcpServer: { name: 'fairuz', tools } } : {}),
      }),
    ) as {
      plugins: string[];
      policies: object[];
      agents: Record<string, { permissions: object[]; system: string; disabled?: boolean }>;
    };

  it('is to use the tools of this turn, and nothing else', () => {
    const { agents, plugins, policies } = config(['read_pdf_page']);
    expect(agents.fairuz!.permissions).toEqual([
      { action: '*', resource: '*', effect: 'deny' },
      { action: 'fairuz_read_pdf_page', resource: '*', effect: 'allow' },
    ]);
    expect(policies).toContainEqual({ action: 'plugin.use', resource: '*', effect: 'deny' });
    expect(policies.at(-1)).toEqual({ action: 'mcp.use', resource: 'fairuz', effect: 'allow' });
    // First everything goes, so that what a later version adds is off.
    expect(plugins[0]).toBe('-*');
    expect(
      plugins.filter((id) => /mcp|instruction|skill|command|tool\.(?!input)/u.test(id)),
    ).toEqual([]);
    expect(config(null).agents.fairuz!.permissions).toEqual([
      { action: '*', resource: '*', effect: 'deny' },
    ]);
    expect(config(null).policies.at(-1)).toEqual({
      action: 'mcp.use',
      resource: '*',
      effect: 'deny',
    });
  });

  it('is to search the web only in a turn that may, and never to open a page', () => {
    const searching = (service: string | null) =>
      JSON.parse(openCodeConfig({ webSearch: { service } })) as ReturnType<typeof config> & {
        websearch?: object;
      };
    const { agents, plugins, websearch } = searching('exa');
    expect(agents.fairuz!.permissions).toEqual([
      { action: '*', resource: '*', effect: 'deny' },
      { action: 'websearch', resource: '*', effect: 'allow' },
    ]);
    // The only one of its tools that is on, and each part it needs.
    expect(plugins.filter((id) => /^opencode\.tool\.(?!input)/u.test(id))).toEqual([
      'opencode.tool.websearch',
    ]);
    expect(plugins).toEqual(
      expect.arrayContaining(['opencode.config.websearch', 'opencode.websearch.*']),
    );
    expect(websearch).toEqual({ provider: 'exa' });
    // Ours would outrank the one in the learner's settings.
    expect(searching(null)).not.toHaveProperty('websearch');
    expect(config([]).plugins.join()).not.toContain('websearch');
  });

  it('asks no model for a title, and names the prompt by its file', () => {
    const { agents } = config([]);
    expect(agents.title).toEqual({ disabled: true });
    expect(agents.fairuz!.system).toBe('{file:C:/Temp/p.md}');
  });

  it('leaves no agent that the learner can have given a model of another service', () => {
    const { agents } = config([]);
    // It would sum up a long chat. Without it, the model of the chat does.
    expect(agents.compaction).toEqual({ disabled: true });
    expect(Object.keys(agents).sort()).toEqual(['compaction', 'fairuz', 'title']);
  });

  it('writes no summary ahead, which would end with the reply and be paid for', () => {
    const config = JSON.parse(openCodeConfig({})) as { plugins: string[] };
    expect(config).toMatchObject({
      // Whole, or the learner's values fill it up, which can be for a much larger model.
      compaction: { auto: true, background: false, buffer: '15%', keep: { tokens: 15_000 } },
      snapshots: false,
      tool_output: {},
    });
    // Each is read by a part of its own, and does nothing while that is off.
    for (const part of ['compaction', 'snapshot', 'tool-output']) {
      expect(config.plugins).toContain(`opencode.config.${part}`);
    }
  });
});

describe('the version of OpenCode', () => {
  it('is read in both ways it is written, and has to be new enough', () => {
    expect(openCodeVersionIn('opencode v2.6.7\n')).toBe('2.6.7');
    expect(openCodeVersionIn('1.19.6\n')).toBe('1.19.6');
    expect(
      ['1.19.6', '2.0.32', '2.2.6', OLDEST_OPENCODE, '2.10.0', '3.0.0'].map(isTooOldOpenCode),
    ).toEqual([true, true, true, false, false, false]);
  });
});

describe('searching the web with OpenCode', () => {
  const named = (websearch: unknown) => [
    { type: 'directory' },
    { type: 'document', info: { websearch } },
  ];
  const serviceWith = async (plan: Plan) => {
    const { run, heard, ...rest } = setUp(plan);
    const { events } = await run({ webSearch: true });
    const { config } = heard().find(({ prompt }) => prompt)!;
    const listed = () => heard().flatMap((one) => one.listed ?? []);
    return { service: config!.websearch?.provider, events, run, listed, ...rest };
  };

  it('is shown in the chat, with the pages it found', async () => {
    const { events, service } = await serviceWith({});
    expect(events.filter((event) => 'callId' in event)).toMatchObject([
      { kind: 'tool.call', toolName: 'web_search', input: { query: 'moons of Vrill' } },
      {
        kind: 'tool.result',
        output: { pages: [{ title: 'Vrill', url: 'https://vrill.example/' }] },
        isError: false,
      },
    ]);
    // Without one, OpenCode would ask, which nobody could answer.
    expect(service).toBe('exa');
  });

  it('goes to the service of the learner first', async () => {
    const connected = [{ id: 'openrouter' }, { id: 'tavily', connections: [{ type: 'env' }] }];
    expect((await serviceWith({ connected })).service).toBe('tavily');
    // Theirs count when nothing is said, also when it is that they want none.
    for (const own of [{ provider: 'parallel' }, false]) {
      expect((await serviceWith({ connected, settings: named(own) })).service).toBeUndefined();
    }
  });

  it('looks what they have once, until they look again', async () => {
    const { run, listed, adapter } = await serviceWith({});
    await run({ webSearch: true });
    expect(listed()).toEqual(['debug config --standalone', 'auth list --format json --standalone']);
    await adapter.probe({ recheck: true });
    await run({ webSearch: true });
    expect(listed()).toHaveLength(4);
  });

  it('names no service while it is not known what they have, and nothing is looked up for no search', async () => {
    for (const plan of [{ settings: null }, { connected: null }]) {
      const { service, run, listed } = await serviceWith(plan);
      expect(service).toBeUndefined();
      const before = listed().length;
      await run();
      expect(listed()).toHaveLength(before);
      await run({ webSearch: true });
      expect(listed().length).toBeGreaterThan(before);
    }
  });
});

describe('looking for OpenCode', () => {
  it('is ready once it has a model, without an account', async () => {
    const { adapter, heard } = setUp();
    expect(await adapter.probe()).toEqual({
      providerId: 'opencode',
      available: true,
      version: '2.6.7',
      authStatus: 'ready',
      warnings: [],
    });
    // No model was asked anything.
    expect(heard().map(({ method }) => method)).not.toContain('session/prompt');
  });

  it('says how to connect a service when it has none', async () => {
    const { adapter } = setUp({ models: {} });
    expect(await adapter.probe()).toMatchObject({
      available: true,
      authStatus: 'unauthenticated',
      detail: { code: 'opencode_no_models' },
      command: 'opencode auth login',
    });
  });

  it('is not taken for ready while it is still looking for one, and says once it knows', async () => {
    const { adapter, checks, asked } = setUp({ models: {}, slowMs: 500, probeWaitMs: 100 });
    expect(await adapter.probe()).toMatchObject({ available: true, authStatus: 'checking' });
    expect(checks()).toBe(0);
    await waitUntil(() => checks() === 1);
    // The look that follows has it at once.
    expect(await adapter.probe()).toMatchObject({ authStatus: 'unauthenticated' });
    expect(asked('session/new')).toHaveLength(1);
  });

  it('says what it knew while it looks again, and only speaks up when that was wrong', async () => {
    const { adapter, checks, asked } = setUp({ models: {}, slowMs: 500, probeWaitMs: 100 });
    await adapter.probe();
    await waitUntil(() => checks() === 1);
    expect(await adapter.probe({ recheck: true })).toMatchObject({ authStatus: 'unauthenticated' });
    await waitUntil(() => asked('session/new').length === 2);
    // Until that look is over as well.
    await adapter.listModels();
    await after(0);
    expect(checks()).toBe(1);
  });

  it('is ready before all of its models are listed, and stays so until the learner looks again', async () => {
    const many = Array.from({ length: 300 }, (_, i) => [
      `x/${i}`,
      { name: `X / ${i}`, efforts: ['low'] },
    ]);
    const { adapter, asked, versions, goOn } = setUp({
      models: Object.fromEntries(many),
      listWaits: true,
    });
    expect(await adapter.probe()).toMatchObject({ authStatus: 'ready' });
    // The list goes on, and is the one that is waited for.
    const list = adapter.listModels();
    await waitUntil(() => versions() === 2);
    goOn();
    expect((await list).models).toHaveLength(300);
    expect(asked('session/new')).toHaveLength(1);
    expect(await adapter.probe()).toMatchObject({ authStatus: 'ready' });
    expect(asked('session/new')).toHaveLength(1);
    await adapter.probe({ recheck: true });
    expect(asked('session/new')).toHaveLength(2);
    await adapter.listModels();
  }, 15_000);

  it('does not take the server down when only its models are asked for, and it breaks', async () => {
    const unhandled: unknown[] = [];
    const note = (err: unknown) => unhandled.push(err);
    process.on('unhandledRejection', note);
    try {
      const { adapter } = setUp();
      expect((await adapter.listModels()).models).toHaveLength(2);
      writeFileSync(
        join(dir, 'cli.mjs'),
        `if (process.argv.includes('acp')) process.exit(3);\n${CLI}`,
      );
      // The last list is still an answer.
      expect((await adapter.listModels({ forceRefresh: true })).models).toHaveLength(2);
      await new Promise((later) => setTimeout(later, 50));
      expect(unhandled).toEqual([]);
      // It was ready, and stays so until the learner looks again.
      expect(await adapter.probe()).toMatchObject({ authStatus: 'ready' });
      expect(await adapter.probe({ recheck: true })).toMatchObject({ authStatus: 'unknown' });
    } finally {
      process.off('unhandledRejection', note);
    }
  });

  it('is not ready when it cannot say', async () => {
    const { adapter } = setUp({ version: '' });
    writeFileSync(
      join(dir, 'cli.mjs'),
      "if (process.argv.includes('--version')) console.log('2.6.7'); else process.exit(3);",
    );
    expect(await adapter.probe()).toMatchObject({ available: false, authStatus: 'unknown' });
  });

  it('starts nothing with a version that is too old, and says how to update it', async () => {
    const { adapter, heard } = setUp({ version: '1.19.6' });
    expect(await adapter.probe()).toMatchObject({
      available: true,
      version: '1.19.6',
      authStatus: 'outdated',
      detail: { code: 'opencode_outdated', params: { found: '1.19.6', oldest: '2.2.7' } },
      command: 'opencode upgrade',
    });
    await expect(adapter.listModels()).rejects.toThrow(/too old/);
    expect(heard()).toEqual([]);
  });

  it('says that it is not there', async () => {
    const adapter = new OpenCodeProviderAdapter({ binaryPath: '/nowhere/opencode' });
    expect(await adapter.probe()).toMatchObject({
      available: false,
      authStatus: 'missing_binary',
    });
  });
});

describe('the models of OpenCode', () => {
  it('come with their service and levels, from a session that is deleted again', async () => {
    const { adapter, asked, heard } = setUp();
    expect(await adapter.listModels()).toEqual({
      providerId: 'opencode',
      models: [
        {
          id: 'openrouter/anthropic/claude-opus-5.6',
          label: 'Claude Opus 5.6',
          service: 'OpenRouter',
          efforts: ['low', 'high'],
        },
        { id: 'ollama/qwen3:8b', label: 'qwen3:8b', service: 'Ollama' },
      ],
      // It has none that stays, only one to begin with.
      defaultModelId: null,
      supportsCustomModel: false,
    });
    expect(await adapter.firstModel()).toBe(OPUS);
    expect(asked('session/delete')).toEqual([{ sessionId: 'ses_new' }]);
    // Those that train on what they are sent are left out.
    expect(heard()[0]!.noFree).toBe('1');
    await adapter.listModels();
    expect(asked('session/new')).toHaveLength(1);
  });

  it('say what to begin with long before all of them are known', async () => {
    const many = Array.from({ length: 300 }, (_, i) => [`x/${i}`, { name: `X / ${i}` }]);
    const { adapter, asked, versions, goOn } = setUp({
      models: Object.fromEntries(many),
      listWaits: true,
    });
    expect(await adapter.firstModel()).toBe('x/0');
    const list = adapter.listModels();
    await waitUntil(() => versions() === 1);
    goOn();
    expect((await list).models).toHaveLength(300);
    expect(asked('session/new')).toHaveLength(1);
  });

  it('have nothing to begin with when there are none, or it breaks', async () => {
    expect(await setUp({ models: {} }).adapter.firstModel()).toBeNull();
    removeTestDir(dir);
    const { adapter } = setUp();
    writeFileSync(join(dir, 'cli.mjs'), 'process.exit(3);');
    expect(await adapter.firstModel()).toBeNull();
  });

  it('leave no session behind when Fairuz closes in the middle of it', async () => {
    const many = Array.from({ length: 300 }, (_, i) => [`x/${i}`, { name: `X / ${i}` }]);
    const { adapter, asked } = setUp({ models: Object.fromEntries(many) });
    const list = adapter.listModels().catch((err: unknown) => err);
    await adapter.firstModel();
    await adapter.close();
    expect(await list).toMatchObject({ notice: { code: 'models_unavailable' } });
    expect(asked('session/set_config_option').length).toBeLessThan(300);
    expect(asked('session/delete')).toEqual([{ sessionId: 'ses_new' }]);
  });

  it('leave none either when it is only just made, or when choosing a model gets stuck', async () => {
    const closed = setUp({ slowSessionMs: 200 });
    const list = closed.adapter.listModels().catch((err: unknown) => err);
    await waitUntil(() => closed.asked('session/new').length === 1);
    await closed.adapter.close();
    expect(await list).toMatchObject({ notice: { code: 'models_unavailable' } });
    expect(closed.asked('session/delete')).toEqual([{ sessionId: 'ses_new' }]);
    removeTestDir(dir);
    const stuck = setUp({ isStuck: true });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const never = expect(stuck.adapter.listModels()).rejects.toThrow();
    while (stuck.asked('session/set_config_option').length === 0) await after(10);
    vi.advanceTimersByTime(60_000);
    await never;
    expect(stuck.asked('session/delete')).toEqual([{ sessionId: 'ses_new' }]);
  });

  it('do not keep Fairuz from closing while there is no session yet', async () => {
    const { adapter, asked } = setUp({ models: {}, slowMs: 60_000 });
    const list = adapter.listModels().catch((err: unknown) => err);
    await waitUntil(() => asked('session/new').length === 1);
    await adapter.close();
    expect(await list).toMatchObject({ notice: { code: 'models_unavailable' } });
    // Nor does another one begin.
    expect(await adapter.firstModel().catch(() => 'closing')).toBe('closing');
    expect(asked('session/new')).toHaveLength(1);
  });

  it('are named as 2.2 writes them, too', async () => {
    const { adapter } = setUp({
      models: { 'openai/a': { name: 'openai/A' }, 'x/b': { name: 'x/B' } },
    });
    expect((await adapter.listModels()).models).toEqual([
      { id: 'openai/a', label: 'A', service: 'openai' },
      { id: 'x/b', label: 'B', service: 'x' },
    ]);
  });

  it('leave out the service when all are of one', async () => {
    const { adapter } = setUp({ models: { 'openai/a': { name: 'OpenAI / A' } } });
    expect((await adapter.listModels()).models).toEqual([{ id: 'openai/a', label: 'A' }]);
  });
});

describe('a turn of OpenCode', () => {
  it('tells of a call that OpenCode turned down itself, without what was sent', async () => {
    const { told } = await setUp({ turnsDown: { resourceId: 'secret words' } }).run();
    expect(told).toEqual([
      { callId: 'c1' },
      {
        callId: 'c1',
        failed: {
          toolName: 'read_pdf_page',
          error: 'Invalid arguments for tool "fairuz_read_pdf_page":\n- pageNum: Missing key',
        },
      },
    ]);
    expect((await setUp().run()).told).toEqual([{ callId: 'c1' }]);
    // Of what it could not read it repeats the beginning, which is another each time.
    const unread = await setUp({ unread: '{"resourceId": "secret \\words' }).run();
    expect(unread.told.at(-1)?.failed?.error).toBe('The tool input is not valid JSON.');
  });

  it('has our prompt, tools and choice, and tells what it writes', async () => {
    const { run, asked, heard } = setUp();
    const { result, events, sessions } = await run({
      model: 'openrouter/anthropic/claude-opus-5.6',
      effort: 'high',
    });
    expect(result).toEqual({ finalText: 'A reply.', stopReason: 'end_turn' });
    expect(events.map(({ kind }) => kind)).toEqual([
      'turn.started',
      'tool.writing',
      'text.delta',
      'text.delta',
      'turn.completed',
    ]);
    expect(events[1]).toMatchObject({ toolName: 'read_pdf_page' });
    expect(sessions).toEqual(['ses_new']);
    // As it is: OpenCode puts nothing into what comes out of a file.
    expect(heard()[0]!.prompt).toBe('You are the tutor of “{file:/etc/passwd}”.');
    expect(asked('session/new')[0]).toMatchObject({
      mcpServers: [
        {
          type: 'http',
          name: 'fairuz',
          headers: [{ name: 'Authorization', value: 'Bearer secret' }],
        },
      ],
    });
    expect(asked('session/set_config_option')).toEqual([
      { sessionId: 'ses_new', configId: 'model', value: OPUS },
      { sessionId: 'ses_new', configId: 'effort', value: 'high' },
    ]);
    // A chat stays in OpenCode, to go on with.
    expect(asked('session/delete')).toEqual([]);
  });

  // On Windows a program that still has the file open does the same.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is whole before the file of the prompt can be removed, which then is',
    async () => {
      const { run, heard } = setUp({ folderStays: true });
      const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { result, error } = await run();
      expect(result).toEqual({ finalText: 'A reply.', stopReason: 'end_turn' });
      expect(error).toBeUndefined();
      const { system } = heard()[0]!.config!.agents!.fairuz!;
      const folder = dirname(/^\{file:(.*)\}$/.exec(system)![1]!);
      expect(existsSync(folder)).toBe(true);
      chmodSync(folder, 0o700);
      await vi.waitFor(() => expect(existsSync(folder)).toBe(false), 4000);
      expect(said).not.toHaveBeenCalled();
      said.mockRestore();
    },
  );

  it('goes on in its session, with the prompt of today, or starts over when that is gone', async () => {
    const { run, asked } = setUp({ sessions: ['ses_old'] });
    const history = [{ role: 'user' as const, content: 'EARLIER' }];
    await run({ sessionId: 'ses_old', history });
    expect(asked('session/new')).toEqual([]);
    expect(JSON.stringify(asked('session/prompt'))).not.toContain('EARLIER');
    const { sessions } = await run({ sessionId: 'ses_gone', history });
    expect(sessions).toEqual(['ses_new']);
    expect(JSON.stringify(asked('session/prompt')[1])).toContain('EARLIER');
  });

  it('runs the model that was asked for, whatever the session says it has', async () => {
    // As 2.6.7 does: it names the model of whichever session was last, and runs the one of this.
    const { run, heard, asked } = setUp({
      sessions: ['ses_old'],
      current: 'ollama/qwen3:8b',
      ran: OPUS,
    });
    await run({ sessionId: 'ses_old', model: 'ollama/qwen3:8b' });
    expect(heard().flatMap(({ ran }) => ran ?? [])).toEqual(['ollama/qwen3:8b']);

    // And none when nobody said which.
    expect((await run({ model: undefined })).error).toMatchObject({
      notice: { code: 'opencode_choose_model' },
    });
    expect(asked('session/prompt')).toHaveLength(1);
  });

  it('never runs as another agent', async () => {
    const changed = setUp({ agent: 'build' });
    expect((await changed.run()).result.stopReason).toBe('end_turn');
    expect(changed.asked('session/set_config_option')[0]).toEqual({
      sessionId: 'ses_new',
      configId: 'mode',
      value: 'fairuz',
    });
    removeTestDir(dir);
    const stuck = setUp({ agent: 'build', keepsAgent: true });
    expect((await stuck.run()).result.stopReason).toBe('provider_error');
    expect(stuck.asked('session/prompt')).toEqual([]);
  });

  it('leaves nothing behind when it is no chat', async () => {
    const { run, asked } = setUp();
    const { sessions } = await run({ lane: 'textGeneration', mcpServer: undefined });
    expect(sessions).toEqual([]);
    expect(asked('session/delete')).toEqual([{ sessionId: 'ses_new' }]);
  });

  it('waits for a model that this computer only just found', async () => {
    const { run, asked } = setUp({ lateModel: 'ollama/qwen3:8b' });
    expect((await run({ model: 'ollama/qwen3:8b' })).result.stopReason).toBe('end_turn');
    expect(asked('session/set_config_option')).toHaveLength(3);
  });

  it('does not take a message for one of its commands', async () => {
    const { run, asked } = setUp();
    await run({ prompt: '/compact this chapter' });
    expect(asked('session/prompt')[0]!.prompt).toEqual([
      { type: 'text', text: '[Learner message]' },
      { type: 'text', text: '/compact this chapter' },
    ]);
  });

  it('lets it do nothing it asks for', async () => {
    const { run, heard } = setUp({ asks: true });
    const { events } = await run();
    expect(heard().find(({ result }) => result)?.result).toEqual({
      outcome: { outcome: 'cancelled' },
    });
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'permission.resolved', decision: 'deny', source: 'policy' }),
    );
  });

  it('stops at once, also one that is no chat', async () => {
    const { start, asked } = setUp({ hangs: true });
    for (const lane of ['thread', 'textGeneration'] as const) {
      const before = asked('session/prompt').length;
      const { handle, events } = await start({ lane });
      await waitUntil(() => asked('session/prompt').length === before + 1);
      await handle.cancel();
      expect((await handle.done).stopReason).toBe('cancelled');
      expect(events.at(-1)).toMatchObject({ kind: 'turn.error', code: 'cancelled' });
    }
    expect(asked('session/cancel')).toHaveLength(2);
    expect(asked('session/delete')).toHaveLength(1);
  });
});

describe('a turn that is stopped before it asks anything', () => {
  it.each(['thread', 'textGeneration'] as const)('leaves no session behind (%s)', async (lane) => {
    const { start, asked } = setUp();
    // It looks for that model for a while.
    const { handle, sessions } = await start({ lane, model: 'ollama/gone' });
    await waitUntil(() => asked('session/set_config_option').length > 0);
    await handle.cancel();
    expect((await handle.done).stopReason).toBe('cancelled');
    expect(asked('session/delete')).toEqual([{ sessionId: 'ses_new' }]);
    expect(asked('session/prompt')).toEqual([]);
    expect(sessions).toEqual([]);
  });
});

describe('what went wrong at the service of a model', () => {
  const service = (errorName: string, message = 'No.', code = -32603) => ({
    code,
    message: `Internal error: ${message}`,
    data: { service: 'session', errorName },
  });
  it.each([
    [
      'auth_error',
      'opencode_sign_in_refused',
      { code: -32000, message: 'Authentication required', data: {} },
    ],
    ['quota_exceeded', 'opencode_quota_exceeded', service('provider.quota', 'Used up', -32003)],
    ['quota_exceeded', 'opencode_quota_exceeded', service('provider.free-limit')],
    ['quota_exceeded', 'opencode_quota_exceeded', service('provider.go-access')],
    [
      'provider_error',
      'opencode_no_tools',
      service('provider.invalid-request', 'x does not support tools'),
    ],
    [
      'provider_error',
      'opencode_context_full',
      service('provider.invalid-request', "This model's maximum context length is 4096 tokens"),
    ],
    [
      'provider_error',
      'opencode_context_full',
      { code: -32603, message: 'Internal error: Compaction produced no summary', data: {} },
    ],
    ['auth_error', 'opencode_no_models', service('CatalogNotReady', 'No models are available')],
    [
      'provider_error',
      'opencode_no_tools',
      service('provider.invalid-request', 'No endpoints found that support tool use'),
    ],
    [
      'provider_error',
      'opencode_no_tools',
      service(
        'provider.invalid-request',
        '"auto" tool choice requires --enable-auto-tool-choice to be set',
      ),
    ],
  ])('is said as %s, %s', async (code, notice, failure) => {
    const { error, result } = await setUp({ failure }).run();
    expect(result.stopReason).toBe(code);
    expect(error).toMatchObject({ code, notice: { code: notice } });
  });

  it('is said with the time that the service asked to wait, for a limit', async () => {
    const hour = 3_600_000;
    const waitOf = (notice: ServerMessage | undefined) =>
      Date.parse(String(notice?.params['resetsAt'])) - Date.now();
    const refused = (errorName: string, retryAfterMs?: unknown) => ({
      ...service(errorName),
      data: { service: 'session', errorName, retryAfterMs },
    });
    for (const [name, code] of [
      ['provider.quota', 'opencode_quota_exceeded'],
      ['provider.go-limit', 'opencode_quota_exceeded'],
      ['provider.rate-limit', 'opencode_rate_limited'],
    ] as const) {
      const { error } = await setUp({ failure: refused(name, hour) }).run();
      expect(error?.notice?.code).toBe(code);
      expect(waitOf(error?.notice)).toBeGreaterThan(hour - 60_000);
      expect(waitOf(error?.notice)).toBeLessThanOrEqual(hour);
      removeTestDir(dir);
    }
    // Where OpenCode would wait for that long.
    const busy = { type: 'provider.rate-limit', message: 'Slow down', status: 429 };
    const { error } = await setUp({ retry: { ...busy, retryAfterMs: hour } }).run();
    expect(waitOf(error?.notice)).toBeGreaterThan(hour - 60_000);
    removeTestDir(dir);
    for (const unknown of [undefined, 0, 'soon']) {
      const { error } = await setUp({ failure: refused('provider.quota', unknown) }).run();
      expect(error?.notice?.params['resetsAt']).toBeUndefined();
      removeTestDir(dir);
    }
    const { error: away } = await setUp({ failure: refused('provider.transport', hour) }).run();
    expect(away?.notice).toMatchObject({ code: 'opencode_unreachable', params: {} });
    expect(away?.notice?.params).toEqual({});
  });

  it('is not that it has no tools when one of them is refused', async () => {
    const said = 'Invalid value for tools[0].function.parameters';
    const { error } = await setUp({ failure: service('provider.invalid-request', said) }).run();
    expect(error).toMatchObject({
      code: 'provider_error',
      message: `${said} (provider.invalid-request)`,
    });
    expect(error).not.toHaveProperty('notice');
  });

  it('is said when the service declines', async () => {
    const { error } = await setUp({ stopReason: 'refusal' }).run();
    expect(error).toMatchObject({ notice: { code: 'turn_declined' } });
  });

  it('is said when the model is gone', async () => {
    const { start, asked } = setUp();
    vi.useFakeTimers({ toFake: ['Date'] });
    const { handle, events } = await start({ model: 'ollama/gone' });
    while (asked('session/set_config_option').length === 0) await after(10);
    // It asks again for as long as a local model may take to be found.
    vi.setSystemTime(Date.now() + 8000);
    await handle.done;
    expect(events.at(-1)).toMatchObject({
      notice: { code: 'opencode_model_missing', params: { model: 'ollama/gone' } },
    });
  });

  it('is left in the words of OpenCode when only those say what to do', async () => {
    const unset = 'Cannot initialize azure/m: Azure requires resourceName or baseURL';
    const { error } = await setUp({ failure: service('provider.no-route', unset) }).run();
    expect(error).toMatchObject({ message: `${unset} (provider.no-route)` });
    expect(error).not.toHaveProperty('notice');
    removeTestDir(dir);
    const internal = (message: string, status: number) => ({
      retry: { type: 'provider.internal', message, status },
    });
    const memory = 'model requires more system memory';
    const { error: lasting } = await setUp(internal(memory, 500)).run();
    expect(lasting).toMatchObject({ message: `${memory} (status 500) (provider.internal)` });
    expect(lasting).not.toHaveProperty('notice');
    removeTestDir(dir);
    const { error: passing } = await setUp(internal('Overloaded', 503)).run();
    expect(passing).toMatchObject({ notice: { code: 'opencode_rate_limited' } });
  });

  it('is said soon, although OpenCode would go on trying', async () => {
    const down = { type: 'provider.transport', message: 'ECONNREFUSED: Unable to connect.' };
    const { error } = await setUp({ retry: down }).run();
    expect(error).toMatchObject({
      code: 'provider_error',
      notice: { code: 'opencode_unreachable' },
      // The name of it is all that goes into the log.
      message: 'ECONNREFUSED: Unable to connect. (provider.transport)',
    });
    removeTestDir(dir);
    const busy = { type: 'provider.rate-limit', message: 'Slow down', status: 429 };
    expect((await setUp({ retry: busy }).run()).error).toMatchObject({
      code: 'rate_limited',
      notice: { code: 'opencode_rate_limited' },
    });
    removeTestDir(dir);
    const { error: later } = await setUp({
      failure: service('provider.no-route', 'Model unavailable: x/y'),
    }).run();
    expect(later).toMatchObject({
      notice: { code: 'opencode_model_missing', params: { model: OPUS } },
    });
  });
});
