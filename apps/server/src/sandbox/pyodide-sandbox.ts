import { randomBytes } from 'node:crypto';
import { type ChildProcess, fork } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PythonSandboxResult } from '@fairuz/contracts';
import type { PythonSandboxRunner } from '../tools/tool-handlers.ts';

type ChildOutbound =
  | { type: 'ready'; coldStartMs: number; pythonVersion: string }
  | {
      type: 'result';
      id: number;
      nonce: string;
      passed: boolean;
      stdout: string;
      stderr: string;
      durationMs: number;
    }
  | { type: 'init_error'; message: string };

interface StandbyChild {
  child: ChildProcess;
  ready: Promise<{ coldStartMs: number; pythonVersion: string }>;
  pendingId: number | null;
  pendingNonce: string | null;
  pendingResolve?: (msg: {
    passed: boolean;
    stdout: string;
    stderr: string;
    durationMs: number;
  }) => void;
  pendingReject?: (err: Error) => void;
}

const INIT_TIMEOUT_MS = 30_000;
const MIN_RUN_TIMEOUT_MS = 500;
const MAX_RUN_TIMEOUT_MS = 10_000;

function resolveWorkerScriptPath(): string {
  const candidates = ['./sandbox/pyodide-worker.mjs', './pyodide-worker.mjs'];
  for (const rel of candidates) {
    const candidatePath = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(candidatePath)) {
      return candidatePath;
    }
  }
  return fileURLToPath(new URL('./pyodide-worker.ts', import.meta.url));
}

function resolvePyodideRealDir(): string {
  const req = createRequire(import.meta.url);
  return realpathSync(dirname(req.resolve('pyodide/package.json')));
}

function killChild(child: ChildProcess): void {
  if (child.exitCode === null && !child.killed) {
    try {
      child.kill('SIGKILL');
    } catch {
      // Ignore races where child already exited.
    }
  }
}

/**
 * Hardened Pyodide/WASM Python sandbox (`docs/security.md`):
 * - Runs each check inside a **fresh one-shot child process** under Node 24 `--permission`
 *   mode (read-only access strictly to `pyodide` and the worker script directory, zero write,
 *   child-process, worker, or addon grants, and empty environment).
 * - Computes `passed` and captures stdout/stderr strictly in JS (never Python `json.dumps`).
 * - Maintains one pre-warmed clean standby child process so consecutive checks stay fast
 *   without ever sharing Python interpreter state.
 * - Enforces the time limit here with SIGKILL; the worker's own watchdog only matters when this
 *   process dies first.
 */
export class PyodideSandboxRunner implements PythonSandboxRunner {
  private standby: StandbyChild | null = null;
  private active: StandbyChild | null = null;
  private queue: Promise<void> = Promise.resolve();
  private nextRunId = 1;
  private closed = false;
  lastColdStartMs: number | null = null;
  lastPythonVersion: string | null = null;

