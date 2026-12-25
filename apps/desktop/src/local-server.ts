import { type ChildProcess, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  type RuntimeBootstrap,
  SERVER_FAILED_PREFIX,
  SERVER_READY_PREFIX,
  SERVER_STATUS_PREFIX,
  ServerFailedLineSchema,
  serverMessage,
  type ServerMessage,
  type ServerReadyLine,
  ServerReadyLineSchema,
  ServerStatusLineSchema,
  type StartupPhase,
  type StartupState,
} from '@fairuz/contracts';

const MAX_STDERR_TAIL_CHARS = 4096;
/** Only while the server has said nothing; backups and migrations take as long as they need. */
const START_TIMEOUT_MS = 60_000;
/**
 * The server's own steps can take 6 s, 2 s for clients to go and up to 4 s to end AI tools, plus the
 * few pages it may be reading for search.
 */
const STOP_TIMEOUT_MS = 10_000;
/**
 * Quitting during a backup or migration lets it finish: ended early, it would only start over the
 * next time. About 31 s for 45,000 PDF pages, so this is for one that is stuck.
 */
const STOP_WHILE_UPDATING_TIMEOUT_MS = 30 * 60_000;
/** After a forced end, only the system's own cleanup is left. */
const FORCED_END_TIMEOUT_MS = 5_000;
/** A server that stops again this soon after a restart is broken: say so instead of looping. */
const RESTART_AGAIN_AFTER_MS = 5 * 60_000;

export type ServerLine =
  | { kind: 'ready'; server: ServerReadyLine }
  | { kind: 'phase'; phase: StartupPhase }
  | { kind: 'failed'; error: ServerMessage };

/** Reads a line of the server's stdout; null for ordinary log output. */
export function parseServerLine(line: string): ServerLine | null {
  const read = <T>(
    prefix: string,
    schema: { safeParse: (value: unknown) => { data?: T | undefined } },
  ): T | null => {
    if (!line.startsWith(prefix)) return null;
    try {
      return schema.safeParse(JSON.parse(line.slice(prefix.length))).data ?? null;
    } catch {
      return null;
    }
  };
  const server = read(SERVER_READY_PREFIX, ServerReadyLineSchema);
  if (server) return { kind: 'ready', server };
  const status = read(SERVER_STATUS_PREFIX, ServerStatusLineSchema);
  if (status) return { kind: 'phase', phase: status.phase };
  const failed = read(SERVER_FAILED_PREFIX, ServerFailedLineSchema);
  if (failed) return { kind: 'failed', error: failed.error };
  return null;
}

export type ServerChild = ChildProcess & { stdin: Writable; stdout: Readable; stderr: Readable };

export interface LocalServerOptions {
  /** Starts the server with piped stdio, off Windows as the leader of its own process group. */
  launch: (sessionToken: string) => ServerChild;
  onState: (state: StartupState) => void;
  /** What it prints that is not for the shell. */
  onOutput?: (chunk: string) => void;
  startTimeoutMs?: number;
  stopTimeoutMs?: number;
  stopWhileUpdatingTimeoutMs?: number;
  restartAgainAfterMs?: number;
}

interface Run {
  /** 1 for the first server, 2 for the one after it… */
  number: number;
  child: ServerChild;
  stderrTail: string;
  startTimer: NodeJS.Timeout | undefined;
  /** Its failure is on screen; whatever it still says or does no longer counts. */
  failed: boolean;
  /** It was asked to stop, for another one to start. */
  isReplaced: boolean;
  /** What ended the process, once it has ended and its output has been read. */
  ended: Promise<string>;
}

/** The local server's process: starts it, follows its startup, restarts it once, stops it. */
export class LocalServer {
  #options: LocalServerOptions;
  #state: StartupState = { phase: 'starting' };
  #bootstrap: RuntimeBootstrap | null = null;
  #run: Run | null = null;
  #launched = 0;
  /** A server of this run has been ready. */
  #served = false;
  #lastRestartAt = -Infinity;
  #stopping = false;

  constructor(options: LocalServerOptions) {
    this.#options = options;
  }

  get state(): StartupState {
    return this.#state;
  }

  /** Where the window connects; null unless the state is `ready`. */
  get bootstrap(): RuntimeBootstrap | null {
    return this.#bootstrap;
  }

  /** The page was connected to a server that is gone, and another one is on its way. */
  get replacing(): boolean {
    return this.#served && this.#state.phase !== 'ready' && this.#state.phase !== 'failed';
  }

  /** The database is being backed up or changed for this version. */
  get updating(): boolean {
    return this.#state.phase === 'backing_up' || this.#state.phase === 'migrating';
  }

