/**
 * `pnpm dev`: the whole app with live code. Vite serves the renderer with hot reload; the server
 * and the desktop shell (and `packages/contracts`, which both bundle) are rebuilt on change, and
 * Electron restarts after each rebuild. Closing the window ends the command.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createServer } from 'vite-plus';
import { build, type UserConfig } from 'vite-plus/pack';
import serverConfig from '../../server/vite.config.ts';
import desktopConfig from '../vite.config.ts';

const RESTART_DELAY_MS = 150;
/** Normally the shell needs 25 s at most: 10 s for a hanging page, then 15 s to end the server. */
const SLOW_QUIT_MS = 30_000;
/** One Ctrl+C can arrive twice: from the terminal and from pnpm. */
const SAME_SIGNAL_MS = 1_000;

const desktopDir = resolve(import.meta.dirname, '..');
const serverDir = resolve(desktopDir, '../server');
const webDir = resolve(desktopDir, '../web');

// Outside Electron, the `electron` package exports the path of its binary.
const electronBinary = createRequire(import.meta.url)('electron') as string;

// Another checkout may already be using the default port, so take the next free one.
const renderer = await createServer({ root: webDir, server: { strictPort: false } });
await renderer.listen();
const rendererUrl = renderer.resolvedUrls?.local[0];
if (!rendererUrl) throw new Error('The renderer dev server has no local URL');
console.log(`Renderer: ${rendererUrl}`);

let electron: ChildProcess | null = null;
/** Asked to quit, and still running. */
let quitting: ChildProcess | null = null;
let restartTimer: NodeJS.Timeout | undefined;
let restarting: Promise<void> | null = null;
let restartQueued = false;
let stopping = false;

function startElectron(): void {
  const child = spawn(electronBinary, ['.', ...process.argv.slice(2)], {
    cwd: desktopDir,
    stdio: 'inherit',
    env: { ...process.env, FAIRUZ_RENDERER_URL: rendererUrl },
  });
  electron = child;
  child.once('exit', (code) => {
    // `stopElectron` clears `electron` first, so this exit was not a restart.
    if (electron !== child) return;
    electron = null;
    if (code === 0) process.exit(0);
    console.error('Electron stopped unexpectedly. It starts again after the next change.');
  });
}

async function stopElectron(): Promise<void> {
  const child = electron;
  electron = null;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  quitting = child;
  // Not ended by force: its server may be updating the database, and a second one must not start
  // on the same files meanwhile.
  const notice = setTimeout(() => {
    console.log(
      'Fairuz is still closing; it may be updating its database. Ctrl+C ends it right away.',
    );
  }, SLOW_QUIT_MS);
  quit(child);
  await exited;
  quitting = null;
  clearTimeout(notice);
}

/**
 * Asks Electron to quit, which also stops the local server it started. If Electron has to be
 * killed, the server still stops by itself: its stdin closes.
 */
function quit(child: ChildProcess): void {
  if (process.platform === 'win32') {
    // Windows has no SIGTERM to handle: end the process tree so the server does not outlive it.
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  } else {
    child.kill('SIGTERM');
  }
}

async function restartElectron(): Promise<void> {
  do {
    restartQueued = false;
    await stopElectron();
  } while (restartQueued);
  if (!stopping) startElectron();
}

function scheduleRestart(): void {
  // One edit to `packages/contracts` rebuilds several bundles; restart once for all of them.
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    if (restarting) {
      restartQueued = true;
      return;
    }
    restarting = restartElectron().finally(() => {
      restarting = null;
    });
  }, RESTART_DELAY_MS);
}

let stoppingSince = 0;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    if (stopping) {
      if (performance.now() - stoppingSince > SAME_SIGNAL_MS) quitting?.kill('SIGKILL');
      return;
    }
    stopping = true;
    stoppingSince = performance.now();
    // A restart may already be waiting for Electron to quit.
    void Promise.all([stopElectron(), restarting]).then(() => process.exit(0));
  });
}
// Covers exits that skip the signals, such as the bundler's `q` shortcut.
process.on('exit', () => {
  if (electron) quit(electron);
});

const bundles = [
  { cwd: serverDir, pack: serverConfig.pack },
  { cwd: desktopDir, pack: desktopConfig.pack },
].flatMap(({ cwd, pack }) => [pack ?? []].flat().map((config: UserConfig) => ({ ...config, cwd })));
const unbuilt = new Set(bundles);

// In order, because the first desktop bundle empties the `dist` folder it shares with the second.
for (const bundle of bundles) {
  await build({
    ...bundle,
    config: false,
    watch: true,
    onSuccess: () => {
      unbuilt.delete(bundle);
      if (unbuilt.size === 0) scheduleRestart();
    },
  });
}
