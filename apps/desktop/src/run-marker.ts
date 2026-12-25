import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import { resolve } from 'node:path';

interface Run {
  pid: number;
  startedAt: number;
}

interface Machine {
  now: () => number;
  /** When this session began, or this computer was started. */
  sessionSince: () => number;
  isRunning: (pid: number) => boolean;
}

const MACHINE: Machine = {
  now: () => Date.now(),
  sessionSince: () => Math.max(Date.now() - uptime() * 1000, screenSince(process.env)),
  isRunning: (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'EPERM';
    }
  },
};

/**
 * When the screen that Fairuz is on came to be, on Linux with Wayland. At the end of a session it goes
 * away under Fairuz, which often is not even told. Zero where that is not so.
 */
export function screenSince({ WAYLAND_DISPLAY, XDG_RUNTIME_DIR }: NodeJS.ProcessEnv): number {
  if (!WAYLAND_DISPLAY || !XDG_RUNTIME_DIR) return 0;
  try {
    return statSync(resolve(XDG_RUNTIME_DIR, WAYLAND_DISPLAY)).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * A file that is there while Fairuz runs. One that is still there at the next start was left by a
 * Fairuz that did not get to its end.
 */
export class RunMarker {
  readonly #path: string;
  readonly #canShare: boolean;
  readonly #machine: Machine;
  #isKept = false;

  /** `canShare` when another Fairuz can run on the same data, which only a checkout lets happen. */
  constructor(path: string, canShare: boolean, machine: Machine = MACHINE) {
    this.#path = path;
    this.#canShare = canShare;
    this.#machine = machine;
  }

  /** True when the last run ended by itself. */
  begin(): boolean {
    const last = this.#read();
    // When the computer was off since, or the session ended, that is the likelier reason, and nobody
    // has to be asked.
    const crashed = last !== null && last.startedAt > this.#machine.sessionSince();
    // The other one takes its file away itself. Where there can be none, its number is somebody else's
    // by now.
    if (crashed && this.#canShare && last.pid !== process.pid && this.#machine.isRunning(last.pid))
      return false;
    try {
      const run: Run = { pid: process.pid, startedAt: this.#machine.now() };
      writeFileSync(this.#path, JSON.stringify(run), { mode: 0o600 });
    } catch {
      // Then the next start knows nothing of this one.
    }
    return crashed;
  }

  /** The next start has to ask, whatever way this one ends. */
  keep(): void {
    this.#isKept = true;
  }

  end(): void {
    // A newer one may have put its own there.
    if (this.#isKept || this.#read()?.pid !== process.pid) return;
    try {
      rmSync(this.#path, { force: true });
    } catch {
      // It will look like a crash.
    }
  }

  #read(): Run | null {
    try {
      const { pid, startedAt } = JSON.parse(readFileSync(this.#path, 'utf8')) as Partial<Run>;
      return typeof pid === 'number' && typeof startedAt === 'number' ? { pid, startedAt } : null;
    } catch {
      return null;
    }
  }
}
