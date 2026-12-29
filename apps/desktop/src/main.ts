import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { format, inspect } from 'node:util';
import {
  INTERFACE_SIZES,
  NO_PLUGINS_ENV,
  SERVER_AGAIN_ENV,
  PLUGIN_SCHEME,
  PRINT_SCHEME,
  ReleaseVersionSchema,
  resolveUiLocale,
  STOP_WITH_STDIN_ENV,
  type SpellingLanguages,
  SpellingSchema,
  SYSTEM_LANGUAGES_ENV,
  TextCommandSchema,
  type UiLocale,
  UiLocaleSchema,
} from '@fairuz/contracts';
import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  Menu,
  net,
  protocol,
  type Rectangle,
  screen,
  session,
  shell,
} from 'electron';
import { guardKeys, lockPagesIn, PageFrames, watchPageProcesses } from './interactive-frames.ts';
import { servePageTries } from './interactive-try.ts';
import {
  APP_ORIGIN,
  APP_SCHEME,
  applicationMenuTemplate,
  isAllowedAppOriginUrl,
  isAllowedExternalUrl,
  isFromStore,
  isLeavingText,
  ownAppImage,
  resolveAllowedUserDataDirectory,
  resolveAppProtocolFile,
  resolveDesktopPaths,
} from './bootstrap.ts';
import { detectPackaging, runsReplacedFile } from './install-update.ts';
import { chooseBackupPlace, followRestarts } from './backups.ts';
import { CAN_DELETE_ARGUMENT } from './can-delete.ts';
import {
  DELETING_SWITCH,
  deleteMost,
  noteDeletion,
  OF_THE_BROWSER,
  prepareNote,
} from './delete-everything.ts';
import { fileGiver, type GiveFile } from './give-files.ts';
import { LastLook } from './last-look.ts';
import { LocalServer, type ServerChild } from './local-server.ts';
import { servePagePainter } from './page-painter.ts';
import { servePagePrinter } from './page-printer.ts';
import { limitPermissions } from './permissions.ts';
import { pluginFileServer, SCRIPT_POLICY, serveTrash } from './plugin-files.ts';
import { startAfterExit } from './relaunch.ts';
import { joinSystemLanguages, systemLanguagesArgument } from './system-languages.ts';
import { OpenedFiles, serveOpenedFiles, splitArguments } from './opened-files.ts';
import { textMenuAt } from './text-menu.ts';
import { createElectronUpdater, type FinishInstall, releasePageUrl, Updates } from './updates.ts';
import { serveWebPages } from './web-page.ts';
import { AppLog, inLines } from './app-log.ts';
import { LogText } from './log-text.ts';
import { Reports } from './reports.ts';
import { RunMarker } from './run-marker.ts';
import { windowPlace } from './window-place.ts';
import {
  changedSize,
  interfaceSizeOf,
  setInterfaceSize,
  type SizeChange,
  sizeMenuItems,
  TITLE_BAR_HEIGHT,
  trafficLightsAt,
} from './interface-size.ts';
import { checkSpelling, dictionaries, dictionariesFor } from './spelling.ts';
import {
  followPaused,
  isWithoutPluginsKey,
  NO_PLUGINS_SWITCH,
  putOnIcon,
  windowReporter,
  withoutPluginsItem,
} from './without-plugins.ts';

/** A page that hangs is closed without its last edits. Long, because a big note takes a while. */
const WINDOW_CLOSE_TIMEOUT_MS = 10_000;
/** A page that stops again this soon after it was loaded again will go on doing so. */
const PAGE_AGAIN_AFTER_MS = 60_000;
/** That a page stopped while it was loading is known a moment after it could not be loaded. */
const PAGE_GONE_WITHIN_MS = 50;

// The terminal Fairuz was started from can close first; writing to it must not stop a shutdown.
process.stdout.on('error', () => undefined);
process.stderr.on('error', () => undefined);

// The browser has a few dozen files of its own. In a folder apart, they don't hide the learner's.
const browserDir = join(app.getPath('userData'), OF_THE_BROWSER);
mkdirSync(browserDir, { recursive: true, mode: 0o700 });
app.setPath('sessionData', browserDir);
app.setPath('crashDumps', join(browserDir, 'Crashpad'));

// A process for each sealed frame. Otherwise all interactive pages share one, and one that
// hangs or is ended takes the others along.
app.commandLine.appendSwitch(
  'enable-features',
  [
    // A switch takes the place of one that Fairuz was started with.
    app.commandLine.getSwitchValue('enable-features'),
    'IsolateSandboxedIframes:grouping/per-document',
  ]
    .filter(Boolean)
    .join(','),
);

