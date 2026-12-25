import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Project, STOP_WITH_STDIN_ENV, type Thread } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  callRpc,
  createTestDir,
  isAlive,
  readPids,
  removeTestDir,
  STUBBORN_CLAUDE,
  waitUntil,
  writeShellScript,
} from '../../server/src/test-support.ts';
import { LocalServer, type ServerChild } from './local-server.ts';

const SERVER_ENTRY = fileURLToPath(new URL('../../server/src/cli.ts', import.meta.url));

/** The real server under the real shell code, with a fake `claude` in a home folder of its own. */
describe.skipIf(process.platform === 'win32')('a server that crashes', () => {
  let dir: string;
  let server: LocalServer;
  const children: ServerChild[] = [];
  const pids: number[] = [];

  afterEach(async () => {
    await server.stop();
    for (const pid of pids.splice(0)) if (isAlive(pid)) process.kill(pid, 'SIGKILL');
    removeTestDir(dir);
  });

  /** Starts a reply that does not end, and returns the process ids of the CLI and its child. */
  async function startReply(earlier: number): Promise<number[]> {
    const { wsUrl, sessionToken } = server.bootstrap!;
    const connection = { wsUrl, sessionToken };
    const { project } = await callRpc<{ project: Project }>(connection, 'projects.create', {
      name: 'Crash',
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
    await waitUntil(() => readPids(join(dir, 'pids')).length === earlier + 2);
    const started = readPids(join(dir, 'pids')).slice(earlier);
    pids.push(...started);
    return started;
  }

  it('takes its CLIs with it, and leaves those of the next server alone', async () => {
    dir = createTestDir('crash-');
    mkdirSync(join(dir, 'tmp'));
    writeFileSync(join(dir, 'claude.mjs'), STUBBORN_CLAUDE);
    const claude = join(dir, '.local/bin/claude');
    writeShellScript(claude, `exec '${process.execPath}' '${dir}/claude.mjs' '${dir}/pids' "$@"`);
    server = new LocalServer({
      launch: (token) => {
        // As `launchServer` in main.ts does.
        const child = spawn(process.execPath, [SERVER_ENTRY], {
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: true,
          env: {
            HOME: dir,
            PATH: '/usr/bin:/bin',
            SHELL: '/bin/false',
            [STOP_WITH_STDIN_ENV]: '1',
            FAIRUZ_DATA_DIR: join(dir, 'data'),
            // A server that is killed leaves the prompt of the reply there.
            TMPDIR: join(dir, 'tmp'),
            FAIRUZ_SESSION_TOKEN: token,
          },
        });
        children.push(child);
        return child;
      },
      onState: () => undefined,
    });
    const serves = (number: number) =>
      waitUntil(() => server.state.phase === 'ready' && server.state.server === number, 20_000);

    server.start();
    await serves(1);
    const old = await startReply(0);
    expect(old.every(isAlive)).toBe(true);

    children[0]!.kill('SIGKILL');
    await waitUntil(() => !old.some(isAlive), 2000);
    await serves(2);
    const current = await startReply(2);
    // Past the time anything about the old server is still being ended.
    await new Promise((r) => setTimeout(r, 1500));
    expect(current.every(isAlive)).toBe(true);

    await server.stop();
    expect(children[1]!.exitCode).toBe(0);
    expect(current.some(isAlive)).toBe(false);
  }, 60_000);
});
