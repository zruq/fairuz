import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { type KillScope, spawnTracked, stopProcess } from './process-tree.ts';

/** The vendor CLIs Fairuz can drive (and set up for the learner). Never bundled: not all of them may be passed on. */
export type VendorCli = 'agy' | 'claude' | 'codex' | 'opencode';

function readEnv(env: NodeJS.ProcessEnv, name: string): string | undefined {
  if (process.platform !== 'win32') return env[name]?.trim() || undefined;
  // Windows env keys are case-insensitive.
  return (
    Object.entries(env)
      .findLast(([key]) => key.toUpperCase() === name)?.[1]
      ?.trim() || undefined
  );
}

/**
 * Where each vendor's official install script puts its CLI. A GUI app (Electron launched from a
 * dock or start menu) rarely inherits the shell PATH those scripts edit, so Fairuz adds these
 * folders itself whenever it looks for or spawns a CLI.
 */
export function vendorCliInstallDirectories(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = readEnv(env, 'HOME') ?? homedir();
  if (process.platform !== 'win32') {
    return [join(home, '.local', 'bin'), join(home, '.opencode', 'bin')];
  }
  const profile = readEnv(env, 'USERPROFILE') ?? homedir();
  const localAppData = readEnv(env, 'LOCALAPPDATA') ?? join(profile, 'AppData', 'Local');
  return [
    join(profile, '.local', 'bin'),
    join(localAppData, 'Programs', 'OpenAI', 'Codex', 'bin'),
    join(localAppData, 'agy', 'bin'),
    // Where its script puts it in Git Bash.
    join(profile, '.opencode', 'bin'),
  ];
}

/**
 * Set for Fairuz itself by Electron, the AppImage launcher or Fairuz's own shell. In another
 * program they do harm: `ELECTRON_RUN_AS_NODE` makes any Electron app a CLI opens run as plain Node.
 */
const LAUNCHER_ONLY_VARIABLES = new Set([
  'ELECTRON_RUN_AS_NODE',
  'CHROME_DESKTOP',
  'APPDIR',
  'APPIMAGE',
  'ARGV0',
  'OWD',
]);

/**
 * Drops the entries an AppImage launcher added to a list variable (PATH, LD_LIBRARY_PATH,
 * XDG_DATA_DIRS…), and the empty ones it leaves behind: in LD_LIBRARY_PATH and PATH an empty
 * entry means the current folder.
 */
function withoutAppDirEntries(value: string, appDir: string | null): string {
  if (!appDir || !value.includes(appDir)) return value;
  const entries = value.split(':');
  const kept = entries.filter((entry) => entry !== appDir && !entry.startsWith(`${appDir}/`));
  return kept.length === entries.length ? value : kept.filter(Boolean).join(':');
}

/** An environment as it was before Fairuz's launchers and shell added their own variables. */
export function withoutLauncherVariables(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const appDir = baseEnv.APPDIR?.replace(/\/+$/, '') || null;
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    // Never pass internal Fairuz server tokens or storage paths into spawned CLI subprocesses.
    if (value === undefined || key.startsWith('FAIRUZ_') || LAUNCHER_ONLY_VARIABLES.has(key)) {
      continue;
    }
    const cleaned = withoutAppDirEntries(value, appDir);
    if (cleaned || !value) env[key] = cleaned;
  }
  return env;
}

/** The folders on the login shell's PATH, once `login-path.ts` has read it. */
let loginShellPath: readonly string[] = [];

export function setLoginShellPath(dirs: readonly string[]): void {
  loginShellPath = dirs;
}

/**
 * Adds the folders only the login shell has, each just before the folder that follows it there.
 * So a newer Node (nvm) still comes before the system's old one, while the order Fairuz was
 * started with stays: in a terminal, that is the order the learner chose.
 */
function mergeShellPath(inherited: readonly string[], shellPath: readonly string[]): string[] {
  const merged = [...inherited];
  let next = merged.length;
  for (const dir of [...shellPath].reverse()) {
    const known = merged.indexOf(dir);
    if (known === -1) merged.splice(next, 0, dir);
    else next = known;
  }
  return merged;
}

/**
 * The environment every vendor CLI child runs with: the server's own env minus the variables
 * meant for Fairuz itself, with the login shell's PATH and the common install folders added.
 */
