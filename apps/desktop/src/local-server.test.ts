import { spawn } from 'node:child_process';
import { STOP_WITH_STDIN_ENV, serverMessage, type StartupState } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  LocalServer,
  type LocalServerOptions,
  parseServerLine,
  type ServerChild,
} from './local-server.ts';

const READY = {
  httpUrl: 'http://127.0.0.1:42000',
  wsUrl: 'ws://127.0.0.1:42000/rpc',
  serverVersion: '0.1.0',
};
const say = (text: string) => `process.stdout.write(${JSON.stringify(`${text}\n`)});`;
const SAY_READY = say(`FAIRUZ_READY:${JSON.stringify(READY)}`);
const STOP_WITH_STDIN = `process.stdin.resume().on('close', () => process.exit(0));`;
const STAY = 'setInterval(() => {}, 1000);';

describe('parseServerLine', () => {
  it('reads ready, status and failure lines, and nothing else', () => {
    expect(parseServerLine(`FAIRUZ_READY:${JSON.stringify({ ...READY, extra: 1 })}`)).toEqual({
      kind: 'ready',
      server: READY,
    });
    expect(parseServerLine('FAIRUZ_STATUS:{"phase":"migrating"}')).toEqual({
      kind: 'phase',
      phase: 'migrating',
    });
    const error = serverMessage('startup_data_too_new', {}, 'Too new.');
    expect(parseServerLine(`FAIRUZ_FAILED:${JSON.stringify({ error })}`)).toEqual({
      kind: 'failed',
      error,
    });
    for (const line of [
      'other log output',
      'FAIRUZ_READY:{"httpUrl":',
      'FAIRUZ_READY:{}',
      'FAIRUZ_STATUS:{"phase":"dancing"}',
      'FAIRUZ_FAILED:{"error":"text"}',
    ]) {
      expect(parseServerLine(line), line).toBeNull();
    }
  });
});

