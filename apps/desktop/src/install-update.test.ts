import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  canInstall,
  detectPackaging,
  INSTALL_DEB_SCRIPT,
  type MacInstaller,
  prepareAppImage,
  prepareDeb,
  prepareMac,
  removeStagedAppImage,
  runsReplacedFile,
} from './install-update.ts';

/** What another program does right after a file was copied. */
let afterCopy: (from: string, to: string) => void = () => undefined;
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return {
    ...real,
    copyFile: async (from: string, to: string, mode?: number) => {
      await real.copyFile(from, to, mode);
      afterCopy(from, to);
    },
  };
});

const sha512 = (text: string) => createHash('sha512').update(text).digest('base64');

describe.skipIf(process.platform === 'win32')('installing an update', () => {
  let dir: string;
  let download: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fairuz-install-'));
    download = join(dir, 'download');
    writeFileSync(download, 'new version');
  });
  afterEach(() => {
    afterCopy = () => undefined;
    chmodSync(dir, 0o700);
    rmSync(dir, { recursive: true, force: true });
  });

  it.runIf(process.platform === 'linux')('knows when its file was replaced after it began', () => {
    expect(runsReplacedFile(download)).toBe(true);
    // Older than this process, as the file it was started from is.
    expect(runsReplacedFile(process.execPath)).toBe(false);
    expect(runsReplacedFile(join(dir, 'missing'))).toBe(false);
  });

  it('knows how it was installed', () => {
    const hasSwitch = () => false;
    const base = {
      packaged: true,
      isFromStore: false,
      hasSwitch,
      platform: 'linux',
      env: {},
      resourcesDir: dir,
    } as const;
    const execPath = '/opt/Fairuz/fairuz';
    expect(detectPackaging({ ...base, execPath })).toBeNull();
    writeFileSync(join(dir, 'package-type'), 'deb');
    expect(detectPackaging({ ...base, execPath })).toEqual({ kind: 'deb' });
    expect(detectPackaging({ ...base, execPath, packaged: false })).toBeNull();
    expect(detectPackaging({ ...base, execPath, platform: 'win32' })).toEqual({ kind: 'nsis' });
    const fromStore = { ...base, execPath, platform: 'win32', isFromStore: true } as const;
    expect(detectPackaging(fromStore)).toBeNull();
    // A terminal that is an AppImage passes its own on.
    const env = { APPIMAGE: '/home/a/Term.AppImage', APPDIR: '/tmp/.mount_a' };
    expect(detectPackaging({ ...base, execPath, env })).toEqual({ kind: 'deb' });
    expect(detectPackaging({ ...base, execPath: '/tmp/.mount_a/fairuz', env })).toEqual({
      kind: 'appimage',
      path: '/home/a/Term.AppImage',
    });
  });

  describe('on a Mac', () => {
    let bundle: string;
    const detected = () =>
      detectPackaging({
        packaged: true,
        isFromStore: false,
        hasSwitch: () => false,
        platform: 'darwin',
        env: {},
        execPath: join(bundle, 'Contents/MacOS/Fairuz'),
        resourcesDir: join(bundle, 'Contents/Resources'),
      })!;
    beforeEach(() => {
      bundle = join(dir, 'Applications/Fairuz.app');
      mkdirSync(join(bundle, 'Contents/Resources'), { recursive: true });
    });

    /** Electron's updater, as far as it is used. */
    function installer(answer: (it: EventEmitter) => void) {
      const it = new EventEmitter();
      return Object.assign(it, {
        checkForUpdates: vi.fn(() => void setTimeout(() => answer(it))),
        quitAndInstall: vi.fn(),
      }) as unknown as MacInstaller & EventEmitter;
    }

    it('replaces itself only when it is notarized, and where it may write', () => {
      expect(detected()).toEqual({ kind: 'mac', path: bundle, isNotarized: false });
      expect(canInstall(detected())).toBe(false);
      writeFileSync(join(bundle, 'Contents/CodeResources'), 'ticket');
      expect(detected()).toEqual({ kind: 'mac', path: bundle, isNotarized: true });
      expect(canInstall(detected())).toBe(true);
      if (process.getuid?.() === 0) return;
      // As on the disk image, or where macOS puts an app that was never moved out of Downloads.
      chmodSync(join(dir, 'Applications'), 0o500);
      expect(canInstall(detected())).toBe(false);
      chmodSync(join(dir, 'Applications'), 0o700);
    });

    it('ends Fairuz only once the update was unpacked and found to be good', async () => {
      const mac = installer((it) => it.emit('update-downloaded'));
      const finish = await prepareMac(mac, 20);
      expect(mac.checkForUpdates).toHaveBeenCalledOnce();
      expect(mac.quitAndInstall).not.toHaveBeenCalled();
      expect(mac.eventNames()).toEqual([]);
      const finished = finish();
      expect(mac.quitAndInstall).toHaveBeenCalledOnce();
      // This process would have ended by now.
      await expect(finished).rejects.toThrow('did not end');
    });

    it('says so when it is refused, and can try again', async () => {
      const refused = new Error('Code signature did not pass validation');
      const answers = [
        (it: EventEmitter) => it.emit('error', refused),
        (it: EventEmitter) => it.emit('update-not-available'),
        (it: EventEmitter) => it.emit('update-downloaded'),
      ];
      const mac = installer((it) => answers.shift()?.(it));
      await expect(prepareMac(mac)).rejects.toBe(refused);
      await expect(prepareMac(mac)).rejects.toThrow('not found');
      expect(mac.eventNames()).toEqual([]);
      const finish = await prepareMac(mac);
      const finished = finish();
      mac.emit('error', refused);
      await expect(finished).rejects.toBe(refused);
    });
  });

  it('does not update when connections prove nothing', () => {
    const detect = (...switches: string[]) =>
      detectPackaging({
        packaged: true,
        isFromStore: false,
        hasSwitch: (name) => switches.includes(name),
        platform: 'win32',
        env: {},
        execPath: 'Fairuz.exe',
        resourcesDir: dir,
      });
    expect(detect('user-data-dir')).toEqual({ kind: 'nsis' });
    expect(detect('ignore-certificate-errors')).toBeNull();
    expect(detect('ignore-certificate-errors-spki-list')).toBeNull();
  });

  describe('AppImage', () => {
    let appDir: string;
    let appImage: string;

    beforeEach(() => {
      appDir = join(dir, 'apps');
      mkdirSync(appDir);
      appImage = join(appDir, 'Fairuz-0.1.0.AppImage');
      writeFileSync(appImage, 'old version', { mode: 0o711 });
    });

    it('replaces the file only when it is told to finish, and keeps its name and mode', async () => {
      const link = join(dir, 'fairuz');
      symlinkSync(appImage, link);
      const finish = await prepareAppImage(download, sha512('new version'), link);
      expect(readFileSync(appImage, 'utf8')).toBe('old version');
      finish();
      expect(readFileSync(link, 'utf8')).toBe('new version');
      expect(statSync(appImage).mode & 0o777).toBe(0o711);
      expect(readdirSync(appDir)).toEqual(['Fairuz-0.1.0.AppImage']);
      expect(existsSync(download)).toBe(true);
    });

    it('leaves the old version alone when the download is not what it should be', async () => {
      await expect(prepareAppImage(download, sha512('else'), appImage)).rejects.toMatchObject({
        code: 'download_damaged',
      });
      expect(readFileSync(appImage, 'utf8')).toBe('old version');
      expect(readdirSync(appDir)).toEqual(['Fairuz-0.1.0.AppImage']);
    });

    it('checks the copy it is going to use, not the download', async () => {
      afterCopy = (_from, to) => writeFileSync(to, 'evil');
      await expect(
        prepareAppImage(download, sha512('new version'), appImage),
      ).rejects.toMatchObject({ code: 'download_damaged' });
      expect(readdirSync(appDir)).toEqual(['Fairuz-0.1.0.AppImage']);
      afterCopy = (from) => writeFileSync(from, 'evil');
      (await prepareAppImage(download, sha512('new version'), appImage))();
      expect(readFileSync(appImage, 'utf8')).toBe('new version');
    });

    it('knows a folder it cannot write to', async () => {
      const packaging = { kind: 'appimage', path: appImage } as const;
      expect(canInstall(packaging)).toBe(true);
      if (process.getuid?.() === 0) return;
      chmodSync(appDir, 0o500);
      expect(canInstall(packaging)).toBe(false);
      await expect(prepareAppImage(download, sha512('new version'), appImage)).rejects.toThrow();
      removeStagedAppImage(appImage);
      chmodSync(appDir, 0o700);
      expect(readFileSync(appImage, 'utf8')).toBe('old version');
    });

    it('cleans up after an update that was cut short', async () => {
      await prepareAppImage(download, sha512('new version'), appImage);
      expect(readdirSync(appDir)).toHaveLength(2);
      removeStagedAppImage(appImage);
      expect(readdirSync(appDir)).toEqual(['Fairuz-0.1.0.AppImage']);
    });
  });

  /** The real script, without root and with an `apt-get` that writes down what it was given. */
  describe.skipIf(process.platform !== 'linux')('deb', () => {
    let asRoot: string[];
    let log: string;

    function fakeApt(script: string): void {
      const bin = join(dir, 'bin');
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, 'apt-get'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      asRoot = ['/usr/bin/env', `PATH=${bin}:/usr/bin:/bin`, `TMPDIR=${dir}`];
    }

    beforeEach(() => {
      log = join(dir, 'log');
      fakeApt(`for last; do :; done; cat "$last" > '${log}'; echo "$*" >> '${log}'`);
    });

    it('installs a checked copy, and only once Fairuz has stopped', async () => {
      const finish = await prepareDeb(download, sha512('new version'), asRoot);
      // From here on another program changing the download makes no difference.
      writeFileSync(download, 'evil');
      expect(existsSync(log)).toBe(false);
      await finish?.();
      expect(readFileSync(log, 'utf8')).toMatch(/^new versioninstall -y --no-remove .*fairuz\.deb/);
      expect(readdirSync(dir).toSorted()).toEqual(['bin', 'download', 'log']);
    });

    it('installs nothing when the download is wrong', async () => {
      await expect(prepareDeb(download, sha512('else'), asRoot)).rejects.toMatchObject({
        code: 'install_failed',
      });
      expect(existsSync(log)).toBe(false);
    });

    it('installs nothing when Fairuz is gone', () => {
      const [env = '', ...args] = asRoot;
      const hex = createHash('sha512').update('new version').digest('hex');
      const { status, stdout } = spawnSync(
        env,
        [...args, '/bin/sh', '-c', INSTALL_DEB_SCRIPT, 'sh', download, hex],
        { input: '', encoding: 'utf8' },
      );
      expect(stdout).toBe('ready\n');
      expect(status).not.toBe(0);
      expect(existsSync(log)).toBe(false);
    });

    it('tells a closed password dialog from a failure', async () => {
      const exits = (code: number) => ['/bin/sh', '-c', `exit ${code}`];
      expect(await prepareDeb(download, sha512('new version'), exits(126))).toBeNull();
      await expect(prepareDeb(download, sha512('new version'), exits(127))).rejects.toMatchObject({
        code: 'install_failed',
      });
      await expect(
        prepareDeb(download, sha512('new version'), [join(dir, 'no-pkexec')]),
      ).rejects.toMatchObject({ code: 'install_failed' });
    });

    it('fails when the package cannot be installed', async () => {
      fakeApt('exit 100');
      const finish = await prepareDeb(download, sha512('new version'), asRoot);
      await expect(finish?.()).rejects.toMatchObject({ code: 'install_failed' });
    });
  });
});
