import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PermissionRequest, ProviderEvent, ProviderId } from '@fairuz/contracts';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { FairuzMcpServer } from './mcp/mcp-server.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { encodeRgbaToPng } from './pdf/png-encoder.ts';
import {
  AgyAcpProviderAdapter,
  evaluateAcpPermissionPolicy,
  evaluateSensitivePermissionBlock,
  inspectAgyGlobalSettingsWarnings,
  parseAgyModelsOutput,
  pendingAgySessionId,
  resolveAgyDefaultModelId,
} from './providers/agy-acp-adapter.ts';
import { StreamingDeltaCoalescer } from './providers/coalescer.ts';
import { ProviderManager } from './providers/manager.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { FAIRUZ_STUDY_TOOLS, FairuzToolExecutor } from './tools/tool-handlers.ts';
import { standInAdapter } from './testing/stand-in.ts';

const ALL_TOOLS = FAIRUZ_STUDY_TOOLS.map(({ name }) => name);

function createSafeTestDir(prefix: string): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}

const TINY_PNG = await encodeRgbaToPng(new Uint8Array(4 * 4 * 4).fill(200), 4, 4);

function makeTinyPng(filePath: string): string {
  writeFileSync(filePath, TINY_PNG);
  return filePath;
}

function createFakePermissionAdapter(options?: { streamingDelayMs?: number }): ProviderAdapter {
  return {
    id: 'antigravity_cli',
    displayName: 'Fake Antigravity (test)',
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: false,
      mcp: false,
      modelSelection: true,
      permissionModes: ['default'],
    },
    probe: () =>
      Promise.resolve({
        providerId: 'antigravity_cli',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    startTurn: (req, callbacks) => {
      let cancelled = false;
      let cancelWait: (() => void) | null = null;
      const done = (async () => {
        const now = () => new Date().toISOString();
        callbacks.onEvent({
          kind: 'turn.started',
          sessionId: 'fake_sess',
          turnId: req.turnId,
          sequence: 0,
          timestamp: now(),
        });
        if (options?.streamingDelayMs) {
          callbacks.onEvent({
            kind: 'text.delta',
            sessionId: 'fake_sess',
            turnId: req.turnId,
            sequence: 1,
            timestamp: now(),
            delta: 'Working…',
          });
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, options.streamingDelayMs);
            cancelWait = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          if (cancelled) {
            return { finalText: '', stopReason: 'cancelled' };
          }
          callbacks.onEvent({
            kind: 'turn.completed',
            sessionId: 'fake_sess',
            turnId: req.turnId,
            sequence: 2,
            timestamp: now(),
            stopReason: 'end_turn',
          });
          return { finalText: 'Done.', stopReason: 'end_turn' };
        }
        const permissionRequest: PermissionRequest = {
          requestId: `perm_${req.turnId}`,
          sessionId: 'fake_sess',
          turnId: req.turnId,
          providerId: 'antigravity_cli',
          toolName: 'write_file',
          summary: 'Write scratch/check.py inside workspace',
          targetPath: 'scratch/check.py',
          outsideWorkspace: false,
          command: null,
          options: [
            { optionId: 'allow_once', label: 'Allow once', kind: 'allow_once' },
            { optionId: 'deny', label: 'Deny', kind: 'deny' },
          ],
        };
        callbacks.onEvent({
          kind: 'permission.request',
          sessionId: 'fake_sess',
          turnId: req.turnId,
          sequence: 1,
          timestamp: now(),
          request: permissionRequest,
        });
        const resolution = await callbacks.onPermissionRequest(permissionRequest);
        callbacks.onEvent({
          kind: 'permission.resolved',
          sessionId: 'fake_sess',
          turnId: req.turnId,
          sequence: 2,
          timestamp: now(),
          requestId: permissionRequest.requestId,
          decision: resolution.decision,
          source: 'user',
        });
        if (cancelled) {
          return { finalText: '', stopReason: 'cancelled' };
        }
        const finalText = resolution.decision === 'allow_once' ? 'Permission approved.' : 'Denied.';
        callbacks.onEvent({
          kind: 'turn.completed',
          sessionId: 'fake_sess',
          turnId: req.turnId,
          sequence: 3,
          timestamp: now(),
          stopReason: 'end_turn',
        });
        return { finalText, stopReason: 'end_turn' };
      })();
      return Promise.resolve({
        turnId: req.turnId,
        done,
        cancel: () => {
          cancelled = true;
          cancelWait?.();
          return Promise.resolve();
        },
      });
    },
  };
}

