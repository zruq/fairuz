import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  existsSync,
  fchmodSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import { crc32 } from 'node:zlib';

export async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** Waits until a file's bytes are on the disk, not only in the system's cache. */
export function syncFile(filePath: string): void {
  // Windows only flushes through a writable handle.
  const fd = openSync(filePath, 'r+');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** The size of a PNG, from its header. Null for what is none, or is not there. */
export function pngSize(imagePath: string): { width: number; height: number } | null {
  const header = Buffer.alloc(24);
  let file: number;
  try {
    file = openSync(imagePath, 'r');
  } catch {
    return null;
  }
  try {
    if (readSync(file, header, 0, 24, 0) < 24 || header.toString('latin1', 1, 4) !== 'PNG') {
      return null;
    }
  } finally {
    closeSync(file);
  }
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

/** On Windows a virus scanner, or a program that has just ended, can hold a file for a moment. */
const HELD = ['EPERM', 'EACCES', 'EBUSY'];
const RENAME_RETRY_MS = [10, 20, 40, 80, 160, 320];

export function renameWithRetry(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      const waitMs = RENAME_RETRY_MS[attempt];
      if (waitMs === undefined || !HELD.includes(code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
    }
  }
}

/** Renames a finished file into place and makes the rename itself durable where that is possible. */
export function moveIntoPlace(partialPath: string, filePath: string): void {
  renameWithRetry(partialPath, filePath);
  syncFolder(dirname(filePath));
}

/**
 * Like `moveIntoPlace`, but fails when the name is taken, even by a file that appears meanwhile.
 * The temporary name may still be there afterwards.
 */
export function moveIntoPlaceIfFree(partialPath: string, filePath: string): void {
  try {
    linkSync(partialPath, filePath);
  } catch (err) {
    // A link to a drive that is not there takes the name too, though it does not "exist".
    if ((err as NodeJS.ErrnoException).code === 'EEXIST' || existsSync(filePath)) throw err;
    // No hard links on this file system, such as exFAT. Only here is there a moment for another
    // process to come between looking and renaming.
    renameWithRetry(partialPath, filePath);
  }
  syncFolder(dirname(filePath));
}

const HELD_RETRY_MS = [50, 100, 200, 400, 800, 1500];

/** Tries it again for up to 3 s while another program has the file or something in the folder. */
export async function retryWhileHeld(work: () => Promise<void>): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      const waitMs = HELD_RETRY_MS[attempt];
      if (waitMs === undefined || ![...HELD, 'ENOTEMPTY'].includes(code)) throw err;
      await after(waitMs);
    }
  }
}

/**
 * Removes a folder or a file, also when a program still has it for a moment. Not by `maxRetries`: Node
 * starts that anew for every folder on the way, which makes 21 s of 3 s for a file in a folder, and
 * minutes for one further down.
 */
export const removeWithRetry = (path: string): Promise<void> =>
  retryWhileHeld(() => rm(path, { recursive: true, force: true }));

/**
 * The same for what was only there for some work. That is over, and does not fail for what stays behind.
 * Resolves with whether it is gone.
 */
export async function removeLeftover(path: string): Promise<boolean> {
  try {
    await removeWithRetry(path);
    return true;
  } catch (err) {
    console.warn('[fairuz] could not remove what was only there for some work:', err);
    return false;
  }
}

/** The same for who can't wait: at once where that is possible, or else while they go on. */
export function removeLeftoverSoon(path: string): void {
  try {
    // Otherwise it sleeps for 100 ms after a try that failed, and the whole server with it.
    rmSync(path, { recursive: true, force: true, retryDelay: 0 });
  } catch {
    void removeLeftover(path);
  }
}

/** Makes the names in it as lasting as the files themselves. */
export function syncFolder(folder: string): void {
  try {
    const fd = openSync(folder, 'r');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // Windows cannot sync a folder. The file is whole either way.
  }
}

/**
 * Writes a file so that a crash or a full disk leaves the old one or the new one, never half. Some
 * targets are in a CLI's workspace, where the CLI could put a link in the way: the temporary file
 * has a name it cannot guess and must be new, and the rename replaces a link instead of following.
 */
export function writeFileAtomic(filePath: string, content: string | Uint8Array): void {
  const partialPath = `${filePath}.${randomBytes(6).toString('hex')}.partial`;
  const current = lstatSync(filePath, { throwIfNoEntry: false });
  const mode = current?.isFile() ? current.mode & 0o777 : undefined;
  const fd = openSync(partialPath, 'wx', mode);
  try {
    try {
      writeFileSync(fd, content);
      // Creating it applied the umask.
      if (mode !== undefined) fchmodSync(fd, mode);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    moveIntoPlace(partialPath, filePath);
  } catch (err) {
    rmSync(partialPath, { force: true });
    throw err;
  }
}

/** Makes `filePath` hold exactly `bytes`, replacing a damaged or half-written file. */
export function ensureFileContent(filePath: string, bytes: Uint8Array): void {
  try {
    const current = lstatSync(filePath);
    if (
      current.isFile() &&
      current.size === bytes.byteLength &&
      Buffer.compare(readFileSync(filePath), bytes) === 0
    ) {
      return;
    }
  } catch {
    // Missing or unreadable: write it.
  }
  writeFileAtomic(filePath, bytes);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Whether these bytes are a whole PNG: every chunk is there with the right checksum. Rendered
 * images are named after what they show, not after their bytes, so this is how damage is found.
 */
function isCompletePng(bytes: Buffer): boolean {
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
  let offset = 8;
  while (offset + 12 <= bytes.byteLength) {
    const dataEnd = offset + 8 + bytes.readUInt32BE(offset);
    if (dataEnd + 4 > bytes.byteLength) return false;
    if (crc32(bytes.subarray(offset + 4, dataEnd)) !== bytes.readUInt32BE(dataEnd)) return false;
    if (bytes.toString('latin1', offset + 4, offset + 8) === 'IEND') return true;
    offset = dataEnd + 4;
  }
  return false;
}

/** A rendered PNG from the cache, or null when it must be rendered (again). */
export function readCachedPng(filePath: string): Buffer | null {
  try {
    const bytes = readFileSync(filePath);
    return isCompletePng(bytes) ? bytes : null;
  } catch {
    return null;
  }
}
