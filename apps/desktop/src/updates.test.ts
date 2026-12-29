import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UpdateState } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  createElectronUpdater,
  releasePageUrl,
  type Updater,
  Updates,
  type UpdatesOptions,
} from './updates.ts';

/** The parts of the library that are set up here, with its own defaults. */
const library = vi.hoisted(() => {
  class FakeUpdater {
    static cache = '';
    autoDownload = true;
    autoInstallOnAppQuit = true;
    allowDowngrade = true;
    disableWebInstaller = false;
    requestHeaders: object | null = null;
    app = { baseCachePath: FakeUpdater.cache };
    netSession = { closeAllConnections: vi.fn() };
  }
  return {
    FakeUpdater,
    AppImageUpdater: class AppImage extends FakeUpdater {},
    DebUpdater: class Deb extends FakeUpdater {},
    NsisUpdater: class Nsis extends FakeUpdater {},
    MacUpdater: class Mac extends FakeUpdater {},
    CancellationToken: class {},
  };
});
vi.mock('electron-updater', () => library);
const electron = vi.hoisted(() => ({ autoUpdater: {} }));
vi.mock('electron', () => electron);

/** Fails like Chromium's network stack does. */
const offline = () => new Error('net::ERR_INTERNET_DISCONNECTED');
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('Updates', () => {
  let dir: string;
  let file: string;
  let sha512: string;
  let states: UpdateState[];
  let restarts: { version: string; finish: () => void | Promise<void> }[];
  /** What the next check answers: a version, or an error. */
  let release: string | Error | Promise<never>;
  let downloadUpdate: (progress: (percent: number) => void) => Promise<string[]>;
  let loads: number;
  /** Which updaters were made, and which were left behind. */
  let retries: number[];
  let abandoned: number[];

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    dir = mkdtempSync(join(tmpdir(), 'fairuz-updates-'));
    file = join(dir, 'Fairuz-0.2.0.AppImage');
    writeFileSync(file, 'new version');
    sha512 = createHash('sha512').update('new version').digest('base64');
    states = [];
    restarts = [];
    release = '0.2.0';
    loads = 0;
    retries = [];
    abandoned = [];
    downloadUpdate = async (progress) => {
      progress(12.4);
      progress(12.9);
      progress(100);
      return [file];
    };
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  const createUpdater: UpdatesOptions['createUpdater'] = async (retry) => {
    loads++;
    retries.push(retry);
    let onProgress: (progress: never) => void = () => undefined;
    const updater = {
      on: (event: string, listener: (value: never) => void) => {
        if (event === 'download-progress') onProgress = listener;
      },
      checkForUpdates: async () => {
        if (typeof release !== 'string') throw await release;
        return {
          isUpdateAvailable: release !== '0.1.0',
          updateInfo: {
            version: release,
            files: [{ url: 'Fairuz-0.2.0.AppImage', sha512 }],
          },
        };
      },
      downloadUpdate: () => downloadUpdate((percent) => onProgress({ percent } as never)),
      install: () => true,
    };
    return {
      updater: updater as unknown as Updater,
      // The library looks at its token only when data arrives, so cancelling a download that
      // has gone silent does not end it.
      newToken: () => ({ cancel: () => undefined }) as never,
      abandon: () => void abandoned.push(retry),
    };
  };

  function create(options: Partial<UpdatesOptions> = {}): Updates {
    return new Updates({
      currentVersion: '0.1.0',
      packaging: { kind: 'nsis' },
      createUpdater,
      onState: (state) => states.push(state),
      restart: async (version, finish) => void restarts.push({ version, finish }),
      ...options,
    });
  }

  it('checks a while after the start and then now and then, and never downloads', async () => {
    vi.useFakeTimers();
    release = '0.1.0';
    downloadUpdate = vi.fn(downloadUpdate);
    const updates = create({ firstCheckMs: 1000, checkEveryMs: 5000 });
    updates.start(null);
    await vi.advanceTimersByTimeAsync(999);
    expect(loads).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(states).toEqual([{ phase: 'up_to_date' }]);
    release = '0.2.0';
    await vi.advanceTimersByTimeAsync(5000);
    expect(updates.state).toEqual({ phase: 'available', version: '0.2.0', canInstall: true });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(downloadUpdate).not.toHaveBeenCalled();
    expect(loads).toBe(1);
  });

  it('does nothing when updating is not up to it', async () => {
    vi.useFakeTimers();
    const updates = create({ packaging: null, firstCheckMs: 1 });
    updates.start('0.2.0');
    await vi.advanceTimersByTimeAsync(10_000);
    await updates.check();
    await updates.download();
    await updates.install();
    expect(updates.state).toEqual({ phase: 'off' });
    expect(loads).toBe(0);
  });

  it('keeps quiet about a failure, unless the learner asked', async () => {
    const updates = create();
    release = offline();
    await updates.checkQuietly();
    expect(states).toEqual([]);
    await updates.check();
    expect(states).toEqual([{ phase: 'checking' }, { phase: 'idle', error: 'offline' }]);
    // What GitHub answers while the repository is private.
    release = Object.assign(new Error('404 \n"method: GET url: …'), { code: 'HTTP_ERROR_404' });
    await updates.check();
    expect(updates.state).toEqual({ phase: 'idle', error: 'check_failed' });
  });

  it('answers a learner who asks during a check that already runs', async () => {
    const updates = create();
    let fail: (err: Error) => void = () => undefined;
    release = new Promise<never>((_resolve, reject) => (fail = reject));
    const quiet = updates.checkQuietly();
    const asked = updates.check();
    fail(offline());
    await Promise.all([quiet, asked]);
    expect(updates.state).toEqual({ phase: 'idle', error: 'offline' });
  });

  it('gives up on a server that never answers, and starts afresh', async () => {
    const updates = create({ silenceTimeoutMs: 20 });
    release = new Promise<never>(() => undefined);
    await updates.check();
    expect(updates.state).toEqual({ phase: 'idle', error: 'offline' });
    release = '0.2.0';
    await updates.check();
    expect(updates.state.phase).toBe('available');
    expect(loads).toBe(2);
  });

  it('offers a prerelease only to a prerelease, and only a version it can read', async () => {
    release = '0.2.0-beta.1';
    const stable = create();
    await stable.check();
    expect(stable.state).toEqual({ phase: 'up_to_date' });
    const beta = create({ currentVersion: '0.2.0-alpha.1' });
    await beta.check();
    expect(beta.state).toMatchObject({ phase: 'available', version: '0.2.0-beta.1' });
    release = '0.2.0/../../../evil';
    const odd = create();
    await odd.check();
    expect(odd.state).toEqual({ phase: 'idle', error: 'check_failed' });
  });

  it('downloads when asked, in whole percents', async () => {
    const updates = create();
    await updates.check();
    states = [];
    await updates.download();
    expect(states).toEqual([
      { phase: 'downloading', version: '0.2.0', percent: 0 },
      { phase: 'downloading', version: '0.2.0', percent: 0 },
      { phase: 'downloading', version: '0.2.0', percent: 12 },
      { phase: 'downloading', version: '0.2.0', percent: 100 },
      { phase: 'ready', version: '0.2.0' },
    ]);
    // A check that comes now must not take that back.
    release = offline();
    await updates.checkQuietly();
    expect(updates.state.phase).toBe('ready');
  });

  it.each([
    [offline(), 'download_failed'],
    [Object.assign(new Error('no'), { code: 'ERR_CHECKSUM_MISMATCH' }), 'download_damaged'],
    [Object.assign(new Error('no'), { code: 'ENOSPC' }), 'disk_full'],
    // How Node reports a used-up quota.
    [
      Object.assign(new Error('no'), { code: 'UNKNOWN', errno: -constants.errno.EDQUOT }),
      'disk_full',
    ],
  ])('can try a failed download again: %s', async (error, code) => {
    const updates = create();
    await updates.check();
    const works = downloadUpdate;
    downloadUpdate = () => Promise.reject(error);
    await updates.download();
    const failed = { phase: 'available', version: '0.2.0', canInstall: true, error: code };
    expect(updates.state).toEqual(failed);
    // The next check has no news, so the reason stays on screen.
    await updates.checkQuietly();
    expect(updates.state).toEqual(failed);
    downloadUpdate = works;
    await updates.download();
    expect(updates.state).toEqual({ phase: 'ready', version: '0.2.0' });
  });

  it('gives up on a download that stops halfway', async () => {
    const updates = create({ silenceTimeoutMs: 30 });
    await updates.check();
    downloadUpdate = (progress) => {
      progress(40);
      return new Promise(() => undefined);
    };
    await updates.download();
    expect(updates.state).toMatchObject({ phase: 'available', error: 'download_failed' });
    expect(abandoned).toEqual([0]);
  });

  it('starts afresh after that, whatever the updater it left behind still says', async () => {
    vi.useFakeTimers();
    const updates = create({ silenceTimeoutMs: 30 });
    await updates.check();
    const works = downloadUpdate;
    let old: { progress: (percent: number) => void; fail: (err: Error) => void } | undefined;
    downloadUpdate = (progress) =>
      new Promise((_resolve, reject) => (old = { progress, fail: reject }));
    const first = updates.download();
    await vi.advanceTimersByTimeAsync(30);
    await first;
    const failed = updates.state;
    old?.progress(50);
    expect(updates.state).toEqual(failed);

    let finish: () => void = () => undefined;
    downloadUpdate = async (progress) => {
      progress(20);
      await new Promise<void>((resolve) => (finish = resolve));
      return works(progress);
    };
    const again = updates.download();
    await vi.advanceTimersByTimeAsync(0);
    expect(retries).toEqual([0, 1]);
    old?.progress(60);
    old?.fail(new Error('too late'));
    await vi.advanceTimersByTimeAsync(0);
    expect(updates.state).toEqual({ phase: 'downloading', version: '0.2.0', percent: 20 });
    finish();
    await again;
    expect(updates.state).toEqual({ phase: 'ready', version: '0.2.0' });
  });

  it('downloads what is newest by then, and nothing that was withdrawn', async () => {
    const updates = create();
    await updates.check();
    release = '0.1.0';
    await updates.download();
    expect(updates.state).toEqual({ phase: 'up_to_date' });
  });

  it('restarts only for an update that was downloaded', async () => {
    const updates = create();
    await updates.check();
    await updates.install();
    expect(restarts).toEqual([]);
    await updates.download();
    await updates.install();
    expect(updates.state).toEqual({ phase: 'installing', version: '0.2.0' });
    expect(restarts).toMatchObject([{ version: '0.2.0' }]);
  });

  it('stays open when the update cannot be prepared', async () => {
    const appImage = join(dir, 'Fairuz.AppImage');
    writeFileSync(appImage, 'old version');
    const updates = create({ packaging: { kind: 'appimage', path: appImage } });
    await updates.check();
    await updates.download();
    rmSync(appImage);
    await updates.install();
    expect(updates.state).toEqual({ phase: 'ready', version: '0.2.0', error: 'install_failed' });
    // The download is gone or was changed: only downloading it again helps.
    writeFileSync(appImage, 'old version');
    writeFileSync(file, 'something else');
    await updates.install();
    expect(updates.state).toMatchObject({ phase: 'available', error: 'download_damaged' });
    // Gone, so that downloading again does not find it.
    expect(existsSync(file)).toBe(false);
    expect(restarts).toEqual([]);
  });

  describe('on an ordinary quit', () => {
    let appImage: string;
    const installed = () => readFileSync(appImage, 'utf8');
    beforeEach(() => {
      appImage = join(dir, 'Fairuz.AppImage');
      writeFileSync(appImage, 'old version');
    });
    async function downloaded(options: Partial<UpdatesOptions> = {}): Promise<Updates> {
      const updates = create({ packaging: { kind: 'appimage', path: appImage }, ...options });
      await updates.check();
      await updates.download();
      return updates;
    }

    it('installs an AppImage that was downloaded', async () => {
      const updates = create({ packaging: { kind: 'appimage', path: appImage } });
      await updates.check();
      await updates.installOnQuit();
      expect(installed()).toBe('old version');
      await updates.download();
      await updates.installOnQuit();
      expect(installed()).toBe('new version');
      expect(restarts).toEqual([]);
    });

    it('does not install after the learner went back', async () => {
      const updates = await downloaded();
      updates.postpone();
      await updates.installOnQuit();
      expect(installed()).toBe('old version');
    });

    it('does not install when that has failed before', async () => {
      const updates = await downloaded();
      rmSync(appImage);
      await updates.install();
      expect(updates.state).toMatchObject({ phase: 'ready', error: 'install_failed' });
      writeFileSync(appImage, 'old version');
      await updates.installOnQuit();
      expect(installed()).toBe('old version');
    });

    it('touches nothing else: not the password, not the Windows installer', async () => {
      for (const kind of ['deb', 'nsis'] as const) {
        const updates = await downloaded({ packaging: { kind } });
        // Would be the first thing to notice for both.
        rmSync(file);
        vi.mocked(console.error).mockClear();
        await updates.installOnQuit();
        expect(console.error).not.toHaveBeenCalled();
        writeFileSync(file, 'new version');
      }
    });
  });

  it('restarts on a Mac only once the system has accepted the update', async () => {
    const answers = ['error', 'update-downloaded'];
    const macInstaller = Object.assign(new EventEmitter(), {
      checkForUpdates: () => {
        const answer = answers.shift()!;
        setTimeout(() => macInstaller.emit(answer, new Error('signed by somebody else')));
      },
      quitAndInstall: vi.fn(),
    });
    const path = join(dir, 'Fairuz.app');
    mkdirSync(path);
    const updates = create({
      packaging: { kind: 'mac', path, isNotarized: true },
      createUpdater: async (retry) => ({
        ...(await createUpdater(retry)),
        macInstaller: macInstaller as never,
      }),
    });
    await updates.check();
    await updates.download();
    await updates.install();
    expect(updates.state).toEqual({ phase: 'ready', version: '0.2.0', error: 'install_failed' });
    expect(restarts).toEqual([]);
    await updates.install();
    expect(updates.state).toEqual({ phase: 'installing', version: '0.2.0' });
    expect(restarts).toMatchObject([{ version: '0.2.0' }]);
    expect(macInstaller.quitAndInstall).not.toHaveBeenCalled();
    void restarts[0]?.finish();
    expect(macInstaller.quitAndInstall).toHaveBeenCalledOnce();
  });

  it('only announces updates to a Mac app that is not notarized, and in a folder it cannot write to', async () => {
    const packagings: UpdatesOptions['packaging'][] = [
      { kind: 'mac', path: join(dir, 'Fairuz.app'), isNotarized: false },
      { kind: 'appimage', path: join(dir, 'missing', 'Fairuz.AppImage') },
    ];
    for (const packaging of packagings) {
      const updates = create({ packaging });
      await updates.check();
      await updates.download();
      expect(updates.state).toEqual({ phase: 'available', version: '0.2.0', canInstall: false });
    }
  });

  it('says so when the last restart did not install the update', async () => {
    const updates = create();
    updates.start('0.2.0');
    const state = { phase: 'available', version: '0.2.0', canInstall: true };
    expect(states).toEqual([{ ...state, error: 'install_failed' }]);
    await updates.download();
    await settled();
    expect(updates.state.phase).toBe('ready');
  });
});