protocol.registerSchemesAsPrivileged([
  { scheme: PRINT_SCHEME, privileges: { standard: true, secure: true } },
  {
    scheme: PLUGIN_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const currentDir = dirname(fileURLToPath(import.meta.url));
const paths = resolveDesktopPaths(currentDir, {
  packagedResourcesDir: app.isPackaged ? process.resourcesPath : undefined,
  rendererDevUrl: process.env.FAIRUZ_RENDERER_URL,
});

const log = new AppLog(
  join(app.getPath('userData'), 'logs'),
  new LogText({
    app: [
      app.isPackaged ? process.resourcesPath : resolve(currentDir, '../../..'),
      dirname(process.execPath),
    ],
    data: app.getPath('userData'),
    home: app.getPath('home'),
    user: userName(),
  }),
);
// The log has what a terminal would show, which is not there when Fairuz is started from its icon.
for (const level of ['error', 'warn'] as const) {
  const print = console[level].bind(console);
  console[level] = (...said: unknown[]) => {
    print(...said);
    log.printed('shell', format(...said));
  };
}
process.on('uncaughtExceptionMonitor', (err) => log.printed('shell', `Uncaught ${inspect(err)}`));

/** Whether there was a server in this run already. */
let wasServerReady = false;
/** Until Fairuz starts again. A server that takes over from another has to know. */
let isWithoutPlugins = app.commandLine.hasSwitch(NO_PLUGINS_SWITCH);
const serverOutput = inLines((lines) => log.printed('server', lines));
const server = new LocalServer({
  launch: launchServer,
  onOutput: serverOutput.push,
  onState: (state) => {
    log.note(`server: ${state.phase === 'failed' ? state.error.code : state.phase}`);
    if (state.phase === 'ready') wasServerReady = true;
    mainWindow?.webContents.send('fairuz:startup-state', state);
    // No server is coming that could take the last edits.
    if (windowClosing && state.phase === 'failed') mainWindow?.destroy();
    showUpdateWindow();
    // A newer version may be what fixes it, and the boot screen offers it.
    if (state.phase === 'failed') void updates.checkQuietly();
  },
});

/** Holds the version a restart is about to install, so that the next start can tell if it did. */
const installingPath = join(app.getPath('userData'), 'installing-update');
const packaging = detectPackaging({
  packaged: app.isPackaged,
  isFromStore,
  hasSwitch: (name) => app.commandLine.hasSwitch(name),
  platform: process.platform,
  env: process.env,
  execPath: process.execPath,
  resourcesDir: process.resourcesPath,
});
const updates = new Updates({
  currentVersion: app.getVersion(),
  packaging,
  createUpdater: (retry) => createElectronUpdater(packaging!, retry),
  onState: (state) => mainWindow?.webContents.send('fairuz:update-state', state),
  restart: restartIntoUpdate,
});
const reports = new Reports({
  log,
  appVersion: app.getVersion(),
  packaging,
  isFromStore,
  fetch: (url, init) => net.fetch(url as string, init),
  // To try out the receiver (`apps/reports`) without the real one.
  url: app.isPackaged ? undefined : process.env.FAIRUZ_REPORTS_URL,
});
const runMarker = new RunMarker(join(app.getPath('userData'), 'running'), !app.isPackaged);
// Also when the screen goes away under Fairuz, as at the end of a session on Linux: that is no crash,
// and leaves no time for `stopApp`. A real one does not get here.
process.on('exit', () => runMarker.end());
const appImage = ownAppImage(process.env, process.execPath);
/** This run ends with a restart into a new version. */
let updating = false;
/** This run ends with a restart that deletes all there is (`delete-everything.ts`). */
let deleting = false;
/** A folder that Fairuz was pointed to can have other things in it. */
const canDeleteEverything = !app.commandLine.hasSwitch('user-data-dir');
/** Of the app. */
let language: UiLocale = 'en';
let mainWindow: BrowserWindow | null = null;
/** To the server that is running now. */
let giveFile: GiveFile | null = null;
/** Of that window: which of its frames may have the keys. */
let pageKeys: ReturnType<typeof guardKeys> | null = null;
/** Frames are numbered once per run, so this outlives a window. */
const pageFrames = new PageFrames();
let givePluginFile: ReturnType<typeof pluginFileServer> | null = null;
let reportWindow: ReturnType<typeof windowReporter> | null = null;
const lastLook = new LastLook();
/** The page that is open says itself what goes wrong in it. */
let isPageLogging = false;
/** Asked to close, and saving its last edits. */
let windowClosing = false;
/** Fairuz was opened again while its window was closing or while it was quitting. */
let openAgain = false;
/** What this process was started with. The files go to the Fairuz that runs already, if one does. */
const started = splitArguments(process.argv.slice(1), { hasAppPath: process.defaultApp });
/** Files that the system asks Fairuz to open. */
const openedFiles = new OpenedFiles({
  keptPath: join(app.getPath('userData'), 'files-to-open'),
  // A page that is saving its last edits would open one that nobody gets to see.
  onMore: () => {
    if (!windowClosing) mainWindow?.webContents.send('fairuz:more-opened-files');
  },
});

/** Light-theme header colours, used until the renderer reports its theme. */
const TITLE_BAR_DEFAULT = { color: '#ecf0f2', symbolColor: '#3f4a4e' };
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function parseTitleBarColors(value: unknown): { color: string; symbolColor: string } | null {
  if (!value || typeof value !== 'object') return null;
  const { color, symbolColor } = value as Record<string, unknown>;
  if (typeof color !== 'string' || typeof symbolColor !== 'string') return null;
  if (!HEX_COLOR.test(color) || !HEX_COLOR.test(symbolColor)) return null;
  return { color, symbolColor };
}

function userName(): string {
  try {
    return userInfo().username;
  } catch {
    return '';
  }
}

function assertAuthorizedMainFrame(event: IpcMainInvokeEvent): void {
  const senderFrame = event.senderFrame;
  if (
    !mainWindow ||
    !senderFrame ||
    senderFrame !== mainWindow.webContents.mainFrame ||
    !isAllowedAppOriginUrl(senderFrame.url, paths.allowedOrigins)
  ) {
    throw new Error('Unauthorized IPC request');
  }
}

function launchServer(sessionToken: string): ServerChild {
  const dataDir = app.getPath('userData');
  const child = spawn(process.execPath, [paths.serverEntryPath], {
    // The fourth is a private message channel, for printing, web pages, files, plugins,
    // the trash and trying interactive pages.
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    // Its own process group: Ctrl+C in a terminal reaches Electron only, which stops the server
    // after the window has saved, and what the server started can be ended with it. On Windows
    // this would open a console window instead.
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      [STOP_WITH_STDIN_ENV]: '1',
      FAIRUZ_DATA_DIR: dataDir,
      FAIRUZ_DB_PATH: join(dataDir, 'fairuz.sqlite'),
      FAIRUZ_SKILLS_DIR: paths.skillsDir,
      FAIRUZ_PLUGIN_KIT_DIR: paths.pluginKitDir,
      FAIRUZ_PORT: '0',
      FAIRUZ_SESSION_TOKEN: sessionToken,
      FAIRUZ_ALLOWED_ORIGINS: paths.allowedOrigins.join(','),
      [NO_PLUGINS_ENV]: isWithoutPlugins ? '1' : '',
      [SERVER_AGAIN_ENV]: wasServerReady ? '1' : '',
      // The server resolves a `system` language itself, from the same list as the renderer.
      [SYSTEM_LANGUAGES_ENV]: joinSystemLanguages(app.getPreferredSystemLanguages()),
    },
    // Node's types only know the three pipes when nothing comes after them.
  }) as ServerChild;
  servePagePrinter(child);
  servePagePainter(child);
  serveWebPages(child);
  serveTrash(child, {
    dir: join(dataDir, 'plugins'),
    trashItem: (path) => shell.trashItem(path),
  });
  giveFile = fileGiver(child);
  servePageTries(child);
  givePluginFile = pluginFileServer(child, (url) => net.fetch(url));
  reportWindow = windowReporter(child);
  followRestarts(child, () => void server.restart());
  followPaused(child, (isPaused) => {
    isWithoutPlugins = isPaused;
  });
  return child;
}

function registerAppProtocol(rendererDistDir: string): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const opened = await openedFiles.respond(request.url, (url) => net.fetch(url));
    if (opened) return opened;
    const filePath = resolveAppProtocolFile(rendererDistDir, request.url);
    if (!filePath) {
      return new Response('Forbidden', { status: 403 });
    }
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      return new Response('Not Found', { status: 404 });
    }
    if (filePath === paths.rendererIndexPath) {
      return new Response(readFileSync(filePath), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': SCRIPT_POLICY,
        },
      });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });
  protocol.handle(
    PLUGIN_SCHEME,
    async (request) =>
      (await givePluginFile?.(request)) ?? new Response('Not Found', { status: 404 }),
  );
}

