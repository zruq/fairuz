import type { MenuItemConstructorOptions } from 'electron';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

export const APP_SCHEME = 'fairuz';
export const APP_HOST = 'app';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

export interface DesktopServerConfig {
  serverEntryPath: string;
  rendererDistDir: string;
  rendererIndexPath: string;
  rendererStartUrl: string;
  skillsDir: string;
  pluginKitDir: string;
  licensesPath: string;
  allowedOrigins: string[];
}

export function resolveDesktopPaths(
  desktopDistDir: string,
  options: {
    /** `process.resourcesPath` in an installed app, where the parts sit beside `app.asar`. */
    packagedResourcesDir?: string;
    /** The dev server's address. Never used in an installed app: the page gets the session token. */
    rendererDevUrl?: string;
  } = {},
): DesktopServerConfig {
  const { packagedResourcesDir } = options;
  const rendererDevUrl = packagedResourcesDir ? undefined : options.rendererDevUrl;
  const repoRoot = resolve(desktopDistDir, '../../..');
  const serverEntryPath = packagedResourcesDir
    ? resolve(packagedResourcesDir, 'server/dist/cli.mjs')
    : resolve(repoRoot, 'apps/server/dist/cli.mjs');
  const rendererDistDir = packagedResourcesDir
    ? resolve(packagedResourcesDir, 'web')
    : resolve(repoRoot, 'apps/web/dist');
  const rendererIndexPath = resolve(rendererDistDir, 'index.html');
  const skillsDir = resolve(packagedResourcesDir ?? repoRoot, 'skills');
  const pluginKitDir = resolve(packagedResourcesDir ?? repoRoot, 'plugins');
  // Those of everything in it are only gathered for an installed app.
  const licensesPath = packagedResourcesDir
    ? resolve(packagedResourcesDir, 'THIRD_PARTY_NOTICES.txt')
    : resolve(repoRoot, 'LICENSE');

  if (rendererDevUrl) {
    const parsed = new URL(rendererDevUrl);
    return {
      serverEntryPath,
      rendererDistDir,
      rendererIndexPath,
      rendererStartUrl: parsed.toString(),
      skillsDir,
      pluginKitDir,
      licensesPath,
      allowedOrigins: [parsed.origin],
    };
  }

  return {
    serverEntryPath,
    rendererDistDir,
    rendererIndexPath,
    rendererStartUrl: `${APP_ORIGIN}/`,
    skillsDir,
    pluginKitDir,
    licensesPath,
    allowedOrigins: [APP_ORIGIN],
  };
}

/**
 * Where the database, the library and Chromium's own data live. The installed app has its own
 * folder; a checkout keeps the one it has always used, whatever the app is called. On Windows it
 * is the local profile, because a roaming one is copied over the network.
 */
export function resolveUserDataDir(options: {
  packaged: boolean;
  platform: NodeJS.Platform;
  /** Electron's `appData` path. */
  appDataDir: string;
  /** `%LOCALAPPDATA%`; only read on Windows. */
  localAppDataDir: string | undefined;
}): string {
  if (!options.packaged) return join(options.appDataDir, '@fairuz', 'desktop');
  const local = options.platform === 'win32' ? options.localAppDataDir : undefined;
  return join(local || options.appDataDir, 'Fairuz');
}

/**
 * The AppImage this process runs from, or null. The binary itself is in a mount that goes away on
 * exit, so a restart must start this file. `APPIMAGE` alone proves nothing: a terminal that is
 * itself an AppImage passes its own on to everything started in it.
 */
export function ownAppImage(env: NodeJS.ProcessEnv, execPath: string): string | null {
  if (!env.APPIMAGE || !env.APPDIR) return null;
  return execPath.startsWith(resolve(env.APPDIR) + sep) ? env.APPIMAGE : null;
}

/**
 * Ensures `openFolder` IPC calls can only open the Fairuz userData root or a subpath strictly
 * inside it (blocks `..` traversal and arbitrary host paths).
 */
