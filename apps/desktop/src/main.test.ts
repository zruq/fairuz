import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type {
  BrowserWindowConstructorOptions,
  MenuItemConstructorOptions,
  Rectangle,
} from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { isDeletionNoted } from './delete-everything.ts';

/** What `main.ts` did, in order. */
let log: string[] = [];
let app: FakeApp;
let windows: FakeWindow[] = [];
let ipc: Map<string, (event: unknown, ...args: unknown[]) => unknown>;
let server: {
  bootstrap: object | null;
  state: object;
  replacing: boolean;
  updating: boolean;
  start: () => void;
  stop: () => Promise<void>;
};
/** What the server tells `main.ts` about its startup. */
let onServerState: (state: object) => void;
/** Lets the server finish stopping. */
let serverStopped: () => void;
/** Restarts into a downloaded update, as `Updates` does after preparing it. */
let restart: (version: string, finish: () => void | Promise<void>) => Promise<void>;
/** What `Updates` was told about the last restart. */
let notInstalled: string | null | undefined;
let userData: string;
/** Whether the AppImage was replaced after this process began. */
let replaced: boolean;
/** How often what the browser kept on the disk was thrown away. */
let cacheCleared: number;
/** What is in the menu. */
let menu: MenuItemConstructorOptions[];

const switches = new Map<string, string>();
const SCREEN = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };

class FakeApp extends EventEmitter {
  isPackaged = false;
  hasLock = true;
  commandLine = {
    hasSwitch: (name: string) => name !== 'user-data-dir',
    getSwitchValue: () => 'Given',
    appendSwitch: (name: string, value: string) => void switches.set(name, value),
  };
  getPath = () => userData;
  setPath = (name: string, path: string) => void switches.set(name, path);
  getVersion = () => '0.1.0';
  getPreferredSystemLanguages = () => ['en'];
  isReady = () => true;
  whenReady = async () => undefined;
  /** What the Fairuz that has the lock is told. */
  told: unknown = null;
  requestSingleInstanceLock = (told: unknown) => {
    this.told = told;
    return this.hasLock;
  };
  releaseSingleInstanceLock = () => void log.push('release lock');
  relaunch = () => void log.push('relaunch');
  exited = false;
  exit = (code: number) => {
    if (!this.exited) log.push(`exit ${code}`);
    this.exited = true;
  };
  quit() {
    let prevented = false;
    this.emit('before-quit', { preventDefault: () => (prevented = true) });
    if (!prevented) this.exit(0);
  }
}

class FakeWindow extends EventEmitter {
  options: BrowserWindowConstructorOptions;
  bounds: Rectangle;
  isMaximized = () => false;
  isFullScreen = () => false;
  getBounds = () => this.bounds;
  setBounds = (bounds: Rectangle) => void (this.bounds = bounds);
  destroyed = false;
  loading = true;
  failLoad: (err: Error) => void = () => undefined;
  webContents = Object.assign(new EventEmitter(), {
    mainFrame: { url: 'http://localhost:5173/', framesInSubtree: [], isDestroyed: () => false },
    focusedFrame: null,
    isDestroyed: () => this.destroyed,
    setWindowOpenHandler: () => undefined,
    isLoadingMainFrame: () => this.loading,
    isCrashed: () => false,
    reload: () => void log.push('reload'),
    getURL: () => (this.loading ? '' : 'http://localhost:5173/'),
    send: (channel: string) => void log.push(`send ${channel}`),
    capturePage: async () => ({
      isEmpty: () => false,
      getSize: () => ({ width: 1, height: 1 }),
      toBitmap: () => Buffer.from([1, 2, 3, 255]),
    }),
  });
  constructor(options: BrowserWindowConstructorOptions) {
    super();
    this.options = options;
    const { x = 0, y = 0, width = 0, height = 0 } = options;
    this.bounds = { x, y, width, height };
    windows.push(this);
    log.push('open window');
  }
  loads = 0;
  loadURL = () => {
    if (this.loads++ > 0) log.push('load again');
    return new Promise<void>((_resolve, reject) => (this.failLoad = reject));
  };
  setMenuBarVisibility = () => undefined;
  isMinimized = () => false;
  isDestroyed = () => this.destroyed;
  show = () => void log.push('show window');
  focus = () => undefined;
  close() {
    let prevented = false;
    this.emit('close', { preventDefault: () => (prevented = true) });
    if (!prevented) this.destroy();
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    log.push('window closed');
    // No `window-all-closed`: a printing window that nobody sees may still be open.
    this.emit('closed');
  }
}

