import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { execCli } from './cli-env.ts';
import {
  type KillScope,
  killRemainingProcesses,
  spawnTracked,
  stopProcess,
} from './process-tree.ts';

const IGNORES_SIGTERM = `process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);`;

/** A process with a child that ignores SIGTERM; the parent does too when `stubborn`. */
function parentScript(stubborn: boolean): string {
  return `
const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(`${IGNORES_SIGTERM} console.log(process.pid)`)}], { stdio: ['ignore', 'pipe', 'ignore'] });
child.stdout.once('data', (pid) => console.log(String(pid).trim()));
${stubborn ? IGNORES_SIGTERM : 'setInterval(() => {}, 1000);'}
`;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntilGone(pid: number, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (isAlive(pid)) {
    if (Date.now() > deadline) throw new Error(`Process ${pid} is still running`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const grandchildren: number[] = [];

async function start(scope: KillScope, stubborn: boolean) {
  const child: ChildProcess = spawnTracked(
    process.execPath,
    ['-e', parentScript(stubborn)],
    { stdio: ['ignore', 'pipe', 'ignore'] },
    scope,
  );
  const [chunk] = (await once(child.stdout!, 'data')) as [Buffer];
  const grandchild = Number(chunk.toString());
  grandchildren.push(grandchild);
  return { child, pid: child.pid!, grandchild };
}

describe.skipIf(process.platform === 'win32')('process trees', () => {
  afterEach(async () => {
    vi.useRealTimers();
    await killRemainingProcesses(1000);
    for (const pid of grandchildren.splice(0)) if (isAlive(pid)) process.kill(pid, 'SIGKILL');
  });

  it('kills a process that ignores SIGTERM, and its child, after the grace period', async () => {
    const { child, pid, grandchild } = await start('tree', true);
    stopProcess(child, 300);
    await new Promise((r) => setTimeout(r, 100));
    expect(isAlive(pid)).toBe(true);
    await waitUntilGone(pid);
    await waitUntilGone(grandchild);
  });

  it('kills a child that outlives a process that did stop', async () => {
    const { child, grandchild } = await start('tree', false);
    const exited = once(child, 'exit');
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    // So long that its guard, which is there for a server that crashed, is not what ends it.
    stopProcess(child, 60_000);
    await exited;
    expect(isAlive(grandchild)).toBe(true);
    vi.advanceTimersByTime(60_000);
    vi.useRealTimers();
    await waitUntilGone(grandchild);
  });

  it('kills everything at once in the last pass, a tree already being stopped included', async () => {
    const running = await start('tree', true);
    const stopping = await start('tree', false);
    stopProcess(stopping.child, 60_000);
    await waitUntilGone(stopping.pid);

    await killRemainingProcesses(1000);
    for (const { pid, grandchild } of [running, stopping]) {
      await waitUntilGone(pid);
      await waitUntilGone(grandchild);
    }
  });

  it('leaves the children of a sign-in alone: one can be the learner’s browser', async () => {
    const cancelled = await start('process', true);
    stopProcess(cancelled.child, 100);
    await waitUntilGone(cancelled.pid);
    const atShutdown = await start('process', true);
    await killRemainingProcesses(1000);
    await waitUntilGone(atShutdown.pid, 200);
    expect(isAlive(cancelled.grandchild)).toBe(true);
    expect(isAlive(atShutdown.grandchild)).toBe(true);
  });

  it('gives up on a health check that hangs and ignores SIGTERM', async () => {
    const result = await new Promise<{ killed?: boolean; pid: number; isAlive: boolean }>(
      (resolve) => {
        execCli(
          '/bin/sh',
          ['-c', `trap '' TERM; echo $$; while :; do sleep 1; done`],
          { env: process.env, timeout: 1000 },
          (error, stdout) => {
            const pid = Number(stdout);
            resolve({ killed: error?.killed, pid, isAlive: isAlive(pid) });
          },
        );
      },
    );
    // It is told before the end of it.
    expect(result).toMatchObject({ killed: true, isAlive: true });
    await waitUntilGone(result.pid);
  });

  it('leaves what a CLI kept running after it finished to itself', async () => {
    const child = spawnTracked(
      process.execPath,
      [
        '-e',
        `const child = require('node:child_process').spawn('sleep', ['30'], { stdio: 'ignore' }); console.log(child.pid); setTimeout(() => process.exit(0), 100);`,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
      'tree',
    );
    const exited = once(child, 'exit');
    const [chunk] = (await once(child.stdout!, 'data')) as [Buffer];
    const left = Number(chunk.toString());
    grandchildren.push(left);
    await exited;
    await killRemainingProcesses(1000);
    await new Promise((r) => setTimeout(r, 200));
    expect(isAlive(left)).toBe(true);
  });

  it('ends what a killed server was stopping, and not what a finished CLI left running', async () => {
    const holdsChild = (after: string) =>
      `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(`${IGNORES_SIGTERM} console.log(process.pid)`)}], { stdio: ['ignore', 'inherit', 'ignore'] }); ${after}`;
    const server = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
import { once } from 'node:events';
const { spawnTracked, stopProcess } = await import(${JSON.stringify(new URL('./process-tree.ts', import.meta.url).href)});
const start = async (script) => {
  const child = spawnTracked(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] }, 'tree');
  const exited = once(child, 'exit');
  const [pid] = await once(child.stdout, 'data');
  return { child, exited, pid: Number(pid) };
};
const finished = await start(${JSON.stringify(holdsChild('setTimeout(() => process.exit(0), 500)'))});
await finished.exited;
const stopping = await start(${JSON.stringify(holdsChild('setInterval(() => {}, 1000)'))});
stopProcess(stopping.child, 900);
await stopping.exited;
console.log(JSON.stringify([finished.pid, stopping.pid]));
// It never gets to end that itself.
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
`,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const [line] = (await once(server.stdout, 'data')) as [Buffer];
    const [left, stopping] = JSON.parse(line.toString()) as [number, number];
    grandchildren.push(left, stopping);
    server.kill('SIGKILL');
    await once(server, 'exit');
    expect(isAlive(stopping)).toBe(true);
    await waitUntilGone(stopping);
    expect(isAlive(left)).toBe(true);
  });
});
