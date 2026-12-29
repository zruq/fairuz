import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  lutimesSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  type Project,
  SERVER_FAILED_PREFIX,
  SERVER_READY_PREFIX,
  ServerFailedLineSchema,
  STOP_WITH_STDIN_ENV,
  type Thread,
} from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import WebSocket from 'ws';
import { FairuzDatabase } from './db.ts';
import { createFairuzServer } from './server.ts';
import {
  callRpc,
  createTestDir,
  isAlive,
  readPids,
  removeTestDir,
  STUBBORN_CLAUDE,
  waitUntil,
  writeShellScript,
} from './test-support.ts';

const here = dirname(fileURLToPath(import.meta.url));
const TOKEN = 'cli-test-token-0123456789';
const TIMEOUT_MS = 30_000;

/** The real entry point as a child process, the way the desktop runs it. */
describe('server process', () => {
  let dataDir: string;
  let child: ChildProcessWithoutNullStreams;

  beforeEach(() => {
    // Not in /tmp, which the server refuses.
    const base = resolve(here, '../../../.vitest-tmp');
    mkdirSync(base, { recursive: true });
    dataDir = mkdtempSync(join(base, 'cli-'));
  });
  afterEach(() => {
    child.kill('SIGKILL');
    rmSync(dataDir, { recursive: true, force: true });
  });

  function run(dir: string, env: NodeJS.ProcessEnv = {}): ChildProcessWithoutNullStreams {
    child = spawn(process.execPath, [join(here, 'cli.ts')], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        // Not the developer's own shell, whose profile the server would run.
        SHELL: '/bin/false',
        [STOP_WITH_STDIN_ENV]: '1',
        FAIRUZ_DATA_DIR: dir,
        FAIRUZ_DB_PATH: join(dir, 'fairuz.sqlite'),
        FAIRUZ_SESSION_TOKEN: TOKEN,
        FAIRUZ_ALLOWED_ORIGINS: 'fairuz://app',
        ...env,
      },
    });
    return child;
  }

  async function lineAfter(prefix: string): Promise<unknown> {
    for await (const line of createInterface({ input: child.stdout })) {
      if (line.startsWith(prefix)) return JSON.parse(line.slice(prefix.length));
    }
    throw new Error(`The server ended without printing ${prefix}`);
  }

  it(
    'stops when its stdin closes, after the requests its clients had already sent',
    async () => {
      const exited = once(run(dataDir), 'exit');
      const { wsUrl } = (await lineAfter(SERVER_READY_PREFIX)) as { wsUrl: string };
      const ws = new WebSocket(`${wsUrl}?token=${TOKEN}`, { origin: 'fairuz://app' });
      await once(ws, 'open');
      // Told to stop first, as when the computer shuts down: the client is still saving.
      child.stdin.end();
      for (let i = 0; i < 20; i++) {
        const params = { name: `Project ${i}` };
        ws.send(JSON.stringify({ id: String(i), method: 'projects.create', params }));
      }
      ws.close();
      expect(await exited).toEqual([0, null]);
      const db = new FairuzDatabase(join(dataDir, 'fairuz.sqlite'));
      expect(db.listProjects()).toHaveLength(20);
      db.close();
    },
    TIMEOUT_MS,
  );

  it.skipIf(process.platform === 'win32').each(['SIGINT', 'SIGTERM', 'SIGHUP'] as const)(
    'finishes stopping when %s is repeated',
    async (signal) => {
      const exited = once(run(dataDir), 'exit');
      const { wsUrl } = (await lineAfter(SERVER_READY_PREFIX)) as { wsUrl: string };
      // An open client makes it wait before it closes the database.
      const ws = new WebSocket(`${wsUrl}?token=${TOKEN}`, { origin: 'fairuz://app' });
      await once(ws, 'open');
      child.kill(signal);
      await sleep(200);
      child.kill(signal);
      await sleep(200);
      ws.close();
      expect(await exited).toEqual([0, null]);
    },
    TIMEOUT_MS,
  );

  it(
    'removes the prompts that an earlier one left when it was killed, and nothing else',
    async () => {
      const tmp = join(dataDir, 'tmp');
      const twoDaysAgo = Date.now() / 1000 - 2 * 24 * 60 * 60;
      const put = (name: string, isOld: boolean) => {
        mkdirSync(join(tmp, name), { recursive: true });
        writeFileSync(join(tmp, name, 'system-prompt.md'), 'They are in their second year.');
        if (isOld) utimesSync(join(tmp, name), twoDaysAgo, twoDaysAgo);
      };
      for (const name of ['fairuz-claude-aB3xY9', 'fairuz-opencode-Zz0000']) put(name, true);
      const kept = ['fairuz-claude-old', 'fairuz-claude-aB3xY9z', 'fairuz-codex-aB3xY9', 'mine'];
      for (const name of kept) put(name, true);
      put('fairuz-claude-nEw111', false);
      kept.push('fairuz-claude-nEw111');
      // Making one takes special rights on Windows.
      if (process.platform !== 'win32') {
        const link = 'fairuz-claude-liNk22';
        symlinkSync(join(tmp, 'mine'), join(tmp, link));
        lutimesSync(join(tmp, link), twoDaysAgo, twoDaysAgo);
        kept.push(link);
      }

      run(join(dataDir, 'data'), { TMPDIR: tmp, TEMP: tmp, TMP: tmp });
      await lineAfter(SERVER_READY_PREFIX);
      const ofPrompts = () => readdirSync(tmp).filter((name) => /^fairuz-|^mine$/.test(name));
      await vi.waitFor(() => expect(ofPrompts().sort()).toEqual(kept.sort()), 5000);
      expect(readdirSync(join(tmp, 'mine'))).toEqual(['system-prompt.md']);
    },
    TIMEOUT_MS,
  );

  it(
    'says why it could not start, then exits with an error',
    async () => {
      const file = join(dataDir, 'not-a-folder');
      writeFileSync(file, '');
      const exited = once(run(file), 'exit');
      const { error } = ServerFailedLineSchema.parse(await lineAfter(SERVER_FAILED_PREFIX));
      expect(error.code).toBe('startup_failed');
      expect(error.detail).toBeTruthy();
      expect(await exited).toEqual([1, null]);
    },
    TIMEOUT_MS,
  );
});

