import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { homedir, userInfo } from 'node:os';
import { basename, isAbsolute } from 'node:path';
import { setLoginShellPath, withoutLauncherVariables } from './cli-env.ts';
import { killProcess, spawnTracked } from './process-tree.ts';

/**
 * An app started from a dock or desktop icon gets a bare PATH, without the folders the learner's
 * shell profile adds (nvm, Homebrew, npm's global prefix), so a CLI that works in their terminal
 * looks missing. Fairuz asks their login shell for its PATH, once at startup and again when they
 * recheck a provider or finish an install.
 *
 * This runs the learner's own profile, as opening a terminal does, and no vendor CLI: health
 * probes stay passive. Only PATH is read, and any failure just leaves PATH as it was.
 */

/** Together with the provider probes (8 s), this stays under the renderer's 15 s RPC timeout. */
const READ_TIMEOUT_MS = 5000;
const MAX_OUTPUT_CHARS = 1024 * 1024;

export interface ReadLoginShellPathOptions {
  env?: NodeJS.ProcessEnv;
  /** Defaults to the learner's own login shell. */
  shell?: string;
  timeoutMs?: number;
}

function loginShell(env: NodeJS.ProcessEnv): string | null {
  if (env.SHELL) return env.SHELL;
  try {
    return userInfo().shell;
  } catch {
    return null;
  }
}

/** The folders on the login shell's PATH, or null when the shell did not say. */
export function readLoginShellPath(
  options: ReadLoginShellPathOptions = {},
): Promise<string[] | null> {
  const env = withoutLauncherVariables(options.env ?? process.env);
  const shell = options.shell ?? loginShell(env);
  if (!shell || !isAbsolute(shell)) return Promise.resolve(null);

  // Markers, because profiles print greetings. `printenv` is a plain command, so the line means
  // the same in every shell (fish keeps PATH as a list), and it prints nothing but PATH.
  const marker = `path-${randomBytes(8).toString('hex')}`;
  const command = `echo ${marker}; printenv PATH; echo ${marker}`;
  // Interactive as well as login: nvm and most installers write to .bashrc or .zshrc. (csh only
  // takes its login flag alone.)
  const flags = basename(shell).endsWith('csh') ? ['-i', '-c'] : ['-i', '-l', '-c'];
  const between = new RegExp(`${marker}\\r?\\n([^\\r\\n]+)\\r?\\n${marker}`);

  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      // Its own session with no terminal, so a profile can neither prompt nor be stopped for
      // touching one.
      child = spawnTracked(
        shell,
        [...flags, command],
        {
          cwd: homedir(),
          env: {
            ...env,
            TERM: 'dumb',
            // oh-my-zsh: no update check over the network, no tmux session.
            DISABLE_AUTO_UPDATE: 'true',
            ZSH_TMUX_AUTOSTART: 'false',
          },
          stdio: ['ignore', 'pipe', 'ignore'],
        },
        'tree',
      );
    } catch {
      // Node throws some spawn errors instead of emitting them, such as a path through a file.
      resolve(null);
      return;
    }
    // Interactive shells ignore SIGTERM.
    const timer = setTimeout(() => {
      killProcess(child);
      resolve(null);
    }, options.timeoutMs ?? READ_TIMEOUT_MS);
    let output = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      output = (output + chunk).slice(-MAX_OUTPUT_CHARS);
      const path = between.exec(output)?.[1];
      // Not on `close`: a background job the profile started can hold the pipe open.
      if (path) resolve(path.split(':').filter((dir) => isAbsolute(dir)));
    });
    child.once('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.once('exit', () => {
      clearTimeout(timer);
      // The last output can arrive just after the exit.
      setTimeout(() => {
        child.stdout?.destroy();
        resolve(null);
      }, 200);
    });
  });
}

let enabled = false;
let reading: Promise<void> | null = null;

/** Reads the login shell's PATH in the background. Until this is called nothing runs a shell. */
export function startLoginShellPath(): void {
  enabled = process.platform !== 'win32';
  void refreshLoginShellPath();
}

/** Reads it again; a failed read keeps the last PATH. Joins a read that is already running. */
export function refreshLoginShellPath(): Promise<void> {
  if (!enabled) return Promise.resolve();
  reading ??= readLoginShellPath()
    .then((dirs) => {
      if (dirs) setLoginShellPath(dirs);
    })
    .finally(() => {
      reading = null;
    });
  return reading;
}

/** Waits for a read in progress, so a CLI is not reported missing while Fairuz still looks. */
export function loginShellPathReady(): Promise<void> {
  return reading ?? Promise.resolve();
}
