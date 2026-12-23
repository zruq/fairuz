import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { Writable } from 'node:stream';

/**
 * Every CLI and installer Fairuz starts, so stopping one also stops what it started, and none is
 * left running when the server exits (`process.exit` drops pending SIGKILL timers) or crashes. On
 * POSIX a child that moved itself to a new session (`setsid`) is out of reach.
 */

/**
 * `tree`: the process and everything it started. `process`: only the process itself, for a
 * sign-in, whose children can include the learner's browser.
 */
export type KillScope = 'tree' | 'process';

interface TrackedProcess {
  scope: KillScope;
  /** Set once it was asked to stop: how long it and its children get. */
  graceMs: number | null;
  /** Speaks to its guard (`guardScript`); null without one. */
  guard: Writable | null;
}

const tracked = new Map<ChildProcess, TrackedProcess>();

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

/** Signals a process or its whole group. */
function signalPosix(child: ChildProcess, scope: KillScope, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    // Every child leads its own group (see `spawnTracked`), which outlives the leader.
    if (scope === 'tree') process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    // Nothing is left to signal.
  }
}

/**
 * Windows has no process groups or SIGTERM, and ending a `.cmd` shim's cmd.exe leaves the CLI
 * under it running with nothing to find it by. So the tree is ended in one go, from the root.
 */
function killWindowsTree(child: ChildProcess): void {
  if (hasExited(child)) return;
  const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
  const killer = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  killer.once('error', () => child.kill());
  killer.once('exit', (code) => {
    if (code !== 0) child.kill();
  });
}

function forceKill(child: ChildProcess, scope: KillScope): void {
  if (process.platform === 'win32' && scope === 'tree') killWindowsTree(child);
  else signalPosix(child, scope, 'SIGKILL');
}

/** The descriptor a guard reads, after stdin, stdout and stderr. */
const GUARD_FD = 3;

/**
 * Leaves a guard in the process group of a command, and then becomes that command. The guard reads
 * a pipe from the server, which the system closes however the server ends, crashes and SIGKILL
 * included. It then kills the group (`tree`), or only the command (`process`).
 *
 * Once the command has ended, the server says how many seconds what it left behind may still take
 * to stop, 0 when that is to be left alone. Being in the group, the guard keeps its id, which is
 * also the command's process id, from being given to other processes: a late kill hits nobody else.
 */
function guardScript(scope: KillScope): string {
  return `(
  (
    trap '' HUP INT TERM
    if read -r seconds <&${GUARD_FD}; then
      exec ${GUARD_FD}<&-
      [ "$seconds" = 0 ] && exit
      sleep "$seconds"
    fi
    kill -KILL ${scope === 'tree' ? '0' : '$$'}
  ) </dev/null >/dev/null 2>&1 &
)
exec "$@" ${GUARD_FD}<&-`;
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Starts a command in a process group of its own, which ends with the server (`guardScript`). */
function spawnGuarded(
  command: string,
  args: readonly string[],
  options: SpawnOptions,
  scope: KillScope,
): ChildProcess {
  const { stdio = 'pipe' } = options;
  return spawn('/bin/sh', ['-c', guardScript(scope), 'sh', command, ...args], {
    ...options,
    detached: true,
    stdio: [...(Array.isArray(stdio) ? stdio : [stdio, stdio, stdio]), 'pipe'],
  });
}

/** `spawn`, tracked until the process ends. On POSIX the child gets its own process group. */
export function spawnTracked(
  command: string,
  args: readonly string[],
  options: SpawnOptions,
  scope: KillScope,
): ChildProcess {
  // What cannot run is left to `spawn`, for its error.
  const isPosix = process.platform !== 'win32';
  const child =
    isPosix && isAbsolute(command) && isExecutable(command)
      ? spawnGuarded(command, args, options, scope)
      : spawn(command, args, { windowsHide: true, ...options, detached: isPosix });
  if (child.pid === undefined) return child;
  const guard = (child.stdio[GUARD_FD] ?? null) as Writable | null;
  // The guard can be gone already, killed with its group.
  guard?.on('error', () => undefined);
  const entry: TrackedProcess = { scope, graceMs: null, guard };
  tracked.set(child, entry);
  child.once('exit', () => {
    // Being stopped: its children get the rest of the time, so keep it until the SIGKILL. The
    // guard does that a second later if the server is gone by then. What a CLI leaves running
    // after it finishes by itself is its own business.
    const childrenMayBeLeft = guard !== null && scope === 'tree' && entry.graceMs !== null;
    const seconds = childrenMayBeLeft ? Math.ceil(entry.graceMs! / 1000) + 1 : 0;
    guard?.end(`${seconds}\n`);
    if (!childrenMayBeLeft) tracked.delete(child);
  });
  return child;
}

/** Asks a process (and its children) to stop, then kills whatever is left after `graceMs`. */
export function stopProcess(child: ChildProcess, graceMs: number): void {
  const entry = tracked.get(child);
  if (!entry || entry.graceMs !== null) return;
  entry.graceMs = graceMs;
  if (process.platform === 'win32') {
    forceKill(child, entry.scope);
    return;
  }
  signalPosix(child, entry.scope, 'SIGTERM');
  setTimeout(() => killProcess(child), graceMs).unref();
}

/**
 * Waits for processes that were asked to stop. For a `tree` that takes all of `timeoutMs`, because
 * its children cannot be seen: an installer's shell can be gone while the script it ran is still
 * deleting its temporary files.
 */
export async function waitUntilStopped(
  children: readonly ChildProcess[],
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (children.some((child) => tracked.has(child)) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Kills a process (and its children) at once. */
export function killProcess(child: ChildProcess): void {
  const entry = tracked.get(child);
  if (!entry) return;
  forceKill(child, entry.scope);
  tracked.delete(child);
}

/**
 * The last pass before the server exits: kills everything still tracked, without a grace period.
 * On POSIX the signals are sent before this returns; the wait is for the processes to be gone,
 * and on Windows for `taskkill` to have done its work.
 */
export async function killRemainingProcesses(timeoutMs: number): Promise<void> {
  const children = [...tracked.keys()];
  const exits = children.map(
    (child) =>
      new Promise<void>((resolve) => {
        if (hasExited(child)) resolve();
        else child.once('exit', () => resolve());
      }),
  );
  for (const child of children) killProcess(child);
  await settlesWithin(Promise.all(exits), timeoutMs);
}

/** Whether `promise` settled, one way or the other, within `ms`. */
export async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const settled = promise.then(
    () => true,
    () => true,
  );
  const result = await Promise.race([settled, late]);
  clearTimeout(timer);
  return result;
}