it('stops its work only after the windows that are still saving have gone', async () => {
  const server = await createFairuzServer({ dbPath: ':memory:', watchSkills: false });
  const ws = new WebSocket(`${server.wsUrl}?token=${server.sessionToken}`);
  await once(ws, 'open');
  const stopsWork = vi.spyOn(server.library, 'close');
  const closed = server.close({ waitForClientsMs: 60_000 });
  // Far more turns than it would need to get there without waiting.
  for (let i = 0; i < 20; i++) {
    ws.send(JSON.stringify({ id: String(i), method: 'projects.list', params: {} }));
    await once(ws, 'message');
  }
  expect(stopsWork).not.toHaveBeenCalled();
  ws.close();
  await closed;
  expect(stopsWork).toHaveBeenCalledOnce();
});

/** With CLIs of its own, in a home folder of its own. */
describe.skipIf(process.platform === 'win32')('server process and the CLIs it starts', () => {
  let dir: string;
  const pids: number[] = [];

  afterEach(() => {
    for (const pid of pids.splice(0)) if (isAlive(pid)) process.kill(pid, 'SIGKILL');
    removeTestDir(dir);
  });

  function spawnServer(shell: string) {
    const server = spawn(process.execPath, [join(here, 'cli.ts')], {
      env: {
        HOME: dir,
        PATH: '/usr/bin:/bin',
        SHELL: shell,
        FAIRUZ_DATA_DIR: join(dir, 'data'),
        FAIRUZ_SESSION_TOKEN: TOKEN,
      },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    pids.push(server.pid!);
    return server;
  }

  /**
   * The server as a program, in a home folder of its own, with a `claude` that only the login
   * shell's PATH leads to, and a reply from it under way.
   */
  async function startWithReply() {
    dir = createTestDir('cli-');
    const pidFile = join(dir, 'pids');
    const claude = join(dir, 'claude.mjs');
    writeFileSync(claude, STUBBORN_CLAUDE);
    writeShellScript(
      join(dir, 'tools/claude'),
      `exec '${process.execPath}' '${claude}' '${pidFile}' "$@"`,
    );
    const shell = join(dir, 'fake-shell');
    writeShellScript(
      shell,
      `for last; do :; done\nPATH='${join(dir, 'tools')}':/usr/bin:/bin; export PATH\nexec /bin/sh -c "$last"`,
    );

    const server = spawnServer(shell);
    let output = '';
    server.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    await waitUntil(() => output.includes(SERVER_READY_PREFIX) && output.endsWith('\n'), 20_000);
    const { wsUrl } = JSON.parse(
      output.slice(output.indexOf(SERVER_READY_PREFIX) + SERVER_READY_PREFIX.length),
    ) as { wsUrl: string };

    const connection = { wsUrl, sessionToken: TOKEN };
    const { project } = await callRpc<{ project: Project }>(connection, 'projects.create', {
      name: 'Signals',
    });
    const { thread } = await callRpc<{ thread: Thread }>(connection, 'threads.create', {
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
    });
    await callRpc(connection, 'threads.sendMessage', {
      threadId: thread.id,
      content: 'Hello',
      providerId: 'claude_code',
    });
    await waitUntil(() => readPids(pidFile).length === 2);
    const cliPids = readPids(pidFile);
    pids.push(...cliPids);
    return { server, cliPids };
  }

  it.each([
    ['its terminal is closed', ['SIGHUP']],
    ['Ctrl-C is pressed twice', ['SIGINT', 'SIGINT']],
    ['it is asked to stop twice', ['SIGTERM', 'SIGTERM']],
  ] as const)(
    'finishes stopping its CLIs when %s',
    async (_name, signals) => {
      const { server, cliPids } = await startWithReply();
      const exited = once(server, 'exit');
      for (const signal of signals) {
        server.kill(signal);
        // Still stopping: the CLI ignores being asked, which takes over a second.
        await new Promise((r) => setTimeout(r, 200));
      }
      expect(await exited).toEqual([0, null]);
      await waitUntil(() => !cliPids.some(isAlive), 1000);
    },
    40_000,
  );

  it.each([
    ['its database is being opened', 'data/fairuz.sqlite'],
    ['the login shell is being read', 'shell-pid'],
  ])(
    'stops, and leaves no login shell behind, when it is asked to while %s',
    async (_name, sign) => {
      dir = createTestDir('cli-');
      const shell = join(dir, 'fake-shell');
      writeShellScript(shell, `trap '' TERM; echo $$ > '${dir}/shell-pid'; sleep 60`);
      const server = spawnServer(shell);
      const exited = once(server, 'exit');
      const deadline = Date.now() + 20_000;
      while (!existsSync(join(dir, sign)) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1));
      }
      expect(existsSync(join(dir, sign))).toBe(true);
      server.kill('SIGTERM');
      expect(await exited).toEqual([0, null]);
      const shells = readPids(join(dir, 'shell-pid'));
      pids.push(...shells);
      await waitUntil(() => !shells.some(isAlive), 1000);
    },
    30_000,
  );
});