vi.mock('electron', () => ({
  get app() {
    return app;
  },
  BrowserWindow: FakeWindow,
  dialog: {
    // Never answered.
    showMessageBox: ({ detail }: { detail: string }) => {
      log.push(`error box: ${detail}`);
      return new Promise(() => undefined);
    },
    showErrorBox: () => void log.push('blocking error box'),
  },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown) => unknown) => ipc.set(channel, handler),
    on: (channel: string, handler: (event: unknown) => unknown) => ipc.set(channel, handler),
  },
  Menu: {
    setApplicationMenu: () => undefined,
    buildFromTemplate: (items: MenuItemConstructorOptions[]) => (menu = items),
  },
  net: {},
  screen: {
    getPrimaryDisplay: () => SCREEN,
    getAllDisplays: () => [SCREEN],
  },
  protocol: { registerSchemesAsPrivileged: () => undefined, handle: () => undefined },
  session: {
    defaultSession: {
      webRequest: { onBeforeRequest: () => undefined },
      setPermissionRequestHandler: () => undefined,
      setPermissionCheckHandler: () => undefined,
      clearCache: () => {
        cacheCleared++;
        return Promise.resolve();
      },
    },
  },
  shell: {},
}));
vi.mock('./local-server.ts', () => ({
  LocalServer: class {
    constructor(options: { onState: typeof onServerState }) {
      onServerState = options.onState;
      return server;
    }
  },
}));

vi.mock('./install-update.ts', async (original) => ({
  ...(await original<object>()),
  runsReplacedFile: () => replaced,
}));
vi.mock('./relaunch.ts', () => ({ startAfterExit: () => void log.push('relaunch') }));
vi.mock('./updates.ts', async (original) => ({
  ...(await original<object>()),
  Updates: class {
    state = { phase: 'ready', version: '0.2.0' };
    constructor(options: { restart: typeof restart }) {
      restart = options.restart;
    }
    start = (version: string | null) => (notInstalled = version);
    checkQuietly = () => Promise.resolve(log.push('check for updates'));
    installOnQuit = () => Promise.resolve(log.push('install on quit'));
  },
}));

/** The shell puts what is printed into its log as well. */
const { argv } = process;
const { error, warn } = console;
const printing = { error, warn };
const FAILED = { phase: 'failed', error: { code: 'startup_failed', params: {}, message: 'No.' } };
const settled = () => new Promise((resolve) => setTimeout(resolve));
/** Until it is clear why a page could not be loaded. */
const loadFailed = () => new Promise((resolve) => setTimeout(resolve, 80));
const lastWindow = () => windows.at(-1)!;

/** The page has saved its last edits. */
function pageSaved(): void {
  const { mainFrame } = lastWindow().webContents;
  void ipc.get('fairuz:close-window')?.({ senderFrame: mainFrame });
}

async function openApp(options: { loaded: boolean }): Promise<void> {
  await import('./main.ts');
  await settled();
  lastWindow().loading = !options.loaded;
  log = [];
}