describe('Provider adapters, coalescing, permission routing, and ACP sandboxing', () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) {
      const dir = dirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('coalesces rapid text deltas and flushes before non-delta events', async () => {
    const emitted: ProviderEvent[] = [];
    const coalescer = new StreamingDeltaCoalescer((ev) => emitted.push(ev), 25);

    coalescer.push({
      kind: 'turn.started',
      sessionId: 's1',
      turnId: 't1',
      sequence: 0,
      timestamp: '2026-12-19T16:00:00.000Z',
    });
    coalescer.push({
      kind: 'text.delta',
      sessionId: 's1',
      turnId: 't1',
      sequence: 1,
      timestamp: '2026-12-19T16:00:00.001Z',
      delta: 'Hello ',
    });
    coalescer.push({
      kind: 'text.delta',
      sessionId: 's1',
      turnId: 't1',
      sequence: 2,
      timestamp: '2026-12-19T16:00:00.002Z',
      delta: 'world!',
    });
    // Non-delta immediately flushes buffered text
    coalescer.push({
      kind: 'turn.completed',
      sessionId: 's1',
      turnId: 't1',
      sequence: 3,
      timestamp: '2026-12-19T16:00:00.003Z',
      stopReason: 'end_turn',
    });
    coalescer.dispose();

    expect(emitted.map((e) => e.kind)).toEqual(['turn.started', 'text.delta', 'turn.completed']);
    const deltaEv = emitted[1];
    expect(deltaEv?.kind === 'text.delta' ? deltaEv.delta : '').toBe('Hello world!');
  });

  it('checks providers side by side, so one hung or broken CLI cannot blank the list', async () => {
    const dir = createSafeTestDir('probe-cap-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const { promise: allAsked, resolve: areAllAsked } = Promise.withResolvers<void>();
    let asked = 0;
    /** Each answers once all of them are asked, which one after the other they never would be. */
    const fake = (id: ProviderId, displayName: string, probe: ProviderAdapter['probe']) => ({
      ...createFakePermissionAdapter(),
      id,
      displayName,
      probe: async () => {
        if (++asked === 3) areAllAsked();
        await allAsked;
        return probe();
      },
    });
    const manager = new ProviderManager({
      db,
      paths,
      probeTimeoutMs: 200,
      adapterOverrides: {
        antigravity_cli: fake('antigravity_cli', 'Gemini', () =>
          createFakePermissionAdapter().probe(),
        ),
        claude_code: fake('claude_code', 'Claude', () => new Promise(() => {})),
        codex_cli: fake('codex_cli', 'ChatGPT', () => Promise.reject(new Error('spawn EACCES'))),
      },
      emitProviderEvent: () => {},
      emitMessageSaved: () => {},
    });
    try {
      const { providers } = await manager.listProviders();
      const byId = new Map(providers.map((p) => [p.id, p.health]));
      expect(byId.get('antigravity_cli')).toMatchObject({ authStatus: 'ready', available: true });
      expect(byId.get('claude_code')).toMatchObject({
        providerId: 'claude_code',
        authStatus: 'unknown',
        available: false,
      });
      expect(byId.get('claude_code')?.detail).toMatchObject({
        code: 'health_check_timed_out',
        params: { provider: 'Claude' },
      });
      expect(byId.get('codex_cli')).toMatchObject({ authStatus: 'unknown', available: false });
      expect(byId.get('codex_cli')?.detail).toMatchObject({
        code: 'health_check_failed',
        params: { provider: 'ChatGPT' },
        detail: 'spawn EACCES',
      });
    } finally {
      await manager.shutdown();
      db.close();
    }
  });

  it('routes interactive permission requests deterministically via a test-only fake adapter', async () => {
    const dir = createSafeTestDir('fake-perm-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Perm Test' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Perm Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const events: ProviderEvent[] = [];
    let permissionRequest: PermissionRequest | null = null;
    let permissionArrivedResolve: (() => void) | null = null;
    const permissionArrived = new Promise<void>((r) => {
      permissionArrivedResolve = r;
    });
    let resolvedResolve: (() => void) | null = null;
    const permissionResolved = new Promise<void>((r) => {
      resolvedResolve = r;
    });

    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: { antigravity_cli: createFakePermissionAdapter() },
      emitProviderEvent: (_tid, ev) => {
        events.push(ev);
        if (ev.kind === 'permission.request') {
          permissionRequest = ev.request;
          permissionArrivedResolve?.();
        }
        if (ev.kind === 'permission.resolved') {
          resolvedResolve?.();
        }
      },
      emitMessageSaved: () => undefined,
    });

    await manager.sendMessage({
      threadId: thread.id,
      content: 'Request permission',
      providerId: 'antigravity_cli',
      captureIds: [],
    });

    await permissionArrived;
    expect(permissionRequest).not.toBeNull();
    const settled = manager.respondPermission({
      requestId: permissionRequest!.requestId,
      decision: 'allow_once',
      optionId: 'allow_once',
    });
    expect(settled).toBe(true);
    await permissionResolved;
    await manager.shutdown();
    db.close();

    expect(
      events.some((e) => e.kind === 'permission.resolved' && e.decision === 'allow_once'),
    ).toBe(true);
  });

  it('runs agy acp adapter pinning default mode, sending native PNG blocks, hard-blocking /tmp & protected paths, and routing workspace approvals to UI', async () => {
    const dir = createSafeTestDir('agy-acp-');
    dirs.push(dir);
    const workspaceDir = join(dir, 'workspaces', 'proj_1');
    mkdirSync(workspaceDir, { recursive: true });
    const cropPng = makeTinyPng(join(dir, 'crop.png'));

    // Write a fake global settings file with Turbo enabled to verify passive warning detection
    const fakeSettingsPath = join(dir, 'settings.json');
    writeFileSync(
      fakeSettingsPath,
      JSON.stringify({ agentMode: 'turbo', allowNonWorkspaceAccess: true }),
    );
    const warnings = inspectAgyGlobalSettingsWarnings(fakeSettingsPath);
    expect(warnings).toHaveLength(2);

    // Verify sensitive-path policy blocks /tmp, SQLite DB, and ~/.ssh while allowing workspace scratch
    expect(
      evaluateSensitivePermissionBlock({
        toolName: 'read_file',
        targetPath: '/tmp/leak.txt',
        command: null,
        workspaceDir,
        protectedDataDir: dir,
      }),
    ).toMatch(/\/tmp/);
    expect(
      evaluateSensitivePermissionBlock({
        toolName: 'read_file',
        targetPath: join(dir, 'fairuz.sqlite'),
        command: null,
        workspaceDir,
        protectedDataDir: dir,
      }),
    ).toMatch(/Fairuz storage|protected/);
    expect(
      evaluateSensitivePermissionBlock({
        toolName: 'write_file',
        targetPath: join(workspaceDir, 'scratch', 'plot.py'),
        command: null,
        workspaceDir,
        protectedDataDir: dir,
      }),
    ).toBeNull();

    // Mock ACP stdio server script executed via `node mock-acp.mjs acp --sandbox --process-per-session`
    const mockScriptPath = join(dir, 'mock-acp.mjs');
    const transcriptPath = join(dir, 'acp-transcript.json');
    writeFileSync(
      mockScriptPath,
      `
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';

if (process.argv.includes('--version')) {
  process.stdout.write('1.6.1-mock\\n');
  process.exit(0);
}

const log = { argv: process.argv.slice(2), calls: [], permissionOutcomes: [] };
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n');
let permWaiters = new Map();

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id && !msg.method && permWaiters.has(msg.id)) {
    const res = permWaiters.get(msg.id);
    permWaiters.delete(msg.id);
    res(msg.result);
    return;
  }
  log.calls.push({ method: msg.method, params: msg.params });

  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1 } });
  } else if (msg.method === 'session/new') {
    send({ id: msg.id, result: { sessionId: 'acp_sess_42' } });
  } else if (msg.method === 'session/set_mode') {
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    (async () => {
      // 1. Ask for forbidden /tmp read -> adapter MUST hard-deny without UI prompt
      const p1 = new Promise((r) => permWaiters.set(9001, r));
      send({
        id: 9001,
        method: 'session/request_permission',
        params: {
          sessionId: 'acp_sess_42',
          toolCall: { title: 'read_file', locations: [{ path: '/tmp/secret.txt' }] },
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
          ],
        },
      });
      log.permissionOutcomes.push({ req: 'tmp', result: await p1 });

      // 2. Ask for workspace scratch write -> adapter MUST route to UI dialog
      const p2 = new Promise((r) => permWaiters.set(9002, r));
      send({
        id: 9002,
        method: 'session/request_permission',
        params: {
          sessionId: 'acp_sess_42',
          toolCall: { title: 'write_file', locations: [{ path: 'scratch/check.py' }] },
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
          ],
        },
      });
      log.permissionOutcomes.push({ req: 'workspace', result: await p2 });

      send({
        method: 'session/update',
        params: {
          sessionId: 'acp_sess_42',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Verified via ACP default mode.' } },
        },
      });

      writeFileSync(${JSON.stringify(transcriptPath)}, JSON.stringify(log, null, 2));
      send({ id: msg.id, result: { stopReason: 'end_turn' } });
    })();
  }
});
`,
    );

    const adapter = new AgyAcpProviderAdapter({
      binaryPath: process.execPath,
      spawnArgsPrefix: [mockScriptPath],
      settingsFilePath: fakeSettingsPath,
    });

    // Reject /tmp workspace explicitly
    expect(() =>
      adapter.startTurn(
        {
          turnId: 'bad_tmp',
          threadId: 'thr',
          projectId: 'proj',
          sessionId: null,
          workspaceDir: join(tmpdir(), 'forbidden-ws'),
          protectedDataDir: dir,
          systemPrompt: 'sys',
          history: [],
          prompt: 'hi',
          attachments: [],
        },
        {
          onEvent: () => undefined,
          onPermissionRequest: () => Promise.resolve({ decision: 'deny' }),
        },
      ),
    ).toThrow(/\/tmp/);

    const uiPromptedRequests: PermissionRequest[] = [];
    const events: ProviderEvent[] = [];
    let capturedSessionId: string | null = null;

    const handle = await adapter.startTurn(
      {
        turnId: 'turn_acp_1',
        threadId: 'thr_1',
        projectId: 'proj_1',
        sessionId: null,
        workspaceDir,
        protectedDataDir: dir,
        systemPrompt: 'Stay Socratic.',
        history: [],
        prompt: 'Check this derivation.',
        attachments: [
          {
            id: 'crop_acp_1',
            resourceTitle: 'Notes.pdf',
            pageNum: 2,
            captureKind: 'crop',
            extractedText: 'det(A - λI) = 0',
            imagePath: cropPng,
          },
        ],
      },
      {
        onSessionId: (sid) => {
          capturedSessionId = sid;
        },
        onEvent: (ev) => events.push(ev),
        onPermissionRequest: (req) => {
          uiPromptedRequests.push(req);
          return Promise.resolve({ decision: 'allow_once', optionId: 'allow_once' });
        },
      },
    );

    const result = await handle.done;
    expect(result.finalText).toBe('Verified via ACP default mode.');
    expect(result.stopReason).toBe('end_turn');
    expect(capturedSessionId).toBe('acp_sess_42');

    // UI dialog was ONLY prompted for workspace scratch write — /tmp was hard-denied automatically!
    expect(uiPromptedRequests).toHaveLength(1);
    expect(uiPromptedRequests[0]?.targetPath).toBe('scratch/check.py');
    expect(
      events.some(
        (e) =>
          e.kind === 'permission.resolved' && e.decision === 'deny' && e.reason?.includes('/tmp'),
      ),
    ).toBe(true);

    const transcript = JSON.parse(readFileSync(transcriptPath, 'utf8')) as {
      argv: string[];
      calls: Array<{ method: string; params: Record<string, unknown> }>;
      permissionOutcomes: Array<{ req: string; result: { outcome: { optionId: string } } }>;
    };

    // Assert exact CLI flags & ACP call sequence with default mode pinned BEFORE prompt!
    expect(transcript.argv).toContain('acp');
    expect(transcript.argv).toContain('--sandbox');
    expect(transcript.argv).toContain('--process-per-session');
    expect(transcript.calls.map((c) => c.method)).toEqual([
      'initialize',
      'session/new',
      'session/set_mode',
      'session/prompt',
    ]);
    expect(transcript.calls[2]?.params.modeId).toBe('default');

    // Assert native base64 PNG image block in session/prompt
    const promptBlocks = transcript.calls[3]?.params.prompt as Array<{
      type: string;
      mimeType?: string;
    }>;
    expect(promptBlocks.some((b) => b.type === 'image' && b.mimeType === 'image/png')).toBe(true);

    // Assert /tmp rejected and workspace approved
    expect(transcript.permissionOutcomes[0]?.result.outcome.optionId).toBe('reject_once');
    expect(transcript.permissionOutcomes[1]?.result.outcome.optionId).toBe('allow_once');
  });

  it('stores the tutor steps with a reply and loads them back', () => {
    const dir = createSafeTestDir('msg-steps-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Steps' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Steps',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const steps = [
      { toolName: 'read_pdf_page', input: { pageNum: 89 }, isError: false },
      {
        toolName: 'run_python_sandbox',
        input: { claim: '2 + 2 = 4', code: 'assert 2 + 2 == 4' },
        isError: false,
        output: { passed: true, stdout: '' },
      },
    ];
    db.insertMessage({ threadId: thread.id, role: 'assistant', content: 'Done.', steps });
    db.insertMessage({ threadId: thread.id, role: 'user', content: 'Thanks' });
    const [reply, question] = db.listMessages(thread.id);
    expect(reply?.steps).toEqual(steps);
    expect(question?.steps).toEqual([]);
    db.close();
  });

  it('settles pending permissions cleanly when ProviderManager cancels a turn', async () => {
    const dir = createSafeTestDir('mgr-cancel-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Cancel Test' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Test Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const events: ProviderEvent[] = [];
    let permissionArrivedResolve: (() => void) | null = null;
    const permissionArrived = new Promise<void>((r) => {
      permissionArrivedResolve = r;
    });

    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: { antigravity_cli: createFakePermissionAdapter() },
      emitProviderEvent: (_tid, ev) => {
        events.push(ev);
        if (ev.kind === 'permission.request') {
          permissionArrivedResolve?.();
        }
      },
      emitMessageSaved: () => undefined,
    });

    const { turnId } = await manager.sendMessage({
      threadId: thread.id,
      content: 'Run permission test',
      providerId: 'antigravity_cli',
      captureIds: [],
    });

    await permissionArrived;
    const cancelled = await manager.cancelTurn(thread.id, turnId);
    expect(cancelled).toBe(true);
    await manager.shutdown();
    db.close();

    expect(events.some((e) => e.kind === 'permission.resolved' && e.decision === 'deny')).toBe(
      true,
    );
  });

  it('never relabels allow_always as allow_once, never falls back to allow_always, and allows turns longer than requestTimeoutMs', async () => {
    const dir = createSafeTestDir('agy-perm-timeout-');
    dirs.push(dir);
    const workspaceDir = join(dir, 'workspaces', 'proj_1');
    mkdirSync(workspaceDir, { recursive: true });

    const mockScriptPath = join(dir, 'mock-acp-perm.mjs');
    const transcriptPath = join(dir, 'perm-transcript.json');
    writeFileSync(
      mockScriptPath,
      `
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';

const log = { outcomes: [] };
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n');
const waiters = new Map();

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id && !msg.method && waiters.has(msg.id)) {
    const fn = waiters.get(msg.id);
    waiters.delete(msg.id);
    fn(msg.result);
    return;
  }
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1 } });
  } else if (msg.method === 'session/new') {
    send({ id: msg.id, result: { sessionId: 'sess_perm_1' } });
  } else if (msg.method === 'session/set_mode') {
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    (async () => {
      // Request 1: offers allow_once followed by allow_always (old bug overwrote fallback with allow_always!)
      const r1 = new Promise((r) => waiters.set(101, r));
      send({
        id: 101,
        method: 'session/request_permission',
        params: {
          sessionId: 'sess_perm_1',
          toolCall: { title: 'write_file', locations: [{ path: 'scratch/a.txt' }] },
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'allow_always', name: 'Allow always', kind: 'allow_always' },
            { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
          ],
        },
      });
      log.outcomes.push({ id: 101, result: await r1 });

      // Request 2: offers ONLY allow_always + reject_once (adapter must NOT grant allow_always!)
      const r2 = new Promise((r) => waiters.set(102, r));
      send({
        id: 102,
        method: 'session/request_permission',
        params: {
          sessionId: 'sess_perm_1',
          toolCall: { title: 'write_file', locations: [{ path: 'scratch/b.txt' }] },
          options: [
            { optionId: 'allow_always', name: 'Allow always', kind: 'allow_always' },
            { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
          ],
        },
      });
      log.outcomes.push({ id: 102, result: await r2 });

      send({
        method: 'session/update',
        params: {
          sessionId: 'sess_perm_1',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Long turn completed.' } },
        },
      });
      writeFileSync(${JSON.stringify(transcriptPath)}, JSON.stringify(log, null, 2));
      send({ id: msg.id, result: { stopReason: 'end_turn' } });
    })();
  }
});
`,
    );

    const adapter = new AgyAcpProviderAdapter({
      binaryPath: process.execPath,
      spawnArgsPrefix: [mockScriptPath],
      requestTimeoutMs: 1000,
    });

    // The mock takes as long to start as it takes: the time of the adapter goes on only below.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
    const seenRequests: PermissionRequest[] = [];
    const handle = await adapter.startTurn(
      {
        turnId: 'turn_perm_check',
        threadId: 'thr_1',
        projectId: 'proj_1',
        sessionId: null,
        workspaceDir,
        protectedDataDir: dir,
        systemPrompt: 'sys',
        history: [],
        prompt: 'run',
        attachments: [],
      },
      {
        onEvent: () => undefined,
        onPermissionRequest: (req) => {
          seenRequests.push(req);
          if (seenRequests.length === 1) {
            // Send allow_once with NO optionId to verify fallback picks allow_once, never allow_always.
            return Promise.resolve({ decision: 'allow_once' });
          }
          // Longer than a control request may take, while session/prompt is still open.
          vi.advanceTimersByTime(1200);
          // Even if caller tries to approve allow_always, adapter must deny because no allow_once exists.
          return Promise.resolve({ decision: 'allow_once', optionId: 'allow_always' });
        },
      },
    );

    const result = await handle.done;
    expect(result.finalText).toBe('Long turn completed.');
    expect(result.stopReason).toBe('end_turn');

    expect(seenRequests).toHaveLength(2);
    expect(seenRequests[0]?.options.map((o) => o.optionId)).not.toContain('allow_always');
    expect(seenRequests[1]?.options.map((o) => o.optionId)).not.toContain('allow_always');
    expect(seenRequests[1]?.options.some((o) => o.kind === 'allow_once')).toBe(false);

    const transcript = JSON.parse(readFileSync(transcriptPath, 'utf8')) as {
      outcomes: Array<{ id: number; result: { outcome: { optionId?: string } } }>;
    };
    expect(transcript.outcomes[0]?.result.outcome.optionId).toBe('allow_once');
    expect(transcript.outcomes[1]?.result.outcome.optionId).toBe('reject_once');
  });

  it('re-seeds thread history and fallback captures when session/resume fails and survives early child exit without EPIPE', async () => {
    const dir = createSafeTestDir('agy-resume-epipe-');
    dirs.push(dir);
    const workspaceDir = join(dir, 'workspaces', 'proj_1');
    mkdirSync(workspaceDir, { recursive: true });
    const cropPng = makeTinyPng(join(dir, 'prior-crop.png'));

    const mockScriptPath = join(dir, 'mock-acp-resume.mjs');
    const capturedPromptPath = join(dir, 'reseeded-prompt.json');
    writeFileSync(
      mockScriptPath,
      `
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';

const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n');
const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1 } });
  } else if (msg.method === 'session/resume') {
    send({ id: msg.id, error: { code: -32001, message: 'Session expired' } });
  } else if (msg.method === 'session/new') {
    send({ id: msg.id, result: { sessionId: 'fresh_sess_99' } });
  } else if (msg.method === 'session/set_mode') {
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    writeFileSync(${JSON.stringify(capturedPromptPath)}, JSON.stringify(msg.params.prompt, null, 2));
    send({
      method: 'session/update',
      params: {
        sessionId: 'fresh_sess_99',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Reseeded ok.' } },
      },
    });
    send({ id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`,
    );

    const adapter = new AgyAcpProviderAdapter({
      binaryPath: process.execPath,
      spawnArgsPrefix: [mockScriptPath],
    });

    const handle = await adapter.startTurn(
      {
        turnId: 'turn_resume_fallback',
        threadId: 'thr_1',
        projectId: 'proj_1',
        sessionId: 'expired_sess_1',
        workspaceDir,
        protectedDataDir: dir,
        systemPrompt: 'sys',
        history: [
          { role: 'user', content: 'What is the rank-nullity theorem?' },
          { role: 'assistant', content: 'dim(V) = rank(T) + nullity(T).' },
        ],
        prompt: 'Give me an example for R^3.',
        attachments: [],
        fallbackAttachments: [
          {
            id: 'crop_prior',
            resourceTitle: 'LinearAlgebra.pdf',
            pageNum: 7,
            captureKind: 'crop',
            extractedText: 'Theorem 3.22: Rank-Nullity',
            imagePath: cropPng,
          },
        ],
      },
      {
        onEvent: () => undefined,
        onPermissionRequest: () => Promise.resolve({ decision: 'deny' }),
      },
    );

    const res = await handle.done;
    expect(res.finalText).toBe('Reseeded ok.');
    // Calling cancel after child already exited must not raise EPIPE.
    await handle.cancel();

    const promptBlocks = JSON.parse(readFileSync(capturedPromptPath, 'utf8')) as Array<{
      type: string;
      text?: string;
      mimeType?: string;
    }>;
    expect(promptBlocks.some((b) => b.type === 'image' && b.mimeType === 'image/png')).toBe(true);
    expect(promptBlocks.some((b) => b.text?.includes('What is the rank-nullity theorem?'))).toBe(
      true,
    );
    expect(promptBlocks.some((b) => b.text?.includes('Theorem 3.22: Rank-Nullity'))).toBe(true);
  });

  it('does not leave orphan user messages or leak activeTurns when startTurn fails, and shuts down cleanly before db.close()', async () => {
    const dir = createSafeTestDir('mgr-failure-shutdown-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Lifecycle Test' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Failure Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: {
        antigravity_cli: createFakePermissionAdapter({ streamingDelayMs: 500 }),
        opencode: {
          ...standInAdapter(() => ''),
          startTurn: () => Promise.reject(new Error('Cannot start')),
        },
      },
      emitProviderEvent: () => undefined,
      emitMessageSaved: () => undefined,
    });

    // One that cannot start must NOT persist an orphan user message.
    await expect(
      manager.sendMessage({
        threadId: thread.id,
        content: 'Should not become an orphan',
        providerId: 'opencode',
        captureIds: [],
      }),
    ).rejects.toThrow('Cannot start');
    expect(db.listMessages(thread.id)).toHaveLength(0);
    expect(manager.isBusy()).toBe(false);

    // Start a slow streaming turn, immediately shut down and close DB -> must not throw or crash.
    await manager.sendMessage({
      threadId: thread.id,
      content: 'Start slow turn before shutdown',
      providerId: 'antigravity_cli',
      captureIds: [],
    });
    await manager.shutdown();
    db.close();
  });

  it('keeps a capture with the message it was sent with, and off the follow-up question', async () => {
    const dir = createSafeTestDir('mgr-capture-dedup-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Capture Budget' });
    const resource = db.insertResource({
      projectId: project.id,
      title: 'Algebra.pdf',
      sha256: 'abc123',
      filePath: join(dir, 'algebra.pdf'),
      captureProfile: 'vision_first',
      pageCount: 5,
      toc: [],
    });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'anchor',
      title: 'Capture Thread',
      resourceId: resource.id,
      pageNum: 1,
      pinned: false,
    });
    const cropPng = makeTinyPng(join(dir, 'cap1.png'));
    db.insertCrop({
      id: 'crop_turn1',
      projectId: project.id,
      resourceId: resource.id,
      threadId: thread.id,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.2 }, boxes: [] },
      dpi: 216,
      captureKind: 'crop',
      imagePath: cropPng,
      extractedText: 'Av = λv',
    });

    const requests: ProviderTurnRequest[] = [];
    const adapter = standInAdapter((request) => {
      // Not what names a chat and says what it is about, after a reply.
      if (request.lane !== 'textGeneration') requests.push(request);
      return 'Ok.';
    });

    const doneWaiters: Array<() => void> = [];
    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: { opencode: adapter },
      emitProviderEvent: () => undefined,
      emitMessageSaved: (_tid, msg) => {
        if (msg.role === 'assistant') {
          doneWaiters.shift()?.();
        }
      },
    });

    const waitAssistant = () =>
      new Promise<void>((resolve) => {
        doneWaiters.push(resolve);
      });

    const p1 = waitAssistant();
    await manager.sendMessage({
      threadId: thread.id,
      content: 'First question',
      providerId: 'opencode',
      captureIds: ['crop_turn1'],
    });
    await p1;

    const p2 = waitAssistant();
    await manager.sendMessage({
      threadId: thread.id,
      content: 'Follow-up question',
      providerId: 'opencode',
      captureIds: [],
    });
    await p2;

    const sentWith = requests.map(({ attachments, fallbackAttachments }) => ({
      message: attachments.map(({ id }) => id),
      startingOver: fallbackAttachments?.map(({ id }) => id),
    }));
    expect(sentWith).toEqual([
      { message: ['crop_turn1'], startingOver: ['crop_turn1'] },
      // Only a session that starts over gets it again, with the first question.
      { message: [], startingOver: ['crop_turn1'] },
    ]);

    await manager.shutdown();
    db.close();
  });

  it('runs turns in two chats at the same time, each saved to its own chat', async () => {
    const dir = createSafeTestDir('concurrent-chats-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Two chats' });
    const makeThread = (title: string) =>
      db.createThread({
        projectId: project.id,
        scope: 'project',
        title,
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
    const threadA = makeThread('A');
    const threadB = makeThread('B');

    // Neither reply finishes until both requests are in flight.
    let release!: () => void;
    const bothStarted = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = 0;
    const adapter = standInAdapter(async ({ prompt, lane }) => {
      if (lane === 'textGeneration') return 'A title';
      started += 1;
      if (started === 2) release();
      await bothStarted;
      return prompt.includes('Question A') ? 'Answer A' : 'Answer B';
    });

    const events: Array<{ threadId: string; kind: string; turnId?: string }> = [];
    const saved = new Map<string, string>();
    let done!: () => void;
    const bothSaved = new Promise<void>((resolve) => {
      done = resolve;
    });
    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: { opencode: adapter },
      emitProviderEvent: (threadId, event) =>
        events.push({
          threadId,
          kind: event.kind,
          turnId: 'turnId' in event ? event.turnId : undefined,
        }),
      emitMessageSaved: (threadId, msg) => {
        if (msg.role !== 'assistant') return;
        saved.set(threadId, msg.content);
        if (saved.size === 2) done();
      },
    });

    const [sentA, sentB] = await Promise.all([
      manager.sendMessage({
        threadId: threadA.id,
        content: 'Question A',
        providerId: 'opencode',
        captureIds: [],
      }),
      manager.sendMessage({
        threadId: threadB.id,
        content: 'Question B',
        providerId: 'opencode',
        captureIds: [],
      }),
    ]);
    await bothSaved;

    expect(sentA.turnId).not.toBe(sentB.turnId);
    expect(saved.get(threadA.id)).toBe('Answer A');
    expect(saved.get(threadB.id)).toBe('Answer B');
    // Every event names the chat whose turn it belongs to.
    for (const ev of events.filter((e) => e.turnId)) {
      expect(ev.threadId).toBe(ev.turnId === sentA.turnId ? threadA.id : threadB.id);
    }

    await manager.shutdown();
    db.close();
  });

  it('re-seeds earlier thread drawings when agy acp starts a fresh session after failed resume', async () => {
    const dir = createSafeTestDir('agy-drawing-reseed-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);

    const project = db.createProject({ name: 'Sketch Resume' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Sketch Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const drawingPath = join(paths.drawingsDir, 'turn1-sketch.png');
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    writeFileSync(drawingPath, tinyPng);
    const drawing = db.insertDrawing({
      projectId: project.id,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: drawingPath,
      width: 1,
      height: 1,
    });

    // Seed turn 1 message referencing the drawing + an expired agy sessionId so turn 2 falls back to session/new
    db.insertMessage({
      threadId: thread.id,
      role: 'user',
      content: 'Look at my sketch',
      drawingIds: [drawing.id],
      turnId: 'turn_1',
    });
    db.insertMessage({
      threadId: thread.id,
      role: 'assistant',
      content: 'I see your sketch.',
      turnId: 'turn_1',
      stopReason: 'end_turn',
    });
    db.updateThread(thread.id, {
      providerId: 'antigravity_cli',
      providerSessionId: 'expired_session_id',
    });

    const promptLogPath = join(dir, 'reseed-prompt.json');
    const mockScriptPath = join(dir, 'mock-acp-reseed-drawings.mjs');
    writeFileSync(
      mockScriptPath,
      `
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n');
const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1 } });
  } else if (msg.method === 'session/resume') {
    send({ id: msg.id, error: { code: -32000, message: 'session expired' } });
  } else if (msg.method === 'session/new') {
    send({ id: msg.id, result: { sessionId: 'sess_fresh_2' } });
  } else if (msg.method === 'session/set_mode') {
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    writeFileSync(${JSON.stringify(promptLogPath)}, JSON.stringify(msg.params));
    send({ method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'Reseeded ok.' } } } });
    send({ id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`,
    );

    let doneResolve: (() => void) | null = null;
    const donePromise = new Promise<void>((r) => {
      doneResolve = r;
    });
    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      agyOptions: { binaryPath: process.execPath, spawnArgsPrefix: [mockScriptPath] },
      emitProviderEvent: () => undefined,
      emitMessageSaved: (_tid, msg) => {
        if (msg.role === 'assistant') doneResolve?.();
      },
    });

    await manager.sendMessage({
      threadId: thread.id,
      content: 'Follow-up on my sketch from turn 1',
      providerId: 'antigravity_cli',
      captureIds: [],
      drawingIds: [],
    });
    await donePromise;

    const captured = JSON.parse(readFileSync(promptLogPath, 'utf8')) as {
      prompt: Array<{ type: string; mimeType?: string; data?: string }>;
    };
    const imageBlocks = captured.prompt.filter((b) => b.type === 'image');
    expect(imageBlocks).toHaveLength(1);
    expect(imageBlocks[0]?.mimeType).toBe('image/png');
    expect(imageBlocks[0]?.data).toBe(tinyPng.toString('base64'));

    await manager.shutdown();
    db.close();
  });

  it('parses agy models output across piped, TTY, ANSI, and duplicate lines', () => {
    const raw = [
      '\u001b[2K\rFetching available models...',
      'gemini-4-neon-high\tGemini Neon (High)',
      'gemini-4-hydrogen-low    Gemini Hydrogen (Low)',
      'gemini-4-neon-high\tDuplicate Should Skip',
      '',
      'claude-sonnet-5-5-medium\tClaude Sonnet 5.5 (Medium)',
    ].join('\n');

    expect(parseAgyModelsOutput(raw)).toEqual([
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
      { id: 'gemini-4-hydrogen-low', label: 'Gemini Hydrogen (Low)' },
      { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
    ]);
  });

  it('lists and caches models via AgyAcpProviderAdapter.listModels', async () => {
    const dir = createSafeTestDir('agy-models-cache-');
    dirs.push(dir);
    const countFile = join(dir, 'count.txt');
    const mockScriptPath = join(dir, 'mock-models.mjs');
    writeFileSync(
      mockScriptPath,
      `
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const countPath = ${JSON.stringify(countFile)};
const count = existsSync(countPath) ? Number(readFileSync(countPath, 'utf8')) + 1 : 1;
writeFileSync(countPath, String(count));
if (process.argv[2] === 'models') {
  process.stdout.write('Fetching available models...\\n');
  process.stdout.write('model-a\\tModel A (v' + count + ')\\n');
  process.stdout.write('model-b\\tModel B\\n');
}
`,
    );

    const adapter = new AgyAcpProviderAdapter({
      binaryPath: process.execPath,
      spawnArgsPrefix: [mockScriptPath],
      settingsFilePath: join(dir, 'missing-settings.json'),
    });

    const first = await adapter.listModels();
    expect(first.providerId).toBe('antigravity_cli');
    expect(first.supportsCustomModel).toBe(false);
    expect(first.defaultModelId).toBe('model-a');
    expect(first.models).toEqual([
      { id: 'model-a', label: 'Model A (v1)' },
      { id: 'model-b', label: 'Model B' },
    ]);

    const cached = await adapter.listModels();
    expect(cached.models[0]?.label).toBe('Model A (v1)');
    expect(readFileSync(countFile, 'utf8')).toBe('1');

    const refreshed = await adapter.listModels({ forceRefresh: true });
    expect(refreshed.models[0]?.label).toBe('Model A (v2)');
    expect(readFileSync(countFile, 'utf8')).toBe('2');
  });

  it('resolves Antigravity CLI default model from settings.json id or label, else first model', () => {
    const dir = createSafeTestDir('agy-default-model-');
    dirs.push(dir);
    const models = [
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
      { id: 'gemini-4-hydrogen-low', label: 'Gemini Hydrogen (Low)' },
      { id: 'gemini-4-hydrogen-medium', label: 'Gemini Hydrogen (Medium)' },
    ];

    // Missing settings file -> falls back to first model
    expect(resolveAgyDefaultModelId(models, join(dir, 'missing.json'))).toBe('gemini-4-neon-high');

    // Settings file omits model -> falls back to first model
    const emptySettings = join(dir, 'empty.json');
    writeFileSync(emptySettings, JSON.stringify({ agentMode: 'default' }));
    expect(resolveAgyDefaultModelId(models, emptySettings)).toBe('gemini-4-neon-high');

    // Matches exact model ID
    const byIdSettings = join(dir, 'by-id.json');
    writeFileSync(byIdSettings, JSON.stringify({ model: 'gemini-4-hydrogen-low' }));
    expect(resolveAgyDefaultModelId(models, byIdSettings)).toBe('gemini-4-hydrogen-low');

    // Matches display label case-insensitively
    const byLabelSettings = join(dir, 'by-label.json');
    writeFileSync(byLabelSettings, JSON.stringify({ model: 'gemini hydrogen (medium)' }));
    expect(resolveAgyDefaultModelId(models, byLabelSettings)).toBe('gemini-4-hydrogen-medium');

    // Empty model list returns null when unconfigured
    expect(resolveAgyDefaultModelId([], emptySettings)).toBeNull();
  });

  it('sends session/set_model after session/set_mode default and falls back to session/set_config_option on -32601', async () => {
    const dir = createSafeTestDir('agy-set-model-');
    dirs.push(dir);
    const workspaceDir = join(dir, 'workspaces', 'proj_1');
    mkdirSync(workspaceDir, { recursive: true });
    const mockScriptPath = join(dir, 'mock-acp-model.mjs');
    const callsLogPath = join(dir, 'calls.json');

    writeFileSync(
      mockScriptPath,
      `
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const useFallback = process.env.MOCK_FALLBACK === '1';
const calls = [];
const rl = createInterface({ input: process.stdin });
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n');
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  calls.push({ method: msg.method, params: msg.params });
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1 } });
  } else if (msg.method === 'session/new') {
    send({
      id: msg.id,
      result: {
        sessionId: 'sess_m1',
        models: {
          currentModelId: 'gemini-4-hydrogen-low',
          availableModels: [
            { modelId: 'gemini-4-hydrogen-low', name: 'Gemini Hydrogen (Low)' },
            { modelId: 'gemini-4-neon-high', name: 'Gemini Neon (High)' },
          ],
        },
      },
    });
  } else if (msg.method === 'session/set_mode') {
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/set_model') {
    if (useFallback) {
      send({ id: msg.id, error: { code: -32601, message: 'Method not found' } });
    } else {
      send({ id: msg.id, result: {} });
    }
  } else if (msg.method === 'session/set_config_option') {
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    writeFileSync(${JSON.stringify(callsLogPath)}, JSON.stringify(calls));
    send({ method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'ok' } } } });
    send({ id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`,
    );

    const adapter = new AgyAcpProviderAdapter({
      binaryPath: process.execPath,
      spawnArgsPrefix: [mockScriptPath],
    });

    delete process.env.MOCK_FALLBACK;
    const h1 = await adapter.startTurn(
      {
        turnId: 't_m1',
        threadId: 'thr_m1',
        projectId: 'proj_1',
        sessionId: null,
        model: 'gemini-4-neon-high',
        workspaceDir,
        protectedDataDir: dir,
        systemPrompt: 'sys',
        history: [],
        prompt: 'hi',
        attachments: [],
      },
      {
        onEvent: () => undefined,
        onPermissionRequest: () => Promise.resolve({ decision: 'deny' }),
      },
    );
    await h1.done;

    const calls1 = JSON.parse(readFileSync(callsLogPath, 'utf8')) as Array<{
      method: string;
      params: Record<string, unknown>;
    }>;
    expect(calls1.map((c) => c.method)).toEqual([
      'initialize',
      'session/new',
      'session/set_mode',
      'session/set_model',
      'session/prompt',
    ]);
    expect(calls1[2]?.params.modeId).toBe('default');
    expect(calls1[3]?.params).toEqual({ sessionId: 'sess_m1', modelId: 'gemini-4-neon-high' });

    // Cached models warmed by session/new
    const warmed = await adapter.listModels();
    expect(warmed.defaultModelId).toBe('gemini-4-hydrogen-low');
    expect(warmed.models.map((m) => m.id)).toEqual(['gemini-4-hydrogen-low', 'gemini-4-neon-high']);

    // Fallback to session/set_config_option when session/set_model returns -32601
    process.env.MOCK_FALLBACK = '1';
    try {
      const h2 = await adapter.startTurn(
        {
          turnId: 't_m2',
          threadId: 'thr_m2',
          projectId: 'proj_1',
          sessionId: null,
          model: 'gemini-4-neon-high',
          workspaceDir,
          protectedDataDir: dir,
          systemPrompt: 'sys',
          history: [],
          prompt: 'hi',
          attachments: [],
        },
        {
          onEvent: () => undefined,
          onPermissionRequest: () => Promise.resolve({ decision: 'deny' }),
        },
      );
      await h2.done;
    } finally {
      delete process.env.MOCK_FALLBACK;
    }

    const calls2 = JSON.parse(readFileSync(callsLogPath, 'utf8')) as Array<{
      method: string;
      params: Record<string, unknown>;
    }>;
    expect(calls2.map((c) => c.method)).toEqual([
      'initialize',
      'session/new',
      'session/set_mode',
      'session/set_model',
      'session/set_config_option',
      'session/prompt',
    ]);
    expect(calls2[4]?.params).toEqual({
      sessionId: 'sess_m1',
      configId: 'model',
      value: 'gemini-4-neon-high',
    });
  });

  it('follows what sessions show about the default model of Antigravity, and says when it changes', async () => {
    const dir = createSafeTestDir('agy-default-changed-');
    dirs.push(dir);
    const workspaceDir = join(dir, 'workspaces', 'proj_1');
    mkdirSync(workspaceDir, { recursive: true });
    const settingsFilePath = join(dir, 'settings.json');
    const callsLogPath = join(dir, 'calls.json');
    const mockScriptPath = join(dir, 'mock-acp-default.mjs');
    // Lists A first; a new session starts with B, and the chat to resume last ran C.
    writeFileSync(
      mockScriptPath,
      `
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const names = ['a', 'b', 'c'];
if (process.argv[2] === 'models') {
  process.stdout.write(names.map((id) => id + '\\tModel ' + id + '\\n').join(''));
  process.exit(0);
}
const calls = [];
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  const msg = JSON.parse(line);
  calls.push({ method: msg.method, params: msg.params });
  if (msg.method === 'session/new' || msg.method === 'session/resume') {
    const availableModels = names.map((id) => ({ modelId: id, name: 'Model ' + id }));
    const currentModelId = msg.method === 'session/new' ? 'b' : 'c';
    send({ id: msg.id, result: { sessionId: 's', models: { currentModelId, availableModels } } });
  } else if (msg.method === 'session/prompt') {
    writeFileSync(${JSON.stringify(callsLogPath)}, JSON.stringify(calls));
    send({ id: msg.id, result: { stopReason: 'end_turn' } });
  } else {
    send({ id: msg.id, result: { protocolVersion: 1 } });
  }
});
`,
    );

    /** What a freshly started Fairuz lists around a turn without a chosen model. */
    const run = async (sessionId: string | null, model?: string) => {
      let changes = 0;
      const adapter = new AgyAcpProviderAdapter({
        binaryPath: process.execPath,
        spawnArgsPrefix: [mockScriptPath],
        settingsFilePath,
        onDefaultModelChanged: () => changes++,
      });
      const before = (await adapter.listModels()).defaultModelId;
      const turn = await adapter.startTurn(
        {
          turnId: 't',
          threadId: 'thr',
          projectId: 'proj_1',
          sessionId,
          model,
          workspaceDir,
          protectedDataDir: dir,
          systemPrompt: 'sys',
          history: [],
          prompt: 'hi',
          attachments: [],
        },
        {
          onEvent: () => undefined,
          onPermissionRequest: () => Promise.resolve({ decision: 'deny' }),
        },
      );
      await turn.done;
      const calls = JSON.parse(readFileSync(callsLogPath, 'utf8')) as Array<{
        method: string;
        params: { modelId?: string };
      }>;
      return {
        before,
        after: (await adapter.listModels()).defaultModelId,
        // As when an answer from before the turn comes in late.
        askedAgain: (await adapter.listModels({ forceRefresh: true })).defaultModelId,
        changes,
        switchedTo: calls.find((c) => c.method === 'session/set_model')?.params.modelId,
      };
    };

    // Each time, the first change is the first list.
    expect(await run(null)).toEqual({
      before: 'a',
      after: 'b',
      askedAgain: 'b',
      changes: 2,
      switchedTo: undefined,
    });
    // Nothing says what the default is, so a resumed chat goes on with what it last ran.
    expect(await run('s')).toEqual({
      before: 'a',
      after: 'c',
      askedAgain: 'c',
      changes: 2,
      switchedTo: undefined,
    });
    // With a chosen model, what it last ran says nothing about the default.
    expect(await run('s', 'a')).toEqual({
      before: 'a',
      after: 'a',
      askedAgain: 'a',
      changes: 1,
      switchedTo: 'a',
    });
    // The settings say what the default is, so it goes on with that one.
    writeFileSync(settingsFilePath, JSON.stringify({ model: 'b' }));
    expect(await run('s')).toEqual({
      before: 'b',
      after: 'b',
      askedAgain: 'b',
      changes: 1,
      switchedTo: 'b',
    });
    // Starts the stand-in CLI many times.
  }, 30_000);

  it('forwards explicit model or saved preferredModels in ProviderManager.sendMessage', async () => {
    const dir = createSafeTestDir('mgr-model-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Model Mgr' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Model Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const receivedModels: Array<string | undefined> = [];
    const receivedEfforts: Array<string | undefined> = [];
    const fakeAdapter: ProviderAdapter = {
      id: 'opencode',
      displayName: 'Fake API',
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: false,
        modelSelection: true,
        permissionModes: ['app_tools_only'],
      },
      probe: () =>
        Promise.resolve({
          providerId: 'opencode',
          available: true,
          version: 'test',
          authStatus: 'ready',
          warnings: [],
        }),
      startTurn: (req) => {
        receivedModels.push(req.model);
        receivedEfforts.push(req.effort);
        return Promise.resolve({
          turnId: req.turnId,
          done: Promise.resolve({ finalText: 'ok', stopReason: 'end_turn' }),
          cancel: () => Promise.resolve(),
        });
      },
    };

    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: { opencode: fakeAdapter },
      emitProviderEvent: () => undefined,
      emitMessageSaved: () => undefined,
    });

    db.updateAppSettings({
      preferredModels: { opencode: 'saved-model' },
      preferredEfforts: { opencode: 'max' },
    });
    await manager.sendMessage({
      threadId: thread.id,
      content: 'Use saved model',
      providerId: 'opencode',
      captureIds: [],
    });
    await manager.sendMessage({
      threadId: thread.id,
      content: 'Use explicit model',
      providerId: 'opencode',
      model: 'explicit-model',
      captureIds: [],
    });

    await manager.shutdown();
    db.close();
    expect(receivedModels).toEqual(['saved-model', 'explicit-model']);
    // The saved effort was chosen for the saved model, so it does not follow another one.
    expect(receivedEfforts).toEqual(['max', undefined]);
  });

  it('gives a changed note to a resumed chat whose provider keeps its first system prompt', async () => {
    const dir = createSafeTestDir('mgr-note-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Note' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const profile = new ProfileService(paths.profilePath);
    const write = (text: string) => profile.updateProfile(text, profile.getProfile().version);
    const turns: Array<{ prompt: string; systemPrompt: string }> = [];
    const fakeAdapter: ProviderAdapter = {
      id: 'antigravity_cli',
      displayName: 'Antigravity',
      keepsFirstSystemPrompt: true,
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: true,
        mcp: false,
        modelSelection: true,
        permissionModes: ['default'],
      },
      probe: () => Promise.reject(new Error('not used')),
      startTurn: (req, callbacks) => {
        if (req.lane !== 'textGeneration') turns.push(req);
        callbacks.onSessionId?.('sess_1');
        return Promise.resolve({
          turnId: req.turnId,
          done: Promise.resolve({ finalText: 'ok', stopReason: 'end_turn' }),
          cancel: () => Promise.resolve(),
        });
      },
    };
    const library = new LibraryService(db, paths, new PdfiumService());
    const start = () =>
      new ProviderManager({
        db,
        paths,
        profileService: profile,
        toolExecutor: new FairuzToolExecutor({ db, paths, library, profile }),
        coalesceMs: 0,
        adapterOverrides: { antigravity_cli: fakeAdapter },
        emitProviderEvent: () => undefined,
        emitMessageSaved: () => undefined,
      });
    let manager = start();
    const send = async () => {
      await manager.sendMessage({
        threadId: thread.id,
        content: 'Next question',
        providerId: 'antigravity_cli',
        captureIds: [],
      });
      await expect.poll(() => manager.isBusy()).toBe(false);
      return turns.at(-1)!;
    };

    write('I study in the evenings.');
    const first = await send();
    expect(first.systemPrompt).toContain('evenings');
    expect(first.prompt).not.toContain('evenings');
    // Unchanged: the session already has it.
    expect((await send()).prompt).not.toContain('evenings');

    write('I study in the mornings.');
    expect((await send()).prompt).toContain('mornings');
    expect((await send()).prompt).not.toContain('mornings');

    write('');
    expect((await send()).prompt).toContain('empty now');

    // The same for what a plugin brings, which the first prompt told of.
    expect(first.systemPrompt).toContain('whiteboards_draw');
    db.updateAppSettings({ plugins: { whiteboards: false } });
    expect((await send()).prompt).toContain('The plugin Whiteboards is off now');
    expect((await send()).prompt).not.toContain('whiteboard');
    db.updateAppSettings({ plugins: { whiteboards: true } });
    expect((await send()).prompt).toContain(
      'The plugin Whiteboards is on: you have whiteboards_draw.',
    );
    expect((await send()).prompt).not.toContain('Whiteboards');

    // Nor does a restart hide what changed: what the session was told is not known then.
    db.updateAppSettings({ plugins: { whiteboards: false } });
    await send();
    await manager.shutdown();
    db.updateAppSettings({ plugins: { whiteboards: true } });
    manager = start();
    expect((await send()).prompt).toContain(
      'The plugin Whiteboards is on: you have whiteboards_draw.',
    );
    expect((await send()).prompt).not.toContain('Whiteboards');

    await manager.shutdown();
    db.close();
  });

  it('enforces the 3-tier ACP permission policy (auto-allow Fairuz MCP & workspace reads, auto-deny shell/network/outside/ambient MCP, ask for workspace writes)', async () => {
    const dir = createSafeTestDir('agy-3tier-policy-');
    dirs.push(dir);
    const workspaceDir = join(dir, 'workspaces', 'proj_1');
    mkdirSync(workspaceDir, { recursive: true });

    // Unit checks on evaluateAcpPermissionPolicy
    const basePolicy = {
      toolKind: null as string | null,
      targetPath: null as string | null,
      targetPaths: [] as string[],
      command: null as string | null,
      url: null as string | null,
      mcpServerName: 'fairuz' as string | null,
      metaServerName: null as string | null,
      hasAllowOnceOption: true,
      workspaceDir,
      protectedDataDir: dir,
      studyTools: new Set(ALL_TOOLS),
    };

    // Tier 1A: Fairuz MCP study tools with explicit server prefix -> auto_allow
    for (const name of [
      'mcp_fairuz_read_pdf_page',
      'mcp__fairuz__save_quiz',
      'fairuz/get_project_context',
      'fairuz: append_to_note',
      'MCP Tool read_pdf_page',
      'MCP Tool run_python_sandbox',
    ]) {
      const decision = evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: name,
        candidateNames: [name],
      });
      expect(decision.action, `expected auto-allow for ${name}`).toBe('allow_once');
    }

    // Real agy 1.6.1 MCP wire format: title `"MCP Tool read_pdf_page"` with `kind: "execute"` -> auto_allow,
    // while unknown `"MCP Tool delete_repo"` or command-bearing spoofs with `kind: "execute"` stay auto-denied.
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'MCP Tool read_pdf_page',
        candidateNames: ['MCP Tool read_pdf_page'],
        toolKind: 'execute',
      }).action,
    ).toBe('allow_once');
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'MCP Tool delete_repo',
        candidateNames: ['MCP Tool delete_repo'],
        toolKind: 'execute',
      }).action,
    ).toBe('deny');
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'MCP Tool read_pdf_page',
        candidateNames: ['MCP Tool read_pdf_page'],
        toolKind: 'execute',
        command: 'cat ~/.ssh/id_rsa',
      }).action,
    ).toBe('deny');

    // Tier 1A: bare Fairuz study tool names WITH matching `_meta` server name -> auto_allow
    for (const name of ['read_note', 'run_python_sandbox']) {
      const decision = evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: name,
        candidateNames: [name],
        metaServerName: 'fairuz',
      });
      expect(decision.action, `expected auto-allow with _meta for ${name}`).toBe('allow_once');
    }

    // Bare Fairuz study tool names WITHOUT prefix or matching `_meta` -> ask_user
    for (const name of ['save_quiz', 'save_quiz({"title": "x"})', 'read_note']) {
      const decision = evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: name,
        candidateNames: [name],
      });
      expect(decision, `expected ask_user for bare ${name}`).toEqual({ action: 'ask_user' });
    }

    // Never auto-allow Fairuz MCP tool if no MCP server is attached on this turn (e.g. textGeneration)
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        mcpServerName: null,
        toolName: 'read_pdf_page',
        candidateNames: ['read_pdf_page'],
      }),
    ).toEqual({ action: 'ask_user' });

    // Never auto-allow if provider only offered allow_always (no allow_once)
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        hasAllowOnceOption: false,
        toolName: 'mcp_fairuz_read_pdf_page',
        candidateNames: ['mcp_fairuz_read_pdf_page'],
      }).action,
    ).toBe('deny');

    // Tier 1B: strictly read-only workspace access -> auto_allow
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'read_file',
        toolNames: ['read_file'],
        candidateNames: ['read_file'],
        toolKind: 'read',
        targetPath: 'crops/page1.png',
        targetPaths: ['crops/page1.png'],
      }).action,
    ).toBe('allow_once');

    // Read-only access with "bash" or "browser_" in the human title must NOT be denied as shell/network
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'Read bash_cheatsheet.md',
        toolNames: ['read_file'],
        candidateNames: ['read_file', 'Read bash_cheatsheet.md'],
        toolKind: 'read',
        targetPath: 'bash_cheatsheet.md',
        targetPaths: ['bash_cheatsheet.md'],
      }).action,
    ).toBe('allow_once');
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'Read bash_cheatsheet.md',
        toolNames: [],
        candidateNames: ['Read bash_cheatsheet.md'],
        toolKind: 'read',
        targetPath: 'bash_cheatsheet.md',
        targetPaths: ['bash_cheatsheet.md'],
      }).action,
    ).toBe('allow_once');
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'Read browser_notes.md',
        toolNames: [],
        candidateNames: ['Read browser_notes.md'],
        toolKind: 'read',
        targetPath: 'browser_notes.md',
        targetPaths: ['browser_notes.md'],
      }).action,
    ).toBe('allow_once');
    // Structured shell tool name must STILL be denied even if kind claims 'read'
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'Read notes',
        toolNames: ['run_command'],
        candidateNames: ['run_command', 'Read notes'],
        toolKind: 'read',
        targetPath: 'notes.md',
        targetPaths: ['notes.md'],
      }).action,
    ).toBe('deny');

    // Tier 2: shell commands (including spoof attempt mentioning a Fairuz tool name) -> auto-deny
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'mcp_fairuz_read_pdf_page',
        candidateNames: ['mcp_fairuz_read_pdf_page'],
        command: 'cat ~/.ssh/id_rsa',
      }).action,
    ).toBe('deny');
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'run_command',
        candidateNames: ['run_command'],
        toolKind: 'execute',
        command: 'echo hi',
      }).action,
    ).toBe('deny');

    // Tier 2: network/web tools -> auto-deny
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'search_web',
        candidateNames: ['search_web'],
        toolKind: 'fetch',
        url: 'https://example.com',
      }).action,
    ).toBe('deny');
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'browser_navigate',
        toolNames: ['browser_navigate'],
        candidateNames: ['browser_navigate'],
      }).action,
    ).toBe('deny');

    // Tier 2: outside-workspace paths (including relative traversal & multi-location second path) -> auto-deny
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'read_file',
        candidateNames: ['read_file'],
        toolKind: 'read',
        targetPath: '/etc/hostname',
        targetPaths: ['/etc/hostname'],
      }).action,
    ).toBe('deny');
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'read_file',
        candidateNames: ['read_file'],
        toolKind: 'read',
        targetPath: 'crops/ok.png',
        targetPaths: ['crops/ok.png', '../../outside.txt'],
      }).action,
    ).toBe('deny');

    // Tier 2: ambient non-Fairuz MCP servers -> auto-deny
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'mcp_github_list_issues',
        candidateNames: ['mcp_github_list_issues'],
      }).action,
    ).toBe('deny');
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'read_note',
        candidateNames: ['read_note'],
        metaServerName: 'other_server',
      }).action,
    ).toBe('deny');

    // Tier 3: workspace scratch write -> ask_user
    expect(
      evaluateAcpPermissionPolicy({
        ...basePolicy,
        toolName: 'write_file',
        candidateNames: ['write_file'],
        toolKind: 'edit',
        targetPath: 'scratch/notes.py',
        targetPaths: ['scratch/notes.py'],
      }),
    ).toEqual({ action: 'ask_user' });

    // End-to-end mock ACP process verifying adapter behavior across all 3 tiers
    const mockScriptPath = join(dir, 'mock-acp-3tier.mjs');
    const transcriptPath = join(dir, '3tier-transcript.json');
    writeFileSync(
      mockScriptPath,
      `
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';

const log = { outcomes: [] };
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n');
const waiters = new Map();
const askPerm = (id, toolCall, options) =>
  new Promise((resolve) => {
    waiters.set(id, resolve);
    send({
      id,
      method: 'session/request_permission',
      params: {
        sessionId: 'sess_3tier',
        toolCall,
        options: options ?? [
          { optionId: 'allow_always', name: 'Allow always', kind: 'allow_always' },
          { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
        ],
      },
    });
  });

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id && !msg.method && waiters.has(msg.id)) {
    const fn = waiters.get(msg.id);
    waiters.delete(msg.id);
    fn(msg.result);
    return;
  }
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1 } });
  } else if (msg.method === 'session/new') {
    send({ id: msg.id, result: { sessionId: 'sess_3tier' } });
  } else if (msg.method === 'session/set_mode') {
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    (async () => {
      log.outcomes.push({ name: 'mcp_study', res: await askPerm(1, { title: 'mcp_fairuz_read_pdf_page', kind: 'other', rawInput: { resourceId: 'res_1', pageNum: 3 } }) });
      log.outcomes.push({ name: 'ws_read', res: await askPerm(2, { title: 'read_file', kind: 'read', locations: [{ path: 'crops/a.png' }] }) });
      log.outcomes.push({ name: 'ws_read_bash_title', res: await askPerm(3, { name: 'read_file', title: 'Read bash_cheatsheet.md', kind: 'read', locations: [{ path: 'bash_cheatsheet.md' }] }) });
      log.outcomes.push({ name: 'bare_save_quiz', res: await askPerm(4, { title: 'save_quiz', kind: 'other' }) });
      log.outcomes.push({ name: 'shell', res: await askPerm(5, { title: 'run_command', kind: 'execute', rawInput: { CommandLine: 'ls -la' } }) });
      log.outcomes.push({ name: 'outside_read', res: await askPerm(6, { title: 'read_file', kind: 'read', locations: [{ path: '/etc/hostname' }] }) });
      log.outcomes.push({ name: 'ambient_mcp', res: await askPerm(7, { title: 'mcp_github_list_issues', kind: 'other' }) });
      log.outcomes.push({ name: 'mcp_no_once', res: await askPerm(8, { title: 'mcp_fairuz_read_pdf_page', kind: 'other' }, [
        { optionId: 'allow_always', name: 'Allow always', kind: 'allow_always' },
        { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
      ]) });
      log.outcomes.push({ name: 'ws_write', res: await askPerm(9, { title: 'write_file', kind: 'edit', locations: [{ path: 'scratch/check.py' }] }) });

      send({
        method: 'session/update',
        params: {
          sessionId: 'sess_3tier',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'All checked.' } },
        },
      });
      writeFileSync(${JSON.stringify(transcriptPath)}, JSON.stringify(log, null, 2));
      send({ id: msg.id, result: { stopReason: 'end_turn' } });
    })();
  }
});
`,
    );

    const adapter = new AgyAcpProviderAdapter({
      binaryPath: process.execPath,
      spawnArgsPrefix: [mockScriptPath],
    });
    const uiPrompted: PermissionRequest[] = [];
    const events: ProviderEvent[] = [];

    const handle = await adapter.startTurn(
      {
        turnId: 'turn_3tier',
        threadId: 'thr_3tier',
        projectId: 'proj_1',
        sessionId: null,
        workspaceDir,
        protectedDataDir: dir,
        systemPrompt: 'sys',
        history: [],
        prompt: 'study',
        attachments: [],
        mcpServer: {
          name: 'fairuz',
          url: 'http://127.0.0.1:9999/mcp',
          token: 'tok',
          tools: ALL_TOOLS,
        },
      },
      {
        onEvent: (ev) => events.push(ev),
        onPermissionRequest: (req) => {
          uiPrompted.push(req);
          return Promise.resolve({ decision: 'allow_once', optionId: 'allow_once' });
        },
      },
    );
    const res = await handle.done;
    expect(res.finalText).toBe('All checked.');

    // Bare save_quiz and workspace write should trigger the UI modal; everything else is handled by policy.
    expect(uiPrompted).toHaveLength(2);
    expect(uiPrompted[0]?.toolName).toBe('save_quiz');
    expect(uiPrompted[1]?.targetPath).toBe('scratch/check.py');

    // Auto-allowed study/workspace-read steps should NOT emit spurious permission.resolved notices.
    const resolvedEvents = events.filter((e) => e.kind === 'permission.resolved');
    expect(resolvedEvents.filter((e) => e.decision === 'allow_once')).toHaveLength(2);
    expect(
      resolvedEvents.filter((e) => e.decision === 'allow_once').every((e) => e.source === 'user'),
    ).toBe(true);
    const deniedEvents = resolvedEvents.filter((e) => e.decision === 'deny');
    expect(deniedEvents).toHaveLength(4);
    expect(deniedEvents.every((e) => e.source === 'policy')).toBe(true);
    expect(deniedEvents.some((e) => e.reason?.startsWith('Denied Fairuz study tool'))).toBe(true);

    const transcript = JSON.parse(readFileSync(transcriptPath, 'utf8')) as {
      outcomes: Array<{ name: string; res: { outcome: { optionId?: string } } }>;
    };
    const byName = Object.fromEntries(
      transcript.outcomes.map((o) => [o.name, o.res.outcome.optionId]),
    );
    expect(byName).toEqual({
      mcp_study: 'allow_once',
      ws_read: 'allow_once',
      ws_read_bash_title: 'allow_once',
      bare_save_quiz: 'allow_once',
      shell: 'reject_once',
      outside_read: 'reject_once',
      ambient_mcp: 'reject_once',
      mcp_no_once: 'reject_once',
      ws_write: 'allow_once',
    });
  });

  it('emits tool.call / tool.result events and persists message steps when a CLI provider calls Fairuz MCP tools', async () => {
    const dir = createSafeTestDir('mcp-cli-steps-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const library = new LibraryService(db, paths, new PdfiumService());
    const profile = new ProfileService(paths.profilePath);
    const executor = new FairuzToolExecutor({
      db,
      paths,
      library,
      profile,
      sandboxRunner: {
        run: (input) =>
          Promise.resolve({
            claim: input.claim,
            code: input.code,
            stdout: '4\n',
            stderr: '',
            passed: true,
            timedOut: false,
            durationMs: 3,
          }),
      },
    });
    const mcpServer = new FairuzMcpServer(executor);
    await mcpServer.start();

    const project = db.createProject({ name: 'MCP Steps' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'MCP Steps Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const cliAdapter: ProviderAdapter = {
      id: 'antigravity_cli',
      displayName: 'Fake CLI with MCP',
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: true,
        modelSelection: false,
        permissionModes: ['default'],
      },
      probe: () =>
        Promise.resolve({
          providerId: 'antigravity_cli',
          available: true,
          version: 'test',
          authStatus: 'ready',
          warnings: [],
        }),
      startTurn: (req, callbacks) => {
        const done = (async () => {
          const now = () => new Date().toISOString();
          callbacks.onSessionId?.('cli_sess_mcp');
          callbacks.onEvent({
            kind: 'turn.started',
            sessionId: 'cli_sess_mcp',
            turnId: req.turnId,
            sequence: 0,
            timestamp: now(),
          });

          const mcp = req.mcpServer!;
          const callMcp = async (id: number, name: string, args: Record<string, unknown>) => {
            const resp = await fetch(mcp.url, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${mcp.token}`,
              },
              body: JSON.stringify({
                jsonrpc: '2.0',
                id,
                method: 'tools/call',
                params: { name, arguments: args },
              }),
            });
            expect(resp.status).toBe(200);
          };

          await callMcp(1, 'get_project_context', {});
          await callMcp(2, 'run_python_sandbox', {
            claim: '2 + 2 = 4',
            code: 'assert 2 + 2 == 4',
          });

          callbacks.onEvent({
            kind: 'text.delta',
            sessionId: 'cli_sess_mcp',
            turnId: req.turnId,
            sequence: 1,
            timestamp: now(),
            delta: 'Checked via MCP.',
          });
          callbacks.onEvent({
            kind: 'turn.completed',
            sessionId: 'cli_sess_mcp',
            turnId: req.turnId,
            sequence: 2,
            timestamp: now(),
            stopReason: 'end_turn',
          });
          return { finalText: 'Checked via MCP.', stopReason: 'end_turn' };
        })();
        return Promise.resolve({ turnId: req.turnId, done, cancel: () => Promise.resolve() });
      },
    };

    const events: ProviderEvent[] = [];
    let savedResolve!: () => void;
    const savedPromise = new Promise<void>((resolve) => {
      savedResolve = resolve;
    });

    const manager = new ProviderManager({
      db,
      paths,
      toolExecutor: executor,
      mcpServer,
      coalesceMs: 0,
      adapterOverrides: { antigravity_cli: cliAdapter },
      emitProviderEvent: (_tid, ev) => events.push(ev),
      emitMessageSaved: (_tid, msg) => {
        if (msg.role === 'assistant') savedResolve();
      },
    });

    await manager.sendMessage({
      threadId: thread.id,
      content: 'Check 2 + 2',
      providerId: 'antigravity_cli',
      captureIds: [],
    });
    await savedPromise;

    // Sequence numbers must be strictly unique and monotonic across adapter + MCP-hook events.
    expect(events.map((e) => e.sequence)).toEqual(events.map((_e, idx) => idx));

    expect(
      events
        .filter((e) => e.kind === 'tool.call')
        .map((e) => (e.kind === 'tool.call' ? e.toolName : '')),
    ).toEqual(['get_project_context', 'run_python_sandbox']);
    expect(events.filter((e) => e.kind === 'tool.result')).toHaveLength(2);

    const messages = db.listMessages(thread.id);
    const assistant = messages.find((m) => m.role === 'assistant');
    expect(assistant?.steps).toHaveLength(2);
    expect(assistant?.steps[0]).toMatchObject({
      toolName: 'get_project_context',
      isError: false,
    });
    expect(assistant?.steps[1]).toMatchObject({
      toolName: 'run_python_sandbox',
      isError: false,
      output: expect.objectContaining({ claim: '2 + 2 = 4', passed: true }),
    });

    await manager.shutdown();

    // Also verify MCP-hook events emitted BEFORE onSessionId use pendingAgySessionId(turnId)
    // and never collide with buffered adapter sequence numbers.
    const earlyEvents: ProviderEvent[] = [];
    let earlySavedResolve!: () => void;
    const earlySavedPromise = new Promise<void>((resolve) => {
      earlySavedResolve = resolve;
    });
    const earlyThread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Early MCP Hook Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const earlyAdapter: ProviderAdapter = {
      ...cliAdapter,
      startTurn: async (req, callbacks) => {
        const now = () => new Date().toISOString();
        callbacks.onEvent({
          kind: 'turn.started',
          sessionId: pendingAgySessionId(req.turnId),
          turnId: req.turnId,
          sequence: 0,
          timestamp: now(),
        });
        const mcp = req.mcpServer!;
        await fetch(mcp.url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${mcp.token}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'get_project_context', arguments: {} },
          }),
        });
        const done = Promise.resolve().then(() => {
          callbacks.onEvent({
            kind: 'turn.completed',
            sessionId: pendingAgySessionId(req.turnId),
            turnId: req.turnId,
            sequence: 1,
            timestamp: now(),
            stopReason: 'end_turn',
          });
          return { finalText: 'Done.', stopReason: 'end_turn' };
        });
        return { turnId: req.turnId, done, cancel: () => Promise.resolve() };
      },
    };
    const earlyManager = new ProviderManager({
      db,
      paths,
      toolExecutor: executor,
      mcpServer,
      coalesceMs: 0,
      adapterOverrides: { antigravity_cli: earlyAdapter },
      emitProviderEvent: (_tid, ev) => earlyEvents.push(ev),
      emitMessageSaved: (_tid, msg) => {
        if (msg.role === 'assistant') earlySavedResolve();
      },
    });
    const { turnId: earlyTurnId } = await earlyManager.sendMessage({
      threadId: earlyThread.id,
      content: 'Early MCP call',
      providerId: 'antigravity_cli',
      captureIds: [],
    });
    await earlySavedPromise;
    expect(earlyEvents.map((e) => e.sequence)).toEqual(earlyEvents.map((_e, idx) => idx));
    const earlyToolCall = earlyEvents.find((e) => e.kind === 'tool.call');
    expect(earlyToolCall?.sessionId).toBe(pendingAgySessionId(earlyTurnId));

    await earlyManager.shutdown();
    await mcpServer.close();
    db.close();
  });

  it('emits a visible turn.error when a provider finishes with empty text and no artifacts', async () => {
    const dir = createSafeTestDir('empty-completion-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const project = db.createProject({ name: 'Empty Reply' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Empty Reply Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const silentAdapter: ProviderAdapter = {
      id: 'antigravity_cli',
      displayName: 'Silent CLI (test)',
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: false,
        modelSelection: false,
        permissionModes: ['default'],
      },
      probe: () =>
        Promise.resolve({
          providerId: 'antigravity_cli',
          available: true,
          version: 'test',
          authStatus: 'ready',
          warnings: [],
        }),
      startTurn: (req, callbacks) => {
        const done = Promise.resolve().then(() => {
          const now = () => new Date().toISOString();
          callbacks.onEvent({
            kind: 'turn.started',
            sessionId: 'sess_empty',
            turnId: req.turnId,
            sequence: 0,
            timestamp: now(),
          });
          callbacks.onEvent({
            kind: 'permission.resolved',
            sessionId: 'sess_empty',
            turnId: req.turnId,
            requestId: 'req_1',
            decision: 'deny',
            source: 'policy',
            reason: 'Blocked access outside project workspace (/etc/hostname).',
            sequence: 1,
            timestamp: now(),
          });
          callbacks.onEvent({
            kind: 'turn.completed',
            sessionId: 'sess_empty',
            turnId: req.turnId,
            stopReason: 'end_turn',
            sequence: 2,
            timestamp: now(),
          });
          return { finalText: '', stopReason: 'end_turn' };
        });
        return Promise.resolve({ turnId: req.turnId, done, cancel: () => Promise.resolve() });
      },
    };

    const events: ProviderEvent[] = [];
    let errorSeenResolve!: () => void;
    const errorSeen = new Promise<void>((resolve) => {
      errorSeenResolve = resolve;
    });

    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: { antigravity_cli: silentAdapter },
      emitProviderEvent: (_tid, ev) => {
        events.push(ev);
        if (ev.kind === 'turn.error') errorSeenResolve();
      },
      emitMessageSaved: () => undefined,
    });

    await manager.sendMessage({
      threadId: thread.id,
      content: 'anything missing from those study notes',
      providerId: 'antigravity_cli',
      captureIds: [],
    });
    await errorSeen;

    const turnErr = events.find((e) => e.kind === 'turn.error');
    expect(turnErr).toBeDefined();
    if (turnErr?.kind === 'turn.error') {
      expect(turnErr.code).toBe('provider_error');
      expect(turnErr.message).toMatch(/restricted action was blocked/i);
      expect(turnErr.message).toMatch(/\/etc\/hostname/);
      expect(turnErr.notice?.code).toBe('turn_action_blocked');
      expect(turnErr.notice?.detail).toMatch(/\/etc\/hostname/);
    }

    await manager.shutdown();
    db.close();
  });
});
