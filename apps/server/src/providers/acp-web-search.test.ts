import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProviderEvent } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createTestDir, removeTestDir } from '../test-support.ts';
import { acpWebSearches } from './acp-web-search.ts';
import { AgyAcpProviderAdapter, evaluateAcpPermissionPolicy } from './agy-acp-adapter.ts';

/** What `agy acp` 1.6.4 says of a search in the mode `default` (2026-12-27). It asks for nothing. */
const AGY = ['in_progress', 'completed'].map((status, i) => ({
  sessionUpdate: i === 0 ? 'tool_call' : 'tool_call_update',
  toolCallId: 'call_1',
  name: 'search_web',
  args: { query: 'Bibliotheca Alexandrina opening year' },
  status,
  kind: 'search',
  title: '"Bibliotheca Alexandrina opening year" on Web',
  rawInput: { query: 'Bibliotheca Alexandrina opening year' },
}));

/** The same of `opencode acp`, 2.2.7 and 2.6.7, with a stand-in for the service (2026-12-27). */
const call = (rest: object) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'call_1',
  ...rest,
});
const text = (words: string) => [{ type: 'content', content: { type: 'text', text: words } }];
const RUNNING = call({ status: 'in_progress', rawInput: { query: 'moons of Vrill' } });
const OPENCODE = [
  { ...call({ name: 'websearch', status: 'pending', rawInput: {} }), sessionUpdate: 'tool_call' },
  RUNNING,
  RUNNING,
  call({
    status: 'completed',
    content: text(
      '## [Vrill (moon) [1]](https://vrill.example/Moon_(disambiguation))\nPublished: 2026-01-01T00:00:00.000Z\n\nTwo of them.\n\n## [https://second.example/](https://second.example/)',
    ),
  }),
];

function told(name: string, updates: object[]) {
  const searches: object[] = [];
  const heard = acpWebSearches(name, (search) => searches.push(search));
  for (const update of updates) heard({ sessionId: 's', update });
  return searches;
}

describe('the web searches of an app over ACP', () => {
  it('are told once each, with their words and the pages they found', () => {
    expect(told('websearch', OPENCODE)).toEqual([
      {
        kind: 'tool.call',
        callId: 'call_1',
        toolName: 'web_search',
        input: { query: 'moons of Vrill' },
      },
      {
        kind: 'tool.result',
        callId: 'call_1',
        output: {
          pages: [
            { title: 'Vrill (moon) [1]', url: 'https://vrill.example/Moon_(disambiguation)' },
            { title: 'https://second.example/', url: 'https://second.example/' },
          ],
        },
        isError: false,
      },
    ]);
  });

  it('are told without pages where the app does not say what it found', () => {
    expect(told('search_web', AGY)).toMatchObject([
      { kind: 'tool.call', input: { query: 'Bibliotheca Alexandrina opening year' } },
      { kind: 'tool.result', output: { pages: [] }, isError: false },
    ]);
  });

  it('are told as failed, and no other tool is taken for one', () => {
    const failed = [...OPENCODE.slice(0, 2), call({ status: 'failed', content: text('No.') })];
    expect(told('websearch', failed)).toMatchObject([{}, { output: { pages: [] }, isError: true }]);
    expect(told('fairuz_search_pages', OPENCODE)).toEqual([]);
    expect(told('websearch', [{ sessionUpdate: 'agent_message_chunk' }, RUNNING])).toEqual([]);
  });
});

describe('the web and Antigravity', () => {
  const may = (toolName: string, more: object = {}, webSearch = true) =>
    evaluateAcpPermissionPolicy({
      toolName,
      toolNames: [toolName],
      candidateNames: [toolName],
      toolKind: 'search',
      targetPath: null,
      targetPaths: [],
      command: null,
      url: null,
      mcpServerName: 'fairuz',
      metaServerName: null,
      studyTools: new Set(['read_pdf_page']),
      webSearch,
      hasAllowOnceOption: true,
      workspaceDir: '/workspace',
      protectedDataDir: '/data',
      ...more,
    }).action;

  it('may search, in a turn that may', () => {
    expect(may('search_web')).toBe('allow_once');
    expect(may('search_web', {}, false)).toBe('deny');
  });

  it('may open no page, whatever it is called', () => {
    for (const tool of ['read_url_content', 'read_url', 'execute_url', 'browser_navigate']) {
      expect(may(tool)).toBe('deny');
      expect(may(tool, { url: 'https://example.com/?notes=private', toolKind: 'fetch' })).toBe(
        'deny',
      );
    }
    expect(may('search_web', { url: 'https://example.com/' })).toBe('deny');
    expect(may('search_web', { toolNames: ['search_web', 'read_url'] })).toBe('deny');
    expect(may('search_web', { metaServerName: 'other' })).toBe('deny');
    expect(may('run_command', { command: 'curl https://example.com' })).toBe('deny');
  });

  let dir = '';
  afterEach(() => {
    if (dir) removeTestDir(dir);
    dir = '';
  });

  it('has each search shown, also in a turn that was not to search', async () => {
    dir = createTestDir('agy-search-');
    const workspaceDir = join(dir, 'workspace');
    mkdirSync(workspaceDir);
    const cli = join(dir, 'agy.mjs');
    writeFileSync(
      cli,
      `
import { createInterface } from 'node:readline';
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method } = JSON.parse(line);
  if (method === 'session/prompt') {
    for (const update of ${JSON.stringify(AGY)}) send({ method: 'session/update', params: { sessionId: 's1', update } });
    send({ method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'In 2002.' } } } });
  }
  send({ id, result: method === 'session/new' ? { sessionId: 's1' } : { stopReason: 'end_turn' } });
});
`,
    );
    const adapter = new AgyAcpProviderAdapter({
      binaryPath: process.execPath,
      spawnArgsPrefix: [cli],
      settingsFilePath: join(dir, 'none.json'),
    });
    expect(adapter.capabilities.webSearch).toBe(true);
    for (const webSearch of [true, undefined]) {
      const events: ProviderEvent[] = [];
      const { done } = await adapter.startTurn(
        {
          turnId: 't1',
          threadId: 'th1',
          projectId: 'p1',
          sessionId: null,
          workspaceDir,
          protectedDataDir: dir,
          systemPrompt: 'You are the tutor.',
          history: [],
          prompt: 'When did it open?',
          attachments: [],
          webSearch,
        },
        {
          onEvent: (event) => events.push(event),
          onPermissionRequest: () => Promise.reject(new Error('Nobody is asked.')),
        },
      );
      expect((await done).finalText).toBe('In 2002.');
      expect(events.filter(({ kind }) => kind.startsWith('tool.'))).toMatchObject([
        { kind: 'tool.call', toolName: 'web_search', sessionId: 's1' },
        { kind: 'tool.result', callId: 'call_1', output: { pages: [] } },
      ]);
    }
  });
});