/** Real child processes, each running the next of `scripts` (the last one again after that). */
describe.skipIf(process.platform === 'win32')('LocalServer', () => {
  const children: ServerChild[] = [];

  function setup(scripts: string[], options: Partial<LocalServerOptions> = {}) {
    const states: StartupState[] = [];
    const tokens: string[] = [];
    const server = new LocalServer({
      launch: (token) => {
        const script = scripts[Math.min(tokens.length, scripts.length - 1)] ?? '';
        tokens.push(token);
        const child = spawn(process.execPath, ['-e', script], {
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: true,
          env: { ...process.env, [STOP_WITH_STDIN_ENV]: '1' },
        });
        children.push(child);
        return child;
      },
      onState: (state) => states.push(state),
      ...options,
    });
    const reaches = (phase: StartupState['phase']) =>
      vi.waitFor(() => expect(server.state.phase).toBe(phase), { timeout: 8_000, interval: 10 });
    /** Until the given server of this run is the one in use. */
    const serves = (number: number) =>
      vi.waitFor(() => expect(server.state).toEqual({ phase: 'ready', server: number }), {
        timeout: 8_000,
        interval: 10,
      });
    return { server, states, tokens, reaches, serves };
  }

  const isRunning = (child: ServerChild) => child.exitCode === null && child.signalCode === null;

  afterEach(() => {
    vi.useRealTimers();
    for (const child of children.splice(0)) if (isRunning(child)) child.kill('SIGKILL');
  });

  it('reports each phase, hands out the address when ready, and stops through stdin', async () => {
    const { server, states, tokens, reaches } = setup([
      say('FAIRUZ_STATUS:{"phase":"backing_up"}') +
        say('FAIRUZ_STATUS:{"phase":"migrating"}') +
        SAY_READY +
        STOP_WITH_STDIN,
    ]);
    server.start();
    expect(server.bootstrap).toBeNull();
    await reaches('ready');
    expect(states.map((s) => s.phase)).toEqual(['starting', 'backing_up', 'migrating', 'ready']);
    expect(server.bootstrap).toEqual({ ...READY, sessionToken: tokens[0] });
    await server.stop();
    expect(children[0]?.exitCode).toBe(0);
    // Stopping on purpose is not a failure.
    expect(server.state.phase).toBe('ready');
  });

  it('has no deadline once a migration is reported', async () => {
    const { server, states, reaches } = setup([
      `${say('FAIRUZ_STATUS:{"phase":"migrating"}')}process.stdin.once('data', () => { ${SAY_READY} });${STOP_WITH_STDIN}`,
    ]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    server.start();
    await reaches('migrating');
    vi.advanceTimersByTime(60 * 60_000);
    children[0]?.stdin.write('done');
    await reaches('ready');
    expect(states.map((s) => s.phase)).toEqual(['starting', 'migrating', 'ready']);
    await server.stop();
  });

  it('gives up on a server that says nothing, and ends it', async () => {
    const { server, reaches } = setup([STAY], { startTimeoutMs: 50, stopTimeoutMs: 50 });
    server.start();
    await reaches('failed');
    expect(server.state).toMatchObject({ error: { code: 'startup_failed' } });
    await vi.waitFor(() => expect(children[0]?.signalCode).toBe('SIGKILL'), { timeout: 5_000 });
  });

  it('shows the reason a server gave, and can start again', async () => {
    const error = serverMessage('startup_disk_full', { requiredMb: 9, availableMb: 1 }, 'Full.');
    const { server, tokens, reaches } = setup([
      `${say(`FAIRUZ_FAILED:${JSON.stringify({ error })}`)}setTimeout(() => process.exit(1), 100);`,
      SAY_READY + STOP_WITH_STDIN,
    ]);
    server.start();
    await reaches('failed');
    expect(server.state).toEqual({ phase: 'failed', error });
    // A double click starts one server, and the first one's exit does not count against it.
    await Promise.all([server.retry(), server.retry()]);
    await reaches('ready');
    expect(tokens).toHaveLength(2);
    expect(tokens[0]).not.toBe(tokens[1]);
    await server.stop();
  });

  it('keeps what a server printed when it stops without giving a reason', async () => {
    const { server, reaches } = setup([`console.error('no such module'); process.exit(3);`]);
    server.start();
    await reaches('failed');
    expect(server.state).toMatchObject({
      error: { code: 'startup_failed', detail: 'Exit code 3\n\nno such module' },
    });
  });

  it('fails when the server cannot be run at all', async () => {
    const { server, reaches } = setup([], {
      launch: () => spawn('/nonexistent/fairuz', [], { stdio: ['pipe', 'pipe', 'pipe'] }),
    });
    server.start();
    await reaches('failed');
    expect(server.state).toMatchObject({ error: { detail: expect.stringMatching(/ENOENT/) } });
  });

  it('restarts a server that stops by itself once, then says so', async () => {
    const { server, states, reaches, serves } = setup([SAY_READY + STAY]);
    server.start();
    await serves(1);
    children[0]?.kill('SIGKILL');
    await serves(2);
    children[1]?.kill('SIGKILL');
    await reaches('failed');
    expect(server.state).toMatchObject({ error: { code: 'startup_stopped' } });
    expect(server.bootstrap).toBeNull();
    expect(children).toHaveLength(2);
    // The page needs the number to notice a new server, also after "Try again".
    await server.retry();
    await serves(3);
    expect(states).toEqual([
      { phase: 'starting' },
      { phase: 'ready', server: 1 },
      { phase: 'starting' },
      { phase: 'ready', server: 2 },
      expect.objectContaining({ phase: 'failed' }),
      { phase: 'starting' },
      { phase: 'starting' },
      { phase: 'ready', server: 3 },
    ]);
  });

  it('starts another one when asked, as often as asked, and not as after a failure', async () => {
    const { server, states, serves } = setup([SAY_READY + STOP_WITH_STDIN]);
    server.start();
    await serves(1);
    for (const next of [2, 3, 4]) {
      const restarted = server.restart();
      // Asking twice is asking once.
      void server.restart();
      expect(server.state.phase).toBe('starting');
      expect(server.bootstrap).toBeNull();
      expect(server.replacing).toBe(true);
      await restarted;
      expect(children[next - 2]?.exitCode).toBe(0);
      await serves(next);
    }
    expect(states.some(({ phase }) => phase === 'failed')).toBe(false);
    const last = server.restart();
    await server.stop();
    await last;
    expect(children).toHaveLength(4);
  });

  it('restarts again when the last time was long ago', async () => {
    const { server, serves } = setup([SAY_READY + STOP_WITH_STDIN], { restartAgainAfterMs: 0 });
    server.start();
    for (const number of [1, 2]) {
      await serves(number);
      children.at(-1)?.kill('SIGKILL');
    }
    await serves(3);
    await server.stop();
  });

  it('ignores what a server says after it was given up on', async () => {
    const { server, states, reaches } = setup(
      [
        `process.stdin.resume().on('close', () => { ${SAY_READY} setTimeout(() => process.exit(0), 100); });`,
      ],
      { startTimeoutMs: 50 },
    );
    server.start();
    let said = '';
    children[0]?.stdout.on('data', (chunk) => (said += chunk));
    await reaches('failed');
    await vi.waitFor(() => expect(said).toContain('FAIRUZ_READY:'), { timeout: 5_000 });
    await vi.waitFor(() => expect(children[0]?.exitCode).toBe(0), { timeout: 5_000 });
    expect(states.map((s) => s.phase)).toEqual(['starting', 'failed']);
    expect(server.bootstrap).toBeNull();
  });

  /** Says it failed, and takes a while to close the database after that. */
  const FAILS_SLOWLY =
    say(`FAIRUZ_FAILED:${JSON.stringify({ error: serverMessage('startup_failed', {}, 'No.') })}`) +
    `process.stdin.resume().on('close', () => setTimeout(() => process.exit(1), 400));`;

  it('starts again only once the failed server has ended', async () => {
    let othersRunning = -1;
    const { server, reaches } = setup([], {
      launch: () => {
        othersRunning = children.filter(isRunning).length;
        const script = children.length === 0 ? FAILS_SLOWLY : SAY_READY + STOP_WITH_STDIN;
        const child = spawn(process.execPath, ['-e', script], { detached: true });
        children.push(child);
        return child;
      },
    });
    server.start();
    await reaches('failed');
    await server.retry();
    await reaches('ready');
    expect(children).toHaveLength(2);
    expect(othersRunning).toBe(0);
    await server.stop();
  });

  it('starts nothing when it is stopped during a retry', async () => {
    const { server, reaches } = setup([FAILS_SLOWLY]);
    server.start();
    await reaches('failed');
    const retry = server.retry();
    await server.stop();
    await retry;
    expect(children).toHaveLength(1);
    expect(isRunning(children[0]!)).toBe(false);
  });

  /** Ready once a process of its own runs, whose pid it prints to stderr. */
  const STARTS_A_TOOL =
    `const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(STAY)}], { stdio: 'ignore' });` +
    `child.on('spawn', () => { console.error(child.pid); ${SAY_READY} });${STAY}`;

  async function startWithTool(options: Partial<LocalServerOptions>) {
    const { server, serves } = setup([STARTS_A_TOOL, SAY_READY + STOP_WITH_STDIN], options);
    server.start();
    let tool = 0;
    children[0]?.stderr.on('data', (chunk) => (tool = Number(chunk)));
    await serves(1);
    await vi.waitFor(() => expect(tool).toBeGreaterThan(0));
    return { server, serves, toolRuns: () => expect(() => process.kill(tool, 0)) };
  }

  it('ends a server that will not stop, with what it started', async () => {
    const { server, toolRuns } = await startWithTool({ stopTimeoutMs: 100 });
    await server.stop();
    expect(children[0]?.signalCode).toBe('SIGKILL');
    await vi.waitFor(() => toolRuns().toThrow(/ESRCH/));
  });

  it('ends what a server had started when it stops by itself', async () => {
    const { server, serves, toolRuns } = await startWithTool({});
    children[0]?.kill('SIGKILL');
    await serves(2);
    await vi.waitFor(() => toolRuns().toThrow(/ESRCH/));
    await server.stop();
  });

  it('waits longer when it is stopped during a migration', async () => {
    const { server, reaches } = setup(
      [
        `${say('FAIRUZ_STATUS:{"phase":"migrating"}')}process.stdin.resume().on('close', () => setTimeout(() => process.exit(0), 400));`,
      ],
      { stopTimeoutMs: 50 },
    );
    server.start();
    await reaches('migrating');
    await server.stop();
    expect(children[0]?.exitCode).toBe(0);
  });

  it('is not ready any more when an update ends after it was told to stop', async () => {
    const { server, states, reaches } = setup([
      `${say('FAIRUZ_STATUS:{"phase":"migrating"}')}process.stdin.resume().on('close', () => { ${SAY_READY} setTimeout(() => process.exit(0), 200); });`,
    ]);
    server.start();
    await reaches('migrating');
    expect(server.updating).toBe(true);
    await server.stop();
    expect(states.map((s) => s.phase)).toEqual(['starting', 'migrating']);
    expect(server.bootstrap).toBeNull();
  });

  it('says when it replaces a server the page was connected to', async () => {
    const { server, reaches, serves } = setup([SAY_READY + STAY]);
    server.start();
    expect(server.replacing).toBe(false);
    await serves(1);
    expect(server.replacing).toBe(false);
    children[0]?.kill('SIGKILL');
    await reaches('starting');
    expect(server.replacing).toBe(true);
    await serves(2);
    expect(server.replacing).toBe(false);
    children[1]?.kill('SIGKILL');
    await reaches('failed');
    expect(server.replacing).toBe(false);
  });
});
