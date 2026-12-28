import { existsSync, rmSync } from 'node:fs';
import { constants } from 'node:os';
import { basename, join } from 'node:path';
import {
  ReleaseVersionSchema,
  type UpdateError,
  type UpdateState,
  UpdateStateSchema,
} from '@fairuz/contracts';
import type {
  AppUpdater,
  BaseUpdater,
  CancellationToken,
  ProgressInfo,
  UpdateInfo,
} from 'electron-updater';
import {
  canInstall,
  type MacInstaller,
  type Packaging,
  prepareAppImage,
  prepareDeb,
  prepareMac,
  removeStagedAppImage,
  UpdateInstallError,
} from './install-update.ts';

const RELEASES_URL = 'https://github.com/zruq/fairuz/releases';

/** Long after the app has started, which this must never slow down. */
const FIRST_CHECK_MS = 60_000;
const CHECK_EVERY_MS = 4 * 60 * 60_000;
/** electron-updater's own timeouts do nothing in Electron, so a silent server would hang it. */
const SILENCE_TIMEOUT_MS = 60_000;
/** The Windows installer waits longer than this before it ends what still runs. */
const INSTALLER_START_MS = 500;

/** What is used of electron-updater. */
export type Updater = Pick<AppUpdater, 'checkForUpdates' | 'downloadUpdate'> & {
  /** Used on Windows only; macOS has none. */
  install?: BaseUpdater['install'];
  on(event: 'download-progress', listener: (progress: ProgressInfo) => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
};

export interface LoadedUpdater {
  updater: Updater;
  /** On a Mac only. */
  macInstaller?: MacInstaller;
  newToken: () => CancellationToken;
  /**
   * It is not used again. Ends its connection, which over HTTP/2 (GitHub) the next one would share.
   */
  abandon: () => void;
}

/** Puts the update in place once Fairuz has stopped. */
export type FinishInstall = () => void | Promise<void>;

export interface UpdatesOptions {
  currentVersion: string;
  /** Null turns updating off. */
  packaging: Packaging | null;
  /** `retry` counts the updaters that were left behind before this one. */
  createUpdater: (retry: number) => Promise<LoadedUpdater>;
  onState: (state: UpdateState) => void;
  /**
   * Stops Fairuz, runs `finish`, which puts the update in place, and starts Fairuz again whether
   * that worked or not. This process ends with it.
   */
  restart: (version: string, finish: FinishInstall) => Promise<void>;
  firstCheckMs?: number;
  checkEveryMs?: number;
  silenceTimeoutMs?: number;
}

/** `version` was checked, so this is always a page of this repository. */
export function releasePageUrl(version: string): string {
  return `${RELEASES_URL}/tag/v${ReleaseVersionSchema.parse(version)}`;
}

/** Only the library's `code`s and Chromium's `net::` errors count; its sentences go to the log. */
export function updateErrorCode(err: unknown, otherwise: UpdateError): UpdateError {
  if (err instanceof UpdateInstallError) return err.code;
  if (!(err instanceof Error)) return otherwise;
  const code = 'code' in err ? err.code : undefined;
  // Node has no name for a used-up quota, only the system's own number, and calls it `UNKNOWN`.
  const errno = 'errno' in err ? err.errno : undefined;
  if (code === 'ENOSPC' || errno === -constants.errno.EDQUOT) return 'disk_full';
  if (code === 'ERR_CHECKSUM_MISMATCH') return 'download_damaged';
  if (otherwise === 'check_failed' && (err instanceof SilenceError || isNetworkError(err))) {
    return 'offline';
  }
  return otherwise;
}

function isNetworkError(err: Error): boolean {
  return err.message.includes('net::ERR_');
}

class SilenceError extends Error {}

/**
 * Finds, downloads and installs new versions. Checks by itself; downloads and installs only when
 * the learner asks. electron-updater looks for the release and downloads and verifies the file.
 */
export class Updates {
  #options: UpdatesOptions;
  #state: UpdateState;
  #updater: Promise<LoadedUpdater & { onProgress: (percent: number) => void }> | null = null;
  #retries = 0;
  #checking: Promise<void> | null = null;
  #download: { file: string; sha512: string } | null = null;
  /** Until the learner puts the restart off, or it turns out that installing does not work. */
  #installsOnQuit = true;

  constructor(options: UpdatesOptions) {
    this.#options = options;
    this.#state = { phase: options.packaging ? 'idle' : 'off' };
  }

  get state(): UpdateState {
    return this.#state;
  }

  /**
   * Starts checking, now and then. `notInstalled` is the version the last restart was meant to
   * install and did not.
   */
  start(notInstalled: string | null): void {
    const { packaging } = this.#options;
    if (!packaging) return;
    if (notInstalled) {
      this.#setState({
        phase: 'available',
        version: notInstalled,
        canInstall: canInstall(packaging),
        error: 'install_failed',
      });
    }
    if (packaging.kind === 'appimage') removeStagedAppImage(packaging.path);
    setTimeout(() => {
      void this.checkQuietly();
      setInterval(
        () => void this.checkQuietly(),
        this.#options.checkEveryMs ?? CHECK_EVERY_MS,
      ).unref();
    }, this.#options.firstCheckMs ?? FIRST_CHECK_MS).unref();
  }

  /** Changes what is shown only when it finds something out. */
  async checkQuietly(): Promise<void> {
    if (!['idle', 'up_to_date', 'available'].includes(this.#state.phase)) return;
    await this.#check();
  }

  /** The learner asks, and gets an answer either way. */
  async check(): Promise<void> {
    if (this.#state.phase !== 'idle' && this.#state.phase !== 'up_to_date') return;
    this.#setState({ phase: 'checking' });
    await this.#check();
  }

  async download(): Promise<void> {
    if (this.#state.phase !== 'available' || !this.#state.canInstall) return;
    const before = this.#state;
    this.#setState({ phase: 'downloading', version: before.version, percent: 0 });
    try {
      // What was found hours ago may have been withdrawn or replaced.
      const found = await this.#findUpdate();
      if (!found) {
        this.#setState({ phase: 'up_to_date' });
        return;
      }
      const { version } = found;
      this.#setState({ phase: 'downloading', version, percent: 0 });
      this.#download = await this.#fetch(found);
      this.#setState({ phase: 'ready', version });
    } catch (err) {
      logFailure('downloading an update', err);
      this.#setState({
        phase: 'available',
        version: before.version,
        canInstall: true,
        error: updateErrorCode(err, 'download_failed'),
      });
    }
  }

  async install(): Promise<void> {
    if (this.#state.phase !== 'ready') return;
    const { version } = this.#state;
    this.#setState({ phase: 'installing', version });
    let finish: FinishInstall | null;
    try {
      finish = await this.#prepare();
    } catch (err) {
      logFailure('installing an update', err);
      this.#installsOnQuit = false;
      const error = updateErrorCode(err, 'install_failed');
      // Or downloading again would return the same file: the library checks it only once.
      if (error === 'download_damaged') this.#removeDownload();
      this.#setState(
        error === 'download_damaged'
          ? { phase: 'available', version, canInstall: true, error }
          : { phase: 'ready', version, error },
      );
      return;
    }
    if (!finish) {
      this.#setState({ phase: 'ready', version });
      return;
    }
    await this.#options.restart(version, finish);
  }

  /** The learner was asked about the restart and went back. */
  postpone(): void {
    this.#installsOnQuit = false;
  }

  /**
   * On an ordinary quit, once Fairuz has stopped. Only an AppImage: swapping one file is instant
   * and all or nothing. The Windows installer is neither, and is ended halfway when the computer is
   * shutting down; a `.deb` needs the password; and a Mac would first have to unpack the update.
   */
  async installOnQuit(): Promise<void> {
    if (this.#state.phase !== 'ready' || !this.#installsOnQuit) return;
    if (this.#options.packaging?.kind !== 'appimage') return;
    try {
      const finish = await this.#prepare();
      await finish?.();
    } catch (err) {
      logFailure('installing an update', err);
    }
  }

  #setState(state: UpdateState): void {
    this.#state = UpdateStateSchema.parse(state);
    this.#options.onState(this.#state);
  }

  #check(): Promise<void> {
    this.#checking ??= this.#runCheck().finally(() => {
      this.#checking = null;
    });
    return this.#checking;
  }

  async #runCheck(): Promise<void> {
    const { packaging } = this.#options;
    if (!packaging) return;
    let found: UpdateInfo | null;
    try {
      found = await this.#findUpdate();
    } catch (err) {
      logFailure('checking for updates', err);
      // Only then is the learner waiting for an answer.
      if (this.#state.phase === 'checking') {
        this.#setState({ phase: 'idle', error: updateErrorCode(err, 'check_failed') });
      }
      return;
    }
    // A download that was started meanwhile knows more.
    const before = this.#state;
    if (!['idle', 'checking', 'up_to_date', 'available'].includes(before.phase)) return;
    if (!found) {
      this.#setState({ phase: 'up_to_date' });
      return;
    }
    const { version } = found;
    const error =
      before.phase === 'available' && before.version === version ? before.error : undefined;
    this.#setState({
      phase: 'available',
      version,
      canInstall: canInstall(packaging),
      ...(error ? { error } : {}),
    });
  }

  #load() {
    this.#updater ??= this.#options.createUpdater(this.#retries).then((created) => {
      const loaded = { ...created, onProgress: (_percent: number): void => undefined };
      created.updater.on('download-progress', ({ percent }) => loaded.onProgress(percent));
      return loaded;
    });
    return this.#updater;
  }

  /**
   * Gives up when nothing was heard for a while. The library may never finish then, not even when
   * its download is cancelled, so it is left behind and the next try starts with a new one.
   */
  async #unlessSilent<T>(run: (heard: () => void) => Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    let giveUp: () => void = () => undefined;
    const silence = new Promise<never>((_resolve, reject) => {
      giveUp = () => reject(new SilenceError('No answer'));
    });
    const heard = () => {
      clearTimeout(timer);
      timer = setTimeout(giveUp, this.#options.silenceTimeoutMs ?? SILENCE_TIMEOUT_MS);
    };
    heard();
    try {
      return await Promise.race([run(heard), silence]);
    } catch (err) {
      if (err instanceof SilenceError) {
        const left = this.#updater;
        this.#updater = null;
        this.#retries++;
        left?.then(({ abandon }) => abandon()).catch(() => undefined);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The newest release, when it is newer than this version. */
  async #findUpdate(): Promise<UpdateInfo | null> {
    const loading = this.#load();
    const result = await this.#unlessSilent(async () => (await loading).updater.checkForUpdates());
    if (!result?.isUpdateAvailable) return null;
    const version = ReleaseVersionSchema.parse(result.updateInfo.version);
    // GitHub leaves out what is marked as a prerelease. This is for one that was not marked.
    if (version.includes('-') && !this.#options.currentVersion.includes('-')) return null;
    return result.updateInfo;
  }

  async #fetch({ version, files }: UpdateInfo): Promise<{ file: string; sha512: string }> {
    const loaded = await this.#load();
    const token = loaded.newToken();
    let shown = 0;
    try {
      const [file = ''] = await this.#unlessSilent((heard) => {
        loaded.onProgress = (percent) => {
          heard();
          const next = Math.min(100, Math.max(0, Math.floor(percent)));
          if (next === shown || !Number.isFinite(next)) return;
          shown = next;
          this.#setState({ phase: 'downloading', version, percent: next });
        };
        return loaded.updater.downloadUpdate(token);
      });
      const sha512 = files.find(({ url }) => basename(url) === basename(file))?.sha512;
      if (!sha512) throw new UpdateInstallError('download_damaged', `No checksum for ${file}`);
      return { file, sha512 };
    } catch (err) {
      token.cancel();
      throw err;
    } finally {
      // One that was left behind may still wake up.
      loaded.onProgress = () => undefined;
    }
  }

  #removeDownload(): void {
    try {
      if (this.#download) rmSync(this.#download.file, { force: true });
    } catch (err) {
      logFailure('removing a damaged update', err);
    }
  }

  /** Null when the learner decided against it. */
  async #prepare(): Promise<FinishInstall | null> {
    const { packaging } = this.#options;
    const download = this.#download;
    if (!packaging || !download) throw new Error('No update was downloaded');
    if (!existsSync(download.file)) {
      throw new UpdateInstallError('download_damaged', `${download.file} is gone`);
    }
    if (packaging.kind === 'appimage') {
      return prepareAppImage(download.file, download.sha512, packaging.path);
    }
    if (packaging.kind === 'deb') return prepareDeb(download.file, download.sha512);
    const { updater, macInstaller } = await this.#load();
    if (packaging.kind === 'nsis') return () => startInstaller(updater);
    if (!macInstaller) throw new Error('Nothing here installs updates on a Mac');
    return prepareMac(macInstaller);
  }
}