/** Once per run; windows can open and close after it. */
function startApp(): void {
  if (runMarker.begin()) reports.crashed('app');
  const { about } = reports.facts();
  log.note(`started: ${about.replace('\n', ', ')}${reports.crash ? ', after a crash' : ''}`);
  speak(resolveUiLocale('system', app.getPreferredSystemLanguages()));
  registerAppProtocol(paths.rendererDistDir);
  limitPermissions(session.defaultSession);
  lockPagesIn(session.defaultSession, pageFrames);
  forgetPictures();
  openedFiles.takeKept();
  server.start();
  updates.start(takeNotInstalled());
}

/**
 * The browser keeps pictures of pages and passages on the disk, also of what was deleted since. It
 * has no use for those of the last run: their addresses had the token and the port of that one.
 */
function forgetPictures(): void {
  session.defaultSession.clearCache().catch((err: unknown) => {
    console.error('[fairuz] could not empty the cache of the browser:', err);
  });
}

/** The menu and the icon are in the language of the app, which the page knows. */
function speak(spoken: UiLocale): void {
  language = spoken;
  const { platform } = process;
  const item = withoutPluginsItem(language, startWithoutPlugins);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      applicationMenuTemplate(platform === 'darwin', item, sizeMenuItems(changeSize)),
    ),
  );
  putOnIcon(app, Menu, { platform, language, start: startWithoutPlugins });
}