export function buildLoginPathEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  shellPath: readonly string[] = loginShellPath,
): NodeJS.ProcessEnv {
  const home = homedir();
  const env = withoutLauncherVariables(baseEnv);
  const pathKey =
    process.platform === 'win32'
      ? (Object.keys(baseEnv).findLast((key) => key.toUpperCase() === 'PATH') ?? 'Path')
      : 'PATH';
  const inherited = (env[pathKey] ?? '').split(delimiter).filter(Boolean);
  env[pathKey] = [
    ...new Set([
      ...mergeShellPath(inherited, shellPath),
      ...vendorCliInstallDirectories(baseEnv),
      join(home, 'bin'),
      '/usr/local/bin',
      '/opt/homebrew/bin',
    ]),
  ].join(delimiter);
  return env;
}

const WINDOWS_EXTENSIONS = ['.exe', '.cmd', '.bat', ''];

/** CLIs whose copy on PATH is broken while the vendor's installer left a working one. */
const useVendorInstall = new Set<string>();

/**
 * Finds a CLI on the augmented PATH. Returns the bare name when nothing matches, so a spawn still
 * fails with ENOENT (which probes report as `missing_binary`).
 */
export function resolveCliBinary(name: string, preferredPath?: string): string {
  if (preferredPath) return preferredPath;
  const vendorInstall = useVendorInstall.has(name) ? findVendorCli(name) : null;
  return vendorInstall ?? findCliOnPath(name) ?? name;
}

function findVendorCli(name: string): string | null {
  return findCli(name, vendorCliInstallDirectories());
}

function findCliOnPath(name: string): string | null {
  const env = buildLoginPathEnv();
  const pathKey =
    process.platform === 'win32'
      ? (Object.keys(env).findLast((key) => key.toUpperCase() === 'PATH') ?? 'Path')
      : 'PATH';
  return findCli(name, (env[pathKey] ?? '').split(delimiter).filter(Boolean));
}

