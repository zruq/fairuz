import { createWriteStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { sha256Of } from '../managed-files.ts';
import type { ReleaseFile } from './release.ts';

/** A connection that brings nothing for this long is dropped, and taken up again. */
const STALLED_MS = 45_000;
const TRIES_WITHOUT_PROGRESS = 4;

const sizeOf = async (path: string): Promise<number> =>
  (await stat(path).catch(() => null))?.size ?? 0;

export interface DownloadOptions {
  signal: AbortSignal;
  onProgress: (bytes: number) => void;
  /** Tests answer without a network. */
  fetchImpl?: typeof fetch;
  retryDelayMs?: number;
}

/** Adds to the file what is missing at its end. */
async function downloadRest(
  address: string,
  path: string,
  expected: ReleaseFile,
  { signal, onProgress, fetchImpl = fetch }: DownloadOptions,
): Promise<void> {
  const has = await sizeOf(path);
  signal.throwIfAborted();
  const stalled = new AbortController();
  let timer = setTimeout(() => stalled.abort(), STALLED_MS);
  try {
    const response = await fetchImpl(address, {
      headers: has > 0 ? { range: `bytes=${has}-` } : {},
      signal: AbortSignal.any([signal, stalled.signal]),
    });
    if (!response.ok || !response.body) throw new Error(`${address} answered ${response.status}`);
    // One that does not know about ranges sends it all again.
    const goesOn = response.status === 206;
    let bytes = goesOn ? has : 0;
    const file = createWriteStream(path, { flags: goesOn ? 'a' : 'w' });
    const closed = new Promise<void>((resolve, reject) => {
      file.once('close', resolve);
      file.once('error', reject);
    });
    // A disk that takes nothing more says so before anyone waits for it here.
    closed.catch(() => {});
    try {
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > expected.bytes) throw new Error(`${address} is longer than it should be`);
        clearTimeout(timer);
        timer = setTimeout(() => stalled.abort(), STALLED_MS);
        if (!file.write(chunk)) {
          await Promise.race([
            new Promise<void>((resolve) => file.once('drain', () => resolve())),
            closed,
          ]);
        }
        onProgress(bytes);
      }
    } finally {
      file.end();
      await closed;
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads a file of the release, going on from where an earlier try stopped: it takes a quarter
 * of an hour on a slow connection. Only the very file that was expected is ever left at `path`.
 */
export async function download(
  addresses: readonly string[],
  path: string,
  expected: ReleaseFile,
  options: DownloadOptions,
): Promise<void> {
  const { signal, retryDelayMs = 2000 } = options;
  let failures = 0;
  while ((await sizeOf(path)) < expected.bytes) {
    const before = await sizeOf(path);
    try {
      await downloadRest(addresses[failures % addresses.length]!, path, expected, options);
    } catch (err) {
      signal.throwIfAborted();
      // The disk is full, or the like: another try would end the same way.
      if ((err as NodeJS.ErrnoException).syscall === 'write') throw err;
      failures = (await sizeOf(path)) > before ? 0 : failures + 1;
      if (failures >= TRIES_WITHOUT_PROGRESS) throw err;
      await wait(retryDelayMs, undefined, { signal });
    }
  }
  if ((await sha256Of(path)) === expected.sha256) return;
  await rm(path, { force: true });
  throw new Error('The download is not the file it should be');
}