export function resolveAllowedUserDataSubpath(
  userDataDir: string,
  requestedPath?: string,
): string | null {
  const root = resolve(userDataDir);
  if (!requestedPath || requestedPath.trim().length === 0) {
    return root;
  }
  const target = isAbsolute(requestedPath) ? resolve(requestedPath) : resolve(root, requestedPath);
  const rel = relative(root, target);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    return null;
  }
  return target;
}

/**
 * Hardened directory check for `fairuz:open-folder` IPC:
 * - Passes lexical containment check inside `userDataDir`
 * - Resolves symlinks (`realpathSync`) on both root and target and re-verifies containment
 * - Requires the resolved target to be an existing directory (never opens files with default handlers)
 */
export function resolveAllowedUserDataDirectory(
  userDataDir: string,
  requestedPath?: string,
): string | null {
  const candidate = resolveAllowedUserDataSubpath(userDataDir, requestedPath);
  if (!candidate) return null;
  try {
    const realRoot = realpathSync(resolve(userDataDir));
    const realTarget = realpathSync(candidate);
    const rel = relative(realRoot, realTarget);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      return null;
    }
    if (!statSync(realTarget).isDirectory()) {
      return null;
    }
    return realTarget;
  } catch {
    return null;
  }
}

export function resolveAppProtocolFile(rendererDistDir: string, requestUrl: string): string | null {
  let decodedRaw: string;
  try {
    decodedRaw = decodeURIComponent(requestUrl);
  } catch {
    return null;
  }
  if (
    /(?:^|[/\\])\.\.(?:[/\\]|$)/.test(requestUrl) ||
    /(?:^|[/\\])\.\.(?:[/\\]|$)/.test(decodedRaw)
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== `${APP_SCHEME}:` || parsed.hostname !== APP_HOST) {
    return null;
  }

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }

  const trimmed = decodedPathname.replace(/^\/+/, '');
  const relativeTarget = trimmed.length === 0 ? 'index.html' : trimmed;
  const resolvedDist = resolve(rendererDistDir);
  const resolvedFile = resolve(resolvedDist, relativeTarget);
  const rel = relative(resolvedDist, resolvedFile);

  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    return null;
  }

  return resolvedFile;
}

function extractOrigin(parsed: URL): string | null {
  if (parsed.protocol === `${APP_SCHEME}:`) {
    return parsed.host ? `${APP_SCHEME}://${parsed.host}` : null;
  }
  return parsed.origin === 'null' ? null : parsed.origin;
}

export function isAllowedAppOriginUrl(
  rawUrl: string | null | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    const origin = extractOrigin(parsed);
    if (!origin) return false;
    return allowedOrigins.includes(origin);
  } catch {
    return false;
  }
}

export function isAllowedExternalUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Whether a frame with the text of a file in it is about to show something else. Nothing in
 * one should be able to; this holds should that ever be wrong.
 */
export function isLeavingText({
  isMainFrame,
  url,
  frame,
}: {
  isMainFrame: boolean;
  url: string;
  frame: { url: string } | null;
}): boolean {
  return !isMainFrame && frame?.url === 'about:srcdoc' && url !== 'about:srcdoc';
}

/**
 * The application menu. Electron's default menu binds `CmdOrCtrl+W` to closing the window, but
 * in Fairuz that key closes the focused Center Stage tab, as in a browser; the window
 * closes with `CmdOrCtrl+Shift+W`. Edit and View keep their standard items (clipboard, undo,
 * reload, dev tools), but for the size of the interface. Off macOS the bar stays hidden; the menu is there for its keys.
 */
export function applicationMenuTemplate(
  isMac: boolean,
  withoutPlugins: MenuItemConstructorOptions,
  size: MenuItemConstructorOptions[],
): MenuItemConstructorOptions[] {
  return [
    ...(isMac ? [{ role: 'appMenu' } as const] : []),
    {
      label: 'File',
      submenu: [
        withoutPlugins,
        { type: 'separator' },
        { role: 'close', accelerator: 'CmdOrCtrl+Shift+W' },
        ...(isMac ? [] : [{ role: 'quit' } as const]),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        ...size,
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: isMac
        ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
        : [{ role: 'minimize' }],
    },
  ];
}
