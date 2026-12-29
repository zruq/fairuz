/**
 * Puts a downloaded update in place, on the systems where electron-updater's own installers do not
 * fit. For an AppImage it deletes the old file before the new one is there, and starts the new one
 * without the arguments of this run. For a `.deb` it asks for the password after the app is gone,
 * and a second time when the first is refused. On a Mac it closes the app before it knows whether
 * the update can be installed.
 *
 * All work in two steps: `prepare…` does everything that can fail or be refused while Fairuz is
 * still open, and the function it returns does the rest once Fairuz has stopped.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  createReadStream,
  existsSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { copyFile, open } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import type { UpdateError } from '@fairuz/contracts';
import type { AutoUpdater } from 'electron';
import { ownAppImage } from './bootstrap.ts';

export type Packaging =
  | { kind: 'appimage'; path: string }
  | { kind: 'deb' }
  | { kind: 'nsis' }
  /** `path` is the `.app`. Not notarized is what anybody can build; releases are. */
  | { kind: 'mac'; path: string; isNotarized: boolean };

/** With these, a secure connection to GitHub proves nothing. */
const INSECURE_SWITCHES = ['ignore-certificate-errors', 'ignore-certificate-errors-spki-list'];

/** How this copy of Fairuz was installed; null when updating it is not up to Fairuz. */
export function detectPackaging(options: {
  packaged: boolean;
  /** The Microsoft Store brings the new versions itself. */
  isFromStore: boolean;
  hasSwitch: (name: string) => boolean;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  execPath: string;
  resourcesDir: string;
}): Packaging | null {
  if (!options.packaged || options.isFromStore) return null;
  if (INSECURE_SWITCHES.some(options.hasSwitch)) return null;
  if (options.platform === 'win32') return { kind: 'nsis' };
  if (options.platform === 'darwin') {
    const contents = dirname(options.resourcesDir);
    // Where Apple's `stapler` puts the proof. `installers.yml` checks that it is there.
    const isNotarized = existsSync(join(contents, 'CodeResources'));
    return { kind: 'mac', path: dirname(contents), isNotarized };
  }
  const appImage = ownAppImage(options.env, options.execPath);
  if (appImage) return { kind: 'appimage', path: appImage };
  try {
    // Written by electron-builder.
    const type = readFileSync(join(options.resourcesDir, 'package-type'), 'utf8').trim();
    return type === 'deb' ? { kind: 'deb' } : null;
  } catch {
    return null;
  }
}

