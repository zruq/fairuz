import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import {
  createFairuzServer,
  type FairuzServerOptions,
  type RunningFairuzServer,
} from './server.ts';
import {
  createTestDir,
  isAlive,
  readPids,
  removeTestDir,
  STUBBORN_CLAUDE,
  STUBBORN_CLI,
  waitUntil,
} from './test-support.ts';

/** A stubborn `agy` that prints half a reply. */
const FAKE_AGY = `${STUBBORN_CLI}
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method } = JSON.parse(line);
  if (method === 'session/prompt') {
    out({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'Half an answer from agy' } } } });
  } else if (id !== undefined) {
    out({ jsonrpc: '2.0', id, result: method === 'session/new' ? { sessionId: 'sess_1' } : {} });
  }
});
`;

/** A sign-in that waits, with a child that stands for the learner's browser. */
function signInScript(pidFile: string): string {
  return `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const browser = spawn('sleep', ['30'], { stdio: 'ignore' });
writeFileSync(${JSON.stringify(pidFile)}, process.pid + '\\n' + browser.pid + '\\n');
setInterval(() => {}, 1000);`;
}

const dirs: string[] = [];
const servers: RunningFairuzServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

async function startServer(options: (dir: string) => Partial<FairuzServerOptions> = () => ({})) {
  const dir = createTestDir('shutdown-');
  dirs.push(dir);
  const pidFile = join(dir, 'pids');
  const fake = (name: string, source: string) => {
    const path = join(dir, name);
    writeFileSync(path, source);
    return { binaryPath: process.execPath, spawnArgsPrefix: [path, pidFile] };
  };
  const dbPath = join(dir, 'fairuz.sqlite');
  const server = await createFairuzServer({
    dataDir: dir,
    dbPath,
    coalesceMs: 0,
    agyOptions: fake('agy.mjs', FAKE_AGY),
    claudeOptions: fake('claude.mjs', STUBBORN_CLAUDE),
    setupOptions: {
      resolveCli: () => join(dir, 'not-installed'),
      scriptCommand: () => ({
        command: '/bin/sh',
        args: ['-c', `trap '' TERM; echo $$ >> '${pidFile}'; while :; do sleep 1; done`],
      }),
    },
    ...options(dir),
  });
  servers.push(server);
  const project = server.db.createProject({ name: 'Shutdown' });
  const newThread = () =>
    server.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
  return { server, dir, dbPath, pidFile, project, newThread };
}

/** Until the server has read these partial replies: a CLI prints them some time after it has started. */
const hasRead = (server: RunningFairuzServer, ...replies: string[]) =>
  waitUntil(() => {
    const events = server.providers.sentOfRunning().map(({ event }) => event);
    const text = events.map((e) => (e.kind === 'text.delta' ? e.delta : '')).join('');
    return replies.every((reply) => text.includes(reply));
  });

const posixOnly = it.skipIf(process.platform === 'win32');

describe('stopping what one AI is doing', () => {
  posixOnly('ends its programs, and leaves those of the others alone', async () => {
    const { server, pidFile, newThread } = await startServer();
    const ask = async (providerId: 'antigravity_cli' | 'claude_code') => {
      const before = readPids(pidFile);
      await server.providers.sendMessage({
        content: 'Explain this',
        captureIds: [],
        threadId: newThread().id,
        providerId,
      });
      await waitUntil(() => readPids(pidFile).length === before.length + 2);
      return readPids(pidFile).slice(before.length);
    };
    const [agy, claude] = [await ask('antigravity_cli'), await ask('claude_code')];
    // As when the program of one is uninstalled.
    let wasRefused = false;
    await server.providers.closeProvider('antigravity_cli', async () => {
      await waitUntil(() => !agy.some(isAlive), 4000);
      await ask('antigravity_cli').catch(() => (wasRefused = true));
    });
    expect(wasRefused).toBe(true);
    expect(claude.every(isAlive)).toBe(true);
    await ask('antigravity_cli');
  });
});

