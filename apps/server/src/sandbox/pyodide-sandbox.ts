import { randomBytes } from 'node:crypto';
import { type ChildProcess, fork } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PythonRun, PythonRunInput, PythonSandboxRunner } from '../tools/python-tool.ts';
import { PICTURE_LIMITS, type PicturesLeftOut } from './picture-limits.ts';
import { packagesFor, pythonPackagesDir } from './python-packages.ts';

type ChildOutbound =
  | { type: 'ready'; coldStartMs: number; pythonVersion: string }
  | { type: 'begun'; id: number; nonce: string }
  | {
      type: 'result';
      id: number;
      nonce: string;
      passed: boolean;
      stdout: string;
      stderr: string;
      pictures: string[];
      picturesLeftOut: PicturesLeftOut;
      durationMs: number;
    }
  | { type: 'init_error'; message: string };

interface StandbyChild {
  child: ChildProcess;
  ready: Promise<{ coldStartMs: number; pythonVersion: string }>;
  pendingId: number | null;
  pendingNonce: string | null;
  /** The code begins: from now on its time counts. */
  pendingBegin?: () => void;
  pendingResolve?: (msg: Omit<PythonRun, 'claim' | 'code' | 'timedOut'>) => void;
  pendingReject?: (err: Error) => void;
}

/** One Python, for the runs that share what they define. One after another. */
interface Session {
  queue: Promise<void>;
  child: StandbyChild | null;
  /** Something may be defined in it. */
  hasRun: boolean;
  isOver: boolean;
}

const INIT_TIMEOUT_MS = 30_000;
const MIN_RUN_TIMEOUT_MS = 500;
const MAX_RUN_TIMEOUT_MS = 60_000;
/** For the packages, which take seconds on a slow computer. The time for the code begins after them. */
const LOAD_TIMEOUT_MS = 60_000;

/** With names of its own. */
const alone = (code: string) => `exec(${JSON.stringify(code)}, {"__name__": "__main__"})`;

const STATE_IS_GONE = 'What earlier code in this reply defined is gone, and its files too.';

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
 * - Runs each session, which is one reply, inside **a child process of its own** under Node 24
 *   `--permission` mode (read-only access strictly to `pyodide`, its packages and the worker script
 *   directory, zero write, child-process, worker, or addon grants, and empty environment). A run
 *   without a session gets a process for itself.
 * - Computes `passed` and captures stdout/stderr strictly in JS (never Python `json.dumps`).
 * - Maintains one pre-warmed clean standby child process so that the next session starts fast. Two
 *   sessions never share Python interpreter state.
 * - Enforces the time limit here with SIGKILL; the worker's own watchdog only matters when this
 *   process dies first.
 */
export class PyodideSandboxRunner implements PythonSandboxRunner {
  private standby: StandbyChild | null = null;
  private readonly active = new Set<StandbyChild>();
  private readonly sessions = new Map<string, Session>();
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
    const packagesDir = pythonPackagesDir();

    const env: NodeJS.ProcessEnv = process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {};

