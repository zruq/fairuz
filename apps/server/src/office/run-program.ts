import { withoutLauncherVariables } from '../providers/cli-env.ts';
import { killProcess, spawnTracked } from '../providers/process-tree.ts';

const OUTPUT_KEPT = 4000;

export interface RunOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Windows only: the arguments are quoted already. */
  verbatim?: boolean;
}

/**
 * Runs a program to its end, and says what it printed. It stops with everything it started, also
 * when the server crashes.
 */
export function runProgram(
  command: string,
  args: string[],
  { timeoutMs, signal, cwd, env = withoutLauncherVariables(process.env), verbatim }: RunOptions,
): Promise<string> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawnTracked(
      command,
      args,
      {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsVerbatimArguments: verbatim,
      },
      'tree',
    );
    let output = '';
    let stopped: Error | null = null;
    const read = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-OUTPUT_KEPT);
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);

    const stop = (reason: Error) => {
      stopped ??= reason;
      killProcess(child);
    };
    const timer = setTimeout(() => stop(new Error(`${command} took too long`)), timeoutMs);
    const onAbort = () =>
      stop(signal?.reason instanceof Error ? signal.reason : new Error('Stopped'));
    signal?.addEventListener('abort', onAbort, { once: true });
    const settle = (error: Error | null) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (stopped ?? error) reject(stopped ?? error);
      else resolve(output);
    };
    child.once('error', settle);
    child.once('close', (code) =>
      settle(code === 0 ? null : new Error(`${command} ended with ${code}: ${output.trim()}`)),
    );
  });
}