describe('server shutdown', () => {
  posixOnly(
    'kills CLIs and installers that ignore SIGTERM, with their children, and keeps partial answers',
    async () => {
      const { server, dbPath, pidFile, newThread } = await startServer();
      const agyThread = newThread();
      const claudeThread = newThread();
      const turn = { content: 'Explain this', captureIds: [] };
      await server.providers.sendMessage({
        ...turn,
        threadId: agyThread.id,
        providerId: 'antigravity_cli',
      });
      await server.providers.sendMessage({
        ...turn,
        threadId: claudeThread.id,
        providerId: 'claude_code',
      });
      await server.setup.install('codex_cli');
      // Two CLIs with a child each, and the installer.
      await waitUntil(() => readPids(pidFile).length === 5);
      await hasRead(server, 'Half an answer from agy', 'Half an answer from claude');
      const pids = readPids(pidFile);
      expect(pids.every(isAlive)).toBe(true);

      const started = Date.now();
      await Promise.all([server.close(), server.close()]);
      expect(Date.now() - started).toBeLessThan(4000);

      await waitUntil(() => !pids.some(isAlive), 1000);
      const db = new FairuzDatabase(dbPath);
      try {
        for (const [thread, text] of [
          [agyThread, 'Half an answer from agy'],
          [claudeThread, 'Half an answer from claude'],
        ] as const) {
          expect(db.listMessages(thread.id)).toMatchObject([
            { role: 'user' },
            { role: 'assistant', content: text, stopReason: 'cancelled' },
          ]);
        }
      } finally {
        db.close();
      }
    },
    20_000,
  );

  posixOnly('reports what a restart would interrupt', async () => {
    const { server, newThread } = await startServer();
    expect(server.activity()).toEqual({
      turn: false,
      install: false,
      signIn: false,
      backup: false,
    });

    await server.setup.install('codex_cli');
    expect(server.activity()).toEqual({ turn: false, install: true, signIn: false, backup: false });

    await server.providers.sendMessage({
      threadId: newThread().id,
      content: 'Hello',
      captureIds: [],
      providerId: 'antigravity_cli',
    });
    expect(server.activity()).toEqual({ turn: true, install: true, signIn: false, backup: false });

    await server.close();
    expect(server.activity()).toEqual({
      turn: false,
      install: false,
      signIn: false,
      backup: false,
    });
    await expect(server.setup.install('codex_cli')).rejects.toThrow(/shutting down/);
  });

  posixOnly(
    'ends a turn whose CLI ignores it, however long that CLI is normally given',
    async () => {
      const { server, dbPath, newThread } = await startServer((dir) => ({
        claudeOptions: {
          binaryPath: process.execPath,
          spawnArgsPrefix: [join(dir, 'claude.mjs'), join(dir, 'pids')],
          killGraceMs: 60_000,
        },
      }));
      const thread = newThread();
      await server.providers.sendMessage({
        threadId: thread.id,
        content: 'Explain this',
        captureIds: [],
        providerId: 'claude_code',
      });
      await hasRead(server, 'Half an answer from claude');
      await server.close();
      const db = new FairuzDatabase(dbPath);
      try {
        expect(db.listMessages(thread.id)).toMatchObject([
          { role: 'user' },
          { content: 'Half an answer from claude', stopReason: 'cancelled' },
        ]);
      } finally {
        db.close();
      }
    },
  );

  posixOnly('kills a health check that hangs', async () => {
    const { server, pidFile } = await startServer((dir) => ({
      codexOptions: {
        binaryPath: process.execPath,
        spawnArgsPrefix: [join(dir, 'agy.mjs'), join(dir, 'pids')],
      },
    }));
    void server.providers.listProviders().catch(() => undefined);
    // `claude` and `codex`, with a child each.
    await waitUntil(() => readPids(pidFile).length >= 4);
    const pids = readPids(pidFile);
    await server.close();
    await waitUntil(() => !pids.some(isAlive), 500);
  });

  posixOnly('lets an installer clean up after itself', async () => {
    const { server, dir } = await startServer((dir) => {
      const script = join(dir, 'install.sh');
      writeFileSync(
        script,
        `trap "sleep 0.5; touch '${dir}/cleaned'; exit 1" TERM
touch '${dir}/started'
while :; do sleep 0.1; done`,
      );
      return {
        setupOptions: {
          resolveCli: () => join(dir, 'not-installed'),
          // Like the vendors' one-liners: the script runs in a shell under the one Fairuz starts.
          scriptCommand: () => ({
            command: '/bin/sh',
            args: ['-c', `cat '${script}' | /bin/sh; true`],
          }),
        },
      };
    });
    await server.setup.install('codex_cli');
    await waitUntil(() => existsSync(join(dir, 'started')));
    const started = Date.now();
    await server.close();
    expect(existsSync(join(dir, 'cleaned'))).toBe(true);
    expect(Date.now() - started).toBeLessThan(4000);
  });

  posixOnly('stops only the CLI of a sign-in: its child can be the learner’s browser', async () => {
    const { server, pidFile } = await startServer((dir) => {
      const cli = join(dir, 'sign-in.mjs');
      writeFileSync(cli, signInScript(join(dir, 'pids')));
      return { setupOptions: { resolveCli: () => process.execPath, cliArgsPrefix: [cli] } };
    });
    await server.setup.signIn('claude_code');
    expect(server.activity()).toEqual({ turn: false, install: false, signIn: true, backup: false });
    await waitUntil(() => readPids(pidFile).length === 2);
    const [cli, browser] = readPids(pidFile) as [number, number];
    try {
      await server.close();
      await waitUntil(() => !isAlive(cli), 1000);
      expect(isAlive(browser)).toBe(true);
    } finally {
      if (isAlive(browser)) process.kill(browser, 'SIGKILL');
    }
  });

  posixOnly('takes installers and sign-ins down when it is killed, but no browser', async () => {
    const dir = createTestDir('shutdown-');
    dirs.push(dir);
    const signIn = join(dir, 'sign-in.mjs');
    writeFileSync(signIn, signInScript(join(dir, 'sign-in-pids')));
    const crashing = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
const { createFairuzServer } = await import(${JSON.stringify(new URL('./server.ts', import.meta.url).href)});
const dir = ${JSON.stringify(dir)};
const server = await createFairuzServer({
  dataDir: dir,
  dbPath: dir + '/fairuz.sqlite',
  setupOptions: {
    resolveCli: (cli) => (cli === 'claude' ? process.execPath : dir + '/not-installed'),
    cliArgsPrefix: [${JSON.stringify(signIn)}],
    scriptCommand: () => ({
      command: '/bin/sh',
      args: ['-c', "trap '' TERM HUP; sleep 60 & echo $$ > " + dir + '/installer-pids; echo $! >> ' + dir + '/installer-pids; wait'],
    }),
  },
});
await server.setup.install('codex_cli');
await server.setup.signIn('claude_code');
`,
      ],
      { stdio: 'ignore' },
    );
    const pidsIn = (name: string) => readPids(join(dir, name));
    try {
      await waitUntil(
        () => pidsIn('installer-pids').length === 2 && pidsIn('sign-in-pids').length === 2,
      );
      const [cli, browser] = pidsIn('sign-in-pids') as [number, number];
      const others = [cli, ...pidsIn('installer-pids')];
      expect([...others, browser].every(isAlive)).toBe(true);
      crashing.kill('SIGKILL');
      await waitUntil(() => !others.some(isAlive), 2000);
      await new Promise((r) => setTimeout(r, 200));
      expect(isAlive(browser)).toBe(true);
    } finally {
      crashing.kill('SIGKILL');
      for (const pid of [...pidsIn('installer-pids'), ...pidsIn('sign-in-pids')]) {
        if (isAlive(pid)) process.kill(pid, 'SIGKILL');
      }
    }
  });
});