    const child = fork(workerScriptPath, [pyodideRealDir, packagesDir ?? ''], {
      execArgv: [
        '--permission',
        '--disallow-code-generation-from-strings',
        `--allow-fs-read=${pyodideRealDir}`,
        `--allow-fs-read=${workerRealDir}`,
        ...(packagesDir ? [`--allow-fs-read=${packagesDir}`] : []),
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
      this.active.delete(state);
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
      this.active.delete(state);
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
      if (msg.type === 'begun') {
        if (state.pendingId === msg.id && state.pendingNonce === msg.nonce) state.pendingBegin?.();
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
          pictures: msg.pictures,
          picturesLeftOut: msg.picturesLeftOut,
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

  run(input: PythonRunInput): Promise<PythonRun> {
    const { sessionId } = input;
    const session = (sessionId ? this.sessions.get(sessionId) : undefined) ?? {
      queue: Promise.resolve(),
      child: null,
      hasRun: false,
      isOver: false,
    };
    if (sessionId) this.sessions.set(sessionId, session);
    const run = session.queue.then(() => this.runIn(session, input));
    session.queue = run.then(
      () => {
        if (!sessionId) this.end(session);
      },
      () => this.end(session),
    );
    return run;
  }

  /** Forgets what its runs defined. One that is under way is stopped. */
  endSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    this.sessions.delete(sessionId);
    this.end(session);
  }

  private end(session: Session): void {
    session.isOver = true;
    if (session.child) killChild(session.child.child);
    session.child = null;
  }

  private async runIn(session: Session, input: PythonRunInput): Promise<PythonRun> {
    const { claim, code } = input;
    const failed = (stderr: string, more: Partial<PythonRun> = {}): PythonRun => ({
      claim,
      code,
      stdout: '',
      stderr,
      passed: false,
      timedOut: false,
      pictures: [],
      durationMs: 0,
      ...more,
    });
    const isOver = () => this.closed || session.isOver;
    if (isOver()) return failed('Pyodide sandbox runner is closed.');

    const timeoutMs = Math.min(
      MAX_RUN_TIMEOUT_MS,
      Math.max(MIN_RUN_TIMEOUT_MS, Math.round(input.timeoutMs)),
    );

    // It can have ended between two runs, through something the last one left behind.
    const wasLost = session.hasRun && (!session.child || !this.active.has(session.child));
    let state: StandbyChild;
    try {
      if (!session.child || wasLost) {
        session.child = this.claimChild();
        session.hasRun = false;
        this.active.add(session.child);
      }
      state = session.child;
      // Wait for cold-start WASM init BEFORE starting the hard execution timer.
      await state.ready;
    } catch (err) {
      if (session.child) killChild(session.child.child);
      session.child = null;
      return failed(err instanceof Error ? err.message : String(err));
    }
    if (isOver()) {
      killChild(state.child);
      return failed('Pyodide sandbox runner is closed.');
    }
    // So that the next session starts fast.
    this.prewarmStandby();

    const hadRun = session.hasRun;
    session.hasRun = true;
    const id = this.nextRunId++;
    const nonce = randomBytes(16).toString('hex');
    const runStart = performance.now();
    const lose = (stderr: string, more: Partial<PythonRun> = {}) => {
      if (session.child === state) session.child = null;
      session.hasRun = false;
      return failed(hadRun ? `${stderr} ${STATE_IS_GONE}` : stderr, {
        durationMs: Math.round(performance.now() - runStart),
        ...more,
      });
    };

    const result = await new Promise<PythonRun>((resolve) => {
      const stopAfter = (ms: number, why: string) => {
        const timer = setTimeout(() => stop(why), ms);
        timer.unref();
        return timer;
      };
      const stop = (why: string) => {
        state.pendingId = null;
        state.pendingNonce = null;
        state.pendingResolve = undefined;
        state.pendingReject = undefined;
        killChild(state.child);
        resolve(lose(`${why}; sandbox process killed and replaced.`, { timedOut: true }));
      };
      let timer = stopAfter(LOAD_TIMEOUT_MS, `Its packages took longer than ${LOAD_TIMEOUT_MS}ms`);
      state.pendingBegin = () => {
        clearTimeout(timer);
        timer = stopAfter(timeoutMs, `Execution timed out after ${timeoutMs}ms`);
      };

      state.pendingId = id;
      state.pendingNonce = nonce;
      state.pendingResolve = (ran) => {
        clearTimeout(timer);
        resolve({ claim, code, timedOut: false, ...ran });
      };
      state.pendingReject = (err) => {
        clearTimeout(timer);
        killChild(state.child);
        resolve(lose(`${err.message}.`));
      };

      state.child.send(
        {
          type: 'run',
          id,
          nonce,
          code: input.isAlone ? alone(code) : code,
          packages: packagesFor(code),
          files: input.files ?? [],
          pictureLimits: PICTURE_LIMITS,
          loadTimeoutMs: LOAD_TIMEOUT_MS,
          timeoutMs,
        },
        (err) => {
          if (err) state.pendingReject?.(err);
        },
      );
    });
    return wasLost ? { ...result, stderr: `${STATE_IS_GONE}\n${result.stderr}` } : result;
  }

  async close(): Promise<void> {
    this.closed = true;
    const toKill = [...this.active, ...(this.standby ? [this.standby] : [])];
    this.active.clear();
    this.sessions.clear();
    this.standby = null;
    await Promise.all(
      toKill.map(
        (state) =>
          new Promise<void>((resolve) => {
            state.pendingId = null;
            state.pendingResolve = undefined;
            state.pendingReject?.(new Error('Pyodide sandbox closed'));
            state.pendingReject = undefined;
            if (state.child.exitCode !== null || state.child.signalCode !== null) {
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
