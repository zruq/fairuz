import { join } from 'node:path';
import {
  NO_PLUGINS_ENV,
  SERVER_AGAIN_ENV,
  parseSystemLanguages,
  SERVER_FAILED_PREFIX,
  SERVER_READY_PREFIX,
  SERVER_STATUS_PREFIX,
  STOP_WITH_STDIN_ENV,
  SYSTEM_LANGUAGES_ENV,
} from '@fairuz/contracts';
import { startAfterRestore } from './backup/start-after-restore.ts';
import { PageReader } from './page-reader/page-reader.ts';
import { desktopShell } from './documents/laid-out.ts';
import { desktopWebPageOpener } from './documents/web-pages.ts';
import { resolveDefaultDataDir } from './paths.ts';
import { desktopGivenFiles } from './resources/given-files.ts';
import {
  desktopTrash,
  followWindow,
  servePluginFiles,
  tellPaused,
} from './plugins/plugin-shell.ts';
import { startLoginShellPath } from './providers/login-path.ts';
import { removeOldPromptFolders } from './providers/prompt-folder.ts';
import { desktopPageTryer } from './interactive/tryer.ts';
import type { FairuzServerOptions, RunningFairuzServer } from './server.ts';
import { desktopRestart } from './shell-channel.ts';
import { startupFailureMessage } from './startup-failure.ts';

/**
 * When the computer shuts down, the server can be told to stop at the same time as the window, which
 * may still be saving.
 */
const WAIT_FOR_CLIENTS_MS = 2_000;

function parseAllowedOrigins(): string[] | undefined {
  const raw = process.env.FAIRUZ_ALLOWED_ORIGINS;
  if (!raw) return undefined;
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Settles when someone asks the server to stop, including while it is still starting. */
function stopRequest(): Promise<void> {
  return new Promise((resolve) => {
    // `on`, not `once`: a second Ctrl+C must not end the shutdown halfway. SIGHUP is the terminal
    // being closed.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      process.on(signal, () => resolve());
    }
    if (process.env[STOP_WITH_STDIN_ENV] !== '1') return;
    process.stdin.once('close', () => resolve());
    process.stdin.once('error', () => resolve());
    process.stdin.resume();
    // Whoever closed stdin may be gone, and with it the readers of these: writing to them must
    // not end the shutdown halfway.
    process.stdout.on('error', () => undefined);
    process.stderr.on('error', () => undefined);
  });
}

async function start(): Promise<RunningFairuzServer> {
  const dataDir = resolveDefaultDataDir();
  const dbPath = process.env.FAIRUZ_DB_PATH ?? join(dataDir, 'fairuz.sqlite');
  const portEnv = process.env.FAIRUZ_PORT ? Number(process.env.FAIRUZ_PORT) : 0;
  const port = Number.isFinite(portEnv) && portEnv >= 0 ? portEnv : 0;
  const sessionToken = process.env.FAIRUZ_SESSION_TOKEN;
  // Remove the RPC token from process.env immediately so spawned CLI providers cannot inherit it.
  delete process.env.FAIRUZ_SESSION_TOKEN;

  const options: FairuzServerOptions = {
    dataDir,
    dbPath,
    skillsDir: process.env.FAIRUZ_SKILLS_DIR || undefined,
    port,
    sessionToken,
    allowedOrigins: parseAllowedOrigins(),
    systemLanguages: parseSystemLanguages(process.env[SYSTEM_LANGUAGES_ENV]),
    // The shell ends a server that says nothing for a minute. So what can take long says so here first.
    onStartupPhase: (phase) => {
      process.stdout.write(`${SERVER_STATUS_PREFIX}${JSON.stringify({ phase })}\n`);
    },
    shell: desktopShell(),
    webPageOpener: desktopWebPageOpener(),
    givenFiles: desktopGivenFiles(),
    pictureReader: new PageReader(),
    pageTryer: desktopPageTryer(),
    trash: desktopTrash(),
    withoutAddedPlugins: process.env[NO_PLUGINS_ENV] === '1',
    isServerAgain: process.env[SERVER_AGAIN_ENV] === '1',
    onPluginsPaused: tellPaused,
    restart: desktopRestart(),
  };
  const running = await startAfterRestore(options);
  servePluginFiles(running.addedPlugins);
  followWindow(running.addedPlugins);

  // Once there is a server whose `close` stops it: a failed start must not leave a shell behind.
  startLoginShellPath();
  // Not waited for: nothing here needs it.
  void removeOldPromptFolders();

  // Never print the session token when supplied by a parent process (e.g. Electron).
  const readyPayload = {
    httpUrl: running.httpUrl,
    wsUrl: running.wsUrl,
    serverVersion: running.serverVersion,
    sqliteVersion: running.db.sqliteVersion,
    fts5Available: running.db.fts5Available,
  };
  process.stdout.write(`${SERVER_READY_PREFIX}${JSON.stringify(readyPayload)}\n`);
  return running;
}

async function main(): Promise<void> {
  const stopRequested = stopRequest();
  let running: RunningFairuzServer;
  try {
    running = await start();
  } catch (err) {
    console.error('[fairuz] the server could not start:', err);
    const line = `${SERVER_FAILED_PREFIX}${JSON.stringify({ error: startupFailureMessage(err) })}\n`;
    process.stdout.write(line, () => process.exit(1));
    return;
  }
  await stopRequested;
  await running.close({ waitForClientsMs: WAIT_FOR_CLIENTS_MS });
  process.exit(0);
}

void main();