  start(): void {
    if (!this.#run) this.#launch();
  }

  /** Starts again after a failure; does nothing in any other state. */
  async retry(): Promise<void> {
    if (this.#state.phase !== 'failed') return;
    this.#setState({ phase: 'starting' });
    // The failed server may still be closing the database.
    if (this.#run) await this.#end(this.#run, this.#options.stopTimeoutMs ?? STOP_TIMEOUT_MS);
    if (!this.#stopping) this.#launch();
  }

  /**
   * Has another server take over from this one, which asked for it: it made other data ready, for the
   * next to start with. No failure, so it does not count as one.
   */
  async restart(): Promise<void> {
    const run = this.#run;
    if (!run || this.#stopping || run.isReplaced || this.#state.phase !== 'ready') return;
    run.isReplaced = true;
    this.#bootstrap = null;
    this.#setState({ phase: 'starting' });
    await this.#end(run, this.#options.stopTimeoutMs ?? STOP_TIMEOUT_MS);
  }

  /** Lets the server close the database, and ends it by force if it takes too long. */
  async stop(): Promise<void> {
    this.#stopping = true;
    if (!this.#run) return;
    await this.#end(
      this.#run,
      this.updating
        ? (this.#options.stopWhileUpdatingTimeoutMs ?? STOP_WHILE_UPDATING_TIMEOUT_MS)
        : (this.#options.stopTimeoutMs ?? STOP_TIMEOUT_MS),
    );
  }

  #setState(state: StartupState): void {
    this.#state = state;
    this.#options.onState(state);
  }

  #fail(error: ServerMessage): void {
    if (this.#run) this.#run.failed = true;
    this.#bootstrap = null;
    this.#setState({ phase: 'failed', error });
  }

  #launch(): void {
    this.#bootstrap = null;
    const sessionToken = randomBytes(32).toString('hex');
    const child = this.#options.launch(sessionToken);
    const run: Run = {
      number: ++this.#launched,
      child,
      stderrTail: '',
      startTimer: undefined,
      failed: false,
      isReplaced: false,
      ended: whenEnded(child),
    };
    this.#run = run;
    this.#setState({ phase: 'starting' });
    run.startTimer = setTimeout(() => {
      this.#fail(startupFailed('The local server did not answer in time.', run.stderrTail));
      void this.#end(run, this.#options.stopTimeoutMs ?? STOP_TIMEOUT_MS);
    }, this.#options.startTimeoutMs ?? START_TIMEOUT_MS);

    // It can go away before reading the end of its stdin.
    child.stdin.on('error', () => undefined);
    child.stderr.on('data', (chunk: Buffer) => {
      process.stderr.write(chunk);
      this.#options.onOutput?.(chunk.toString('utf8'));
      run.stderrTail = (run.stderrTail + chunk.toString('utf8')).slice(-MAX_STDERR_TAIL_CHARS);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      const message = parseServerLine(line);
      if (message) this.#onMessage(run, sessionToken, message);
      else process.stdout.write(`${line}\n`);
    });
    void run.ended.then((reason) => this.#onEnded(run, reason));
  }

  #onMessage(run: Run, sessionToken: string, message: ServerLine): void {
    if (this.#run !== run || run.failed) return;
    clearTimeout(run.startTimer);
    if (message.kind === 'phase') {
      this.#setState({ phase: message.phase });
    } else if (message.kind === 'failed') {
      this.#fail(message.error);
    } else if (!this.#stopping) {
      this.#served = true;
      this.#bootstrap = { ...message.server, sessionToken };
      this.#setState({ phase: 'ready', server: run.number });
    }
  }

  #onEnded(run: Run, reason: string): void {
    clearTimeout(run.startTimer);
    if (this.#run !== run) return;
    this.#run = null;
    if (this.#stopping || run.failed) return;
    if (run.isReplaced) {
      this.#launch();
      return;
    }
    // The sandbox is of no use without it. (AI tools have process groups of their own, which end
    // with the server: `process-tree.ts`.) Windows cannot find it once its parent is gone.
    if (process.platform !== 'win32') killProcessTree(run.child);
    const detail = [reason, run.stderrTail.trim()].filter(Boolean).join('\n\n');
    if (this.#state.phase !== 'ready') {
      this.#fail(startupFailed('The local server stopped while starting.', detail));
      return;
    }
    console.error(`[fairuz] the local server stopped by itself: ${reason}`);
    const sinceRestart = performance.now() - this.#lastRestartAt;
    if (sinceRestart < (this.#options.restartAgainAfterMs ?? RESTART_AGAIN_AFTER_MS)) {
      this.#fail(serverMessage('startup_stopped', {}, 'The local server keeps stopping.', detail));
      return;
    }
    this.#lastRestartAt = performance.now();
    this.#launch();
  }

  async #end(run: Run, timeoutMs: number): Promise<void> {
    run.child.stdin.end();
    if (await endedWithin(run, timeoutMs)) return;
    console.error('[fairuz] the local server did not stop in time; ending it');
    killProcessTree(run.child);
    await endedWithin(run, FORCED_END_TIMEOUT_MS);
  }
}

function startupFailed(message: string, detail: string): ServerMessage {
  return serverMessage('startup_failed', {}, message, detail);
}

/** Resolves with the reason once the process is gone. Never rejects. */
function whenEnded(child: ChildProcess): Promise<string> {
  return new Promise((resolve) => {
    child.once('error', (err) => {
      // Without a pid it never started, so there is no exit to wait for.
      if (child.pid === undefined) resolve(err.message);
    });
    child.once('exit', (code, signal) => {
      const reason = signal ? `Signal ${signal}` : `Exit code ${code}`;
      // `close` comes once the last output has been read. A process the server started could hold
      // that output open, so don't wait for it forever.
      child.once('close', () => resolve(reason));
      setTimeout(() => resolve(reason), 1_000).unref();
    });
  });
}

async function endedWithin(run: Run, timeoutMs: number): Promise<boolean> {
  const timer = new AbortController();
  const ended = await Promise.race([
    run.ended.then(() => true),
    sleep(timeoutMs, false, { signal: timer.signal }).catch(() => false),
  ]);
  timer.abort();
  return ended;
}

/** Ends the server and what it started, without waiting. */
function killProcessTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
}