  private spawnCleanChild(): StandbyChild {
    if (this.closed) {
      throw new Error('PyodideSandboxRunner is closed');
    }

    const workerScriptPath = resolveWorkerScriptPath();
    const workerRealDir = realpathSync(dirname(workerScriptPath));
    const pyodideRealDir = resolvePyodideRealDir();

    const env: NodeJS.ProcessEnv = process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {};

    const child = fork(workerScriptPath, [pyodideRealDir], {
      execArgv: [
        '--permission',
        '--disallow-code-generation-from-strings',
        `--allow-fs-read=${pyodideRealDir}`,
        `--allow-fs-read=${workerRealDir}`,
      ],
      env,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });

    let resolveReady!: (info: { coldStartMs: number; pythonVersion: string }) => void;
    let rejectReady!: (err: Error) => void;
    let readySettled = false;

    const ready = new Promise<{ coldStartMs: number; pythonVersion: string }>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });

    const state: StandbyChild = {
      child,
      ready,
      pendingId: null,
      pendingNonce: null,
    };

    const initTimer = setTimeout(() => {
      if (readySettled) return;
      readySettled = true;
      rejectReady(new Error(`Pyodide sandbox failed to initialize within ${INIT_TIMEOUT_MS}ms`));
      if (this.standby === state) this.standby = null;
      if (this.active === state) this.active = null;
      killChild(child);
    }, INIT_TIMEOUT_MS);
    initTimer.unref();

    const failState = (err: Error) => {
      if (!readySettled) {
        readySettled = true;
        clearTimeout(initTimer);
        rejectReady(err);
      }
      if (state.pendingReject) {
        const reject = state.pendingReject;
        state.pendingReject = undefined;
        state.pendingResolve = undefined;
        state.pendingId = null;
        state.pendingNonce = null;
        reject(err);
      }
      if (this.standby === state) this.standby = null;
      if (this.active === state) this.active = null;
    };

    child.on('message', (msg: ChildOutbound) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ready') {
        if (!readySettled) {
          readySettled = true;
          clearTimeout(initTimer);
          this.lastColdStartMs = msg.coldStartMs;
          this.lastPythonVersion = msg.pythonVersion;
          resolveReady({ coldStartMs: msg.coldStartMs, pythonVersion: msg.pythonVersion });
        }
        return;
      }
      if (msg.type === 'init_error') {
        failState(new Error(`Pyodide initialization failed: ${msg.message}`));
        killChild(child);
        return;
      }
      if (
        msg.type === 'result' &&
        state.pendingId !== null &&
        state.pendingNonce !== null &&
        state.pendingId === msg.id &&
        state.pendingNonce === msg.nonce &&
        state.pendingResolve
      ) {
        const resolve = state.pendingResolve;
        state.pendingResolve = undefined;
        state.pendingReject = undefined;
        state.pendingId = null;
        state.pendingNonce = null;
        resolve({
          passed: msg.passed,
          stdout: msg.stdout,
          stderr: msg.stderr,
          durationMs: msg.durationMs,
        });
      }
    });

    child.on('error', (err) => {
      failState(err instanceof Error ? err : new Error(String(err)));
    });

    child.on('exit', (code, signal) => {
      if (code === 0) {
        failState(new Error('Pyodide sandbox process exited'));
      } else {
        failState(
          new Error(
            `Pyodide sandbox process exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})`,
          ),
        );
      }
    });

    return state;
  }

  private prewarmStandby(): void {
    if (this.closed || this.standby) return;
    try {
      const next = this.spawnCleanChild();
      this.standby = next;
      // Suppress unhandled rejections if runner closes during background pre-warm.
      next.ready.catch(() => undefined);
    } catch {
      this.standby = null;
    }
  }

  private claimChild(): StandbyChild {
    if (this.standby) {
      const claimed = this.standby;
      this.standby = null;
      return claimed;
    }
    return this.spawnCleanChild();
  }

  async warmup(): Promise<{ coldStartMs: number; pythonVersion: string }> {
    if (!this.standby) {
      this.standby = this.spawnCleanChild();
    }
    return this.standby.ready;
  }

  run(input: { claim: string; code: string; timeoutMs: number }): Promise<PythonSandboxResult> {
    const task = async (): Promise<PythonSandboxResult> => {
      if (this.closed) {
        return {
          claim: input.claim,
          code: input.code,
          stdout: '',
          stderr: 'Pyodide sandbox runner is closed.',
          passed: false,
          timedOut: false,
          durationMs: 0,
        };
      }

      const clampedTimeout = Math.min(
        MAX_RUN_TIMEOUT_MS,
        Math.max(MIN_RUN_TIMEOUT_MS, Math.round(input.timeoutMs)),
      );

      let state: StandbyChild;
      try {
        state = this.claimChild();
        this.active = state;
        // Wait for cold-start WASM init BEFORE starting the hard execution timer.
        await state.ready;
      } catch (err) {
        if (this.active) {
          killChild(this.active.child);
          this.active = null;
        }
        const message = err instanceof Error ? err.message : String(err);
        return {
          claim: input.claim,
          code: input.code,
          stdout: '',
          stderr: message,
          passed: false,
          timedOut: false,
          durationMs: 0,
        };
      }

      const id = this.nextRunId++;
      const nonce = randomBytes(16).toString('hex');
      const runStart = performance.now();

      try {
        return await new Promise<PythonSandboxResult>((resolve) => {
          let settled = false;
          const finish = (result: PythonSandboxResult) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (this.active === state) {
              this.active = null;
            }
            resolve(result);
          };

          const timer = setTimeout(() => {
            if (settled) return;
            state.pendingId = null;
            state.pendingNonce = null;
            state.pendingResolve = undefined;
            state.pendingReject = undefined;
            killChild(state.child);
            finish({
              claim: input.claim,
              code: input.code,
              stdout: '',
              stderr: `Execution timed out after ${clampedTimeout}ms; sandbox process killed and replaced.`,
              passed: false,
              timedOut: true,
              durationMs: Math.round(performance.now() - runStart),
            });
          }, clampedTimeout);
          timer.unref();

          state.pendingId = id;
          state.pendingNonce = nonce;
          state.pendingResolve = (res) => {
            finish({
              claim: input.claim,
              code: input.code,
              stdout: res.stdout,
              stderr: res.stderr,
              passed: res.passed,
              timedOut: false,
              durationMs: res.durationMs,
            });
          };
          state.pendingReject = (err) => {
            finish({
              claim: input.claim,
              code: input.code,
              stdout: '',
              stderr: err.message,
              passed: false,
              timedOut: false,
              durationMs: Math.round(performance.now() - runStart),
            });
          };

          state.child.send(
            { type: 'run', id, nonce, code: input.code, timeoutMs: clampedTimeout },
            (err) => {
              if (err) {
                state.pendingReject?.(err);
              }
            },
          );
        });
      } finally {
        // Ensure one-shot child never lingers, then pre-warm a fresh standby for the next check.
        const killFallback = setTimeout(() => killChild(state.child), 250);
        killFallback.unref();
        state.child.once('exit', () => clearTimeout(killFallback));
        this.prewarmStandby();
      }
    };

    const resultPromise = this.queue.then(task, task);
    this.queue = resultPromise.then(
      () => undefined,
      () => undefined,
    );
    return resultPromise;
  }

  async close(): Promise<void> {
    this.closed = true;
    const toKill: StandbyChild[] = [];
    if (this.active) {
      toKill.push(this.active);
      this.active = null;
    }
    if (this.standby) {
      toKill.push(this.standby);
      this.standby = null;
    }
    await Promise.all(
      toKill.map(
        (state) =>
          new Promise<void>((resolve) => {
            state.pendingId = null;
            state.pendingResolve = undefined;
            state.pendingReject?.(new Error('Pyodide sandbox closed'));
            state.pendingReject = undefined;
            if (state.child.exitCode !== null) {
              resolve();
              return;
            }
            state.child.once('exit', () => resolve());
            killChild(state.child);
          }),
      ),
    );
  }
}
