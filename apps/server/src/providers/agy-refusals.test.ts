import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProviderEvent } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createTestDir, removeTestDir } from '../test-support.ts';
import { AgyAcpProviderAdapter } from './agy-acp-adapter.ts';

/**
 * As `agy` 1.6.7 does it (2026-12-31): what is refused ends the turn, without a word. `plan` has the
 * steps of each message: a command that it tries, or something that it writes. With `goesOn` the turn
 * outlives the refusal.
 */
const FAKE_AGY = String.raw`
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const [, , planPath, logPath] = process.argv;
const plan = JSON.parse(readFileSync(planPath, 'utf8'));
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
let answered = () => {};
const isRefused = (command) =>
  new Promise((resolve) => {
    answered = ({ outcome }) => resolve(outcome.optionId === 'no');
    const toolCall = { title: command, kind: 'execute', rawInput: { CommandLine: command } };
    const options = [{ optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }];
    send({ id: 'ask', method: 'session/request_permission', params: { toolCall, options } });
  });
createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (id === 'ask') return answered(result);
  if (method === 'session/new') return send({ id, result: { sessionId: 'sess_1' } });
  if (method !== 'session/prompt') return id !== undefined && send({ id, result: {} });
  appendFileSync(logPath, JSON.stringify(params) + '\n');
  for (const { command, goesOn, text } of plan.shift() ?? []) {
    if (command && (await isRefused(command)) && !goesOn) break;
    if (text) {
      send({ method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
    }
  }
  send({ id, result: { stopReason: 'end_turn' } });
});
`;

type Plan = Array<Array<{ command: string; goesOn?: true } | { text: string }>>;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

async function reply(plan: Plan, tools: string[] | null = ['run_python_sandbox']) {
  const dir = createTestDir('agy-refusals-');
  dirs.push(dir);
  const [script, planPath, logPath] = ['agy.mjs', 'plan.json', 'log.jsonl'].map((name) =>
    join(dir, name),
  ) as [string, string, string];
  writeFileSync(script, FAKE_AGY);
  writeFileSync(planPath, JSON.stringify(plan));
  const adapter = new AgyAcpProviderAdapter({
    binaryPath: process.execPath,
    spawnArgsPrefix: [script, planPath, logPath],
  });
  const events: ProviderEvent[] = [];
  const handle = await adapter.startTurn(
    {
      turnId: 'turn_1',
      threadId: 'thr_1',
      projectId: 'proj_1',
      sessionId: null,
      workspaceDir: dir,
      protectedDataDir: dir,
      systemPrompt: 'sys',
      history: [],
      prompt: 'Which chapters are there?',
      attachments: [],
      mcpServer: tools
        ? { name: 'fairuz', url: 'http://127.0.0.1:9/mcp', token: 'tok', tools }
        : undefined,
    },
    {
      onEvent: (event) => events.push(event),
      onPermissionRequest: () => Promise.resolve({ decision: 'deny' }),
    },
  );
  const { finalText } = await handle.done;
  const sent = existsSync(logPath) ? readFileSync(logPath, 'utf8').trim().split('\n') : [];
  return { finalText, events, sent };
}

describe('Antigravity, when Fairuz refuses something', () => {
  const command = 'python3 -c "print(1)"';

  it('goes on with its reply in the same session, and is told where it can run code', async () => {
    const { finalText, events, sent } = await reply([
      [{ text: 'Let me look.' }, { command }, { text: 'never' }],
      [{ text: 'There are ten.' }],
    ]);
    expect(finalText).toBe('Let me look.\n\nThere are ten.');
    const told = events.flatMap((event) => (event.kind === 'text.delta' ? [event.delta] : []));
    expect(told.join('')).toBe(finalText);
    expect(events.filter(({ kind }) => kind === 'turn.completed')).toHaveLength(1);
    expect(sent).toHaveLength(2);
    expect(JSON.parse(sent[1]!)).toMatchObject({ sessionId: 'sess_1' });
    expect(sent[1]).toMatch(/run_python_sandbox.*\/results/);
    expect(sent[1]).not.toContain('Which chapters');
  });

  it('is told of no tool that it does not have', async () => {
    const { finalText, sent } = await reply([[{ command }], [{ text: 'Ten.' }]], ['search_pages']);
    expect(finalText).toBe('Ten.');
    expect(sent[1]).toContain('read_file');
    expect(sent[1]).not.toContain('run_python_sandbox');

    const alone = await reply([[{ command }], [{ text: 'Ten.' }]], null);
    expect(alone.finalText).toBe('Ten.');
    expect(alone.sent[1]).not.toMatch(/run_python_sandbox|read_file/);
  });

  it('is told once, and not when it wrote on by itself', async () => {
    const again = await reply([[{ command }], [{ command }], [{ text: 'never' }]]);
    expect(again).toMatchObject({ finalText: '' });
    expect(again.sent).toHaveLength(2);
    const wrote = await reply([[{ command, goesOn: true }, { text: 'Ten.' }], [{ text: 'never' }]]);
    expect(wrote).toMatchObject({ finalText: 'Ten.' });
    expect(wrote.sent).toHaveLength(1);
  });
});
