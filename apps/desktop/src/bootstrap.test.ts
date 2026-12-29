import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  APP_ORIGIN,
  applicationMenuTemplate,
  isAllowedAppOriginUrl,
  isAllowedExternalUrl,
  isLeavingText,
  ownAppImage,
  resolveAllowedUserDataDirectory,
  resolveAllowedUserDataSubpath,
  resolveAppProtocolFile,
  resolveDesktopPaths,
  resolveUserDataDir,
} from './bootstrap.ts';

describe('@fairuz/desktop bootstrap helpers', () => {
  it('uses the custom app origin by default without allowing null', () => {
    const cfg = resolveDesktopPaths('/repo/apps/desktop/dist');
    expect(cfg.serverEntryPath).toBe(resolve('/repo/apps/server/dist/cli.mjs'));
    expect(cfg.rendererDistDir).toBe(resolve('/repo/apps/web/dist'));
    expect(cfg.rendererIndexPath).toBe(resolve('/repo/apps/web/dist/index.html'));
    expect(cfg.skillsDir).toBe(resolve('/repo/skills'));
    expect(cfg.licensesPath).toBe(resolve('/repo/LICENSE'));
    expect(cfg.rendererStartUrl).toBe(`${APP_ORIGIN}/`);
    expect(cfg.allowedOrigins).toEqual([APP_ORIGIN]);
    expect(cfg.allowedOrigins).not.toContain('null');
  });

  it('uses the dev renderer origin when FAIRUZ_RENDERER_URL is provided', () => {
    const cfg = resolveDesktopPaths('/repo/apps/desktop/dist', {
      rendererDevUrl: 'http://127.0.0.1:5173',
    });
    expect(cfg.rendererStartUrl).toBe('http://127.0.0.1:5173/');
    expect(cfg.allowedOrigins).toEqual(['http://127.0.0.1:5173']);
    expect(cfg.allowedOrigins).not.toContain('null');
  });

  it('finds the installed parts, and never loads a dev server in an installed app', () => {
    const cfg = resolveDesktopPaths('/opt/Fairuz/resources/app.asar/dist', {
      packagedResourcesDir: '/opt/Fairuz/resources',
      rendererDevUrl: 'http://evil.example/',
    });
    expect(cfg).toEqual({
      serverEntryPath: resolve('/opt/Fairuz/resources/server/dist/cli.mjs'),
      rendererDistDir: resolve('/opt/Fairuz/resources/web'),
      rendererIndexPath: resolve('/opt/Fairuz/resources/web/index.html'),
      rendererStartUrl: `${APP_ORIGIN}/`,
      skillsDir: resolve('/opt/Fairuz/resources/skills'),
      pluginKitDir: resolve('/opt/Fairuz/resources/plugins'),
      licensesPath: resolve('/opt/Fairuz/resources/THIRD_PARTY_NOTICES.txt'),
      allowedOrigins: [APP_ORIGIN],
    });
  });

  it('resolves fairuz://app requests safely and blocks path traversal', () => {
    expect(resolveAppProtocolFile('/repo/apps/web/dist', 'fairuz://app/')).toBe(
      resolve('/repo/apps/web/dist/index.html'),
    );
    expect(resolveAppProtocolFile('/repo/apps/web/dist', 'fairuz://app/assets/index.js')).toBe(
      resolve('/repo/apps/web/dist/assets/index.js'),
    );
    expect(resolveAppProtocolFile('/repo/apps/web/dist', 'fairuz://app/../../etc/passwd')).toBe(
      null,
    );
    expect(
      resolveAppProtocolFile('/repo/apps/web/dist', 'fairuz://app/%2e%2e/%2e%2e/secret'),
    ).toBeNull();
    expect(resolveAppProtocolFile('/repo/apps/web/dist', 'fairuz://other/index.html')).toBeNull();
    expect(resolveAppProtocolFile('/repo/apps/web/dist', 'https://evil.example/index.html')).toBe(
      null,
    );
  });

  it('validates app-origin IPC/navigation URLs and external link URLs', () => {
    expect(isAllowedAppOriginUrl('fairuz://app/', [APP_ORIGIN])).toBe(true);
    expect(isAllowedAppOriginUrl('http://127.0.0.1:5173/foo', ['http://127.0.0.1:5173'])).toBe(
      true,
    );
    expect(isAllowedAppOriginUrl('file:///repo/apps/web/dist/index.html', [APP_ORIGIN])).toBe(
      false,
    );
    expect(isAllowedAppOriginUrl('https://evil.example/', [APP_ORIGIN])).toBe(false);
    expect(isAllowedAppOriginUrl('data:text/html,hi', [APP_ORIGIN])).toBe(false);

    expect(isAllowedExternalUrl('https://example.com/docs')).toBe(true);
    expect(isAllowedExternalUrl('http://localhost:8080')).toBe(true);
    expect(isAllowedExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
  });

  it('keeps a frame with the text of a file on that text', () => {
    const text = { isMainFrame: false, frame: { url: 'about:srcdoc' } };
    expect(isLeavingText({ ...text, url: 'https://evil.example/' })).toBe(true);
    expect(isLeavingText({ ...text, url: 'about:srcdoc' })).toBe(false);
    expect(isLeavingText({ ...text, frame: { url: '' }, url: 'about:srcdoc' })).toBe(false);
    expect(isLeavingText({ ...text, isMainFrame: true, url: 'fairuz://app/' })).toBe(false);
  });

  it('gives the installed app its own data folder and keeps the one a checkout uses', () => {
    const linux = {
      platform: 'linux',
      appDataDir: '/home/a/.config',
      localAppDataDir: undefined,
      isFromStore: false,
      homeDir: '/home/a',
    } as const;
    expect(resolveUserDataDir({ ...linux, packaged: true })).toBe(join('/home/a/.config/Fairuz'));
    expect(resolveUserDataDir({ ...linux, packaged: false })).toBe(
      join('/home/a/.config/@fairuz/desktop'),
    );
    const windows = {
      platform: 'win32',
      appDataDir: '/u/Roaming',
      localAppDataDir: '/u/Local',
      isFromStore: false,
      homeDir: '/u',
    } as const;
    expect(resolveUserDataDir({ ...windows, packaged: true })).toBe(join('/u/Local/Fairuz'));
    expect(resolveUserDataDir({ ...windows, packaged: false })).toBe(
      join('/u/Roaming/@fairuz/desktop'),
    );
    expect(resolveUserDataDir({ ...windows, packaged: true, localAppDataDir: '' })).toBe(
      join('/u/Roaming/Fairuz'),
    );
    // Windows would delete it from `AppData` together with the app.
    expect(resolveUserDataDir({ ...windows, packaged: true, isFromStore: true })).toBe(
      join('/u/Fairuz'),
    );
  });

  it('leaves a folder alone that somebody had before Fairuz came from the Store', () => {
    const homeDir = mkdtempSync(join(tmpdir(), 'fairuz-home-'));
    const [usual, other] = [join(homeDir, 'Fairuz'), join(homeDir, 'Fairuz AI Tutor')];
    const chosen = () =>
      resolveUserDataDir({
        packaged: true,
        platform: 'win32',
        appDataDir: '',
        localAppDataDir: '',
        isFromStore: true,
        homeDir,
      });
    try {
      mkdirSync(usual);
      expect(chosen()).toBe(usual);
      // Ours, also when only a part of it could be deleted, or the deletion was cut off.
      for (const name of ['browser', 'library', 'fairuz.sqlite', 'delete-everything']) {
        writeFileSync(join(usual, 'song.mp3'), '');
        expect(chosen(), name).toBe(other);
        writeFileSync(join(usual, name), '');
        expect(chosen(), name).toBe(usual);
        rmSync(usual, { recursive: true });
        mkdirSync(usual);
      }
      // Theirs is gone, and what Fairuz has is still where it was.
      mkdirSync(join(other, 'browser'), { recursive: true });
      expect(chosen()).toBe(other);
      rmSync(other, { recursive: true });
      rmSync(usual, { recursive: true });
      writeFileSync(usual, 'not even a folder');
      expect(chosen()).toBe(other);
    } finally {
      rmSync(homeDir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')(
    'restarts the AppImage it runs from, not one its terminal runs from',
    () => {
      const env = { APPIMAGE: '/home/a/Fairuz.AppImage', APPDIR: '/tmp/.mount_Fairuz1' };
      expect(ownAppImage(env, '/tmp/.mount_Fairuz1/fairuz')).toBe('/home/a/Fairuz.AppImage');
      expect(ownAppImage(env, '/tmp/.mount_Fairuz12/fairuz')).toBeNull();
      expect(ownAppImage(env, '/opt/Fairuz/fairuz')).toBeNull();
      expect(ownAppImage({}, '/opt/Fairuz/fairuz')).toBeNull();
    },
  );

  it('restricts openFolder paths strictly inside userData root', () => {
    expect(resolveAllowedUserDataSubpath('/data/fairuz')).toBe(resolve('/data/fairuz'));
    expect(resolveAllowedUserDataSubpath('/data/fairuz', 'exports')).toBe(
      resolve('/data/fairuz/exports'),
    );
    expect(resolveAllowedUserDataSubpath('/data/fairuz', '/data/fairuz/library/pdfs')).toBe(
      resolve('/data/fairuz/library/pdfs'),
    );
    expect(resolveAllowedUserDataSubpath('/data/fairuz', '../other')).toBeNull();
    expect(resolveAllowedUserDataSubpath('/data/fairuz', '/etc/passwd')).toBeNull();
  });

  it('requires real existing directories inside userData and rejects files or escaping symlinks', () => {
    // On macOS the folder for temporary files is behind a link.
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'fairuz-ud-')));
    const outside = mkdtempSync(join(tmpdir(), 'fairuz-out-'));
    try {
      const exportsDir = join(root, 'exports');
      mkdirSync(exportsDir, { recursive: true });
      const filePath = join(exportsDir, 'note.md');
      writeFileSync(filePath, 'hello');
      const escapeLink = join(root, 'escape');
      symlinkSync(outside, escapeLink);

      expect(resolveAllowedUserDataDirectory(root)).toBe(root);
      expect(resolveAllowedUserDataDirectory(root, 'exports')).toBe(exportsDir);
      expect(resolveAllowedUserDataDirectory(root, 'exports/note.md')).toBeNull();
      expect(resolveAllowedUserDataDirectory(root, 'escape')).toBeNull();
      expect(resolveAllowedUserDataDirectory(root, 'does-not-exist')).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('leaves CmdOrCtrl+W to the renderer and closes the window with Shift added', () => {
    for (const isMac of [true, false]) {
      const items = applicationMenuTemplate(isMac, { label: 'Way out' }, [
        { label: 'Larger' },
      ]).flatMap((item) => (Array.isArray(item.submenu) ? [item, ...item.submenu] : [item]));
      const accelerators = items.map((item) => item.accelerator?.toString());
      expect(accelerators).not.toContain('CmdOrCtrl+W');
      const close = items.find((item) => item.role === 'close');
      expect(close?.accelerator).toBe('CmdOrCtrl+Shift+W');
      expect(items.some((item) => item.role === 'editMenu')).toBe(true);
      expect(items.some((item) => item.role === 'reload')).toBe(true);
      expect(items.some((item) => item.label === 'Larger')).toBe(true);
    }
  });
});
