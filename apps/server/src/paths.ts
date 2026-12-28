import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

function normalizeDirPrefix(dirPath: string): string {
  const resolved = resolve(dirPath);
  return resolved.endsWith(sep) ? resolved : `${resolved}${sep}`;
}

export function isInsideTmp(candidatePath: string): boolean {
  const resolved = resolve(candidatePath);
  const candidates = [resolved];
  try {
    candidates.push(realpathSync(resolved));
  } catch {
    // Path may not exist yet; check its resolved form directly.
  }

  const forbiddenRoots = new Set<string>(['/tmp', '/var/tmp', resolve(tmpdir())]);
  for (const root of Array.from(forbiddenRoots)) {
    try {
      forbiddenRoots.add(realpathSync(root));
    } catch {
      // Ignore unresolvable root.
    }
  }

  for (const target of candidates) {
    for (const root of forbiddenRoots) {
      if (target === root || target.startsWith(normalizeDirPrefix(root))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Security invariant (docs/security.md):
 * Antigravity CLI (`agy --sandbox`) mounts /tmp read-write by default.
 * Fairuz must never place SQLite databases, library files, or CLI workspaces in /tmp.
 */
export function assertNotInTmp(targetPath: string, label: string): void {
  if (targetPath === ':memory:') return;
  if (isInsideTmp(targetPath)) {
    throw new Error(
      `Refusing to place ${label} inside /tmp (${targetPath}): agy --sandbox mounts /tmp read-write.`,
    );
  }
}

export function resolveDefaultDataDir(): string {
  const envDir = process.env.FAIRUZ_DATA_DIR?.trim();
  const dataDir =
    envDir && envDir.length > 0 ? resolve(envDir) : join(homedir(), '.local', 'share', 'fairuz');
  assertNotInTmp(dataDir, 'Fairuz data directory');
  return dataDir;
}

function isInsideDir(dir: string, target: string): boolean {
  const rel = relative(dir, target);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * How a managed file's path is kept in the database: relative to the data folder, with `/`, so the
 * folder can move. A file outside the data folder keeps its absolute path.
 */
export function toStoredPath(dataDir: string, filePath: string): string {
  return isInsideDir(dataDir, filePath)
    ? relative(dataDir, filePath).split(sep).join('/')
    : filePath;
}

/**
 * The only way from a stored path back to a file. A relative path that would leave the data folder
 * can only come from a damaged or edited database; it resolves to a file that never exists, so the
 * item shows as missing.
 */
export function resolveStoredPath(dataDir: string, storedPath: string): string {
  // Also true for POSIX absolute paths.
  if (win32.isAbsolute(storedPath)) return storedPath;
  const filePath = resolve(dataDir, storedPath);
  return isInsideDir(dataDir, filePath) ? filePath : join(dataDir, 'library', 'invalid-path');
}

/**
 * Something new of the learner's that is in none of these goes into backups too: `makeBackup`, `isOurs`
 * in `stage-backup.ts` and `ITEMS` in `swap-data.ts`.
 */
export interface FairuzStoragePaths {
  dataDir: string;
  dbPath: string;
  pdfsDir: string;
  cropsDir: string;
  drawingsDir: string;
  /** Files sent by the window that are not imported yet. */
  uploadsDir: string;
  /** EPUB and other files as they were added, beside the PDFs made from them. */
  originalsDir: string;
  /** Files being turned into pages; empty otherwise. */
  printingDir: string;
  /** LibreOffice, when Fairuz set it up. */
  officeDir: string;
  /** An empty file for each AI tool that Fairuz installed. It is about this computer, so no backup has it. */
  installedToolsDir: string;
  exportsDir: string;
  profilePath: string;
  workspacesDir: string;
  skillsDir: string;
  /** The plugins from outside, a folder for each. */
  pluginsDir: string;
  /** The API of plugins, and the recipes of the study aids of ours. */
  pluginKitDir: string;
}

/** A folder of the repository, or of the installed app, that `has` something in it. */
function discoverDir(name: string, env: string, has = ''): string {
  const envDir = process.env[env]?.trim();
  if (envDir && envDir.length > 0) {
    return resolve(envDir);
  }
  const startDirs = [process.cwd(), dirname(fileURLToPath(import.meta.url))];
  for (const start of startDirs) {
    let cursor = resolve(start);
    for (let depth = 0; depth < 6; depth++) {
      const candidate = join(cursor, name);
      if (existsSync(join(candidate, has))) {
        return candidate;
      }
      const parent = dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
  }
  return resolve(process.cwd(), name);
}

export function resolveStoragePaths(options: {
  dataDir?: string;
  dbPath: string;
  skillsDir?: string;
  allowTmpForTests?: boolean;
}): FairuzStoragePaths {
  const dataDir = resolve(
    options.dataDir ??
      (options.dbPath === ':memory:'
        ? join(homedir(), '.local', 'share', 'fairuz')
        : resolve(options.dbPath, '..')),
  );
  if (!options.allowTmpForTests) {
    assertNotInTmp(options.dbPath, 'SQLite database');
    assertNotInTmp(dataDir, 'Fairuz library/workspace root');
  }

  const pdfsDir = join(dataDir, 'library', 'pdfs');
  const cropsDir = join(dataDir, 'library', 'crops');
  const drawingsDir = join(dataDir, 'library', 'drawings');
  const uploadsDir = join(dataDir, 'uploads');
  const originalsDir = join(dataDir, 'library', 'originals');
  const printingDir = join(dataDir, 'printing');
  const officeDir = join(dataDir, 'libreoffice');
  const installedToolsDir = join(dataDir, 'installed-tools');
  const exportsDir = join(dataDir, 'exports');
  const profilePath = join(dataDir, 'profile.md');
  const workspacesDir = join(dataDir, 'workspaces');
  const pluginsDir = join(dataDir, 'plugins');
  const skillsDir = options.skillsDir
    ? resolve(options.skillsDir)
    : discoverDir('skills', 'FAIRUZ_SKILLS_DIR');
  // The server's own code has a folder of the same name.
  const pluginKitDir = discoverDir('plugins', 'FAIRUZ_PLUGIN_KIT_DIR', 'fairuz.d.ts');

  if (options.dbPath !== ':memory:') {
    mkdirSync(pdfsDir, { recursive: true });
    mkdirSync(cropsDir, { recursive: true });
    mkdirSync(drawingsDir, { recursive: true });
    mkdirSync(exportsDir, { recursive: true });
    mkdirSync(workspacesDir, { recursive: true });
  }

  return {
    dataDir,
    dbPath: options.dbPath,
    pdfsDir,
    cropsDir,
    drawingsDir,
    uploadsDir,
    originalsDir,
    printingDir,
    officeDir,
    installedToolsDir,
    exportsDir,
    profilePath,
    workspacesDir,
    skillsDir,
    pluginsDir,
    pluginKitDir,
  };
}

/** Always inside `workspacesDir`: an id can come from a backup of somebody else. */
export const projectWorkspaceDir = (workspacesDir: string, projectId: string): string =>
  join(workspacesDir, projectId.replace(/[^A-Za-z0-9_-]/g, '_'));

export function resolveProjectWorkspaceDir(workspacesDir: string, projectId: string): string {
  const dir = projectWorkspaceDir(workspacesDir, projectId);
  assertNotInTmp(dir, 'project workspace');
  mkdirSync(join(dir, 'scratch'), { recursive: true });
  return dir;
}