describe('desktop main process', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('FAIRUZ_RENDERER_URL', 'http://localhost:5173/');
    log = [];
    windows = [];
    ipc = new Map();
    userData = mkdtempSync(join(tmpdir(), 'fairuz-main-'));
    process.argv = ['fairuz'];
    notInstalled = undefined;
    replaced = false;
    cacheCleared = 0;
    app = new FakeApp();
    server = {
      bootstrap: {},
      state: { phase: 'ready', server: 1 },
      replacing: false,
      updating: false,
      start: () => void log.push('start server'),
      stop: () => {
        log.push('stop server');
        return new Promise((resolve) => (serverStopped = resolve));
      },
    };
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    process.removeAllListeners('uncaughtExceptionMonitor');
    process.removeAllListeners('exit');
    Object.assign(console, printing);
    process.argv = argv;
    rmSync(userData, { recursive: true, force: true });
  });

  it('gives each sealed frame a process, and keeps what else it was started with', async () => {
    await openApp({ loaded: true });
    expect(switches.get('enable-features')).toBe(
      'Given,IsolateSandboxedIframes:grouping/per-document',
    );
  });

  it('throws away the pictures that the browser kept, once at each start', async () => {
    await openApp({ loaded: true });
    app.emit('activate');
    expect(cacheCleared).toBe(1);
  });

  it('keeps the files of the browser apart from those of the learner', async () => {
    await openApp({ loaded: true });
    expect(switches.get('sessionData')).toBe(join(userData, 'browser'));
    expect(switches.get('crashDumps')).toBe(join(userData, 'browser', 'Crashpad'));
    expect(existsSync(join(userData, 'browser'))).toBe(true);
  });

  it('opens the window as it was left, also when it closed soon after a change', async () => {
    await openApp({ loaded: true });
    expect(lastWindow().bounds).toEqual({ x: 240, y: 60, width: 1440, height: 920 });
    const changed = { x: 30, y: 40, width: 1100, height: 700 };
    lastWindow().bounds = changed;
    lastWindow().emit('resize');
    await new Promise((resolve) => setTimeout(resolve, 250));
    lastWindow().close();
    app.emit('second-instance', {}, ['fairuz']);
    pageSaved();
    await settled();
    expect(windows).toHaveLength(2);
    expect(lastWindow().bounds).toEqual(changed);
  });

  it('saves, closes the window, stops the server and frees the lock, in that order', async () => {
    await openApp({ loaded: true });
    app.quit();
    await settled();
    expect(log).toEqual(['send fairuz:before-close']);
    // Asking again changes nothing.
    app.quit();
    pageSaved();
    await settled();
    expect(log).toEqual(['send fairuz:before-close', 'window closed', 'stop server']);
    serverStopped();
    await settled();
    expect(log.slice(3)).toEqual(['install on quit', 'release lock', 'exit 0']);
  });

  it('deletes everything: notes it, stops, deletes what it can, and starts again for the rest', async () => {
    await openApp({ loaded: true });
    for (const name of ['fairuz.sqlite', 'browser/Cookies', 'SingletonLock'])
      writeFileSync(join(userData, name), '');
    const { mainFrame } = lastWindow().webContents;
    const ask = ipc.get('fairuz:delete-everything')!;
    expect(() => ask({ senderFrame: { url: 'https://example.com' } })).toThrow('Unauthorized');
    expect(isDeletionNoted(userData)).toBe(false);

    expect(() => ask({ senderFrame: mainFrame })).toThrow('ENOENT');
    ipc.get('fairuz:prepare-deletion')!({ senderFrame: mainFrame });
    expect(isDeletionNoted(userData)).toBe(false);
    ask({ senderFrame: mainFrame });
    expect(isDeletionNoted(userData)).toBe(true);
    await settled();
    // Nothing is saved any more, nor is an update put in place.
    expect(log).toEqual(['window closed', 'stop server']);
    expect(existsSync(join(userData, 'fairuz.sqlite'))).toBe(true);
    serverStopped();
    await vi.waitFor(() => expect(log.at(-1)).toBe('exit 0'));
    // Opened once more meanwhile, Fairuz finds the lock taken, and leaves the rest to the next start.
    expect(log.slice(2)).toEqual(['relaunch', 'exit 0']);
    expect(readdirSync(userData).toSorted()).toEqual([
      'SingletonLock',
      'browser',
      'delete-everything',
    ]);
  });

  it('quits without an error when the page had not loaded yet', async () => {
    await openApp({ loaded: false });
    app.quit();
    lastWindow().failLoad(Object.assign(new Error('ERR_FAILED'), { code: 'ERR_FAILED' }));
    await settled();
    serverStopped();
    await settled();
    expect(log).toEqual([
      'window closed',
      'stop server',
      'install on quit',
      'release lock',
      'exit 0',
    ]);
  });

  it('ignores a page that fails to load while its window is closing', async () => {
    await openApp({ loaded: true });
    lastWindow().close();
    lastWindow().failLoad(Object.assign(new Error('ERR_FAILED'), { code: 'ERR_FAILED' }));
    await settled();
    expect(log).toEqual(['send fairuz:before-close']);
  });

  it('stops everything when the page cannot load, without waiting for the error box', async () => {
    await openApp({ loaded: true });
    lastWindow().failLoad(Object.assign(new Error('ERR_FAILED'), { code: 'ERR_FAILED' }));
    await loadFailed();
    serverStopped();
    await settled();
    expect(log.filter((line) => !line.startsWith('send'))).toEqual([
      'window closed',
      'error box: ERR_FAILED',
      'stop server',
      'install on quit',
      'release lock',
    ]);
  });

  it('opens a new window when it is opened again while the last one is saving', async () => {
    await openApp({ loaded: true });
    lastWindow().close();
    app.emit('second-instance', {}, ['fairuz']);
    expect(log).toEqual(['send fairuz:before-close']);
    pageSaved();
    await settled();
    expect(log.slice(1)).toEqual(['window closed', 'open window']);
    // Only once: closing that one quits as usual.
    lastWindow().close();
    await settled();
    expect(log.slice(3)).toEqual(['window closed', 'stop server']);
  });

  it('opens a new window without added plugins from the menu, by keys and from the icon', async () => {
    const wayOut = () => menu.flatMap(({ submenu }) => (Array.isArray(submenu) ? submenu : []))[0]!;
    const press = () => {
      const event = { preventDefault: vi.fn() };
      const keys = { type: 'keyDown', code: 'KeyR', alt: true, shift: true, control: true };
      lastWindow().webContents.emit('before-input-event', event, { ...keys, meta: false });
      expect(event.preventDefault).toHaveBeenCalled();
    };
    const opened = () => app.emit('second-instance', {}, ['fairuz', '--no-plugins']);
    await openApp({ loaded: true });
    for (const start of [() => (wayOut().click as () => void)(), press, opened]) {
      log = [];
      start();
      // It saves, as it always does. Asking again changes nothing.
      start();
      expect(log).toEqual(['send fairuz:before-close']);
      pageSaved();
      await settled();
      expect(log.slice(1)).toEqual(['window closed', 'open window']);
      lastWindow().loading = false;
    }
  });

  /** What the page is told when it asks. */
  const crash = async () =>
    ipc.get('fairuz:get-crash')!({ senderFrame: lastWindow().webContents.mainFrame });
  const quit = async () => {
    app.quit();
    pageSaved();
    await settled();
    serverStopped();
    await settled();
  };

  it('knows at the next start when the last one did not get to its end', async () => {
    await openApp({ loaded: true });
    expect(await crash()).toBeNull();
    // Nobody closed this one. Its file says who it was, and that is still there: this test.
    const running = join(userData, 'running');
    writeFileSync(running, JSON.stringify({ pid: 2 ** 30, startedAt: Date.now() }));
    vi.resetModules();
    await openApp({ loaded: true });
    expect(await crash()).toBe('app');
    ipc.get('fairuz:dismiss-crash')!({ senderFrame: lastWindow().webContents.mainFrame });
    expect(await crash()).toBeNull();
    await quit();
    expect(existsSync(running)).toBe(false);
    expect(readFileSync(join(userData, 'logs', 'fairuz.log'), 'utf8')).toContain('after a crash');
  });

  it('loads a page that stopped again, once, and then says so', async () => {
    await openApp({ loaded: true });
    const stops = (reason: string) =>
      lastWindow().webContents.emit('render-process-gone', {}, { reason, exitCode: 5 });
    stops('clean-exit');
    expect(log).toEqual([]);
    stops('oom');
    expect(log).toEqual(['reload']);
    expect(await crash()).toBe('window');
    stops('crashed');
    await settled();
    expect(log.slice(1, 3)).toEqual([
      'window closed',
      'error box: The page stopped twice: crashed',
    ]);
    serverStopped();
    await settled();
    // The next start asks about it, because this one could not.
    expect(existsSync(join(userData, 'running'))).toBe(true);
  });

  it('loads a page again that stopped while it was loading', async () => {
    await openApp({ loaded: false });
    lastWindow().failLoad(Object.assign(new Error('ERR_FAILED'), { code: 'ERR_FAILED' }));
    await settled();
    lastWindow().webContents.emit('render-process-gone', {}, { reason: 'killed', exitCode: 9 });
    await loadFailed();
    expect(log).toEqual(['load again']);
    expect(await crash()).toBe('window');
  });

  it('logs what goes wrong in the window, but not in the frames of pages', async () => {
    await openApp({ loaded: true });
    const { webContents } = lastWindow();
    const says = (message: string, more: object = {}) =>
      webContents.emit('console-message', {
        level: 'error',
        message,
        sourceId: 'http://localhost:5173/a.js',
        frame: webContents.mainFrame,
        ...more,
      });
    says('[fairuz] one');
    says('[fairuz] two', { level: 'info' });
    says('[fairuz] three', { frame: { isDestroyed: () => true } });
    // From here on the page says it itself.
    const tells = (said: string, senderFrame: object = webContents.mainFrame) =>
      ipc.get('fairuz:log')!({ senderFrame }, said);
    tells('');
    tells('[fairuz] five');
    tells('[fairuz] six', {});
    says('[fairuz] four');
    const inFile = readFileSync(join(userData, 'logs', 'fairuz.log'), 'utf8');
    expect(inFile).toContain('window [fairuz] one');
    expect(inFile).toContain('window [fairuz] five');
    expect(inFile).not.toMatch(/two|three|four|six/);
  });

  it('gives a picture of the window only to the page in it, once', async () => {
    await openApp({ loaded: true });
    const page = windows[0]!.webContents;
    const event = (senderFrame: object | null) => ({ sender: page, senderFrame });
    const take = (senderFrame: object | null) => {
      const asked = { ...event(senderFrame), returnValue: undefined as unknown };
      ipc.get('fairuz:take-look')!(asked);
      return asked.returnValue;
    };
    await expect(ipc.get('fairuz:keep-look')!(event({ url: page.mainFrame.url }))).rejects.toThrow(
      'Unauthorized',
    );
    await ipc.get('fairuz:keep-look')!(event(page.mainFrame));
    // A page waits for the answer, so there is one for everybody.
    expect([take(null), take({ url: page.mainFrame.url })]).toEqual([null, null]);
    expect(take(page.mainFrame)).toMatchObject({ width: 1, height: 1 });
    expect(take(page.mainFrame)).toBeNull();
  });

  it('has its menu in the language of the app', async () => {
    await openApp({ loaded: true });
    const { mainFrame } = lastWindow().webContents;
    const labels = () => JSON.stringify(menu);
    expect(labels()).toContain('Without Added Plugins');
    ipc.get('fairuz:set-language')!({ senderFrame: mainFrame }, 'fr');
    expect(labels()).toContain('sans les extensions ajoutées');
    ipc.get('fairuz:set-language')!({ senderFrame: mainFrame }, 'xx');
    expect(labels()).toContain('sans les extensions ajoutées');
  });

  it('starts again after it has ended when it is opened while quitting', async () => {
    await openApp({ loaded: true });
    app.quit();
    pageSaved();
    await settled();
    app.emit('second-instance', {}, ['fairuz']);
    serverStopped();
    await settled();
    expect(log.slice(-3)).toEqual(['release lock', 'relaunch', 'exit 0']);
    expect(windows).toHaveLength(1);
  });

  it('waits for the server that replaces one that crashed, to save to it', async () => {
    await openApp({ loaded: true });
    server.bootstrap = null;
    server.replacing = true;
    app.quit();
    await settled();
    expect(log).toEqual(['send fairuz:before-close']);
    onServerState({ phase: 'ready', server: 2 });
    expect(lastWindow().destroyed).toBe(false);
    pageSaved();
    await settled();
    expect(log.slice(-2)).toEqual(['window closed', 'stop server']);
  });

  it('closes at once when no server will take the last edits', async () => {
    await openApp({ loaded: true });
    server.bootstrap = null;
    server.replacing = true;
    lastWindow().close();
    expect(lastWindow().destroyed).toBe(false);
    server.replacing = false;
    onServerState(FAILED);
    expect(lastWindow().destroyed).toBe(true);

    vi.resetModules();
    await openApp({ loaded: true });
    onServerState(FAILED);
    expect(lastWindow().destroyed).toBe(false);
    lastWindow().close();
    expect(lastWindow().destroyed).toBe(true);
  });

  describe('quitting during an update', () => {
    beforeEach(async () => {
      server.bootstrap = null;
      server.updating = true;
      await openApp({ loaded: true });
      app.quit();
      await settled();
      expect(log).toEqual(['window closed', 'stop server']);
      log = [];
    });

    it('shows a window when it is opened again, and starts once the update is done', async () => {
      app.emit('second-instance', {}, ['fairuz']);
      app.emit('second-instance', {}, ['fairuz']);
      expect(log).toEqual(['open window']);
      serverStopped();
      await settled();
      expect(log.slice(1)).toEqual(['install on quit', 'release lock', 'relaunch', 'exit 0']);
    });

    it('gives that window its own size, and does not remember it', async () => {
      app.emit('second-instance', {}, ['fairuz']);
      const { options } = lastWindow();
      expect(options).toMatchObject({ width: 480, height: 320, resizable: false });
      expect(options.x).toBeUndefined();
      expect(options.minWidth).toBeUndefined();
      lastWindow().emit('move');
      lastWindow().close();
      expect(existsSync(join(userData, 'browser', 'window.json'))).toBe(false);
    });

    it('does not start again when that window was closed, by its button or by quitting', async () => {
      app.emit('second-instance', {}, ['fairuz']);
      lastWindow().close();
      app.emit('second-instance', {}, ['fairuz']);
      app.quit();
      expect(log).toEqual(['open window', 'window closed', 'open window', 'window closed']);
      serverStopped();
      await settled();
      expect(log.slice(4)).toEqual(['install on quit', 'release lock', 'exit 0']);
    });

    it('goes on without that window when its page cannot load', async () => {
      app.emit('second-instance', {}, ['fairuz']);
      lastWindow().failLoad(Object.assign(new Error('ERR_FAILED'), { code: 'ERR_FAILED' }));
      await settled();
      expect(log).toEqual(['open window']);
    });
  });

  it('shows the update window as soon as an update starts while it is quitting', async () => {
    server.bootstrap = null;
    await openApp({ loaded: true });
    app.quit();
    await settled();
    app.emit('second-instance', {}, ['fairuz']);
    expect(windows).toHaveLength(1);
    server.updating = true;
    onServerState({ phase: 'migrating' });
    expect(windows).toHaveLength(2);
  });

  describe('restarting into an update', () => {
    const marker = () => join(userData, 'installing-update');

    it('installs once everything has stopped, and has asked to be started again by then', async () => {
      await openApp({ loaded: true });
      void restart('0.2.0', () => {
        log.push('install');
        expect(readFileSync(marker(), 'utf8')).toBe('0.2.0');
      });
      await settled();
      expect(log).toEqual(['send fairuz:before-close']);
      pageSaved();
      await settled();
      // Opened again meanwhile: it comes back anyway, and only once.
      app.emit('second-instance', {}, ['fairuz']);
      serverStopped();
      await settled();
      expect(log.slice(1)).toEqual([
        'window closed',
        'stop server',
        'install on quit',
        // The lock is held until the end, so nothing starts from half-replaced files.
        ...(process.platform === 'win32' ? ['release lock'] : []),
        ...(process.platform === 'linux' ? ['relaunch'] : []),
        'install',
        'exit 0',
      ]);
    });

    it('leaves starting again to the system on a Mac, which is still replacing the app', async () => {
      const { platform } = process;
      await openApp({ loaded: false });
      Object.defineProperty(process, 'platform', { value: 'darwin' });
      try {
        void restart('0.2.0', () => void log.push('install'));
        await settled();
        serverStopped();
        await settled();
      } finally {
        Object.defineProperty(process, 'platform', { value: platform });
      }
      expect(log.slice(-2)).toEqual(['install', 'exit 0']);
      expect(log).not.toContain('relaunch');
      expect(log).not.toContain('release lock');
    });

    it('comes back when installing fails, and knows about it', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await openApp({ loaded: false });
      void restart('0.2.0', () => Promise.reject(new Error('no')));
      await settled();
      serverStopped();
      await settled();
      expect(log.slice(-2)).toEqual(['relaunch', 'exit 0']);
      error.mockRestore();

      vi.resetModules();
      app = new FakeApp();
      await openApp({ loaded: false });
      expect(notInstalled).toBe('0.2.0');
      expect(existsSync(marker())).toBe(false);
    });

    it('installs even when it cannot leave a note about it', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await openApp({ loaded: false });
      rmSync(userData, { recursive: true });
      void restart('0.2.0', () => void log.push('install'));
      await settled();
      serverStopped();
      await settled();
      expect(log.slice(-2)).toEqual(['install', 'exit 0']);
      error.mockRestore();
    });

    it('starts again when it was opened from the file that was just replaced', async () => {
      vi.stubEnv('APPDIR', dirname(process.execPath));
      vi.stubEnv('APPIMAGE', '/apps/Fairuz.AppImage');
      replaced = true;
      await import('./main.ts');
      await settled();
      expect(log).toEqual(['relaunch', 'exit 0']);
    });

    it('says nothing when the update is there, or when the note about it is damaged', async () => {
      for (const text of ['0.1.0', '<script>']) {
        writeFileSync(marker(), text);
        vi.resetModules();
        await openApp({ loaded: false });
        expect(notInstalled).toBeNull();
        expect(existsSync(marker())).toBe(false);
      }
    });

    it('does not install when quitting got there first', async () => {
      await openApp({ loaded: false });
      app.quit();
      void restart('0.2.0', () => void log.push('install'));
      await settled();
      serverStopped();
      await settled();
      expect(log).not.toContain('install');
      expect(log).not.toContain('relaunch');
    });
  });

  describe('files to open', () => {
    /** Those that the page is told of when it asks. */
    const waiting = async () => {
      const event = { senderFrame: lastWindow().webContents.mainFrame };
      const files = (await ipc.get('fairuz:opened-files')!(event)) as { name: string }[];
      return files.map(({ name }) => name);
    };
    const openedFrom = (path: string) =>
      app.emit('second-instance', {}, ['fairuz'], '/', { files: [path] });

    it('has those it was started with, and is told of more while it runs', async () => {
      process.argv = ['fairuz', '--no-sandbox', '/books/one.pdf'];
      await openApp({ loaded: true });
      expect(await waiting()).toEqual(['one.pdf']);
      openedFrom('/books/two.pdf');
      expect(log).toEqual(['send fairuz:more-opened-files', 'show window']);
      app.emit('open-file', { preventDefault: () => undefined }, '/books/three.pdf');
      expect(await waiting()).toEqual(['one.pdf', 'two.pdf', 'three.pdf']);
    });

    it('hands them to the Fairuz that runs already, and keeps none itself', async () => {
      process.argv = ['fairuz', '--no-plugins', 'file:///books/one%20%23.pdf'];
      app.hasLock = false;
      app.isPackaged = true;
      Object.assign(process, { resourcesPath: '/resources' });
      await import('./main.ts');
      await settled();
      expect(app.told).toEqual({ files: ['/books/one #.pdf'] });
      expect(process.listeners('exit')).toHaveLength(1);
      expect(existsSync(join(userData, 'files-to-open'))).toBe(false);
    });

    it('takes one that comes before it is ready', async () => {
      const ready = Promise.withResolvers<undefined>();
      app.isReady = () => false;
      app.whenReady = () => ready.promise;
      await import('./main.ts');
      app.emit('open-file', { preventDefault: () => undefined }, '/books/early.pdf');
      openedFrom('/books/also.pdf');
      expect(windows).toHaveLength(0);
      ready.resolve(undefined);
      await settled();
      expect(await waiting()).toEqual(['early.pdf', 'also.pdf']);
    });

    it('opens one that comes while the window closes in the next window, and not in this one', async () => {
      await openApp({ loaded: true });
      openedFrom('/books/asked-about.pdf');
      log = [];
      lastWindow().close();
      openedFrom('/books/late.pdf');
      expect(log).toEqual(['send fairuz:before-close']);
      pageSaved();
      await settled();
      expect(windows).toHaveLength(2);
      // Closing the window was the answer about the other one.
      expect(await waiting()).toEqual(['late.pdf']);
    });

    it('starts again with one that comes while it quits', async () => {
      process.argv = ['fairuz', '/books/first.pdf'];
      await openApp({ loaded: true });
      app.quit();
      await settled();
      pageSaved();
      await settled();
      openedFrom('/books/late.pdf');
      serverStopped();
      await settled();
      expect(log.slice(-2)).toEqual(['relaunch', 'exit 0']);
      process.emit('exit', 0);
      process.removeAllListeners('exit');

      vi.resetModules();
      process.argv = ['fairuz'];
      app = new FakeApp();
      await openApp({ loaded: true });
      expect(await waiting()).toEqual(['late.pdf']);
      expect(existsSync(join(userData, 'files-to-open'))).toBe(false);
    });

    it('does not start again for one when the window of an update was closed', async () => {
      server.bootstrap = null;
      await openApp({ loaded: true });
      app.quit();
      await settled();
      server.updating = true;
      openedFrom('/books/late.pdf');
      lastWindow().close();
      process.emit('exit', 0);
      expect(existsSync(join(userData, 'files-to-open'))).toBe(false);
    });

    it('comes back from an update with one that never got to the page', async () => {
      process.argv = ['fairuz', '/books/one.pdf'];
      await openApp({ loaded: false });
      void restart('0.2.0', () => undefined);
      await settled();
      serverStopped();
      await settled();
      process.emit('exit', 0);
      expect(readFileSync(join(userData, 'files-to-open'), 'utf8')).toBe('["/books/one.pdf"]');
    });

    it('loses none when it was opened from an AppImage that was just replaced', async () => {
      const kept = join(userData, 'files-to-open');
      // One came while the last run was quitting into the update.
      writeFileSync(kept, '["/books/first.pdf"]');
      vi.stubEnv('APPDIR', dirname(process.execPath));
      vi.stubEnv('APPIMAGE', '/apps/Fairuz.AppImage');
      replaced = true;
      process.argv = ['fairuz', '/books/second.pdf'];
      await import('./main.ts');
      await settled();
      expect(log).toEqual(['relaunch', 'exit 0']);
      // Without `exit`: Electron ends at once before its main loop runs, and Node says nothing.
      expect(JSON.parse(readFileSync(kept, 'utf8'))).toEqual([
        '/books/first.pdf',
        '/books/second.pdf',
      ]);
      process.removeAllListeners('exit');

      vi.resetModules();
      vi.stubEnv('APPDIR', undefined);
      vi.stubEnv('APPIMAGE', undefined);
      replaced = false;
      process.argv = ['fairuz'];
      app = new FakeApp();
      await openApp({ loaded: true });
      expect(await waiting()).toEqual(['first.pdf', 'second.pdf']);
      expect(existsSync(kept)).toBe(false);
    });

    it('does not give a page that stopped the same file again', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await openApp({ loaded: true });
      openedFrom('/books/huge.pdf');
      lastWindow().webContents.emit('render-process-gone', {}, { reason: 'oom', exitCode: 1 });
      expect(await waiting()).toEqual([]);
    });
  });

  it('looks for an update when the server cannot start', async () => {
    await openApp({ loaded: true });
    onServerState(FAILED);
    expect(log).toContain('check for updates');
  });

  it('brings the open window forward when it is opened again', async () => {
    await openApp({ loaded: true });
    app.emit('second-instance', {}, ['fairuz']);
    app.emit('activate');
    expect(log).toEqual(['show window', 'show window']);
  });

  it('starts nothing when the installed app already runs; a checkout may run twice', async () => {
    app.hasLock = false;
    app.isPackaged = true;
    // Only Electron sets it.
    Object.assign(process, { resourcesPath: '/resources' });
    await import('./main.ts');
    await settled();
    expect(log).toEqual(['exit 0']);

    vi.resetModules();
    log = [];
    app = new FakeApp();
    app.hasLock = false;
    await import('./main.ts');
    await settled();
    expect(log).toEqual(['start server', 'open window']);
  });
});