function changeSize(by: SizeChange): void {
  if (!mainWindow) return;
  const size = changedSize(interfaceSizeOf(mainWindow), by);
  setInterfaceSize(mainWindow, size, process.platform === 'darwin');
}

/** Closes the window, which saves as always, and opens one without the plugins from outside. */
function startWithoutPlugins(): void {
  if (stopping) return;
  reportWindow?.('without');
  if (!mainWindow) {
    openWindow();
    return;
  }
  openAgain = true;
  if (!windowClosing) mainWindow.close();
}

/** Opens the window, or brings the open one forward. */
function showWindow(): void {
  if (stopping || windowClosing) {
    openAgain = true;
    showUpdateWindow();
    return;
  }
  if (!mainWindow) {
    openWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/**
 * Quitting lets an update of the database finish, which can take minutes. Opened again meanwhile,
 * Fairuz shows how far it is, and starts when it is done. Closing this window takes that back.
 */
function showUpdateWindow(): void {
  if (!stopping || !openAgain || windowClosing || !server.updating) return;
  if (mainWindow) mainWindow.focus();
  else openWindow({ width: 480, height: 320, resizable: false, maximizable: false });
}

/** What windows can use of each screen, the main one first. */
function workAreas(): Rectangle[] {
  const main = screen.getPrimaryDisplay();
  const others = screen.getAllDisplays().filter(({ id }) => id !== main.id);
  return [main, ...others].map(({ workArea }) => workArea);
}

function placeOfWindow(): ReturnType<typeof windowPlace> {
  return windowPlace({
    // Not the learner's, and only of use on this computer.
    path: join(browserDir, 'window.json'),
    screens: workAreas,
    platform: process.platform,
    // Electron puts this there itself, whichever way it was started.
    isWayland: app.commandLine.getSwitchValue('ozone-platform') === 'wayland',
  });
}

/** As the last one was left, unless it is one of another kind, with a `size` of its own. */
function openWindow(size?: BrowserWindowConstructorOptions): void {
  const isMac = process.platform === 'darwin';
  const place = size ? null : placeOfWindow();
  const window = new BrowserWindow({
    ...(size ?? place?.options),
    title: 'Fairuz',
    // Window and taskbar icon on Linux and Windows; macOS takes its icon from the app bundle.
    icon: join(currentDir, '..', 'resources', 'icon.png'),
    backgroundColor: TITLE_BAR_DEFAULT.color,
    // The app header doubles as the title bar: the OS draws only the window buttons, over it.
    // The renderer pads around them using the `titlebar-area-*` CSS env variables.
    titleBarStyle: 'hidden',
    titleBarOverlay: isMac ? true : { ...TITLE_BAR_DEFAULT, height: TITLE_BAR_HEIGHT },
    ...(isMac ? { trafficLightPosition: trafficLightsAt(1) } : {}),
    webPreferences: {
      preload: join(currentDir, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The renderer picks its UI language from the OS list when the setting is `system`.
      additionalArguments: [
        systemLanguagesArgument(app.getPreferredSystemLanguages()),
        ...(canDeleteEverything ? [CAN_DELETE_ARGUMENT] : []),
      ],
    },
  });
  mainWindow = window;
  if (!isMac) {
    // The menu is there for its shortcuts (reload, dev tools, size); don't show the bar.
    window.setMenuBarVisibility(false);
  }
  place?.follow(window);

  // What it was the last time, which the browser knows once there is a page.
  window.webContents.on('dom-ready', () => {
    setInterfaceSize(window, interfaceSizeOf(window), isMac);
  });

  // Until the page tells itself, which it does with more. Not what the frames in it say: those are
  // pages the tutor made.
  window.webContents.on('console-message', ({ level, message, frame }) => {
    if (isPageLogging || (level !== 'error' && level !== 'warning')) return;
    if (frame === window.webContents.mainFrame) log.printed('window', message);
  });
  window.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) isPageLogging = false;
  });

  // Before the page gets the key, which could keep it from the menu.
  window.webContents.on('before-input-event', (event, input) => {
    if (!isWithoutPluginsKey(input, isMac)) return;
    event.preventDefault();
    startWithoutPlugins();
  });

  window.webContents.on('will-navigate', (event, targetUrl) => {
    if (isAllowedAppOriginUrl(targetUrl, paths.allowedOrigins)) {
      return;
    }
    event.preventDefault();
    if (isAllowedExternalUrl(targetUrl)) {
      void shell.openExternal(targetUrl);
    }
  });

  window.webContents.on('will-frame-navigate', (event) => {
    if (isLeavingText(event) || !pageFrames.mayShow(event)) event.preventDefault();
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const stopWatching = watchPageProcesses(app, window.webContents, pageFrames);
  pageKeys = guardKeys(window.webContents, pageFrames, () => window.getContentBounds());
  // Electron shows no menu for text by itself, and only the shell gets the suggestions for a word.
  window.webContents.on('context-menu', (_event, params) => {
    const menu = textMenuAt(params, window.webContents);
    if (menu) window.webContents.send('fairuz:text-menu', menu);
  });

  // The page saves its last edits first, however the window is being closed.
  let closeTimer: NodeJS.Timeout | undefined;
  const updateWindow = stopping !== null;
  window.on('close', (event) => {
    const asked = windowClosing;
    windowClosing = true;
    // Closed with a question about them on the screen. What comes in from now on is for the next one.
    if (!asked && !openAgain && !updating) openedFiles.forget();
    closeTimer ??= setTimeout(() => window.destroy(), WINDOW_CLOSE_TIMEOUT_MS);
    const page = window.webContents;
    // Without a server or a page that runs, there is nothing to save or nobody to do it. One that
    // stopped by itself is replaced within seconds, and the page waits for that.
    const canSave = server.bootstrap !== null || server.replacing;
    if (!canSave || page.isLoadingMainFrame() || page.isCrashed()) return;
    event.preventDefault();
    if (!asked) page.send('fairuz:before-close');
  });

  window.on('closed', () => {
    clearTimeout(closeTimer);
    stopWatching();
    pageKeys?.stop();
    pageKeys = null;
    mainWindow = null;
    windowClosing = false;
    reportWindow?.('closed');
    if (updateWindow) {
      openAgain = false;
      openedFiles.forget();
    }
    // `stopApp` closes the window itself, and its caller decides what happens next.
    if (stopping) return;
    if (openAgain) {
      openAgain = false;
      openWindow();
    } else if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  if (paths.rendererStartUrl.startsWith(APP_ORIGIN) && !existsSync(paths.rendererIndexPath)) {
    failWithoutPage(window, new Error(`Missing ${paths.rendererIndexPath}`));
    return;
  }
  const load = () => {
    window.loadURL(paths.rendererStartUrl).catch(async (err: unknown) => {
      // Closing or reloading the window while it loads also ends up here.
      const aborted = err instanceof Error && 'code' in err && err.code === 'ERR_ABORTED';
      await sleep(PAGE_GONE_WITHIN_MS);
      if (aborted || windowClosing || updateWindow || window.isDestroyed()) return;
      if (!crashes.wasJustNow()) failWithoutPage(window, err);
    });
  };
  const crashes = followCrashes(window, load);
  load();
}

/** The page is gone, and nothing in it can say so. It is loaded again, once. */
function followCrashes(window: BrowserWindow, load: () => void): { wasJustNow: () => boolean } {
  let lastAt = -Infinity;
  window.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    if (reason === 'clean-exit') return;
    log.note(`the page stopped: ${reason} (${exitCode})`);
    if (windowClosing || stopping) return;
    reports.crashed('window');
    // One of them may be why, and would stop it again.
    openedFiles.forget();
    const isAgain = performance.now() - lastAt < PAGE_AGAIN_AFTER_MS;
    lastAt = performance.now();
    if (isAgain) failWithoutPage(window, new Error(`The page stopped twice: ${reason}`), 'stopped');
    else if (window.webContents.getURL()) window.webContents.reload();
    // It stopped before there was anything to load again.
    else load();
  });
  // Windows is being shut down, and ends Fairuz without asking it to quit.
  window.on('session-end', () => runMarker.end());
  return { wasJustNow: () => performance.now() - lastAt < 2 * PAGE_GONE_WITHIN_MS };
}

/** The page shows every other failure itself; this one means there is no page. */
function failWithoutPage(
  window: BrowserWindow,
  err: unknown,
  what: 'failed to start' | 'stopped' = 'failed to start',
): void {
  console.error(`[fairuz] ${what} without a page:`, err);
  // This one could not ask about it.
  if (what === 'stopped') runMarker.keep();
  const stop = stopApp();
  window.destroy();
  // Not `showErrorBox`: it blocks, and the server and the lock must not wait for an answer.
  const box = dialog.showMessageBox({
    type: 'error',
    title: 'Fairuz',
    message: `Fairuz ${what}`,
    detail: err instanceof Error ? err.message : String(err),
  });
  void Promise.allSettled([stop, box]).then(() => app.exit(1));
}

function closeWindow(window: BrowserWindow): Promise<void> {
  return new Promise((resolve) => {
    window.once('closed', () => resolve());
    window.close();
  });
}

let stopping: Promise<void> | null = null;
let stopped = false;

/**
 * Closes the window (its last edits are saved on the way), stops the server and lets another
 * Fairuz start. Quitting runs it, and so does an update before it installs. Afterwards the app can
 * only exit.
 */
function stopApp(): Promise<void> {
  // Not at once: closing the window can ask for this again before `stopping` is set.
  stopping ??= Promise.resolve().then(async () => {
    openAgain = false;
    if (mainWindow) await closeWindow(mainWindow);
    await server.stop();
    serverOutput.flush();
    if (!deleting) await updates.installOnQuit();
    // While an update is being put in place, nothing may start from its files. On Windows the
    // installer starts the new version, possibly before this process has ended.
    runMarker.end();
    // Nor may anything while this process deletes what it can.
    if (!deleting && (!updating || process.platform === 'win32')) app.releaseSingleInstanceLock();
    stopped = true;
  });
  return stopping;
}

/** Starts Fairuz again once this process has ended. Files still to open wait for it (`keep`). */
function relaunch(...more: string[]): void {
  const args = [...started.others, ...more];
  if (process.platform !== 'linux') app.relaunch({ args });
  else startAfterExit(appImage ?? process.execPath, args);
}

/** The note is there: from here on, whatever happens, the next start deletes what is left. */
async function deleteEverything(): Promise<void> {
  deleting = true;
  const stop = stopApp();
  // Without its last edits, which would go as well.
  mainWindow?.destroy();
  await stop;
  // Most of it at once, in case nobody starts Fairuz again and this can't.
  await deleteMost(app.getPath('userData'));
  relaunch(`--${DELETING_SWITCH}`);
  app.exit(0);
}

/** The version the last run was about to install, unless this is it. */
function takeNotInstalled(): string | null {
  try {
    const { data } = ReleaseVersionSchema.safeParse(readFileSync(installingPath, 'utf8'));
    rmSync(installingPath);
    return data && data !== app.getVersion() ? data : null;
  } catch {
    return null;
  }
}

/** See `UpdatesOptions.restart`. */
async function restartIntoUpdate(version: string, finish: FinishInstall): Promise<void> {
  // Quitting got there first. Without `finish`, nothing is installed.
  if (stopping) return;
  updating = true;
  await stopApp();
  // On Linux before the files change, so that Fairuz comes back even if this process does not get
  // any further. Elsewhere that would start the old version while it is being replaced.
  const installerRestarts = process.platform !== 'linux';
  if (!installerRestarts) relaunch();
  try {
    writeFileSync(installingPath, version);
  } catch (err) {
    // The data disk may be full. Without the note, only a failure goes unnoticed.
    console.error('[fairuz] noting the update failed:', err);
  }
  try {
    await finish();
  } catch (err) {
    console.error('[fairuz] installing the update failed:', err);
    if (installerRestarts) relaunch();
  }
  app.exit(0);
}

ipcMain.handle('fairuz:set-title-bar-colors', (event, colors: unknown) => {
  assertAuthorizedMainFrame(event);
  if (process.platform === 'darwin' || !mainWindow) return false;
  const parsed = parseTitleBarColors(colors);
  if (!parsed) return false;
  mainWindow.setTitleBarOverlay(parsed);
  mainWindow.setBackgroundColor(parsed.color);
  return true;
});

ipcMain.handle('fairuz:keep-look', async (event) => {
  assertAuthorizedMainFrame(event);
  await lastLook.keep(event.sender);
});

// The page waits for this answer, so there always has to be one.
ipcMain.on('fairuz:take-look', (event) => {
  const isWindow =
    event.senderFrame !== null && event.senderFrame === mainWindow?.webContents.mainFrame;
  event.returnValue = isWindow ? lastLook.take() : null;
});

ipcMain.on('fairuz:in-page', (event, pageId: unknown) => {
  if (event.senderFrame !== mainWindow?.webContents.mainFrame) return;
  pageKeys?.setIn(typeof pageId === 'string' ? pageId : null);
});

ipcMain.handle('fairuz:set-language', (event, language: unknown) => {
  assertAuthorizedMainFrame(event);
  const { data } = UiLocaleSchema.safeParse(language);
  if (data) speak(data);
});

ipcMain.handle('fairuz:get-interface-size', (event) => {
  assertAuthorizedMainFrame(event);
  return mainWindow ? interfaceSizeOf(mainWindow) : 1;
});

ipcMain.handle('fairuz:set-interface-size', (event, size: unknown) => {
  assertAuthorizedMainFrame(event);
  const known = INTERFACE_SIZES.find((one) => one === size);
  if (known && mainWindow) setInterfaceSize(mainWindow, known, process.platform === 'darwin');
});

ipcMain.handle('fairuz:get-spelling-languages', (event): SpellingLanguages => {
  assertAuthorizedMainFrame(event);
  const offered = dictionaries(event.sender.session.availableSpellCheckerLanguages);
  return { offered, usual: dictionariesFor(app.getPreferredSystemLanguages(), offered) };
});

ipcMain.handle('fairuz:check-spelling', (event, spelling: unknown) => {
  assertAuthorizedMainFrame(event);
  const { data } = SpellingSchema.safeParse(spelling);
  if (data === undefined) return;
  checkSpelling(event.sender.session, data, app.getPreferredSystemLanguages());
});

ipcMain.on('fairuz:log', (event, said: unknown) => {
  if (event.senderFrame !== mainWindow?.webContents.mainFrame || typeof said !== 'string') return;
  isPageLogging = true;
  log.printed('window', said.slice(0, 20_000));
});

ipcMain.handle('fairuz:report-facts', (event, said: unknown) => {
  assertAuthorizedMainFrame(event);
  return reports.facts(typeof said === 'string' ? said : undefined);
});

ipcMain.handle('fairuz:report-picture', (event) => {
  assertAuthorizedMainFrame(event);
  return reports.picture(event.sender);
});

ipcMain.handle('fairuz:send-report', (event, report: unknown) => {
  assertAuthorizedMainFrame(event);
  return reports.send(report);
});

ipcMain.handle('fairuz:get-crash', (event) => {
  assertAuthorizedMainFrame(event);
  return reports.crash;
});

ipcMain.handle('fairuz:dismiss-crash', (event) => {
  assertAuthorizedMainFrame(event);
  reports.dismissCrash();
});

ipcMain.handle('fairuz:open-licenses', async (event) => {
  assertAuthorizedMainFrame(event);
  await shell.openPath(paths.licensesPath);
});

// Like the keys for it, so that a field also gets its events, such as those of a pasted picture.
ipcMain.handle('fairuz:edit-text', (event, command: unknown) => {
  assertAuthorizedMainFrame(event);
  const { data } = TextCommandSchema.safeParse(command);
  if (data) event.sender[data]();
});

ipcMain.handle('fairuz:replace-misspelling', (event, text: unknown) => {
  assertAuthorizedMainFrame(event);
  if (typeof text === 'string') event.sender.replaceMisspelling(text);
});

ipcMain.handle('fairuz:add-to-dictionary', (event, word: unknown) => {
  assertAuthorizedMainFrame(event);
  if (typeof word === 'string') event.sender.session.addWordToSpellCheckerDictionary(word);
});

ipcMain.handle('fairuz:get-bootstrap', (event) => {
  assertAuthorizedMainFrame(event);
  if (!server.bootstrap) {
    throw new Error('Fairuz local server bootstrap is not ready');
  }
  return server.bootstrap;
});

ipcMain.handle('fairuz:get-startup-state', (event) => {
  assertAuthorizedMainFrame(event);
  return server.state;
});

ipcMain.handle('fairuz:retry-startup', async (event) => {
  assertAuthorizedMainFrame(event);
  await server.retry();
});

ipcMain.handle('fairuz:get-update-state', (event) => {
  assertAuthorizedMainFrame(event);
  return updates.state;
});

ipcMain.handle('fairuz:check-for-update', async (event) => {
  assertAuthorizedMainFrame(event);
  await updates.check();
});

ipcMain.handle('fairuz:download-update', async (event) => {
  assertAuthorizedMainFrame(event);
  await updates.download();
});

ipcMain.handle('fairuz:install-update', async (event) => {
  assertAuthorizedMainFrame(event);
  await updates.install();
});

ipcMain.handle('fairuz:postpone-update', (event) => {
  assertAuthorizedMainFrame(event);
  updates.postpone();
});

ipcMain.handle('fairuz:open-release-page', async (event) => {
  assertAuthorizedMainFrame(event);
  if ('version' in updates.state) await shell.openExternal(releasePageUrl(updates.state.version));
});

ipcMain.handle('fairuz:close-window', (event) => {
  assertAuthorizedMainFrame(event);
  mainWindow?.destroy();
});

ipcMain.handle('fairuz:give-file', async (event, path: unknown) => {
  assertAuthorizedMainFrame(event);
  return typeof path === 'string' && giveFile ? giveFile(path) : null;
});

serveOpenedFiles(ipcMain, openedFiles, {
  check: assertAuthorizedMainFrame,
  giveFile: async (path) => giveFile?.(path) ?? null,
});

ipcMain.handle('fairuz:choose-backup-place', async (event) => {
  assertAuthorizedMainFrame(event);
  if (!mainWindow || !giveFile) return null;
  const path = await chooseBackupPlace(mainWindow, app.getPath('documents'));
  return path === null ? null : giveFile(path, 'save');
});

ipcMain.handle('fairuz:prepare-deletion', (event) => {
  assertAuthorizedMainFrame(event);
  if (!canDeleteEverything) throw new Error('Refusing to delete a folder that may not be ours');
  prepareNote(app.getPath('userData'), language);
});

/** Fails without the one before. */
ipcMain.handle('fairuz:delete-everything', (event) => {
  assertAuthorizedMainFrame(event);
  if (stopping) return;
  noteDeletion(app.getPath('userData'));
  void deleteEverything();
});

ipcMain.handle('fairuz:open-folder', async (event, requestedPath?: unknown) => {
  assertAuthorizedMainFrame(event);
  const subpath = typeof requestedPath === 'string' ? requestedPath : undefined;
  const target = resolveAllowedUserDataDirectory(app.getPath('userData'), subpath);
  if (!target) {
    throw new Error('Refusing to open non-directory or path outside Fairuz data directory');
  }
  const errorMessage = await shell.openPath(target);
  return { ok: errorMessage.length === 0, path: target, error: errorMessage || null };
});

app.on('child-process-gone', (_event, { type, reason, exitCode, name }) => {
  if (reason !== 'clean-exit') log.note(`${name ?? type} stopped: ${reason} (${exitCode})`);
});

app.on('before-quit', (event) => {
  if (stopped) return;
  event.preventDefault();
  if (stopping) {
    // Asked again. The window of an update can go; what is under way cannot be hurried.
    if (!windowClosing) mainWindow?.close();
    return;
  }
  void stopApp().then(() => {
    if (openAgain) relaunch();
    app.exit(0);
  });
});

// Without a listener Electron quits by itself. The window's own `closed` decides instead: printing
// and web pages have windows nobody sees, and this event waits for those too.
app.on('window-all-closed', () => undefined);

// Two servers must not share a database. A checkout skips the lock, so that `pnpm dev` works in
// several worktrees at once.
if (app.isPackaged && !app.requestSingleInstanceLock({ files: started.files })) {
  app.exit(0);
} else {
  openedFiles.add(started.files);
  process.on('exit', () => openedFiles.keep());
  // On a Mac, which starts Fairuz for a file and tells it which one before it is ready.
  app.on('open-file', (event, path) => {
    event.preventDefault();
    openedFiles.add([path]);
    if (app.isReady()) showWindow();
  });
  app.on('second-instance', (_event, args, _folder, given) => {
    openedFiles.add((given as Partial<typeof started> | undefined)?.files);
    if (!app.isReady()) return;
    if (args.includes(`--${NO_PLUGINS_SWITCH}`)) startWithoutPlugins();
    else showWindow();
  });
  void app.whenReady().then(() => {
    // Opened just before an update was put in place, and let in just after.
    if (appImage && runsReplacedFile(appImage)) {
      // Nothing tells of the end of a process that ends this early.
      openedFiles.keep();
      relaunch();
      app.exit(0);
      return;
    }
    startApp();
    showWindow();
    app.on('activate', showWindow);
  });
}
