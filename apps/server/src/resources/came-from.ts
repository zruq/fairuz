import { homedir, userInfo } from 'node:os';

/** Enough to tell a course from its exercises, and no map of the learner's disk. */
const MAX_FOLDERS = 3;

const SEPARATOR = /[\\/]+/;
const ABSOLUTE = /^(?:[\\/]|[A-Za-z]:)/;

function currentUser(): string {
  try {
    return userInfo().username;
  } catch {
    // The system does not say.
    return '';
  }
}

/** Someone's home folder, also on another disk or in a backup: `old-disk/home/jane`. */
function withoutHomes(folders: readonly string[]): string[] {
  const last = folders.findLastIndex((folder) => /^(?:home|users)$/i.test(folder));
  return last < 0 ? [...folders] : folders.slice(last + 2);
}

/** Takes off the drives and mount points a full path starts with. */
function withoutRoots(folders: readonly string[]): string[] {
  const start = folders.findIndex((folder) => !/^(?:run|media|mnt|volumes|[a-z]:?)$/i.test(folder));
  return start < 0 ? [] : folders.slice(start);
}

/**
 * A file's name with the last folders it was in, which often say what it is for: `scan_012.pdf`
 * from `Semester 2/Exams`. Never the start of a full path, which says who the learner is.
 */
export function cameFrom(
  path: string,
  { home = homedir(), user = currentUser() }: { home?: string; user?: string } = {},
): string | null {
  const parts = path.split(SEPARATOR).filter((part) => part && part !== '.' && part !== '..');
  const name = parts.pop();
  if (!name) return null;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const homeFolders = home.split(SEPARATOR).filter(Boolean);
  const isAtHome = homeFolders.every((folder, i) => same(folder, parts[i] ?? ''));
  let folders = parts;
  if (ABSOLUTE.test(path)) {
    folders = isAtHome ? parts.slice(homeFolders.length) : withoutRoots(parts);
  }
  folders = withoutHomes(folders);
  if (user) folders = folders.slice(folders.findLastIndex((folder) => same(folder, user)) + 1);
  return [...folders.slice(-MAX_FOLDERS), name].join('/');
}