describe('createElectronUpdater', () => {
  let cache: string;
  beforeEach(() => {
    cache = mkdtempSync(join(tmpdir(), 'fairuz-cache-'));
    library.FakeUpdater.cache = cache;
  });
  afterEach(() => rmSync(cache, { recursive: true, force: true }));

  it.each([
    ['appimage', library.AppImageUpdater],
    ['deb', library.DebUpdater],
    ['nsis', library.NsisUpdater],
    ['mac', library.MacUpdater],
  ] as const)('does nothing by itself, and tells nobody who it is: %s', async (kind, type) => {
    const packaging =
      kind === 'appimage'
        ? { kind, path: '/M.AppImage' }
        : kind === 'mac'
          ? { kind, path: '/Applications/Fairuz.app', isNotarized: true }
          : { kind };
    const { updater, macInstaller } = await createElectronUpdater(packaging, 0);
    expect(updater).toBeInstanceOf(type);
    expect(macInstaller).toBe(kind === 'mac' ? electron.autoUpdater : undefined);
    expect(updater).toMatchObject({
      autoDownload: false,
      autoInstallOnAppQuit: false,
      allowDowngrade: false,
      disableWebInstaller: true,
      requestHeaders: { 'x-user-staging-id': 'none' },
    });
  });

  it('keeps the downloads of one that was left behind away from the next', async () => {
    const folder = async (retry: number) => {
      const { updater } = await createElectronUpdater({ kind: 'deb' }, retry);
      return (updater as unknown as { app: { baseCachePath: string } }).app.baseCachePath;
    };
    expect(await folder(0)).toBe(cache);
    const [first, second] = [await folder(1), await folder(2)];
    expect(new Set([cache, first, second]).size).toBe(3);
    // The next run removes them, and nothing else.
    mkdirSync(join(first, 'pending'), { recursive: true });
    mkdirSync(join(cache, 'fairuz-updater/pending'));
    await folder(0);
    expect(readdirSync(join(cache, 'fairuz-updater'))).toEqual(['pending']);
  });

  it('ends the connections of one that is left behind', async () => {
    const { updater, abandon } = await createElectronUpdater({ kind: 'deb' }, 0);
    abandon();
    const { netSession } = updater as unknown as InstanceType<typeof library.FakeUpdater>;
    expect(netSession.closeAllConnections).toHaveBeenCalledOnce();
  });
});

describe('releasePageUrl', () => {
  it('is a page of this repository, whatever the version says', () => {
    expect(releasePageUrl('0.2.0')).toBe('https://github.com/zruq/fairuz/releases/tag/v0.2.0');
    for (const version of ['../../../evil/repo', '0.2.0?x', '0.2.0#', '', 'v0.2.0', '0.2.0-a/b']) {
      expect(() => releasePageUrl(version), version).toThrow();
    }
  });
});