/** Windows: the installer replaces the app and starts it again. Rejects when it cannot start. */
async function startInstaller(updater: Updater): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    updater.on('error', reject);
    if (!updater.install?.(false, true)) reject(new Error('The installer did not start'));
    setTimeout(resolve, INSTALLER_START_MS);
  });
}

function logFailure(what: string, err: unknown): void {
  // With its kind, by which the log tells the words of an error from ours.
  const text = err instanceof Error ? `${err.name}: ${err.message.split('\n')[0]}` : String(err);
  console.error(`[fairuz] ${what} failed: ${text}`);
}

/** electron-updater, loaded only when it is first needed. `retry` counts those left behind. */
export async function createElectronUpdater(
  packaging: Packaging,
  retry: number,
): Promise<LoadedUpdater> {
  const library = await import('electron-updater');
  const updater: AppUpdater & Updater = {
    appimage: () => new library.AppImageUpdater(),
    deb: () => new library.DebUpdater(),
    nsis: () => new library.NsisUpdater(),
    mac: () => new library.MacUpdater(),
  }[packaging.kind]();
  updater.logger = null;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowDowngrade = false;
  updater.disableWebInstaller = true;
  // It would send GitHub a random number that stays the same for each learner.
  updater.requestHeaders = { 'x-user-staging-id': 'none' };
  useOwnFolder(updater, retry);
  return {
    updater,
    ...(packaging.kind === 'mac' ? { macInstaller: (await import('electron')).autoUpdater } : {}),
    newToken: () => new library.CancellationToken(),
    abandon: () => void updater.netSession.closeAllConnections(),
  };
}

/**
 * An updater that was left behind empties its download folder when it fails at last, which must not
 * be the folder of the next one. Removes what earlier runs left in such folders.
 */
function useOwnFolder(updater: AppUpdater, retry: number): void {
  const { app } = updater as unknown as { app: { baseCachePath: string } };
  const retries = join(app.baseCachePath, 'fairuz-updater', 'retry');
  if (retry > 0) {
    Object.defineProperty(app, 'baseCachePath', { value: join(retries, String(retry)) });
    return;
  }
  try {
    rmSync(retries, { recursive: true, force: true });
  } catch (err) {
    logFailure('cleaning up old downloads', err);
  }
}