/** Whether Fairuz can replace itself, as far as that is known before trying. */
export function canInstall(packaging: Packaging): boolean {
  if (packaging.kind !== 'appimage' && packaging.kind !== 'mac') return true;
  // Without a real signature, a Mac cannot tell that the new version is from the same people.
  if (packaging.kind === 'mac' && !packaging.isNotarized) return false;
  try {
    accessSync(dirname(realpathSync(packaging.path)), constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export class UpdateInstallError extends Error {
  readonly code: UpdateError;

  constructor(code: UpdateError, message: string) {
    super(message);
    this.code = code;
  }
}

async function checkSha512(file: string, sha512: string): Promise<void> {
  const hash = createHash('sha512');
  await pipeline(createReadStream(file), hash);
  if (hash.digest('base64') !== sha512) {
    throw new UpdateInstallError('download_damaged', `${file} does not match its checksum`);
  }
}

/** Beside the AppImage, because only a rename within one file system is all or nothing. */
function stagedPath(appImage: string): string {
  return join(dirname(appImage), `.${basename(appImage)}.update`);
}

/**
 * Whether the AppImage was replaced after this process began, which then still runs the old one.
 * The process that mounts an AppImage becomes the app, so it began before the file was opened.
 */
export function runsReplacedFile(appImage: string): boolean {
  try {
    // Both count from the start of the computer: field 22 in hundredths of a second. The name in
    // field 2 may contain spaces.
    const stat = readFileSync('/proc/self/stat', 'utf8');
    const began = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]) / 100;
    const uptime = Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
    const now = Date.now();
    // In whole milliseconds, as `Date.now` counts: with a fraction, just now would be the future.
    const replaced = Math.floor(statSync(appImage).ctimeMs);
    // Not in the future, or a clock that was set back would have it start again for ever.
    return replaced > now - (uptime - began) * 1000 && replaced <= now;
  } catch {
    return false;
  }
}

/**
 * Copies the new version beside the old one and checks it there. The returned function swaps them,
 * under the old file's name: shortcuts and menu entries point at it.
 */
export async function prepareAppImage(
  download: string,
  sha512: string,
  appImage: string,
): Promise<() => void> {
  // It may be started through a link, which must stay one.
  const target = realpathSync(appImage);
  const staged = stagedPath(target);
  try {
    // A clone where the file system can make one.
    await copyFile(download, staged, constants.COPYFILE_FICLONE);
    await checkSha512(staged, sha512);
    chmodSync(staged, statSync(target).mode);
    // On disk before the old version is gone, in case the power goes.
    const handle = await open(staged, 'r+');
    await handle.sync().finally(() => handle.close());
  } catch (err) {
    rmSync(staged, { force: true });
    throw err;
  }
  return () => {
    try {
      renameSync(staged, target);
    } catch (err) {
      rmSync(staged, { force: true });
      throw err;
    }
  };
}

/** Removes what an update that was cut short left beside the AppImage. */
export function removeStagedAppImage(appImage: string): void {
  try {
    rmSync(stagedPath(realpathSync(appImage)), { force: true });
  } catch {
    // Its folder cannot be written to, so nothing was left there either.
  }
}

/**
 * Runs as root. It installs its own copy, checked after it was made: the download is in a folder
 * that other programs of the learner can write to. It says so when it has one, and waits until
 * Fairuz has stopped; without an answer (Fairuz is gone) it does nothing. `apt-get`, unlike `dpkg`,
 * refuses a package whose dependencies it cannot install before it changes anything.
 */
export const INSTALL_DEB_SCRIPT = `set -eu
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
cp -- "$1" "$dir/fairuz.deb"
echo "$2  $dir/fairuz.deb" | sha512sum -c --status
echo ready
read -r _
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-remove \\
  -o DPkg::Lock::Timeout=60 "$dir/fairuz.deb" >&2
`;

/** `--disable-internal-agent`: without a password dialog it must fail, not ask in a terminal. */
const PKEXEC = ['/usr/bin/pkexec', '--disable-internal-agent'];
/** pkexec's exit code for a dialog that was closed. */
const PKEXEC_DISMISSED = 126;

/** Asks for the password. Returns null when the learner closed that dialog. */
export async function prepareDeb(
  download: string,
  sha512: string,
  asRoot: readonly string[] = PKEXEC,
): Promise<(() => Promise<void>) | null> {
  const [command = '', ...args] = asRoot;
  const hex = Buffer.from(sha512, 'base64').toString('hex');
  const child = spawn(
    command,
    [...args, '/bin/sh', '-c', INSTALL_DEB_SCRIPT, 'sh', download, hex],
    {
      stdio: ['pipe', 'pipe', 'inherit'],
      // Out of the terminal's reach: Ctrl+C must not end it halfway.
      detached: true,
    },
  );
  child.stdin.on('error', () => undefined);
  const ended = new Promise<number | string>((resolve) => {
    child.once('error', (err) => resolve(err.message));
    child.once('exit', (code, signal) => resolve(code ?? signal ?? 'unknown'));
  });
  const ready = new Promise<'ready'>((resolve) => {
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (line === 'ready') resolve('ready');
    });
  });
  const failure = (reason: number | string) =>
    new UpdateInstallError('install_failed', `Installing the package failed: ${reason}`);

  const first = await Promise.race([ready, ended]);
  if (first === PKEXEC_DISMISSED) return null;
  if (first !== 'ready') throw failure(first);
  return async () => {
    child.stdin.end('\n');
    const reason = await ended;
    if (reason !== 0) throw failure(reason);
  };
}

/** Electron's own updater, which electron-updater gives the download to. */
export type MacInstaller = Pick<
  AutoUpdater,
  'checkForUpdates' | 'quitAndInstall' | 'once' | 'removeListener'
>;

/** Ending takes a moment. After this long, it is not going to happen. */
const MAC_RESTART_MS = 20_000;

/**
 * Unpacks the new version, and refuses one that is not signed by whoever signed this one. From then
 * on it is put in place whenever Fairuz ends. The returned function ends it, and has the new version
 * start; it only ever returns by failing.
 */
export async function prepareMac(
  installer: MacInstaller,
  restartMs: number = MAC_RESTART_MS,
): Promise<() => Promise<void>> {
  await new Promise<void>((resolve, reject) => {
    const settle = (err?: Error): void => {
      installer.removeListener('update-downloaded', ready);
      installer.removeListener('update-not-available', missing);
      installer.removeListener('error', settle);
      if (err) reject(err);
      else resolve();
    };
    const ready = (): void => settle();
    const missing = (): void => settle(new Error('The downloaded update was not found'));
    installer.once('update-downloaded', ready);
    installer.once('update-not-available', missing);
    installer.once('error', settle);
    installer.checkForUpdates();
  });
  return () =>
    new Promise((_resolve, reject) => {
      installer.once('error', reject);
      setTimeout(() => reject(new Error('Fairuz did not end')), restartMs);
      installer.quitAndInstall();
    });
}