function findCli(name: string, dirs: readonly string[]): string | null {
  const extensions = process.platform === 'win32' ? WINDOWS_EXTENSIONS : [''];
  // A native executable anywhere on PATH beats an npm `.cmd` shim earlier on it: shims need
  // cmd.exe, which cannot pass multi-line arguments.
  for (const extension of extensions) {
    for (const dir of dirs) {
      const candidate = join(dir, `${name}${extension}`);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function answersVersion(binary: string, timeout: number): Promise<'works' | 'broken' | 'slow'> {
  return new Promise((resolve) => {
    execCli(binary, ['--version'], { env: buildLoginPathEnv(), cwd: homedir(), timeout }, (error) =>
      resolve(!error ? 'works' : error.killed ? 'slow' : 'broken'),
    );
  });
}

/**
 * The learner's own CLI comes first, but when it does not start and the copy in the vendor's
 * install folder does, that one is used, until it fails in turn or Fairuz quits. Given the copy
 * that failed, returns whether the other one works and is now used.
 */
export async function switchCliInstall(
  name: VendorCli,
  failed: string,
  timeout: number,
): Promise<boolean> {
  const vendorInstall = findVendorCli(name);
  const other = failed === vendorInstall ? findCliOnPath(name) : vendorInstall;
  const works =
    other !== null && other !== failed && (await answersVersion(other, timeout)) === 'works';
  if (failed === vendorInstall) useVendorInstall.delete(name);
  else if (works) useVendorInstall.add(name);
  return works;
}

/** Whether a CLI that was found fails to start, rather than being slow to answer. */
export async function isCliBroken(binary: string, timeout: number): Promise<boolean> {
  return existsSync(binary) && (await answersVersion(binary, timeout)) === 'broken';
}

// Quoting for running a `.cmd`/`.bat` launcher (an npm shim) through cmd.exe, ported from cross-spawn
// 7.1.2 (MIT, Copyright (c) 2018 Made With MOXY Lda). Node refuses to spawn these without a shell
// (EINVAL), and `shell: true` joins arguments as they are, which breaks JSON and spaces and lets an `&`
// in one of them start something else.
//
// A launcher hands on what it gets with `%*`, so cmd.exe reads it twice. `^` protects a character only
// the first time, and double quotes do both times.

/** cmd.exe fills in `%NAME%` even between quotes. `%cd:~,%` stands for nothing, and breaks it up. */
const keepPercent = (text: string): string => text.replaceAll('%', '%%cd:~,%');

/** A quote inside is written twice, and backslashes count only before a quote. */
function quoteForLauncher(arg: string): string {
  let quoted = '';
  let backslashes = 0;
  for (const char of arg) {
    if (char === '\\') backslashes++;
    else {
      quoted +=
        char === '"' ? `${'\\'.repeat(backslashes * 2)}""` : '\\'.repeat(backslashes) + char;
      backslashes = 0;
    }
  }
  return keepPercent(`"${quoted}${'\\'.repeat(backslashes * 2)}"`);
}

export interface CliSpawnCommand {
  command: string;
  args: string[];
  windowsVerbatimArguments: boolean;
}

/**
 * How to spawn a resolved CLI. Executables run directly; a Windows `.cmd`/`.bat` launcher runs
 * through cmd.exe with each argument quoted. cmd.exe cannot carry a newline inside an argument,
 * so callers pass multi-line text (system prompts) through stdin or a file instead.
 */
export function cliSpawnCommand(
  binary: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): CliSpawnCommand {
  if (platform !== 'win32' || !/\.(?:cmd|bat)$/i.test(binary)) {
    return { command: binary, args: [...args], windowsVerbatimArguments: false };
  }
  if (args.some((arg) => /[\r\n]/.test(arg))) {
    throw new Error(
      `Cannot pass multi-line arguments to ${binary}. Reinstall the app from Settings to get its native launcher.`,
    );
  }
  const line = [
    `"${keepPercent(binary.replaceAll('/', '\\'))}"`,
    ...args.map(quoteForLauncher),
  ].join(' ');
  const comspec =
    Object.entries(env).findLast(([key]) => key.toUpperCase() === 'COMSPEC')?.[1] || 'cmd.exe';
  return {
    command: comspec,
    // Whatever the registry says: `%cd:~,%` works, and `!NAME!` is not filled in.
    args: ['/d', '/e:on', '/v:off', '/s', '/c', `"${line}"`],
    windowsVerbatimArguments: true,
  };
}

/**
 * `spawn` for a vendor CLI, `.cmd` launchers included (see `cliSpawnCommand`). `stopProcess` and
 * `killProcess` then act on `scope`.
 */
export function spawnCli(
  binary: string,
  args: readonly string[],
  options: SpawnOptions,
  scope: KillScope = 'tree',
): ChildProcess {
  const resolved = cliSpawnCommand(binary, args);
  return spawnTracked(
    resolved.command,
    resolved.args,
    { ...options, windowsVerbatimArguments: resolved.windowsVerbatimArguments },
    scope,
  );
}

const EXEC_KILL_GRACE_MS = 1000;
const EXEC_MAX_OUTPUT_CHARS = 1024 * 1024;

export interface CliExecError extends Error {
  /** The exit code, or a spawn error's code (`ENOENT`). */
  code?: number | string | null;
  /** The command ran past its timeout. */
  killed?: boolean;
}

/**
 * Runs a vendor CLI and collects its output, like `execFile`, but a timeout stops the CLI's whole
 * process tree and always calls back, even when the CLI ignores SIGTERM. A launcher Node refuses
 * to start (EINVAL, a multi-line argument for a `.cmd`) reaches the callback as an error instead
 * of throwing, so one odd install can never take down a caller such as the provider list.
 */
export function execCli(
  binary: string,
  args: readonly string[],
  options: { env: NodeJS.ProcessEnv; cwd?: string; timeout: number },
  callback: (error: CliExecError | null, stdout: string, stderr: string) => void,
): void {
  let child: ChildProcess;
  try {
    child = spawnCli(binary, args, {
      cwd: options.cwd,
      env: options.env,
      // Input stays open, as with `execFile`: a CLI waiting on it must time out, not read an end
      // of input as an answer.
      stdio: 'pipe',
    });
  } catch (error) {
    callback(error instanceof Error ? error : new Error(String(error)), '', '');
    return;
  }
  let stdout = '';
  let stderr = '';
  let settled = false;
  const finish = (error: CliExecError | null) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    callback(error, stdout, stderr);
  };
  const failed = (extra: Pick<CliExecError, 'code' | 'killed'>): CliExecError =>
    Object.assign(new Error(`Command failed: ${[binary, ...args].join(' ')}\n${stderr}`), extra);
  const timer = setTimeout(() => {
    stopProcess(child, EXEC_KILL_GRACE_MS);
    finish(failed({ code: null, killed: true }));
  }, options.timeout);
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
    stdout = (stdout + chunk).slice(0, EXEC_MAX_OUTPUT_CHARS);
  });
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(0, EXEC_MAX_OUTPUT_CHARS);
  });
  child.once('error', finish);
  child.once('close', (code) => finish(code === 0 ? null : failed({ code })));
}
