import { createHash } from 'node:crypto';
import { type Dirent, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

/**
 * No part of a plugin, whoever put it there: tools, the system, or Fairuz itself. The window gets
 * nothing of it, so whatever can run is in `filesOf`.
 */
const NO_PART = /^\.|^node_modules$|^fairuz\.d\.ts$/;
/**
 * Files that people and tools keep beside `plugin.json`. They can change while the plugin stays what
 * it is, since none of them runs. A recipe for the tutor counts, so it stands in a folder.
 */
const BESIDE = /^errors\.txt$|^(?:tsconfig|package|package-lock)\.json$|\.md$/;
/** Files that Windows puts into any folder by itself. */
const OF_WINDOWS = /^[Tt]humbs\.db$|^[Dd]esktop\.ini$/;

/** By a path in its folder, with either slash. */
export const canBePart = (path: string): boolean =>
  !path.split(/[\\/]/).some((name) => NO_PART.test(name));

/** The path of a file of a plugin, or null when there is none or it is somewhere else. */
export function fileInside(folder: string, file: string): string | null {
  try {
    const path = realpathSync(join(folder, file));
    const inside = relative(realpathSync(folder), path);
    // One that leads out begins with `..`.
    return !isAbsolute(inside) && canBePart(inside) && statSync(path).isFile() ? path : null;
  } catch {
    return null;
  }
}

/** Tells the files of a plugin from what they were, without reading them. */
export function filesOf(folder: string): string {
  const files = createHash('sha256');
  const look = (path: string) => {
    for (const entry of entriesOf(path)) {
      if (NO_PART.test(entry.name)) continue;
      const file = join(path, entry.name);
      // Code in a folder that is named like one of those files runs like any other.
      if (entry.isDirectory()) look(file);
      else if (!OF_WINDOWS.test(entry.name) && !(path === folder && BESIDE.test(entry.name)))
        files.update(`${relative(folder, file)}\0${stampOf(file)}\n`);
    }
  };
  look(folder);
  return files.digest('hex').slice(0, 16);
}

/** All that is a part of it, by paths with `/`, with what is only beside it for people to read. */
export function partsOf(folder: string): string[] {
  const parts: string[] = [];
  const look = (inside: string) => {
    for (const entry of entriesOf(join(folder, inside))) {
      if (NO_PART.test(entry.name) || OF_WINDOWS.test(entry.name)) continue;
      const file = inside ? `${inside}/${entry.name}` : entry.name;
      if (entry.isDirectory()) look(file);
      else if (fileInside(folder, file)) parts.push(file);
    }
  };
  look('');
  return parts;
}

/** Nothing of one that can't be read, or went away this moment. */
function entriesOf(path: string): Dirent[] {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Of what a link leads to, where it leads anywhere. */
function stampOf(file: string): string {
  try {
    const { mtimeMs, size } = statSync(file);
    return `${mtimeMs} ${size}`;
  } catch {
    return '';
  }
}
